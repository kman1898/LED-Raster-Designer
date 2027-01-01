// app-binder: the binder packet - a DRAWING SET. The show's power and data
// maps, the pull tables and the hardware, laid out on numbered SHEETS the
// way a drawing set reads (2026-09-08, on a client packet he
// held up: "this is a great example to base our binder off of"): every
// sheet a landscape page of one size - Tabloid 17 x 11 by default ("17x11
// i think is great . nice middle gound. but maybe have option for all
// sizes") - with a thin border, a TITLE BLOCK column down its right edge
// ("mimic whats in their drawing": the logo when one is set, REVISIONS -
// the log the exports write - the show / venue / dates, Designer, Project
// Manager, Drafter, Engineer, the SHEET TITLE, the Sheet Number, the
// drawing date)
// and the drawing area to its left holding a numbered VIEW - the map with
// its bubble ("1  OVERVIEW") - and the sheet's tables.
//
// Sheets number by SERIES, by subject ("Series by subject"), the screens
// in BEACH order (2026-09-08: "Power then data for one screen, right after
// each other … then order them by beach so SR beach screens first"):
//   1.1  Overview - the show map as view 1, POSITIONS / SHOW TOTALS / CONTENTS
//        (the CONTENTS whole on a sheet of its own, 1.2, where it does not
//        fit beside the map), then the FACTS sheet - one row per screen
//        (or per group printed as one), its totals and its warnings -
//        where the Facts checkbox is on, in Full only (Simple never prints it)
//   2.n  the SCREENS: in the pull list's position order, a position's own
//        screens in the SCREEN ORDER the project keeps (project.binder
//        .screenOrder, the export dialog's "Screen order" - alphabetical
//        unless picked: "i'd want raster A first, then in alphabetical
//        order"; or the Screens panel's order either way, or by first
//        port, or by first circuit - _bOrderScreens), each screen's POWER
//        sheet (the map with rulers and brackets; CIRCUITS / CABLES THIS
//        SCREEN / GANGS) and its POWER WIRING sheet, then its DATA
//        sheet (PORTS / CABLES) and its DATA WIRING sheet - grouped
//        by system, each wiring sheet right behind the map it wires
//        (app-binder-wiring.js: the wall over the devices its circuits or
//        its ports land on, circuit to breakout, port to socket, one side
//        on a whole page) - a screen with only one side has only that
//        side's two sheets
//   3.n  the FIBER pages (app-binder-fiber.js) - each fiber cable with
//        its links from the processor to the breakout box, then a strand
//        map per cable (a sheet per run over barrels, and the fiber pull
//        list where the show has a barrel) - only where the show uses fiber and the Fiber
//        checkbox is on, never for one screen (owner, 2026-11-04: "the fiber
//        patch sheet also needs to come before the pull sheets"); then
//        the CAT SNAKE page, the same for the XD links on a Cat snake, a
//        channel each (owner, 2026-11-18), with fiber or without
//   4.n  the PULL sheets - positions side by side, each position's
//        sections flowing across the sheet in columns
//   5.n  hardware - the services, then the distros side by side, then
//        the processors with the show's pull list beside them where it fits,
//        then the NETWORK page (app-network.js) - every processor and
//        backup unit with its IP, subnet, gateway and note - where a unit
//        has an IP and the Network checkbox is on
// The overview and the screens keep 1 and 2 whatever prints; the series
// after them number in the order they print (_bPage, SUBJECT), so a set
// without the Fiber page reads pull 3.n and hardware 4.n, and one without
// pull sheets numbers its hardware straight after the sheets before it -
// never a hole. A sheet whose tables do not fit continues on the next
// number of its series, "(cont.)"; the map never splits.
//
// Every sheet is painted onto the book canvas (the tests and any preview
// read its pixels) and RECORDED as a display list - rects, lines, text and
// the map bitmaps, in page units at 200 px/in - which /api/export/pdf-from-
// pages replays in points (inches x 72), the text set in Helvetica as real
// PDF text ("so all the text seems low res still" - the packet he held up
// has real vector text). Type sizes are in INCHES: a bigger sheet holds
// more, it does not print bigger type.
//
// The map IS the canvas renderer's own drawing in exportMode - runs,
// arrowheads, label discs sized to their text, the cable tags where the
// screen's Show Cable Tags switch is on, the 2fer / 3fer pills where its 2fer
// switch is on. Those switches are the user's documentation choices and
// the binder follows them; it forces nothing on. The screen-name plate
// prints on the Data and Power sheets exactly as the app draws it on that
// tab: where the user placed it, under the screen's own Name switch for
// the tab, the group's name or the members' by the sheet's Names choice
// (2026-11-21, crews asked for the name on the wall itself). Every other
// sheet still takes it off (hideScreenNames, binderHidesNames): its title
// block names the screen. It was off on Data and Power too from 2026-09-06
// ("the main label is over the circuits") until crews asked for it back;
// a user who wants a wall clear turns that tab's Name switch off.
//
// Layout inside the drawing area - COVERAGE DECIDES (_bMapLayout, 2026-
// 09-08: "there is still a ton of wasted space … screens can enlarge and
// text can be bigger if it fills the space. only get this small when
// there is tons of info"): a map sheet is tried both ways - the map left
// and the tables right in one column (side), the map on top and the
// tables under it side by side (stack). THE WALL COMES FIRST (2026-09-20,
// "power is the size a wall of this size should be"): in each layout the
// map takes the zoom it gets with the tables at 1 (min(fit, 3x), never
// under 45 % of the width beside them, of the height over them), and the
// TABLES' type scale s, 1 to FILL_CAP, grows only while that costs the
// map nothing - so a screen's Power and Data sheets draw the same wall
// the same size however long their tables are. The layout with the
// larger wall wins; within 3 percent, the one that covers more of the
// drawing area - the wall with its gutters plus the tables' box. The tables,
// their bands and the view bubble are painted at s (base
// sizes below, the context scaled, the recorder writing the scaled page
// units so the PDF matches); the map's rulers and brackets keep their
// inch sizes and the renderer's own labels grow with the wall. A sheet
// whose tables fit at 1 in neither layout is "tons of info": it stays at
// 1, the map over the tables, and continues on the next sheet. Column
// sheets (pull, hardware) spread their tables across the width and scale
// as a whole (_bFillScale; the pull sheets choose their columns to that
// end, _bPullSheets). The title block never scales.
//
// Every figure is read from buildPullSheet (app-pull-list.js) and the same
// authorities the canvas reads; nothing is recomputed here. The title
// block's fields live in project.binder (venue, dates, designer, project
// manager, drafter, revisions - the export dialog edits them, one undo
// entry per field; a revision is LOGGED ON EXPORT, 2026-09-08: an export
// at a rev no row carries yet adds a row - and, 2026-10-17, as soon as a
// new Rev is committed in the dialog), with the logo and the choices the
// last whole-show export printed (1.7.0, BINDER CHOICES below), and in
// preferences (the sheet size, and the engineer's name, which prints as
// Engineer and stands in for a blank Drafter).
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';
import { MTP_SEE_MAP } from './mtp-polarity.js';

// Page units: 200 px per inch. A sheet's pixel size is its inches x 200,
// its PDF page its inches x 72 points; every constant below is in page
// pixels and so in inches, whatever the sheet.
const PX_PER_IN = 200;
const SHEETS = {
    letter:  { name: 'Letter 11 × 8.5',  w: 11,    h: 8.5 },
    tabloid: { name: 'Tabloid 17 × 11',  w: 17,    h: 11 },
    archc:   { name: 'ARCH C 24 × 18',   w: 24,    h: 18 },
    archd:   { name: 'ARCH D 36 × 24',   w: 36,    h: 24 },
    a4:      { name: 'A4 11.69 × 8.27',  w: 11.69, h: 8.27 },
    a3:      { name: 'A3 16.54 × 11.69', w: 16.54, h: 11.69 },
};
const DEFAULT_SHEET = 'tabloid';
export function binderSheet(key) {
    const k = SHEETS[key] ? key : DEFAULT_SHEET;
    const s = SHEETS[k];
    return { key: k, name: s.name, inches: [s.w, s.h],
             w: Math.round(s.w * PX_PER_IN), h: Math.round(s.h * PX_PER_IN),
             pt: [Math.round(s.w * 72 * 100) / 100, Math.round(s.h * 72 * 100) / 100] };
}
export const BINDER_SHEETS = Object.keys(SHEETS).map(k => ({ key: k, name: SHEETS[k].name }));

// The sheet's frame: the border a quarter inch in from the edge, the
// title block column 2.4 in wide inside it on the right, the drawing area
// to its left a hair inside the border (none with the title block off:
// the drawing then runs to the quarter inch, _bGeo). DA_PAD clears the
// border's 3-unit rule and no more; DA_FOOT is the strip the rev line
// stands in under the drawing.
const PAD = 50;
const TB_W = 480;
const DA_PAD = 10;
const DA_FOOT = 30;
// The book canvas is painted at PAGE_SCALE x (400 px/in) up to a Tabloid /
// A3 sheet; the ARCH sheets, four times the pixels, paint at 1x - the
// canvas is a look, the PDF is vector either way.
const SCALE_PX_BUDGET = 8_000_000;
// The map bitmaps print at 300 px/in, never denser than the sheet itself
// (an ARCH sheet's 200). 400 made a gradient show's binder a quarter of a
// gigabyte to post; at print size 300 reads the same (2026-11-03).
const MAP_DPI = 300;
// A split map's cabinet fills go as a JPEG at this quality (_bLayMapBitmap).
const MAP_JPEG_QUALITY = 0.85;
// Helvetica first: the PDF route draws the page's text in reportlab's
// Helvetica, so the canvas measures with a Helvetica-metric face (Arial is
// metric-compatible where Helvetica is missing) and the vector page lays
// out as measured - a cell that fits here fits on paper. Japanese, Chinese
// and Korean paper takes the app's own faces after them (paper-fonts.js),
// the ones the route sets those characters in (pdf_fonts.py).
const FONT = 'Helvetica, Arial';
const INK = '#111111';
const RULE = '#333333';
const FAINT = '#cccccc';
const MUTED = '#666666';
const BAND_BG = '#e9e9e9';
// Type sizes, in px at 200 px/in - so in inches; they do not scale with
// the sheet.
const SZ = { h4: 25, cell: 24, th: 21, foot: 22, ruler: 22, bracket: 28, group: 30,
             tbLabel: 26, tbCell: 22, tbSmall: 20, tbShow: 30, tbTitle: 32, tbNumber: 56,
             view: 26, viewNumber: 30 };
const ROW_H = 38;
// A list cell that will not fit its column wraps: up to LIST_LINES lines,
// LIST_H apart inside the row, and then it says how many more.
const LIST_H = 30;
const LIST_LINES = 3;
// ...but a list of this many members or fewer is printed whole, a line
// each where it must (_bListCap)
const LIST_WHOLE = 8;
const BAND_H = 46;
const WRAP_WHOLE = 12;                // a wrap layout never splits a block this short (lines)
// A wall that nothing reaches past (_bMemberOverhang), and the kinds of
// lettering in the label registry that are never read as standing astride
// a member's edge (_bAstride).
const NO_OVERHANG = Object.freeze({ left: 0, right: 0, top: 0, bottom: 0 });
const NOT_ASTRIDE = new Set(['wallEdge', 'cabinet', 'cabinetId', 'band', 'rulerTick', 'rulerLabel']);

// Whether a map render takes the screen-name plate off the wall: every
// view but Data and Power, whose sheets print it as the app draws it on
// that tab (see the map note at the head of this file).
const binderHidesNames = (view) => view !== 'data-flow' && view !== 'power';
const OVERHANG_PROBE_PX = 1600;       // the probe's longest side, in bitmap pixels
const WRAP_GAIN = 1.1;                // wrap wins only with a wall this much larger than side's or stack's
const NARROW_GAIN = 1.03;             // tables at their own width win only with a wall this much larger (_bMapLayout)
const TH_H = 40;
// A heading too wide for its column wraps at its words, a line this far
// under the last - never shrunk ("AT THE" over "PROCESSOR").
const TH_LINE = 24;
// How far past its width a table grows to keep a band on one line.
const BAND_GROW = 1.1;
const H4_H = 46;
const BLOCK_GAP = 22;
// The tables' column: 3.5 in wide, a gap between columns; a view's bubble
// takes this much under its map.
const COL_W = 700;
// The angles at a bent wall's seams on a Header/Footer sheet: the room past
// its bars for them (theirs as they run out from the wall, where a turned
// picture's stand beside it and say which way they go), and past the wall's
// ends for one at an end.
const BEND_TAGS = { h: 64, long: 150, side: 40, wide: 70 };
// ...and the wall from above beside them: as drawn at most, and its lines'
// width where a sheet's columns are narrowed for the drawing.
const WALL_PLAN = { h: 150, w: 420, line: 6 };
// A fiber strand's swatch (its color, a square this big) and the room it
// takes in front of the strand's name, the gap after it included - sized
// to read across a room (2026-10-17: "bigger, bolder color").
const SWATCH = 24;
// AN INPUT AND ITS STRANDS AS ONE GROUP (owner, 2026-10-17): the input's
// label centered beside its strands, a thin outline round the lot, GROUP_GAP
// between one input's outline and the next.
const GROUP_GAP = 10;
const GROUP_PAD = 6;
const SWATCH_W = 32;
const DATA_COL_W = 1020;              // the Ports table's widest before it grows to keep a cell on one line (growTo), its columns sized to their content
const COL_GAP = 30;
// The CONTENTS sheet's narrowest column: a title wraps onto a second line
// before the list leaves its one sheet, and no further (_bContentsSheets).
const CONTENTS_MIN_W = 480;
// A simple sheet's drawing keeps this room at its head and its left for
// the column and row rulers (_bSimpleRulers, _bRulersDraw's COL_RULER_H).
const SIMPLE_RULER = { top: 52, left: 64 };
// A simple drawing's page turns to portrait where that makes its wall this
// much wider (_bSimpleChoose; owner, 2026-12-15).
const SIMPLE_TURN = 1.15;
// A Simple set's CONTENTS leaves the Overview where that draws the
// show map this much larger (_bContentsMove).
const SIMPLE_CONTENTS_OWN = 1.5;
// A simple map's gutters, no more than it draws in them: a data map's the
// column ruler over the wall and its row ruler beside it (its left is set to
// that, _bSimpleMap); a power map's one bracket a side with its label
// (BR_BASE_SIMPLE), _bBracketGutter growing it where there are more, and its
// multi bands over the wall where they show (`bands`).
const SIMPLE_MAP_GUTTER = { data: { left: 64, right: 10, top: 56, bottom: 8 },
                            power: { left: 104, right: 64, top: 56, bottom: 8 }, bands: { top: 74, bottom: 16 } };
// The lines that go with a simple drawing - a data map's fiber, the bars' totals,
// a warning (_bStripLay): the gap over them and between their rows, between
// columns, between a box and its backup, between the fiber's cells (`cell`,
// FIBER_COLS); how far a line after an entry's
// first is set in; the least an entry gets before a column is given up; and,
// beside a drawing, the widest they stand and the narrowest an entry does.
// `sizes`: its type's, largest first - the wiring drawings' box text at its
// largest, down to a table cell's (_bStripSizes).
const STRIP = { sizes: [33, 31, 29, 27, 25, 24],
                cell: 24, gap: 14, row: 10, col: 60, pair: 44, indent: 28, least: 260, beside: 800, narrow: 300 };
// The columns the fiber of a data map stands in, every box's alike
// (_bFiberLay): its name, the input, the cable, the link's two strands and the
// extension at the box.
const FIBER_COLS = ['name', 'input', 'cable', 'one', 'two', 'ext'];
const BUBBLE_H = 96;
// ...and where it carries no line under the name (a simple power or header/footer
// sheet, _bSimpleChoose).
const BUBBLE_BARE = 76;
// THE VIEW BAND (owner, 2026-11-19, picked from mockups: stage hands read a
// rear-view set as the front because the small "· REAR VIEW" in the
// heading went unnoticed). Every map sheet - Power, Data, the wiring
// sheets, Header/Footer, the simple sheets and the Overview - wears a
// thick band across the head of its drawing area, the side it is drawn
// from in big white capitals: red for the rear, blue for the front. Both
// fills are dark enough that the white words still read on a black and
// white printout. The band is part of the sheet's frame (_bPageFrame); the
// drawing area under it is that much shorter (_bViewBandGeo), so the
// layouts fill what is left as they always have. (`gap` keeps the words'
// em box - what _bInkUnderMap reads as ink - off the map under the band,
// so a map still goes as its split pair.)
const VIEW_BAND = { h: 84, gap: 36, size: 50, pad: 24 };
const VIEW_BANDS = {
    front: { fill: '#123f8c', words: _tk('FRONT VIEW · AUDIENCE SIDE') },
    rear: { fill: '#b3121b', words: _tk('REAR VIEW · BEHIND THE WALL') },
};
// The printer palette has no color: the rear band black, the front a dark
// gray, the white words reading the same on both.
const VIEW_BANDS_PRINTER = { front: '#4d4d4d', rear: '#111111' };
// THE STAGE LINE (owner, 2026-11-20: the words up the sides got lost beside
// multi names like "STAGE LEFT POWER DISTRO RACK A9"): ONE line under every
// map drawing, "< STAGE LEFT" at the wall's left edge and "STAGE RIGHT >"
// at its right, each arrow pointing out - the crew behind a rear-view wall
// face the audience, so a rear sheet reads "< STAGE LEFT ... STAGE RIGHT >"
// and a front sheet "< STAGE RIGHT ... STAGE LEFT >". Where the wall is too
// narrow for both at its edges they stand `gap` apart, centered under it.
// The line takes `h` from the foot of the drawing's room
// (_bLessStageLine), so it never meets the drawing, the view bubble under
// it or the tables (_bStageLine).
const STAGE = { size: 26, min: 16, h: 40, gap: 48 };
// The map keeps at least this share of the drawing area whatever the
// tables' scale - of the width beside them, of the height over them.
const MAP_MIN_FRAC = 0.45;
// The map's gutters: the rulers' and the brackets' room around the wall.
// TWO rulers live above the wall, not one: the map draws its own leg ruler
// and its multi band pill into the bitmap, and the binder draws its column
// ruler on the sheet over the same strip. They fought, and the binder's
// bold column number printed inside the band pill - "S1-1 - 250 - 65.8A"
// read "S1-4" on a real export. _bRulers now stands its ruler above
// whatever the map put down, rather than the gutter growing for both:
// growing it moved every map on every sheet and broke the approved fill.
const MAP_GUTTER = { left: 200, right: 180, top: 74, bottom: 16 };
// ...and over the breakout boxes' tags, where they stand over the wall with the
// column ruler under them (_bPaintMap).
const TAG_GUTTER = 8;
// The sheet the column ruler needs above the map's own lettering:
// its tick, and its numbers over that - their baseline 30 up and the
// digits' own height over it (34 counted the tick and the baseline only,
// and on a letter sheet a power map's numbers stood 7 over the drawing
// area's top, against the border, 2026-11-17).
const COL_RULER_H = 30 + Math.ceil(SZ.ruler * 0.72);
// The brackets beside a power map (_bBoxBrackets): the tick back toward
// the wall, the label's first glyph out from the bracket's line, the first
// bracket's distance from the wall each side (the left leaves the row
// ruler its room), the step between distances where the sheet has room,
// the label's floor, how many turns a crowded distance may take, and the
// clear space kept at the map area's edge.
const BR_TICK = 14;
const BR_OFF = 15;
const BR_BASE = { L: 74, R: 44 };
// ...and on a simple map, hard by the row ruler's numbers and the wall.
const BR_BASE_SIMPLE = { L: 62, R: 22 };
const BR_STEP = 78;
const BR_FLOOR = 14;
const BR_LANES = 6;
const BR_MARGIN = 6;
// the tick and the label's offset where a deep stack must sit tight
const BR_TIGHT = { tick: 6, off: 6 };
// TAGS PLUS A KEY (owner, 2026-10-23): where a bracket's "SR1 · 125'"
// will not fit beside the wall, every bracket on the sheet takes a short
// tag ("12", or "A12" where two distros share a number) and a small KEY
// on the map lists each tag's full label. Tags step out by turns up to
// BR_TAG_LANES; the key's type sizes, tried largest first; its line
// height, the gap between its columns and between a tag and its label,
// and its distance from the brackets (or the wall's foot).
const BR_TAG_LANES = 12;
const KEY_SIZES = [20, 17, 14];
const KEY_LINE = 1.4;
const KEY_COL_GAP = 30;
const KEY_TAG_GAP = 12;
const KEY_GAP = 24;
const MAP_ZOOM_CAP = 3;               // a tiny wall never blows up past 3x
// The fill: a sheet's drawing scales up to this to fill its area.
const FILL_CAP = 2.4;
// A long table may take this much of the wall's best size to reach the foot
// of the sheet (_bMapLayout's side layout); a short one takes nothing.
const FILL_KEEP = 0.9;
// A column sheet's subject head - the position's, the distro's name over
// its tables - and the pull sheets' columns: at least PULL_COL_W (cable ·
// len · qty · label are short columns), as wide as a table needs to print
// whole up to PULL_COL_MAX (_bPullBlock).
const GROUP_H = 60;
const PULL_COL_W = 660;
const PULL_COL_MAX = 1100;
// A pull sheet whose lists all print on one line wins over a larger print
// that wraps them, down to this share of that print's size.
const PULL_WHOLE_KEEP = 0.85;

// The redundancy bar's own words (app-processors.js), so the page reads
// what the tray reads: "Per card", "Backed up → MX20 B", "Off".
const REDUNDANCY_WORDS = {
    off: _tk('Off'), port: _tk('Per port'), card: _tk('Per card'), unit: _tk('Backed up'),
    fixed: _tk('On'), backup: _tk('Backed up'), mixed: _tk('Mixed'),
};

// The title block's fields, as project.binder stores them - and the
// screen order and the VIEW, which ride the project the same way.
const BINDER_DEFAULTS = {
    venue: '', dates: '', designer: '',
    projectManager: { name: '', phone: '', email: '' },
    drafter: '', revisions: [], screenOrder: 'alpha', view: 'front',
    // a grouped wall whose tab says Both on the Names switch: the export's
    // answer per group and side, { [groupId]: { power, data } }, each
    // 'group' or 'screens' (absent = group)
    groupSheets: {},
};
// The side the set's Power and Data maps are drawn from (project.binder
// .view, the export dialog's "View"): ONE choice for the whole set, every
// screen sheet naming it - "· FRONT VIEW" / "· REAR VIEW" (owner,
// 2026-09-23: "Print both"). The overview is always the front ("the only
// screen that will show front always is the overview screen the very
// first page"). Absent = front.
const BINDER_VIEWS = ['front', 'rear'];
// The renderer's word for each: a canvas's data_flow_perspective /
// power_perspective is 'front' or 'back'. rigging_perspective is the
// binder's alone: nothing saves it, and only a paint sets it.
const VIEW_PERSPECTIVE = { front: 'front', rear: 'back' };
const PERSPECTIVE_KEYS = ['data_flow_perspective', 'power_perspective', 'rigging_perspective'];
// The orders a beach's screens can run in (project.binder.screenOrder,
// the export dialog's "Screen order"): alphabetical by name, the Screens
// panel's order top-down or bottom-up, by first port, by first circuit.
const SCREEN_ORDERS = ['alpha', 'layers', 'layers-up', 'data', 'power'];
// The logo is stored no larger than this on its long side.
const LOGO_MAX_PX = 1200;
// THE LOGO IS THE SHOW'S (owner, 1.7.0: "Same thing when using logos added
// to binders"): project.binder.logo, a PNG / JPEG data URL or '' for none.
// Until 1.7.0 it was one preference every show printed; a show written
// before then takes that preference's logo into its own binder as it
// opens (adoptPreferenceBinderLogo), once, so no existing show loses it.
// A new show starts with none.
const LOGO_PER_SHOW_SINCE = '1.7.0';
const LOGO_DATA_URL = /^data:image\/(png|jpeg);base64,/;
// BINDER CHOICES (owner, 1.7.0: "the options I select like hardware and
// fiber need to be remembered ... New projects reset these check boxes"):
// the palette, the maps and the six sheet checkboxes a WHOLE-SHOW export
// printed, kept as project.binder.sheets = { palette, maps, cover, pull,
// hardware, wiring, fiber, rigging, network }. The dialog opens on them; a show
// with none (a new one, one saved before 1.7.0) opens on the Binder
// preferences. Written at the export, never per checkbox, so checking and
// canceling leaves the show as it was; a single-screen export writes
// nothing (its show sheets start unchecked whatever the show keeps).
// (the Network page's checkbox since 1.7.0 too, 2026-11-09: a show stored
// before it reads it on, as every checkbox it does not name)
// (the FACTS sheet's checkbox too, owner 2026-11-29: "Facts needs to be a box
// we can uncheck on binder export". Not a SHOW_TICK: a single screen's
// export printed its FACTS sheet before the checkbox, and starts with it as
// the show keeps it.) Owner, 2026-11-30: its Binder preference
// (binderFacts, on by default) is where a show with no choices of its own
// starts, and where a show stored before the checkbox (its choices name no
// `facts`) starts too - unlike the checkboxes before it, which read on there.
// Simple never prints the FACTS sheet: the checkbox is hidden while Simple is
// picked and keeps its value for Full (_syncBinderModeControls).
// (the MAPS checkbox too, owner 2026-12-15: in Simple the plain Power and
// Data maps and their wiring drawings are two choices, either or both. Its
// key is `simpleMaps`, since `maps` is the Power / Data / Both choice. Simple
// alone reads it: the checkbox is hidden in Full, whose maps always print. A
// show stored before it opens as it printed: Wiring on was the wiring
// drawings alone, Wiring off the maps alone, _binderStoredChoices.)
const BINDER_TICKS = ['cover', 'facts', 'pull', 'hardware', 'simpleMaps', 'wiring', 'fiber', 'rigging', 'network'];
// each checkbox's Binder preference (app-preferences.js), where a show with no
// choices of its own starts
const BINDER_TICK_PREFS = { cover: 'binderCover', facts: 'binderFacts', pull: 'binderPull',
                            hardware: 'binderHardware', simpleMaps: 'binderSimpleMaps',
                            wiring: 'binderWiring', fiber: 'binderFiber',
                            rigging: 'binderRigging', network: 'binderNetwork' };
// the checkboxes a single screen's export starts unchecked: the show's own sheets
const SHOW_TICKS = ['cover', 'pull', 'hardware', 'fiber', 'network'];
const BINDER_MAPS = ['power', 'data', 'both'];
// Full or Simple (owner, 2026-11-18): Simple swaps each screen's sheets for
// a sheet per job a stagehand can carry (_bSimplePrint).
const BINDER_MODES = ['full', 'simple'];
// Each sheet kind's SUBJECT, the series it numbers in. The overview and
// the screens hold series 1 and 2 (SERIES) whatever prints; every subject
// after them takes the next number as its first sheet prints - the Fiber
// page, the pull sheets, the hardware: 3, 4, 5 with all three, pull 3 and
// hardware 4 without the Fiber page - so the numbers never leave a hole.
// (a page of combined screen drawings, app-binder-combine.js, numbers with
// the screens)
const SUBJECT = { overview: 'overview', contents: 'overview', facts: 'overview', power: 'screens', data: 'screens', wiring: 'screens', rigging: 'screens',
                  combined: 'screens',
                  fiber: 'fiber', catsnake: 'fiber', pull: 'pull',
                  service: 'hardware', distro: 'hardware', processor: 'hardware', totals: 'hardware',
                  network: 'hardware' };
const SERIES = { overview: 1, screens: 2 };

class _Binder {

    // ---- the export dialog's Binder section ---------------------------------

    // Wired once from setupEventListeners, after the pull-sheet controls so
    // this runs after syncPullSheetControls on a format change and gets
    // the last word on which sections show.
    initBinderControls() {
        if (this._binderControlsWired) return;
        this._binderControlsWired = true;
        const fmt = document.getElementById('export-format');
        if (fmt) fmt.addEventListener('change', () => this.syncBinderControls());
        const scope = document.getElementById('export-binder-scope');
        if (scope) {
            scope.addEventListener('change', () => {
                // A single screen is that screen's sheets and nothing else
                // unless asked; the whole show is the set the show keeps
                // (binderChoices: its last whole-show export, else the
                // preferences).
                const single = scope.value !== 'show';
                const choices = this.binderChoices();
                for (const k of SHOW_TICKS) {
                    const el = document.getElementById(`export-binder-${k}`);
                    if (el) el.checked = !single && choices[k];
                }
                if (typeof this.updateExportPreview === 'function') this.updateExportPreview();
            });
        }
        this._initPaperLanguage();
        const sheet = document.getElementById('export-binder-sheet');
        if (sheet) {
            sheet.innerHTML = '';
            for (const s of BINDER_SHEETS) {
                const o = document.createElement('option');
                o.value = s.key; o.textContent = s.name;
                sheet.appendChild(o);
            }
            sheet.addEventListener('change', () => { this.setBinderSheet(sheet.value); });
        }
        // The border and the title block column, remembered like the sheet
        // size.
        const block = document.getElementById('export-binder-title-block');
        if (block) {
            block.addEventListener('change', () => {
                this.setBinderTitleBlock(block.checked);
                if (typeof this.updateExportPreview === 'function') this.updateExportPreview();
            });
        }
        // The screen order: project state, one undo entry, the same POST
        // as the title block's fields.
        const order = document.getElementById('export-binder-screen-order');
        if (order) {
            order.addEventListener('change', () => {
                const v = SCREEN_ORDERS.includes(order.value) ? order.value : 'alpha';
                this.setBinderField('screenOrder', v, 'Set Screen Order');
                if (typeof this.updateExportPreview === 'function') this.updateExportPreview();
            });
        }
        // Full or Simple: the Facts checkbox or the Maps one shows
        // (_syncBinderModeControls)
        for (const m of BINDER_MODES) {
            const radio = document.getElementById(`export-binder-mode-${m}`);
            if (radio) radio.addEventListener('change', () => this._syncBinderModeControls());
        }
        // Simple's Maps and Wiring: at least one is on, so unchecking the
        // last one checks the other
        for (const [id, other] of [['simpleMaps', 'wiring'], ['wiring', 'simpleMaps']]) {
            const box = document.getElementById(`export-binder-${id}`);
            if (box) box.addEventListener('change', () => this._syncBinderModeControls(box.checked ? null : other));
        }
        // The view: project state, one undo entry, the same POST as the
        // title block's fields - the radios both commit the one field.
        for (const v of BINDER_VIEWS) {
            const radio = document.getElementById(`export-binder-view-${v}`);
            if (!radio) continue;
            radio.addEventListener('change', () => {
                if (!radio.checked) return;
                this.setBinderField('view', v, 'Set Binder View');
                if (typeof this.updateExportPreview === 'function') this.updateExportPreview();
            });
        }
        const eng = document.getElementById('export-binder-engineer');
        if (eng) eng.addEventListener('change', () => { this.setEngineerName(eng.value); this.syncBinderControls(); });
        // The Rev commits on change (blur or Enter), never per keystroke:
        // typing "1.1" logs 1.1, not "1." on the way (commitBinderRev).
        const rev = document.getElementById('export-binder-rev');
        if (rev) {
            rev.addEventListener('change', () => {
                this.commitBinderRev(rev.value);
                this.syncBinderControls();
                if (typeof this.updateExportPreview === 'function') this.updateExportPreview();
            });
        }
        const revNote = document.getElementById('export-binder-revision-note');
        if (revNote) revNote.addEventListener('change', () => { this.noteBinderRevision(revNote.value); });
        // The QR code on the Fiber sheets and its address
        // (app-fiber-code.js).
        this._initFiberCodeControls();
        // The logo: the show's, read from a PNG / JPEG file.
        const logo = document.getElementById('export-binder-logo');
        if (logo) {
            logo.addEventListener('change', () => {
                const file = logo.files && logo.files[0];
                logo.value = '';
                if (file) this.readBinderLogoFile(file);
            });
        }
        const logoRemove = document.getElementById('export-binder-logo-remove');
        if (logoRemove) {
            logoRemove.addEventListener('click', () => {
                this.setBinderLogo('').then(() => this.syncBinderControls());
                this.syncBinderControls();
            });
        }
        // The title block's project fields: one undo entry per commit.
        const field = (id, path, action) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener('change', () => { this.setBinderField(path, el.value, action); });
        };
        field('export-binder-venue', 'venue', 'Set Binder Venue');
        field('export-binder-dates', 'dates', 'Set Binder Dates');
        field('export-binder-designer', 'designer', 'Set Binder Designer');
        field('export-binder-pm-name', 'projectManager.name', 'Set Binder Project Manager');
        field('export-binder-pm-phone', 'projectManager.phone', 'Set Binder Project Manager Phone');
        field('export-binder-pm-email', 'projectManager.email', 'Set Binder Project Manager Email');
        field('export-binder-drafter', 'drafter', 'Set Binder Drafter');
        // A Both group's Group / Screens: saved as it is picked.
        const groups = document.getElementById('export-binder-groups');
        if (groups) {
            groups.addEventListener('click', (e) => {
                const btn = e.target && e.target.closest ? e.target.closest('.binder-group-btn') : null;
                const line = btn ? btn.closest('[data-group]') : null;
                if (!line) return;
                this.setBinderGroupSheet(line.dataset.group, btn.dataset.side, btn.dataset.mode);
                this._renderBinderGroupRows();
                if (typeof this.updateExportPreview === 'function') this.updateExportPreview();
            });
        }
        // The revision log's rows: a field edits its row in place, × removes
        // the row and the rows after it renumber.
        const revs = document.getElementById('export-binder-revisions');
        if (revs) {
            revs.addEventListener('change', (e) => {
                const el = e.target;
                const row = el && el.closest ? el.closest('[data-index]') : null;
                if (!row || !el.dataset || !el.dataset.field) return;
                this.editBinderRevision(+row.dataset.index, el.dataset.field, el.value);
            });
            revs.addEventListener('click', (e) => {
                const btn = e.target && e.target.closest ? e.target.closest('.binder-rev-remove') : null;
                const row = btn ? btn.closest('[data-index]') : null;
                if (row) this.removeBinderRevision(+row.dataset.index);
            });
        }
    }

    // The section shown only for the binder format, the picture sections
    // hidden then (a set of sheets has no canvas list or view checkboxes), the
    // scope list rebuilt from the screens as they stand.
    syncBinderControls() {
        if (typeof this.syncCableUnitControls === 'function') this.syncCableUnitControls();
        const fmt = document.getElementById('export-format');
        const on = !!fmt && fmt.value === 'binder';
        const show = (id, v) => {
            const el = document.getElementById(id);
            if (el) el.style.display = v ? '' : 'none';
        };
        show('export-binder-section', on);
        show('export-language-section', (on || (!!fmt && fmt.value === 'pull-sheet')) && lrdI18n.offered().length > 1);
        if (!on) return;
        show('export-canvases-section', false);
        show('export-views-section', false);
        show('export-options-section', false);
        show('export-pull-sheet-section', false);
        // On open (openExportModal raises the flag): the palette, the
        // maps and the sheet checkboxes start from what the show's last
        // whole-show export printed, else from the Binder preferences
        // (binderChoices). Ahead of the scope logic below, which still
        // unchecks the show sheets for a single screen.
        if (this._binderSeedChoices) {
            this._binderSeedChoices = false;
            this._seedBinderChoices();
        }
        // The Fiber checkbox is offered only to a show that uses fiber or a Cat
        // snake: its pages print for nothing else (app-binder-fiber.js). It
        // says what it prints: "Fiber", "Cat snake" or "Fiber, Cat snake".
        const fiberTick = document.getElementById('export-binder-fiber-label');
        if (fiberTick) {
            const words = [this.binderUsesFiber() ? _t('Fiber') : '', this.binderUsesCatSnake() ? _t('Cat snake') : '']
                .filter(Boolean);
            fiberTick.style.display = words.length ? 'flex' : 'none';
            const text = [...fiberTick.childNodes].reverse().find(n => n.nodeType === 3);
            if (text && words.length) text.textContent = ` ${words.join(', ')}`;
        }
        // ...and the Network checkbox to a show where a processor has an IP:
        // the page prints for nothing else (app-network.js).
        const netTick = document.getElementById('export-binder-network-label');
        if (netTick) netTick.style.display = this.binderUsesNetwork() ? 'flex' : 'none';
        const scope = document.getElementById('export-binder-scope');
        if (scope) {
            const want = this._binderPresetScope != null
                ? `screen:${this._binderPresetScope}` : (scope.value || 'show');
            this._binderPresetScope = null;
            scope.innerHTML = '';
            const opt = (value, text) => {
                const o = document.createElement('option');
                o.value = value; o.textContent = text;
                scope.appendChild(o);
            };
            opt('show', _t('Whole show'));
            for (const l of this._pullScreens()) opt(`screen:${l.id}`, _t('Screen: {name}', { name: l.name || l.id }));
            scope.value = [...scope.options].some(o => o.value === want) ? want : 'show';
            if (want !== 'show' && scope.value === want) {
                for (const k of SHOW_TICKS) {
                    const el = document.getElementById(`export-binder-${k}`);
                    if (el) el.checked = false;
                }
            }
        }
        this._syncFiberCodeControls();
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
        set('export-binder-sheet', this.getBinderSheet());
        const block = document.getElementById('export-binder-title-block');
        if (block) block.checked = this.getBinderTitleBlock();
        set('export-binder-engineer', this.getEngineerName());
        set('export-binder-rev', this.getPullSheetSettings().rev);
        this._syncBinderLogoControls();
        const info = this.getBinderInfo();
        set('export-binder-venue', info.venue);
        set('export-binder-dates', info.dates);
        set('export-binder-designer', info.designer);
        set('export-binder-pm-name', info.projectManager.name);
        set('export-binder-pm-phone', info.projectManager.phone);
        set('export-binder-pm-email', info.projectManager.email);
        set('export-binder-drafter', info.drafter);
        set('export-binder-screen-order', info.screenOrder);
        for (const v of BINDER_VIEWS) {
            const radio = document.getElementById(`export-binder-view-${v}`);
            if (radio) radio.checked = info.view === v;
        }
        const drafter = document.getElementById('export-binder-drafter');
        if (drafter) drafter.placeholder = this.getEngineerName() || _t('Name');
        // the Revision note is this export's and stays as typed
        this._renderBinderRevisionRows();
        this._renderBinderGroupRows();
        this._syncBinderPageOrderNote();
    }

    // The note over the dialog's Binder options where the show has a page
    // order of its own (Show Paperwork): what it changes, only the parts
    // that apply, and where to change it. Nothing without one.
    binderPageOrderNote() {
        const saved = this.getBinderPageEdits();
        if (!this._binderHasPageEdits(saved)) return '';
        const { all, dry } = this.planBinderPages(this.binderPageOptions());
        const own = all.map(p => p.unit).filter((k, i, a) => a.indexOf(k) === i);
        const moved = !!dry.edit && dry.edit.order.join('\n') !== own.join('\n');
        const removed = all.filter(p => p.removed).length;
        // the pages on combined pages (app-binder-combine.js), and the
        // combined pages that print apart as they no longer fit
        const joined = all.filter(p => p.kind === 'combined' && p.combined && !p.removed);
        const sheets = joined.reduce((s, p) => s + p.combined.members.length, 0);
        const parts = [];
        if (removed) parts.push(_tn('{n} page removed', '{n} pages removed', removed));
        if (joined.length) parts.push(_tn('{n} pages combined into {sheets}', '{n} pages combined into {sheets}', sheets, { sheets: joined.length }));
        const changes = _tList(parts);
        const what = moved && changes ? _t('This binder uses your page order, with {changes}.', { changes })
            : moved ? _t('This binder uses your page order.')
                : changes ? _t('This binder has {changes}.', { changes }) : '';
        const apart = this.binderCombinedApart(dry);
        const loose = !apart ? '' : _tn('One combined page no longer fits on one page, so its pages print apart.',
                                        '{n} combined pages no longer fit on one page, so their pages print apart.', apart);
        return what || loose ? [what, loose, _t('Change it in View > Show Paperwork.')].filter(Boolean).join(' ') : '';
    }

    _syncBinderPageOrderNote() {
        const el = document.getElementById('export-binder-page-order-note');
        if (!el) return;
        let text = '';
        try { text = this.binderPageOrderNote(); } catch (_) { text = ''; }
        el.textContent = text;
        el.style.display = text ? '' : 'none';
    }

    // The dialog's palette, maps and sheet checkboxes set to the show's choices
    // (binderChoices). The scope is left alone: a single screen's show
    // sheets are unchecked by the caller, as before.
    _seedBinderChoices() {
        const c = this.binderChoices();
        const tick = (id, on) => { const el = document.getElementById(id); if (el) el.checked = !!on; };
        tick('export-binder-printer', c.palette === 'printer');
        tick('export-binder-colour', c.palette !== 'printer');
        for (const m of BINDER_MODES) tick(`export-binder-mode-${m}`, c.mode === m);
        for (const m of BINDER_MAPS) tick(`export-binder-side-${m}`, c.maps === m);
        for (const k of BINDER_TICKS) tick(`export-binder-${k}`, c[k]);
        this._syncBinderModeControls();
        this._seedFiberCodeControls(c);
        this._seedPaperLanguage(c.lang || '');
        this._binderSeededFrom = JSON.stringify(c);
        return c;
    }

    // For a reader of the dialog's controls that may come before the dialog
    // has ever opened on this show (Show Paperwork): the show's choices, where
    // the controls do not hold them yet. What was changed in the dialog since
    // is left as it is.
    seedBinderChoicesIfNew() {
        if (this._binderSeededFrom !== JSON.stringify(this.binderChoices())) this.seedBinderChoicesForScope();
    }

    // The same, then a single screen's show sheets unchecked when that is
    // the scope the dialog holds: the pull sheet editor's Export Binder,
    // which reads the dialog's controls without opening it.
    seedBinderChoicesForScope() {
        const c = this._seedBinderChoices();
        const scope = document.getElementById('export-binder-scope');
        if (scope && scope.value && scope.value !== 'show') {
            for (const k of SHOW_TICKS) {
                const el = document.getElementById(`export-binder-${k}`);
                if (el) el.checked = false;
            }
        }
        return c;
    }

    // The choices the dialog opens on: the show's own (project.binder
    // .sheets, written by its last whole-show export) where it has them,
    // else the Binder preferences. { palette, maps, cover, pull, hardware,
    // simpleMaps, wiring, fiber, rigging, saved }, `saved` true when they
    // are the show's.
    binderChoices() {
        const own = this._binderStoredChoices(this._binderStored().sheets);
        if (own) return { ...own, saved: true };
        const prefs = (typeof this.getPreferences === 'function') ? this.getPreferences() : {};
        const out = {
            palette: prefs.binderPalette === 'printer' ? 'printer' : 'colour',
            maps: prefs.binderMaps === 'power' || prefs.binderMaps === 'data' ? prefs.binderMaps : 'both',
            mode: 'full',
        };
        for (const k of BINDER_TICKS) out[k] = prefs[BINDER_TICK_PREFS[k]] !== false;
        return { ...out, saved: false };
    }

    // The Facts checkbox's Binder preference (binderFacts, on unless set off):
    // where a show with no Facts choice of its own starts.
    _binderFactsPref() {
        const prefs = (typeof this.getPreferences === 'function') ? this.getPreferences() : {};
        return (prefs || {}).binderFacts !== false;
    }

    // project.binder as stored, or {} (never created here).
    _binderStored(project = this.project) {
        const b = project && project.binder;
        return b && typeof b === 'object' && !Array.isArray(b) ? b : {};
    }

    // A stored set as the dialog reads it, or null when there is none to
    // read: an absent or broken entry falls back to the preferences whole.
    _binderStoredChoices(raw) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
        const out = {
            palette: raw.palette === 'printer' ? 'printer' : 'colour',
            maps: BINDER_MAPS.includes(raw.maps) ? raw.maps : 'both',
            mode: BINDER_MODES.includes(raw.mode) ? raw.mode : 'full',
        };
        for (const k of BINDER_TICKS) out[k] = raw[k] !== false;
        // a show stored before the Facts checkbox: the preference
        if (typeof raw.facts !== 'boolean') out.facts = this._binderFactsPref();
        // ...and before the Maps checkbox: what its Simple set printed, the
        // wiring drawings alone or the maps alone
        if (typeof raw.simpleMaps !== 'boolean') out.simpleMaps = !out.wiring;
        return this._binderCodeChoice(out, raw);
    }

    // The choices an export printed, as project.binder.sheets keeps them.
    _binderChoicesOf(opts) {
        const sides = opts.sides || {};
        const out = {
            palette: opts.palette === 'printer' ? 'printer' : 'colour',
            maps: sides.power === false ? 'data' : sides.data === false ? 'power' : 'both',
            mode: opts.mode === 'simple' ? 'simple' : 'full',
        };
        for (const k of BINDER_TICKS) out[k] = opts[k] !== false;
        if (opts.simpleMaps == null) out.simpleMaps = !out.wiring;
        return this._binderCodeChoice(out, opts);
    }

    // The QR code on the Fiber sheets (app-fiber-code.js) is off unless the
    // show has it on, so unlike the checkboxes a set names it only then; its
    // address only where one was typed.
    _binderCodeChoice(out, from) {
        if (from.fiberCode === true) out.fiberCode = true;
        if (typeof from.fiberCodeIp === 'string' && !this.fiberCodeIpProblem(from.fiberCodeIp)) {
            out.fiberCodeIp = from.fiberCodeIp.trim();
        }
        // the paper's language, where it is not the app's own
        if (typeof from.lang === 'string' && /^[A-Za-z][\w-]{1,11}$/.test(from.lang)) out.lang = from.lang;
        return out;
    }

    // The language list of the Export dialog (index.html #export-language):
    // "Same as the app", then every language the app is ready to show.
    _initPaperLanguage() {
        const el = document.getElementById('export-language');
        if (!el) return;
        const offered = lrdI18n.offered();
        const own = offered.find(l => l.code === lrdI18n.page());
        const add = (value, text) => {
            const o = document.createElement('option');
            o.value = value; o.textContent = text;
            el.appendChild(o);
        };
        el.innerHTML = '';
        add('', own ? _t('Same as the app ({language})', { language: own.name }) : _t('Same as the app'));
        for (const l of offered) add(l.code, l.new ? _t('{language} (new)', { language: l.name }) : l.name);
        el.addEventListener('change', () => { lrdI18n.ready(el.value); });
    }

    _seedPaperLanguage(code) {
        const el = document.getElementById('export-language');
        if (!el) return;
        el.value = [...el.options].some(o => o.value === code) ? code : '';
        lrdI18n.ready(el.value);
    }

    // The language picked for the paper, '' for the app's own.
    paperLanguage() {
        const el = document.getElementById('export-language');
        return (el && el.value) || '';
    }

    // What a Simple set prints of each screen's Power and Data sides: {
    // maps, wiring }, the two checkboxes, at least one always on. A caller
    // that names no `simpleMaps` (a set stored before it) gets the one
    // drawing the Wiring checkbox picked.
    _bSimpleDraws(opts) {
        const wiring = (opts || {}).wiring !== false;
        const maps = (opts || {}).simpleMaps == null ? !wiring : opts.simpleMaps !== false;
        return { maps: maps || !wiring, wiring };
    }

    // A whole-show export's choices written onto the show, with no history
    // entry here: exportBinder takes the one entry, with the revision it
    // logs. True when they changed.
    _stageBinderChoices(opts) {
        if (!this.project || !opts || !opts.scope || opts.scope.kind !== 'show') return false;
        const next = this._binderChoicesOf(opts);
        const had = this._binderStoredChoices(this._binderStored().sheets);
        if (had && JSON.stringify(had) === JSON.stringify(next)) return false;
        if (!this.project.binder || typeof this.project.binder !== 'object') this.project.binder = {};
        this.project.binder.sheets = next;
        sendClientLog('binder_choices_remembered', next);
        return true;
    }

    // Simple never prints the FACTS sheet (owner, 2026-11-30), so the Facts
    // checkbox is hidden there; its value stands, shown again in Full. The
    // Maps checkbox is the other way round: Full's maps always print, so it
    // shows in Simple alone, beside Wiring (owner, 2026-12-15: "having it be
    // two options as opposed to just one is better"). In Simple at least one
    // of the two is on, or the set would print no Power and no Data sheet:
    // with both off, `fallback` is checked (the one the user did not just
    // uncheck), Maps where no one did.
    _syncBinderModeControls(fallback = null) {
        const el = (id) => document.getElementById(id);
        const simple = !!(el('export-binder-mode-simple') || {}).checked;
        const facts = el('export-binder-facts-label');
        if (facts) facts.style.display = simple ? 'none' : 'flex';
        const maps = el('export-binder-simpleMaps-label');
        if (maps) maps.style.display = simple ? 'flex' : 'none';
        const boxes = [el('export-binder-simpleMaps'), el('export-binder-wiring')];
        if (simple && boxes[0] && boxes[1] && !boxes[0].checked && !boxes[1].checked) {
            boxes[fallback === 'wiring' ? 1 : 0].checked = true;
        }
    }

    // The logo row: the preview and Remove when one is set, "None" when not.
    _syncBinderLogoControls() {
        const src = this.getBinderLogo();
        const show = (id, v) => { const el = document.getElementById(id); if (el) el.style.display = v ? '' : 'none'; };
        const prev = document.getElementById('export-binder-logo-preview');
        if (prev && prev.getAttribute('src') !== (src || '')) prev.src = src || '';
        show('export-binder-logo-preview', !!src);
        show('export-binder-logo-remove', !!src);
        show('export-binder-logo-none', !src);
    }

    // The revision log as the dialog shows it: one row per stored
    // revision - No. (its position), date, by, description, × - built
    // from the stored values as text, never as markup.
    _renderBinderRevisionRows() {
        const box = document.getElementById('export-binder-revisions');
        if (!box) return;
        const rows = this.getBinderInfo().revisions;
        box.innerHTML = '';
        if (!rows.length) {
            const empty = document.createElement('div');
            empty.className = 'binder-rev-empty';
            empty.textContent = _t('Nothing logged yet. A new Rev adds a row.');
            box.appendChild(empty);
            return;
        }
        rows.forEach((r, i) => {
            const row = document.createElement('div');
            row.className = 'binder-rev-row';
            row.dataset.index = String(i);
            const no = document.createElement('span');
            no.className = 'binder-rev-no';
            no.textContent = String(r.no);
            row.appendChild(no);
            const input = (field, value, placeholder, tip) => {
                const el = document.createElement('input');
                el.type = 'text';
                el.value = value;
                el.placeholder = placeholder;
                el.dataset.field = field;
                el.className = 'binder-rev-' + field;
                el.setAttribute('data-tooltip', tip);
                row.appendChild(el);
            };
            input('date', r.date, _t('M/D/YY'), _t('The date this revision went out.'));
            input('by', r.by, _tc('By', 'who'), _t('Who issued it - initials.'));
            input('description', r.description, _t('Description'),
                  r.rev ? _t('What changed in rev {rev}.', { rev: r.rev }) : _t('What changed.'));
            const x = document.createElement('button');
            x.type = 'button';
            x.className = 'binder-rev-remove';
            x.textContent = '×';
            x.setAttribute('data-tooltip', _t('Remove this revision; the rows after it renumber.'));
            row.appendChild(x);
            box.appendChild(row);
        });
    }

    // What the dialog says, as the set reads it.
    readBinderOptions() {
        const val = (id) => { const el = document.getElementById(id); return el ? el.value : null; };
        const on = (id, dflt) => { const el = document.getElementById(id); return el ? !!el.checked : dflt; };
        const scopeRaw = val('export-binder-scope') || 'show';
        const scope = scopeRaw.startsWith('screen:')
            ? { kind: 'screen', layerId: scopeRaw.slice('screen:'.length) }
            : { kind: 'show' };
        const printer = on('export-binder-printer', false);
        const side = on('export-binder-side-power', false) ? 'power'
            : on('export-binder-side-data', false) ? 'data' : 'both';
        return {
            // the saved size, never the select: the select is filled at
            // start-up on its first option (Letter) and synced only when
            // the Export dialog opens, so the pull sheet editor's Export
            // Binder printed Letter until then (QA 1.6.0); its change
            // saves the choice at once (setBinderSheet)
            sheet: this.getBinderSheet(),
            palette: printer ? 'printer' : 'colour',
            // Full, or Simple: a sheet per job for each screen (_bSimplePrint)
            mode: on('export-binder-mode-simple', false) ? 'simple' : 'full',
            sides: { power: side !== 'data', data: side !== 'power' },
            scope,
            cover: on('export-binder-cover', scope.kind === 'show'),
            // the FACTS sheet (_bFactsPage): on whatever the scope, as it
            // printed before it had a checkbox. The checkbox as it stands, Simple
            // or not: Simple keeps it for Full (the plan prints no FACTS
            // sheet in Simple), and an export saves it so.
            facts: on('export-binder-facts', true),
            pull: on('export-binder-pull', scope.kind === 'show'),
            hardware: on('export-binder-hardware', scope.kind === 'show'),
            // the Fiber pages (app-binder-fiber.js): a show's, printed only
            // where the show uses fiber
            fiber: on('export-binder-fiber', scope.kind === 'show'),
            // ...with the QR code that opens them on a phone, and its address
            ...this.readFiberCodeOptions(),
            // the Network page (app-network.js): a show's, printed only
            // where a processor has an IP
            network: on('export-binder-network', scope.kind === 'show'),
            // the Wiring checkbox - one for both wiring sheets, each following
            // its own map through the Maps choice - is a SCREEN sheet's: on
            // whatever the scope
            wiring: on('export-binder-wiring', true),
            // Simple's plain Power and Data maps (_bSimpleDraws): Full
            // prints its maps whatever this says
            simpleMaps: on('export-binder-simpleMaps', true),
            // the Header/Footer sheets - a screen's header and footer bars, one sheet per
            // screen that has any, or one per group where the Header/Footer
            // tab's Names switch says Group - on whatever the scope
            rigging: on('export-binder-rigging', true),
            // the border, the title block column and the rev line: on
            // unless the box says otherwise (a preference, so the dialog
            // opens the way it was left)
            titleBlock: on('export-binder-title-block', this.getBinderTitleBlock()),
            // a Both group's Group / Screens per side - the dialog's Groups
            // row saves each answer on the project as it is picked
            groupSheets: this.getBinderInfo().groupSheets,
            // the language it prints in, where that is not the app's own
            ...(this.paperLanguage() ? { lang: this.paperLanguage() } : {}),
        };
    }

    // The dialog's Groups row: one line per grouped wall whose Power or Data
    // tab says Both on the Names switch, routed as one on that side - "WALL
    // Data: [Group] [Screens]", both sides on the line where both ask - or
    // whose Header/Footer tab says Both and has bars to print. The buttons
    // show the saved answer, Group where there is none.
    _renderBinderGroupRows() {
        const box = document.getElementById('export-binder-groups');
        const row = document.getElementById('export-binder-groups-row');
        if (!box) return;
        box.innerHTML = '';
        const answers = this.getBinderInfo().groupSheets;
        let n = 0;
        const plans = this._bGroupPlans({ groupSheets: answers });
        const rigPlans = this._bRigGroupPlans({ groupSheets: answers });
        const lines = [];
        for (const gp of plans.values()) {
            lines.push({ id: gp.id, name: gp.name, sides: ['power', 'data'].filter(side => gp.asks[side]),
                         mode: { ...gp.mode } });
        }
        for (const rp of rigPlans.values()) {
            if (!rp.asks) continue;
            let line = lines.find(l => String(l.id) === String(rp.id));
            if (!line) { line = { id: rp.id, name: rp.name, sides: [], mode: {} }; lines.push(line); }
            line.sides.push('rigging');
            line.mode.rigging = rp.mode;
        }
        const WORD = { power: _t('Power:'), data: _t('Data:'), rigging: _t('Header/Footer:') };
        const tip = (side, mode, name) => (mode === 'group'
            ? (side === 'power' ? _t('One Power sheet for {name}, every screen in it on one map.', { name })
                : side === 'data' ? _t('One Data sheet for {name}, every screen in it on one map.', { name })
                    : _t('One Header/Footer sheet for {name}, every screen in it on one map.', { name }))
            : (side === 'power' ? _t('A Power sheet for each screen in {name}.', { name })
                : side === 'data' ? _t('A Data sheet for each screen in {name}.', { name })
                    : _t('A Header/Footer sheet for each screen in {name}.', { name })));
        for (const gp of lines) {
            const sides = gp.sides;
            if (!sides.length) continue;
            n++;
            const line = document.createElement('div');
            line.className = 'binder-group-row';
            line.dataset.group = String(gp.id);
            line.style.cssText = 'display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center;';
            const name = document.createElement('span');
            name.className = 'binder-group-name';
            name.textContent = gp.name;
            name.style.cssText = 'flex: none; min-width: 60px; color: #ddd;';
            line.appendChild(name);
            for (const side of sides) {
                const part = document.createElement('span');
                part.style.cssText = 'display: flex; gap: 4px; align-items: center; flex: none;';
                const word = document.createElement('span');
                word.textContent = WORD[side];
                part.appendChild(word);
                for (const mode of ['group', 'screens']) {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'btn btn-secondary binder-group-btn';
                    btn.dataset.side = side;
                    btn.dataset.mode = mode;
                    btn.textContent = mode === 'group' ? _tc('Group', 'noun') : _t('Screens');
                    btn.style.cssText = 'padding: 3px 8px; font-size: 11px;';
                    btn.classList.toggle('active', gp.mode[side] === mode);
                    btn.setAttribute('data-tooltip', tip(side, mode, gp.name));
                    part.appendChild(btn);
                }
                line.appendChild(part);
            }
            box.appendChild(line);
        }
        if (row) row.style.display = n ? 'flex' : 'none';
    }

    // The canvas's right-click: "Export this screen's binder..." opens the same
    // dialog preset to the binder with only that screen's sheets checked.
    openScreenBinderExport(layer) {
        if (typeof this._standInHoldsFiles === 'function' && this._standInHoldsFiles('export-screen-binder')) return;
        if (!layer || (layer.type || 'screen') !== 'screen') return;
        this._binderPresetScope = layer.id;
        this.openExportModal('binder');
        if (typeof this.updateExportPreview === 'function') this.updateExportPreview();
        sendClientLog('binder_screen_export_opened', { layerId: layer.id });
    }

    // The screen the right-click landed on, for the menu item above:
    // found where the cursor is (app-screen-png.js; the wiring views do not
    // select on right-click), else the selected screen.
    _prepareBinderMenu(x, y) {
        let layer = this.screenUnderPointer(x, y);
        if (!layer && this.currentLayer && (this.currentLayer.type || 'screen') === 'screen') {
            layer = this.currentLayer;
        }
        return layer;
    }

    // The file the dialog's preview names: the show, the scope, the rev.
    binderFileName(projectName) {
        const opts = this.readBinderOptions();
        const name = projectName || (this.project && this.project.name) || 'Project';
        const rev = this.getPullSheetSettings().rev;
        if (opts.scope.kind === 'screen') {
            const layer = (this.project.layers || []).find(l => String(l.id) === String(opts.scope.layerId));
            if (layer) return `${name} - ${layer.name || layer.id} - binder rev ${rev}.pdf`;
        }
        return `${name} - binder rev ${rev}.pdf`;
    }

    // ---- the title block's fields: project.binder, two preferences ----------

    // The stored fields, defaults filled. Never the stored object itself:
    // readers must not mutate the project.
    // The project's value wins where it has one; where it is blank the
    // PREFERENCE fills it (the Binder tab's designer, project manager,
    // drafter and screen order - the same shop show after show). The
    // venue and the dates are per show and have no preference.
    getBinderInfo() {
        const s = (v) => String(v == null ? '' : v);
        const stored = (this.project && this.project.binder && typeof this.project.binder === 'object')
            ? this.project.binder : {};
        const pm = (stored.projectManager && typeof stored.projectManager === 'object') ? stored.projectManager : {};
        const prefs = (typeof this.getPreferences === 'function') ? this.getPreferences() : {};
        const fill = (v, pref) => s(v).trim() ? s(v) : s(pref);
        return {
            venue: s(stored.venue), dates: s(stored.dates),
            designer: fill(stored.designer, prefs.binderDesigner),
            projectManager: { name: fill(pm.name, prefs.binderPmName),
                              phone: fill(pm.phone, prefs.binderPmPhone),
                              email: fill(pm.email, prefs.binderPmEmail) },
            drafter: fill(stored.drafter, prefs.binderDrafter),
            screenOrder: SCREEN_ORDERS.includes(stored.screenOrder) ? stored.screenOrder
                : (SCREEN_ORDERS.includes(prefs.binderScreenOrder) ? prefs.binderScreenOrder : 'alpha'),
            // the set's one Front / Rear choice; absent (every project
            // before it, a new one) is front
            view: BINDER_VIEWS.includes(stored.view) ? stored.view : 'front',
            // the log: No. is the row's position; `rev` the number the
            // export wore, so the same rev exported again logs nothing
            revisions: Array.isArray(stored.revisions)
                ? stored.revisions.filter(r => r && typeof r === 'object')
                    .map((r, i) => ({ no: i + 1, rev: s(r.rev), date: s(r.date), by: s(r.by), description: s(r.description) }))
                : [],
            groupSheets: this._binderGroupSheets(stored.groupSheets),
        };
    }

    // The stored answers as the set reads them: only 'group' / 'screens'
    // per side survive, anything else is no answer.
    _binderGroupSheets(raw) {
        const out = {};
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
        for (const [gid, v] of Object.entries(raw)) {
            if (!v || typeof v !== 'object') continue;
            const one = {};
            for (const side of ['power', 'data', 'rigging']) {
                if (v[side] === 'group' || v[side] === 'screens') one[side] = v[side];
            }
            if (Object.keys(one).length) out[gid] = one;
        }
        return out;
    }

    // The export dialog's answer for one group's side (2026-10-01: "if set
    // to both then ask per group"), saved with the project's binder
    // settings so the next export remembers it: one undo entry, the same
    // POST as the title block's fields. Returns true when it changed.
    setBinderGroupSheet(groupId, side, mode) {
        if (!this.project || !['power', 'data', 'rigging'].includes(side) || !['group', 'screens'].includes(mode)) return false;
        const all = this.getBinderInfo().groupSheets;
        if ((all[groupId] || {})[side] === mode) return false;
        all[groupId] = { ...(all[groupId] || {}), [side]: mode };
        if (!this.project.binder || typeof this.project.binder !== 'object') this.project.binder = {};
        this.project.binder.groupSheets = all;
        this.saveState('Set Group Sheets');
        this._persistBinderInfo();
        sendClientLog('binder_group_sheets_set', { groupId, side, mode });
        return true;
    }

    // One field ('venue', 'projectManager.phone', 'revisions'), one history
    // entry, one project POST. Returns true when something changed.
    setBinderField(path, value, action = 'Edit Binder Title Block') {
        if (!this.project) return false;
        const [a, b] = String(path).split('.');
        if (!(a in BINDER_DEFAULTS)) return false;
        const info = this.getBinderInfo();
        const current = b ? info[a][b] : info[a];
        const v = Array.isArray(value) ? value : String(value == null ? '' : value).trim();
        if (JSON.stringify(current) === JSON.stringify(v)) return false;
        if (!this.project.binder || typeof this.project.binder !== 'object') this.project.binder = {};
        if (b) {
            if (!this.project.binder[a] || typeof this.project.binder[a] !== 'object') this.project.binder[a] = {};
            this.project.binder[a][b] = v;
        } else {
            this.project.binder[a] = v;
        }
        // Project-level state, same doctrine as the pull-sheet settings:
        // snapshot after the mutation, then persist. save_project merges
        // top-level keys and restore_project keeps whatever the file
        // carries, so the block rides the project through undo, save and
        // reload.
        this.saveState(action);
        this._persistBinderInfo();
        return true;
    }

    _persistBinderInfo() {
        const send = () => fetch('/api/project', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ binder: this.project.binder || {} }),
        }).catch(() => {});
        this._binderPushQueue = (this._binderPushQueue || Promise.resolve()).then(send);
        return this._binderPushQueue;
    }

    // ---- the revision log ---------------------------------------------------

    // A row of the log: No., the rev it is for, today's date as M/D/YY,
    // the engineer's initials, the note.
    _binderRevisionRow(rev, note, no) {
        return { no, rev, date: this._binderToday(), by: this.binderInitials(this.getEngineerName()),
                 description: String(note == null ? '' : note).trim() };
    }

    // A NEW REV LOGS ITS ROW AS IT IS COMMITTED (2026-10-17: "when i
    // change the revision then in the revisions section a new part needs
    // to show in revisions"): the Rev field's change - blur or Enter, never
    // a keystroke - sets the rev and, where no row carries it yet, adds its
    // row (_binderRevisionRow, the Revision note as its description) in the
    // SAME undo entry, so one undo takes back the rev and its row together.
    // A rev that already has a row adds nothing; each rev is logged once.
    //
    // The note box then belongs to that row: committing the note writes it
    // into the row's description while the row is the newest and its rev
    // is still the Rev (noteBinderRevision). A note typed BEFORE the Rev is
    // committed is the new row's description; a note still mirroring the
    // previous rev's row is not carried onto the next one - the box clears
    // and the new row starts blank. Returns true when the rev changed.
    commitBinderRev(value) {
        if (!this.project) return false;
        const v = String(value == null ? '' : value).trim() || this.getPullSheetDefaults().rev;
        if (this.getPullSheetSettings().rev === v) return false;
        const list = this.getBinderInfo().revisions;
        const noteEl = document.getElementById('export-binder-revision-note');
        let note = noteEl ? String(noteEl.value || '').trim() : '';
        const open = this._binderOpenRevision();
        if (open && note && note === open.row.description) {
            note = '';
            if (noteEl) noteEl.value = '';
        }
        if (!this.project.pullSheet) this.project.pullSheet = {};
        this.project.pullSheet.rev = v;
        let row = null;
        if (!list.some(x => x.rev === v)) {
            row = this._binderRevisionRow(v, note, list.length + 1);
            if (!this.project.binder || typeof this.project.binder !== 'object') this.project.binder = {};
            this.project.binder.revisions = [...list, row];
        }
        this.saveState(row ? 'Log Revision' : 'Set Pull Sheet Revision');
        this._persistPullSheetSettings();
        if (row) {
            this._persistBinderInfo();
            this._binderRevOpen = { rev: v, project: this.project };
            this._renderBinderRevisionRows();
            sendClientLog('binder_revision_logged', { rev: v, no: row.no, by: row.by, on: 'rev' });
        }
        return true;
    }

    // The row the note box writes into: the one a Rev commit logged, while
    // it is the log's newest row, its rev is still the Rev, and the project
    // is the one it was logged in. Null otherwise.
    _binderOpenRevision() {
        const open = this._binderRevOpen;
        if (!open || open.project !== this.project) return null;
        const list = this.getBinderInfo().revisions;
        const index = list.length - 1;
        const row = list[index];
        if (!row || row.rev !== open.rev || this.getPullSheetSettings().rev !== open.rev) return null;
        return { row, index };
    }

    // The Revision note committed: into the open row's description (one
    // undo entry, as an edit in the list is). Otherwise it waits in the
    // box for the next new rev, or the export. Returns true when a row
    // changed.
    noteBinderRevision(note) {
        const open = this._binderOpenRevision();
        return open ? this.editBinderRevision(open.index, 'description', note) : false;
    }

    // Logged on export ("Logged on export", 2026-09-08): the rev the
    // dialog names, when no row carries it yet, becomes a row - today's
    // date as M/D/YY, the engineer's initials, the Revision note - with
    // one undo entry, persisted like every other field. The same rev
    // exported again logs nothing (a rev committed in the dialog already
    // has its row, commitBinderRev). Returns the row it added, or null.
    logBinderRevision(rev, note) {
        if (!this.project) return null;
        const r = String(rev == null ? '' : rev).trim();
        const list = this.getBinderInfo().revisions;
        if (list.some(x => x.rev === r)) return null;
        const row = this._binderRevisionRow(r, note, list.length + 1);
        this.setBinderField('revisions', [...list, row], 'Log Revision');
        this._renderBinderRevisionRows();
        sendClientLog('binder_revision_logged', { rev: r, no: row.no, by: row.by });
        return row;
    }

    // One row's field edited in the dialog.
    editBinderRevision(index, field, value) {
        const list = this.getBinderInfo().revisions;
        if (!list[index] || !['date', 'by', 'description'].includes(field)) return false;
        list[index][field] = String(value == null ? '' : value).trim();
        const changed = this.setBinderField('revisions', list, 'Edit Revision');
        this._renderBinderRevisionRows();
        return changed;
    }

    // A row removed; the rows after it renumber.
    removeBinderRevision(index) {
        const list = this.getBinderInfo().revisions;
        if (!(index >= 0 && index < list.length)) return false;
        list.splice(index, 1);
        const changed = this.setBinderField('revisions', list.map((r, i) => ({ ...r, no: i + 1 })), 'Remove Revision');
        this._renderBinderRevisionRows();
        return changed;
    }

    // Today as M/D/YY, the way the log's dates read.
    _binderToday() {
        const d = new Date();
        return `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(-2)}`;
    }

    // The first letter of each word of a name, upper-case: "Morgan Keller"
    // is MK; a blank name is ''.
    binderInitials(name) {
        return String(name == null ? '' : name).trim().split(/\s+/)
            .filter(Boolean).map(w => w[0].toUpperCase()).join('');
    }

    // ---- the preferences: the sheet size, the frame -------------------------

    // The sheet size is a preference (the same shop show after show), like
    // the engineer's name.
    getBinderSheet() {
        const prefs = (typeof this.getPreferences === 'function') ? this.getPreferences() : {};
        return SHEETS[prefs.binderSheet] ? prefs.binderSheet : DEFAULT_SHEET;
    }

    setBinderSheet(key) {
        return this._setBinderPreference('binderSheet', SHEETS[key] ? key : DEFAULT_SHEET);
    }

    // The border, the title block column and the rev line: a preference
    // too - a shop that prints plain sheets prints them every show. ON
    // unless it was stored off, so an app that has never seen the switch
    // keeps the sheet it has always had.
    getBinderTitleBlock() {
        const prefs = (typeof this.getPreferences === 'function') ? this.getPreferences() : {};
        return prefs.binderTitleBlock !== false;
    }

    setBinderTitleBlock(on) {
        return this._setBinderPreference('binderTitleBlock', on !== false);
    }

    // ---- the logo: the show's -----------------------------------------------

    // The show's logo as stored: a PNG / JPEG data URL, or ''.
    getBinderLogo() {
        const v = this._binderStored().logo;
        return typeof v === 'string' && LOGO_DATA_URL.test(v) ? v : '';
    }

    // Stores the show's logo ('' removes it): one undo entry, the same
    // project POST as the title block's fields. Resolves once it is
    // decoded, so the next sheet drawn carries it. A removal keeps the key
    // ('' is "none", chosen), so an older show that drops its logo never
    // takes the old preference's back on its next open.
    setBinderLogo(dataUrl) {
        const raw = String(dataUrl == null ? '' : dataUrl);
        const v = LOGO_DATA_URL.test(raw) ? raw : '';
        const had = this.getBinderLogo();
        if (this.project && had !== v) {
            if (!this.project.binder || typeof this.project.binder !== 'object') this.project.binder = {};
            this.project.binder.logo = v;
            this._binderLogoImage = null;
            this.saveState(v ? 'Set Binder Logo' : 'Remove Binder Logo');
            this._persistBinderInfo();
            sendClientLog(v ? 'binder_logo_set_on_show' : 'binder_logo_removed', { bytes: v.length });
        }
        return this._ensureBinderLogo().then(() => true);
    }

    // A show written before the logo was the show's (below 1.7.0, or
    // unstamped) with no logo of its own takes the one the old preference
    // holds, as it opens: before the open's PUT and its first undo
    // snapshot, so the server, the history and the next save all carry
    // it. Runs once: the show then has the key, and its next save stamps
    // it this build's. Returns true when it took one.
    adoptPreferenceBinderLogo(project = this.project) {
        if (!project || typeof project !== 'object') return false;
        if (typeof this.projectPredatesVersion !== 'function'
                || !this.projectPredatesVersion(LOGO_PER_SHOW_SINCE, project)) return false;
        const binder = this._binderStored(project);
        if ('logo' in binder) return false;
        const prefs = (typeof this.getPreferences === 'function') ? this.getPreferences() : {};
        const logo = typeof prefs.binderLogo === 'string' && LOGO_DATA_URL.test(prefs.binderLogo)
            ? prefs.binderLogo : '';
        if (!logo) return false;
        project.binder = { ...binder, logo };
        this._binderLogoImage = null;
        sendClientLog('binder_logo_adopted_from_preference', {
            name: project.name || null, appVersion: project.app_version || null, bytes: logo.length });
        return true;
    }

    // A file from the dialog: PNG or JPEG only - an SVG is refused with a
    // message, since the PDF route draws bitmaps - downscaled to
    // LOGO_MAX_PX on its long side before it is stored.
    async readBinderLogoFile(file) {
        const status = (msg) => {
            const el = document.getElementById('export-binder-logo-status');
            if (el) { el.textContent = msg; el.style.display = msg ? '' : 'none'; }
        };
        const r = await this.readBinderLogoDataUrl(file);
        if (r.error) {
            status(r.error);
            return false;
        }
        await this.setBinderLogo(r.dataUrl);
        status('');
        this.syncBinderControls();
        sendClientLog('binder_logo_set', { type: r.type, w: r.width, h: r.height, bytes: r.dataUrl.length });
        return true;
    }

    // The file read, checked and downscaled: what the export dialog stores
    // on the show at once. Resolves to { dataUrl, type, width, height } or
    // { error }.
    async readBinderLogoDataUrl(file) {
        const type = String(file && file.type || '').toLowerCase();
        const name = String(file && file.name || '');
        if (type === 'image/svg+xml' || /\.svg$/i.test(name)) {
            return { error: _t('SVG is not accepted: the PDF draws bitmaps. Save the logo as a PNG or JPEG.') };
        }
        if (type !== 'image/png' && type !== 'image/jpeg') {
            return { error: _t('Pick a PNG or JPEG.') };
        }
        let img;
        try {
            const dataUrl = await new Promise((resolve, reject) => {
                const fr = new FileReader();
                fr.onload = () => resolve(String(fr.result));
                fr.onerror = () => reject(new Error('unreadable'));
                fr.readAsDataURL(file);
            });
            img = await this._binderLoadImage(dataUrl);
        } catch (_) {
            return { error: _t('That file could not be read as an image.') };
        }
        return { dataUrl: this._binderScaleLogo(img, type), type,
                 width: img.naturalWidth, height: img.naturalHeight };
    }

    _binderScaleLogo(img, type) {
        const w0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
        const k = Math.min(1, LOGO_MAX_PX / Math.max(w0, h0, 1));
        const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        return type === 'image/jpeg' ? c.toDataURL('image/jpeg', 0.9) : c.toDataURL('image/png');
    }

    _binderLoadImage(src) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('not an image'));
            img.src = src;
        });
    }

    // The logo decoded onto its own canvas, ready for the recorder (which
    // takes a bitmap by toDataURL - an HTMLImageElement has none; the
    // canvas carries its PNG once so seventeen sheets do not encode it
    // seventeen times). null when none is set or it will not decode.
    async _ensureBinderLogo() {
        const src = this.getBinderLogo();
        if (!src) { this._binderLogoImage = null; return null; }
        const have = this._binderLogoImage;
        if (have && have.src === src) return have.canvas;
        const pending = this._binderLogoImage = { src, canvas: null, loading: true };
        try {
            const img = await this._binderLoadImage(src);
            const c = document.createElement('canvas');
            c.width = img.naturalWidth; c.height = img.naturalHeight;
            c.getContext('2d').drawImage(img, 0, 0);
            c._binderDataUrl = c.toDataURL('image/png');
            pending.canvas = c;
        } catch (_) {
            pending.canvas = null;
        }
        pending.loading = false;
        return pending.canvas;
    }

    // The logo as a sheet drawn NOW can carry it: the decoded bitmap, or
    // null - with the decode started for the next look. exportBinder
    // awaits _ensureBinderLogo first, so the PDF never misses it.
    _binderLogoNow() {
        const src = this.getBinderLogo();
        if (!src) return null;
        const have = this._binderLogoImage;
        if (have && have.src === src) return have.canvas;
        this._ensureBinderLogo();
        return null;
    }

    _setBinderPreference(key, value) {
        return this._setBinderPreferences({ [key]: value });
    }

    _setBinderPreferences(set) {
        const was = (typeof this.getPreferences === 'function' ? this.getPreferences() : null) || {};
        if (Object.keys(set).every(k => was[k] === set[k])) return false;
        const prefs = { ...was, ...set };
        this._serverPreferences = prefs;
        try { localStorage.setItem('appPreferences', JSON.stringify(prefs)); } catch (_) {}
        return fetch('/api/preferences', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(prefs),
        }).then(() => true).catch(() => false);
    }

    // ---- the export ---------------------------------------------------------

    // Sheets rendered, one PDF back, saved straight to disk through the
    // same picker path every export takes - no window, no print dialog.
    // `run.remember` (the Export dialog's own export): a whole-show export
    // keeps its palette, maps and sheet checkboxes on the show (BINDER
    // CHOICES); any other caller prints and writes nothing. `run.opts` (Show
    // Paperwork's Export Binder): these options, not the dialog's.
    async exportBinder(projectName, run = {}) {
        // (Help > Language waits for it: app-language.js)
        this._binderExporting = true;
        try {
            return await this._exportBinderNow(projectName, run);
        } finally {
            this._binderExporting = false;
        }
    }

    async _exportBinderNow(projectName, run) {
        const binderT0 = performance.now();
        const name = projectName || (this.project && this.project.name) || 'Project';
        const opts = (run && run.opts) || this.readBinderOptions();
        await this._hardwareReady();
        await this._ensureBinderLogo();
        await this._paperLanguageReady(opts);
        await this._paperFontsReady(opts);
        // the Fiber Plan's gear drawings, for its run sheets (a bitmap each)
        if (opts.fiber === true && typeof this._fpPreloadSprites === 'function') {
            try { await this._fpPreloadSprites(); } catch (_) { /* drawn as boxes then */ }
        }
        // The address and the show's code its QR code carries
        // (app-fiber-code.js); without a good address, no export.
        const coded = this.fiberCodePrints(opts) && await this.prepareFiberCode(opts);
        // The choices are staged on the show first, so the revision logged
        // below takes them into its one undo entry and its one POST; with
        // no revision to log they take an entry of their own.
        const remembered = !!(run && run.remember) && this._stageBinderChoices(opts);
        // The revision this export wears is logged before the sheets
        // render, so the REVISIONS table on every sheet carries it.
        const noteEl = document.getElementById('export-binder-revision-note');
        const logged = this.logBinderRevision(this.getPullSheetSettings().rev, noteEl ? noteEl.value : '');
        if (logged && noteEl) noteEl.value = '';
        // (a code the show just took is on the paper now, so the show has
        // a change to save)
        if ((remembered || coded) && !logged) {
            this.saveState('Remember Binder Sheets');
            if (remembered) this._persistBinderInfo();
        }
        // The sheets as display lists - no bitmaps of the sheets themselves
        // (encoding seventeen 6800-px PNGs nobody reads is seconds of
        // work); the maps ride along as images inside each record.
        // In the show's page order (Show Paperwork): the pages it leaves
        // out are not in the file, the rest in their places, numbered so.
        const pages = this.renderBinderPages(opts, { bitmaps: false });
        const pageEdits = this.getBinderPageEdits();
        const combined = (pageEdits.combined || []).length;
        if (!pages.length) {
            throw new Error(pageEdits.removed.length
                ? _t('Nothing to bind: every page is removed. Put pages back in View > Show Paperwork.')
                : _t('Nothing to bind: no screen has circuits or ports'));
        }
        // a screen that cannot fit a circuit prints its power sheet with a
        // note; the export says which and why (owner, 2026-10-22)
        const cannotFit = this.binderCannotFitWarning(opts);
        if (cannotFit && typeof this._toast === 'function') this._toast(cannotFit, true, 12000);
        // circuits over their limit print marked OVER; the export goes
        // ahead and says which
        const over = this.binderOverWarning(opts);
        if (over && typeof this._toast === 'function') this._toast(over, true, 12000);
        // bars that no longer fit their wall print as they stand, marked;
        // the export goes ahead and says which
        const misfit = (opts.rigging !== false || opts.pull !== false) ? this.riggingFitWarning() : '';
        if (misfit && typeof this._toast === 'function') this._toast(misfit, true, 12000);
        // the bitmaps the request carries, by kind, and their size: a map
        // is one PNG or a JPEG under a PNG (_bLayMapBitmap)
        const bitmaps = { png: 0, jpeg: 0, mb: 0 };
        for (const p of pages) {
            for (const d of Object.values(p.images || {})) {
                if (d.startsWith('data:image/jpeg')) bitmaps.jpeg++; else bitmaps.png++;
                bitmaps.mb += d.length / 1e6;
            }
        }
        bitmaps.mb = Math.round(bitmaps.mb * 10) / 10;
        // the sheets by kind (renderBinderPages' plan), Simple or Full
        const kinds = {};
        for (const k of pages.kinds || []) kinds[k] = (kinds[k] || 0) + 1;
        sendClientLog('export_binder_start', {
            pages: pages.length, palette: opts.palette, scope: opts.scope.kind, sheet: opts.sheet,
            view: this.getBinderInfo().view, mode: opts.mode === 'simple' ? 'simple' : 'full',
            ...(opts.lang ? { lang: opts.lang } : {}),
            ...(this.fiberCodePrints(opts) ? { fiberCode: (this._bfCodeLines(opts) || []).join('') } : {}),
            ...(opts.mode === 'simple' ? { draws: this._bSimpleDraws(opts) } : {}), kinds, bitmaps,
            // the show's own page order, where it has one
            ...(this._binderHasPageEdits(pageEdits)
                ? { pageOrder: { moves: pageEdits.moves.length, removed: pageEdits.removed.length,
                                 ...(combined ? { combined } : {}) } } : {}),
        });
        const response = await fetch('/api/export/pdf-from-pages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                project_name: name,
                // (whose characters a Japanese or Chinese text is set in)
                ...((opts.lang || lrdI18n.page()) !== 'en' ? { lang: opts.lang || lrdI18n.page() } : {}),
                // Each sheet: its size in page units and in points, its
                // ops in page units, its bitmaps by id.
                pages: pages.map(p => ({
                    name: p.name, width: p.width, height: p.height, page_size: p.page_size,
                    ops: p.ops, images: p.images,
                })),
            }),
        });
        if (!response.ok) {
            let msg = _t('Failed to build the binder');
            try { msg = _tError(await response.json(), msg); } catch (_) {}
            sendClientLog('export_binder_failed', { pages: pages.length, status: response.status, error: msg },
                { area: 'binder', msg: `Binder export failed: ${msg}` });
            throw new Error(msg);
        }
        const blob = await response.blob();
        const saved = await this.saveBlobWithPicker(blob, this.binderFileName(name), 'application/pdf');
        this._binderLogDone(pages, blob, saved, { t0: binderT0, cannotFit, over, misfit, bitmaps, lang: opts.lang || lrdI18n.page() });
        return { pages: pages.length, cannotFit, over, saved: saved || null };
    }

    // What the binder printed, in the log (export_binder_done): its pages,
    // the PDF's size, how long it took and where it went, the warnings it
    // printed with, and one short row per sheet - its number, kind, title,
    // layout and scale, and its map's bitmap (size, PNG or JPEG under PNG,
    // KB). Never a bitmap itself (2026-11-19 logging audit, phase 2).
    _binderLogDone(pages, blob, saved, info) {
        try {
            const plan = pages.plan || [];
            const maps = new Map();
            (pages.maps || []).forEach(m => {
                const had = maps.get(m.page);
                if (!had) maps.set(m.page, { w: m.w, h: m.h, enc: m.enc, kb: m.kb, n: 1 });
                else { had.kb += m.kb; had.n += 1; }
            });
            const cut = (t) => { const s = String(t || ''); return s.length > 40 ? s.slice(0, 37) + '...' : s; };
            // (the log is in English: another language's sheet goes by its unit)
            const titleOf = (p) => (info.lang === 'en' ? p.sheetTitle || p.title : p.unit || p.kind);
            const plain = (t) => (t ? lrdI18n.toEnglish(t) : null);
            const sheets = plan.slice(0, 40).map((p, i) => {
                const m = maps.get(i + 1);
                return {
                    n: p.number != null ? p.number : i + 1, kind: p.kind, title: cut(titleOf(p)),
                    layout: p.layout || undefined, scale: p.scale !== 1 ? p.scale : undefined,
                    ...(m ? { map: m.n > 1 ? m : { w: m.w, h: m.h, enc: m.enc, kb: m.kb } } : {}),
                };
            });
            const ms = Math.round(performance.now() - info.t0);
            const where = saved && saved.path ? saved.path : (saved && saved.how) || null;
            const warn = [info.cannotFit, info.over, info.misfit].filter(Boolean);
            sendClientLog('export_binder_done', {
                pages: pages.length, bytes: blob ? blob.size : null, ms, path: where,
                saved: !!(saved && saved.saved), cancelled: !!(saved && saved.cancelled),
                cannotFit: plain(info.cannotFit), over: plain(info.over), fitWarning: plain(info.misfit),
                bitmaps: info.bitmaps, sheets, moreSheets: Math.max(0, plan.length - sheets.length),
            }, { area: 'binder', level: warn.length ? 'warn' : 'info',
                msg: `Binder ${saved && saved.cancelled ? 'built, not saved' : 'saved'}: ${pages.length} page${pages.length === 1 ? '' : 's'},`
                    + ` ${Math.round((blob ? blob.size : 0) / 1024).toLocaleString('en-US')} KB in ${(ms / 1000).toFixed(1)} s`
                    + (saved && saved.path ? ` to ${saved.path}` : '')
                    + (warn.length ? `; printed with ${warn.length} warning${warn.length === 1 ? '' : 's'}` : '') });
        } catch (_) { /* the log never stops an export */ }
    }

    // The sheet list, without drawing anything: [{ kind, number, title,
    // sheetTitle, layerId, subject, layout, cols, scale, extent, names,
    // w, h }] - w, h the sheet in page pixels, `scale` the fill scale the
    // drawing area is painted at, `extent` the content's base extent
    // (page units before the scale), `names` the subjects a column sheet
    // carries. In the show's page order (Show Paperwork, _bPageEdit): the
    // pages it leaves out are not in it, and the numbers are the ones the
    // sheets print.
    planBinder(opts) {
        const book = this._binderDryBook(opts || this.readBinderOptions());
        return this._bPlanOf(book);
    }

    // Every page the set has, left out or not (Show Paperwork):
    // { plan, all, dry } - `plan` as planBinder gives it, `all` every page
    // in the set's own order with `removed` on the ones left out, `dry`
    // the settled plan for paintBinderThumbs.
    planBinderPages(opts) {
        const book = this._binderDryBook(opts || this.readBinderOptions());
        return { plan: this._bPlanOf(book), all: book.pages.map(p => this._bPlanEntry(book, p)), dry: book };
    }

    // ---- the page order (Show Paperwork) ------------------------------------

    // THE SHOW'S PAGE ORDER (owner, 2026-12-24: "a way to edit the binder
    // before it is exported ... rearrange pages ... or remove pages that I
    // think are not needed"). Show Paperwork drags a page to another place
    // and takes pages out; the show keeps it, project.binder.pages:
    //   { moves: [{ key, after } | { key, before }], removed: [key, ...] }
    // `key` a UNIT's: a page, or the pages that run on from it and move as
    // one (_bKeyPage). Each move is the drop as it was made, played in turn
    // over the set's own order (_bApplyMoves), so a page the show gains
    // later stands where it would among its neighbors, a page the show
    // loses takes its moves with it, and the pages nobody moved keep
    // following the Screen order. A page taken out stays out while it
    // exists. Absent (every show before it) is every page in, as it was.
    getBinderPageEdits(project = this.project) {
        const raw = this._binderStored(project).pages;
        const ok = (k) => typeof k === 'string' && k.length > 0 && k.length <= 400;
        const moves = raw && Array.isArray(raw.moves)
            ? raw.moves.filter(m => m && ok(m.key) && (ok(m.after) || ok(m.before)))
                .map(m => (ok(m.after) ? { key: m.key, after: m.after } : { key: m.key, before: m.before }))
            : [];
        const removed = raw && Array.isArray(raw.removed) ? raw.removed.filter(ok) : [];
        // the pages put on one page (app-binder-combine.js): each sheet in
        // one combined page at most, two or more to a page
        const combined = [];
        const taken = new Set();
        for (const c of (raw && Array.isArray(raw.combined) ? raw.combined : [])) {
            if (!c || !ok(c.id) || !Array.isArray(c.units) || combined.some(x => x.id === c.id)) continue;
            const units = c.units.filter(k => ok(k) && !k.startsWith('combined:'))
                .filter((k, i, a) => a.indexOf(k) === i && !taken.has(k));
            if (units.length < 2) continue;
            units.forEach(k => taken.add(k));
            combined.push({ id: c.id, units, shrink: c.shrink === true });
        }
        return { moves, removed: removed.filter((k, i) => removed.indexOf(k) === i),
                 ...(combined.length ? { combined } : {}) };
    }

    // Whether the show has a page order of its own: a move, a page taken
    // out or pages combined.
    _binderHasPageEdits(saved) {
        return !!saved && (saved.moves.length > 0 || saved.removed.length > 0
            || (Array.isArray(saved.combined) && saved.combined.length > 0));
    }

    // A PAGE'S UNIT: what it is a page OF, the same from one export to the
    // next, whatever its number or its place. A screen's sheet is its kind
    // and its screen (or its group where the group prints as one): its
    // map, its wiring, its Header/Footer, the same in Full and in Simple.
    // A sheet of tables laid side by side (the pull sheets, the hardware)
    // is the first subject on it; a Fiber page its first cable, or the
    // pull list or run sheet it is. The overview, the CONTENTS, the FACTS,
    // the Cat snake page and the Network page are one each. The "(cont.)"
    // pages that run on from a sheet are of its unit (_bKeyPage), so they
    // move and come out with it.
    // The key is stored on the show, so it never follows the binder's
    // language: a sheet known here by its title alone gives that title in
    // English beside the one it prints, `unitTitle`.
    _bUnitOf(spec) {
        if (spec.unit != null) return String(spec.unit);
        const titled = () => plain(spec.unitTitle || spec.sheetTitle || spec.title);
        const plain = (t) => String(t || '').replace(/\s*\(cont\.\)/gi, '').trim();
        const who = () => (spec.groupId != null && Array.isArray(spec.layerIds) && spec.layerIds.length > 1
            ? `g${spec.groupId}` : `s${spec.layerId}`);
        switch (spec.kind) {
            case 'overview': case 'contents': case 'facts': case 'catsnake': case 'network': case 'totals':
                return spec.kind;
            case 'power': case 'data': case 'rigging':
                return `${spec.kind}:${who()}`;
            case 'wiring':
                return `${spec.sides && spec.sides.data && !spec.sides.power ? 'data' : 'power'}-wiring:${who()}`;
            case 'fiber': {
                const f = spec.fiber || {};
                const c = Array.isArray(f.cables) ? f.cables[0] : null;
                if (f.page === 'pull') return 'fiber-pull';
                if (f.page === 'run-sheet') return 'fiber-run-sheet';
                if ((f.page === 'drawing' || f.page === 'strands') && c) return `fiber-${f.page}:${c.id != null ? c.id : c.name}`;
                return `fiber:${titled()}`;
            }
            default:
                return `${spec.kind}:${titled()}`;
        }
    }

    // The page's unit, its part of it and its key (`unit#part`): a page of
    // the same unit as the page before it runs on from it; the same unit
    // again further on (two subjects of one name) is told apart, "~2".
    // Then what the show's page order says of it (book.edit): its number,
    // its place, or that it is left out.
    _bKeyPage(book, page, spec) {
        const base = this._bUnitOf(spec);
        const prev = book.pages[book.pages.length - 1];
        const seen = book.unitSeen || (book.unitSeen = {});
        if (prev && prev.unitBase === base) {
            page.unitKey = prev.unitKey;
            page.unitPart = prev.unitPart + 1;
        } else {
            const n = seen[base] = (seen[base] || 0) + 1;
            page.unitKey = n > 1 ? `${base}~${n}` : base;
            page.unitPart = 1;
        }
        page.unitBase = base;
        page.pageKey = `${page.unitKey}#${page.unitPart}`;
        const e = book.edit ? book.edit.pages.get(page.pageKey) : null;
        page.removed = !!(e && e.removed);
        page.at = e && !e.removed ? e.at : page.index;
        if (e) page.number = e.removed ? '' : e.number;
        page.viewNumber = e && e.view != null ? e.view : null;
    }

    // Whether a book painting some of its sheets (run.only: an index or a
    // Set of them) paints sheet `index`.
    _bOnly(book, index) {
        const only = book.only;
        return only == null || (only instanceof Set ? only.has(index) : only === index);
    }

    // The units in the order the moves leave them: each move takes its unit
    // out and puts it right after (or before) its neighbor, in turn, where
    // both are in the set; a move whose unit or neighbor is not is passed.
    _bApplyMoves(keys, moves) {
        const list = keys.slice();
        const has = new Set(list);
        for (const m of moves || []) {
            const anchor = m.after != null ? m.after : m.before;
            if (!has.has(m.key) || !has.has(anchor) || anchor === m.key) continue;
            list.splice(list.indexOf(m.key), 1);
            const at = list.indexOf(anchor);
            list.splice(m.after != null ? at + 1 : at, 0, m.key);
        }
        return list;
    }

    // What the show's page order (`saved`, getBinderPageEdits) makes of a
    // set's pages in their own order (`pages`: unitKey, pageKey, kind,
    // view): { order: every unit in its place, removed: the units left
    // out, pages: pageKey -> { number, at, removed, view: the number its
    // view bubble prints }, sections: true where a
    //   series stands ahead of one it normally follows }. Null where the
    // show has none: the set prints as it always did.
    // THE NUMBERS FOLLOW THE ORDER: each series numbers its pages as they
    // stand, the pages left out taking none. Where every series still
    // starts in its own turn, the series keep their numbers as always (the
    // overview 1, the screens 2, the rest the next one on as they start:
    // _bPage, SUBJECT); where a page is moved ahead of a series it
    // normally follows, the series number 1, 2, 3 as they start.
    // `force`: worked out even where the show has none (Show Paperwork).
    _bPageEdit(pages, saved, force = false) {
        if (!force && !this._binderHasPageEdits(saved)) return null;
        saved = saved || { moves: [], removed: [] };
        const units = new Map();
        for (const p of pages) {
            if (!units.has(p.unitKey)) units.set(p.unitKey, []);
            units.get(p.unitKey).push(p);
        }
        const order = this._bApplyMoves([...units.keys()], saved.moves);
        const removed = new Set(saved.removed.filter(k => units.has(k)));
        const seq = order.filter(k => !removed.has(k)).flatMap(k => units.get(k));
        const subject = (p) => SUBJECT[p.kind] || p.kind;
        const starts = (list) => list.map(subject).filter((s, i, a) => a.indexOf(s) === i);
        const own = starts(pages.filter(p => !removed.has(p.unitKey)));
        const now = starts(seq);
        const kept = own.join('|') === now.join('|');
        const series = {};
        now.forEach((s, i) => {
            series[s] = !kept ? i + 1 : SERIES[s] || Math.max(SERIES.screens, ...Object.values(series)) + 1;
        });
        const count = {};
        const out = new Map();
        let views = 0;
        seq.forEach((p, at) => {
            const n = series[subject(p)];
            count[n] = (count[n] || 0) + 1;
            // (its view, where it draws one, numbered in the same order; a
            // combined page's drawings number on from its first, viewCount)
            const view = p.view != null ? views + 1 : null;
            if (p.view != null) views += Math.max(1, p.viewCount || 1);
            out.set(p.pageKey, { number: `${n}.${count[n]}`, at, removed: false, view });
        });
        for (const p of pages) if (removed.has(p.unitKey)) out.set(p.pageKey, { number: '', at: null, removed: true });
        return { order, removed, pages: out, sections: !kept };
    }

    // The plan in the show's page order: the pages in, in their places,
    // with the numbers they print.
    _bPlanOf(book) {
        const all = book.pages.map(p => this._bPlanEntry(book, p));
        return book.edit ? all.filter(e => !e.removed).sort((a, b) => a.at - b.at) : all;
    }

    // The options the page order is worked on with (Show Paperwork): the
    // export's, for the whole show, with its Fiber pages.
    binderPageOptions() {
        return { ...this.readBinderOptions(), scope: { kind: 'show' }, fiber: true };
    }

    // The set's units, in its own order: Map key -> { key, title, kind,
    // pages }. `all`: planBinderPages().all, else planned here.
    _binderPageUnits(all = null) {
        const pages = all || this.planBinderPages(this.binderPageOptions()).all;
        const units = new Map();
        for (const p of pages) {
            const u = units.get(p.unit);
            if (u) { u.pages++; continue; }
            units.set(p.unit, { key: p.unit, title: p.sheetTitle || p.title || p.kind, kind: p.kind, pages: 1 });
        }
        return units;
    }

    // A unit as the log names it: its title, and how many pages it is.
    _binderPageWords(u) {
        const title = lrdI18n.lang() === 'en' ? u.title : u.key;
        return u.pages > 1 ? `${title} (${u.pages} pages)` : title;
    }

    // One change to the show's page order: one undo entry (`action`), one
    // POST, one line in the log. A set back in its own order with every
    // page in leaves nothing on the show.
    _setBinderPageEdits(edits, action, event, data, msg) {
        if (!this.project) return false;
        const b = this.project.binder;
        if (!b || typeof b !== 'object' || Array.isArray(b)) this.project.binder = {};
        if (this._binderHasPageEdits(edits)) {
            this.project.binder.pages = { moves: edits.moves, removed: edits.removed,
                                          ...(edits.combined && edits.combined.length ? { combined: edits.combined } : {}) };
        } else {
            delete this.project.binder.pages;
        }
        this.saveState(action);
        this._persistBinderInfo();
        sendClientLog(event, data, { area: 'binder', msg });
        return true;
    }

    // MOVE A PAGE (Show Paperwork's drag): unit `key` put right after
    // (`where.after`) or before (`where.before`) another, the "(cont.)"
    // pages with it. Earlier moves of the same unit that nothing has
    // been placed against since are dropped (the last one decides where
    // it stands), and a set back in its own order keeps no moves at all.
    // `all`: the set's pages, where the caller has them. True when it moved.
    moveBinderPage(key, where = {}, all = null) {
        const units = this._binderPageUnits(all);
        const after = where.after != null;
        const anchor = after ? where.after : where.before;
        const u = units.get(key), a = units.get(anchor);
        if (!u || !a || key === anchor) return false;
        const saved = this.getBinderPageEdits();
        const keys = [...units.keys()];
        const shown = (order) => order.filter(k => !saved.removed.includes(k));
        const before = shown(this._bApplyMoves(keys, saved.moves));
        const last = saved.moves.reduce((n, m, i) => (m.after === key || m.before === key ? i : n), -1);
        let moves = saved.moves.filter((m, i) => m.key !== key || i < last);
        moves.push(after ? { key, after: anchor } : { key, before: anchor });
        const order = this._bApplyMoves(keys, moves);
        const now = shown(order);
        if (now.join('\n') === before.join('\n')) return false;
        if (order.join('\n') === keys.join('\n')) moves = [];
        return this._setBinderPageEdits({ ...saved, moves }, 'Move Binder Page', 'binder_page_moved',
            { page: key, [after ? 'after' : 'before']: anchor, from: before.indexOf(key) + 1, to: now.indexOf(key) + 1,
              pages: u.pages, moves: moves.length },
            `Binder page moved: ${this._binderPageWords(u)} ${after ? 'after' : 'before'} ${lrdI18n.lang() === 'en' ? a.title : a.key}`);
    }

    // REMOVE A PAGE: unit `key` left out of the binder while it exists;
    // it keeps its place, for Put back.
    removeBinderPage(key, all = null) {
        return this.removeBinderPages([key], all);
    }

    // Several at once, one undo step.
    removeBinderPages(keys, all = null) {
        const units = this._binderPageUnits(all);
        const saved = this.getBinderPageEdits();
        const out = [...new Set(keys)].filter(k => units.has(k) && !saved.removed.includes(k));
        if (!out.length) return false;
        const removed = [...saved.removed, ...out];
        const one = out.length === 1;
        return this._setBinderPageEdits({ ...saved, removed }, one ? 'Remove Binder Page' : 'Remove Binder Pages', 'binder_page_removed',
            { page: one ? out[0] : out, pages: out.reduce((n, k) => n + units.get(k).pages, 0), removed: removed.length },
            `Binder page${one ? '' : 's'} removed: ${out.map(k => this._binderPageWords(units.get(k))).join(', ')}`);
    }

    // PUT BACK a page taken out: in its place again.
    putBackBinderPage(key, all = null) {
        const saved = this.getBinderPageEdits();
        if (!saved.removed.includes(key)) return false;
        const u = this._binderPageUnits(all).get(key) || { key, title: key, pages: 1 };
        const removed = saved.removed.filter(k => k !== key);
        return this._setBinderPageEdits({ ...saved, removed }, 'Put Back Binder Page', 'binder_page_put_back',
            { page: key, pages: u.pages, removed: removed.length },
            `Binder page put back: ${this._binderPageWords(u)}`);
    }

    // RESET PAGE ORDER: the set's own order, every page in, every combined
    // page split. One undo entry; nothing to do where the show has no page
    // order of its own.
    resetBinderPageOrder() {
        const saved = this.getBinderPageEdits();
        if (!this._binderHasPageEdits(saved)) return false;
        const combined = (saved.combined || []).length;
        return this._setBinderPageEdits({ moves: [], removed: [] }, 'Reset Binder Page Order', 'binder_page_order_reset',
            { moves: saved.moves.length, removed: saved.removed.length, ...(combined ? { combined } : {}) },
            `Binder page order reset: ${saved.moves.length} move${saved.moves.length === 1 ? '' : 's'} undone,`
                + ` ${saved.removed.length} removed page${saved.removed.length === 1 ? '' : 's'} back in`
                + (combined ? `, ${combined} combined page${combined === 1 ? '' : 's'} split` : ''));
    }

    // The plan, settled. The overview's CONTENTS lists every sheet, and the
    // first dry pass has no list to give it (it lists nothing). Where the
    // list, once known, does not fit the overview's sheet with the
    // drawing under it (a long set on a letter sheet, 2026-11-17: it ran
    // off the foot of the page), it continues on CONTENTS sheets of its
    // own right after the overview - which are sheets of the set too, so
    // the pass is made again with the plan in hand until the list stands
    // still. A set whose contents fit is planned once, as it always was.
    _binderDryBook(opts) {
        return this._inPaperLanguage(opts, () => this._binderDryBookNow(opts));
    }

    // THE BINDER'S LANGUAGE (opts.lang; none: the app's own). Every pass over
    // the set, dry or painted, goes through here: BUILD runs from end to end
    // with that language in force and the page's own is back before anything
    // else on it runs (i18n.js lrdI18n.within, which refuses a build that
    // waits for something). exportBinder and Show Paperwork fetch the
    // language's texts and fonts before they build (_paperLanguageReady,
    // _paperFontsReady).
    _inPaperLanguage(opts, build) {
        const lang = (opts && opts.lang) || '';
        return lrdI18n.within(lang, () => lrdPaperFonts.on(lang, build));
    }

    // The fonts of a paper in this language with this show's names on it,
    // fetched where it needs any (paper-fonts.js).
    _paperFontsReady(opts) {
        return lrdPaperFonts.ready((opts && opts.lang) || '', this.project,
            typeof this.getPreferences === 'function' ? this.getPreferences() : null);
    }

    async _paperLanguageReady(opts) {
        if (!(await lrdI18n.ready((opts && opts.lang) || ''))) {
            throw new Error(_t("The binder's language could not be loaded. Check that the app is still running, then try again."));
        }
    }

    _binderDryBookNow(opts) {
        // (what a Simple set chose for each drawing, kept from one pass over
        // the set to the next, the painted one included: _bSimpleChoose
        // - and how far each map's lettering reaches past its wall, a
        // render of its own to find: _bMemberOverhang, _bBoxPowerReach)
        const memo = new Map([['overhang', new Map()], ['boxReach', new Map()]]);
        // (the show's page order, worked out on each pass: the CONTENTS
        // list the pages in, in their places, and every pass after the
        // first numbers its sheets so)
        const saved = this.getBinderPageEdits();
        let book = this._binderBook(opts, { dry: true, memo });
        // (COMBINED PAGES, app-binder-combine.js: the first pass builds
        // every sheet on its own and works out how each combined page lays
        // its sheets out, kept in the memo; the set is then built with them)
        if (book.combineAgain) book = this._binderBook(opts, { dry: true, memo });
        book.edit = this._bPageEdit(book.pages, saved);
        for (let i = 0; i < 4 && book.overviewProbe; i++) {
            const plan = this._bPlanOf(book);
            if (i === 0 && !this._bContentsMove(book, book.overviewProbe, this._bContentsRows(plan))) break;
            const next = this._binderBook(opts, { dry: true, plan, memo, edit: book.edit });
            next.edit = this._bPageEdit(next.pages, saved);
            next.overviewProbe = book.overviewProbe;
            const now = this._bPlanOf(next);
            const same = now.length === plan.length
                && now.every((p, j) => p.number === plan[j].number && p.sheetTitle === plan[j].sheetTitle);
            book = next;
            if (same) break;
        }
        return book;
    }

    _bPlanEntry(book, p) {
        // (its number, place and whether it is in, as the book's own page
        // order says: a pass numbers its sheets from the pass before)
        const e = book.edit ? book.edit.pages.get(p.pageKey) : null;
        return { kind: p.kind, number: e ? e.number : p.number, title: p.title, sheetTitle: p.sheetTitle,
                 // its unit, the key the show's page order knows it by,
                 // its place in the set as built and in the binder
                 unit: p.unitKey, key: p.pageKey, part: p.unitPart, gen: p.index,
                 at: e ? e.at : p.index, removed: !!(e && e.removed),
                 // the number its view bubble prints
                 viewNo: e && e.view != null ? e.view : p.view || null,
                 view: p.view || null, layerId: p.layerId || null, subject: p.subject || null,
                 // a combined page: how many views it draws, and its sheets
                 ...(p.combined ? { viewCount: p.viewCount || 1, combined: p.combined } : {}),
                 layout: p.layout, cols: p.cols || 0, scale: p.scale || 1,
                 extent: p.extent ? { w: p.extent.w, h: p.extent.h } : null,
                 coverage: Number.isFinite(p.coverage) ? Math.round(p.coverage * 1000) / 1000 : null,
                 names: p.names || null, sides: p.sides || null, halves: p.halves || null,
                 // (its own: a simple drawing's sheet can be portrait)
                 w: p.w, h: p.h, sheet: book.sheet.key,
                 // a simple drawing's candidates, each with its wall
                 ...(p.tried ? { tried: p.tried } : {}),
                 // a Fiber page's cables and links, or the Cat snake
                 // page's columns (app-binder-fiber.js)
                 ...(p.fiber ? { fiber: p.fiber } : {}),
                 // a grouped wall's sheet: its group and the screens it draws
                 ...(p.groupId != null ? { groupId: p.groupId, layerIds: p.layerIds || null } : {}) };
    }

    // Every sheet's record, in order: { name, width, height, page_size,
    // ops, images } (see _bClosePage), plus `dataUrl` - the painted sheet
    // as a PNG - when `run.bitmaps` is on (the default; the export turns
    // it off, having no use for it).
    // In the show's page order: the pages it leaves out are never painted.
    renderBinderPages(opts, run) {
        const o = opts || this.readBinderOptions();
        const dry = this._binderDryBook(o);
        const plan = this._bPlanOf(dry);
        const bitmaps = !run || run.bitmaps !== false;
        const mapLog = [];
        const book = this._binderBook(o, { dry: false, total: plan.length, plan, bitmaps, mapLog, memo: dry.memo,
                                           edit: dry.edit });
        // (painted as the set builds them, put in the binder's order)
        if (dry.edit) {
            const recs = book.records.map((r, i) => [book.recordAt[i], r]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
            book.records.splice(0, book.records.length, ...recs);
        }
        // (each sheet's kind, in order, its plan and its map's bitmap, for
        // the export's log)
        book.records.kinds = plan.map(p => p.kind);
        book.records.plan = plan;
        book.records.maps = mapLog;
        return book.records;
    }

    // One sheet painted for a look (tests, previews): the sheet's canvas,
    // its record (the display list), plus every text the sheet and its map
    // drew, every dash the map set, the map's place and the view bubble.
    // `index` is the sheet's place in the plan (planBinder: the pages in);
    // `run.gen` a sheet's place in the set as built instead (any page, one
    // left out too), and `run.dry` a plan already settled with these opts.
    renderBinderPage(opts, index, run) {
        const o = opts || this.readBinderOptions();
        const dry = (run && run.dry) || this._binderDryBook(o);
        const plan = this._bPlanOf(dry);
        const byGen = !!run && Number.isInteger(run.gen);
        const gen = byGen ? run.gen : plan[index] ? plan[index].gen : index;
        const log = { texts: [], textInfo: [], mapTexts: [], dashes: [] };
        const bitmaps = !!(run && run.bitmaps);
        const book = this._binderBook(o, { dry: false, total: plan.length, plan, only: gen, log, bitmaps, memo: dry.memo,
                                           edit: dry.edit });
        // (a combined page is painted on a canvas of its own: _bCombineClose)
        const canvas = book.lastCanvas || book.canvas;
        this._binderLastCanvas = canvas;
        return { canvas, record: book.records[0] || null,
                 texts: log.texts, textInfo: log.textInfo, mapTexts: log.mapTexts,
                 dashes: log.dashes, map: log.map || null, brackets: log.brackets || [],
                 bracketKey: log.bracketKey || null,
                 bubble: log.bubble || null, titleBlock: log.titleBlock || null,
                 logo: log.logo || null, wiring: log.wiring || null, fiber: log.fiber || null,
                 simple: log.simple || null,
                 rulerKnockouts: log.rulerKnockouts || [], rulers: log.rulers || [], boxTags: log.boxTags || [], boxLines: log.boxLines || [], boxSpans: log.boxSpans || [],
                 // the screen name plates laid over a wiring sheet (_bLayPlates)
                 plates: log.plates || [],
                 viewBand: log.viewBand || null, stage: log.stage || null,
                 mapBitmaps: log.mapBitmaps || [],
                 // what the sheet's map drew, as its log line says it
                 // (app-binder-overlays.js)
                 overlays: (book.overlayLog && book.overlayLog[0]) || null,
                 page: (byGen ? (dry.pages[gen] ? this._bPlanEntry(dry, dry.pages[gen]) : null) : plan[index]) || null,
                 pages: plan.length, sheet: book.sheet };
    }

    // Pictures of some of the set's sheets, painted in one pass (Show
    // Paperwork): `gens` their places in the set as built (a page left out
    // too), `dry` the settled plan (planBinderPages). Map gen ->
    // { src: a JPEG at most `width` wide, number, view: the numbers it
    // printed }.
    paintBinderThumbs(opts, dry, gens, width = 1700) {
        const out = new Map();
        if (!gens || !gens.length) return out;
        const plan = this._bPlanOf(dry);
        const thumb = (page, src) => {
            const w = Math.min(width, src.width), h = Math.round(src.height * w / src.width);
            const c = document.createElement('canvas');
            c.width = w; c.height = h;
            const cx = c.getContext('2d');
            cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h);
            cx.drawImage(src, 0, 0, w, h);
            out.set(page.index, { src: c.toDataURL('image/jpeg', 0.88), number: page.number,
                                  view: page.viewNumber != null ? page.viewNumber : page.view || null });
        };
        this._binderBook(opts, { dry: false, total: plan.length, plan, only: new Set(gens), memo: dry.memo,
                                 edit: dry.edit, thumb });
        return out;
    }

    // ---- the book -----------------------------------------------------------

    _binderBook(opts, run) {
        return this._inPaperLanguage(opts, () => this._binderBookNow(opts, run));
    }

    _binderBookNow(opts, run) {
        // The edited list: the pull sheets and the totals sheet print what
        // the user's pull-sheet edits say, and so do the per-screen CABLES
        // THIS SCREEN tables and the hardware pull lists - a hidden row and
        // a changed count reach them (app-pull-list.js _pullCarryEdits).
        const list = this.buildPullSheet();
        const settings = list.settings || this.getPullSheetSettings();
        const layers = new Map((this.project.layers || []).map(l => [String(l.id), l]));
        const engineer = this.getEngineerName();
        const info = this.getBinderInfo();
        const meta = {
            show: (this.project && this.project.name) || _t('Untitled Project'),
            date: this._pullSheetDate().date,
            rev: settings.rev,
            engineer,
            palette: opts.palette === 'printer' ? 'printer' : 'colour',
            logo: this._binderLogoNow(),
            binder: { ...info, drafter: info.drafter || engineer },
            // the side the maps are drawn from: the project's choice; an
            // explicit opts.view (a caller with a set in hand) overrides it
            view: BINDER_VIEWS.includes(opts.view) ? opts.view : info.view,
        };
        const sheet = binderSheet(opts.sheet || this.getBinderSheet());
        const canvas = run.dry ? null : (this._binderCanvas || (this._binderCanvas = document.createElement('canvas')));
        const realCtx = canvas ? canvas.getContext('2d') : null;
        // Measuring needs a real context even on the dry pass.
        const measureCtx = realCtx || (this._binderMeasureCtx
            || (this._binderMeasureCtx = document.createElement('canvas').getContext('2d')));
        const book = {
            opts, list, meta, layers, run, sheet,
            geo: this._bGeo(sheet, opts.titleBlock !== false),
            scale: sheet.w * sheet.h > SCALE_PX_BUDGET ? 1 : 2,
            dry: !!run.dry, total: run.total || 0, only: run.only, plan: run.plan || null,
            log: run.log || null, bitmaps: !!run.bitmaps,
            series: {}, seriesOf: {}, views: 0, memo: run.memo || new Map(),
            ...(run.memo ? { memberOverhang: run.memo.get('overhang'), boxPowerReach: run.memo.get('boxReach') } : {}),
            pages: [], records: [], canvas, realCtx, measureCtx, ctx: null, page: null,
            // the show's page order as the plan worked it out (_bPageEdit;
            // null without one: every page in, in its own order), each
            // page's unit so far (_bKeyPage), each record's place
            edit: run.edit || null, unitSeen: {}, recordAt: [],
        };
        // the show's combined pages, worked out or laid (app-binder-combine.js)
        book.combine = this._bCombineStart(book);
        book.groups = this._bGroupPlans(opts);
        const scopeLayer = opts.scope && opts.scope.kind === 'screen'
            ? layers.get(String(opts.scope.layerId)) || null : null;
        if (opts.scope && opts.scope.kind === 'screen' && !scopeLayer) return this._binderFinish(book);

        // The positions, each with the screens whose OWN position it is
        // (memberIds; a device-only position - a beach a distro or box sits
        // on - prints no map sheet) and every screen with rows on it
        // (layerIds - the pull sheet lists them all).
        const positions = [];
        for (const pos of list.positions) {
            const members = pos.layerIds.map(id => layers.get(String(id))).filter(Boolean);
            const own = (pos.memberIds || pos.layerIds).map(id => layers.get(String(id))).filter(Boolean);
            const mine = scopeLayer ? members.filter(l => l.id === scopeLayer.id) : members;
            if (!mine.length) continue;
            positions.push({ pos, members, own: scopeLayer ? own.filter(l => l.id === scopeLayer.id) : own });
        }
        // Series by subject: 1 the overview; 2 the screens in BEACH order -
        // the pull list's position order, a position's own screens in the
        // project's screen order (_bOrderScreens) - each screen's POWER
        // sheet and its POWER WIRING sheet, its DATA sheet and its DATA
        // WIRING sheet; 3 the Fiber pages where they print; then the pull
        // sheets, positions side by side; then the hardware - the
        // services, the distros, the processors, the show's pull list
        // (3 and 4 without the Fiber page: _bPage numbers them in order).
        // The screens in the order their sheets run (_bScreenRun): the
        // FACTS sheet lists them in it too.
        const sheets = this._bScreenRun(book, positions);
        // The POSITIONS table and the pull sheets run in that order too
        // (owner, 2026-12-03): a position where its first screen's sheets
        // stand, as the CONTENTS lists them (_bPositionsInRun).
        book.list = { ...list, positions: this._bPositionsInRun(list.positions, sheets) };
        positions.splice(0, positions.length, ...this._bPositionsInRun(positions, sheets, (e) => e.pos));
        if (opts.cover) this._bOverviewPage(book);
        // The FACTS sheet prints with the screens' own sheets, the Overview
        // checked or not (a one-screen export starts with it off): wherever
        // a power or a data side prints, right after the overview and its
        // CONTENTS where they print, else first - unless the Facts checkbox is
        // off (opts.facts false; a caller that never names it gets it) or
        // the set is Simple, which never prints it (owner, 2026-11-30).
        // Off, nothing else names it: the CONTENTS lists the sheets that
        // print, and the overview's series numbers on without it.
        const sides = opts.sides || {};
        if ((sides.power || sides.data) && opts.facts !== false && opts.mode !== 'simple') this._bFactsPage(book, sheets);
        // grouped by system: a map, then the sheet that wires it - the
        // wall wired to its breakouts or its devices, that one side on a
        // page of its own (app-binder-wiring.js). No map, no wiring sheet:
        // a screen with no circuits has neither power sheet.
        const wiring = opts.wiring !== false;
        // (a screen that cannot fit a circuit prints its power sheet with
        // the note saying why, and no wiring sheet: nothing is wired)
        const simple = opts.mode === 'simple';
        const drawings = [];        // a Simple set's, printed once their lines have a size
        const emit = (subject, pos, side) => {
            // SIMPLE: a side's map, its wiring drawing or both (_bSimpleDrawings)
            if (simple) { drawings.push(...this._bSimpleDrawings(book, subject, pos, side, opts)); return; }
            // (each sheet through _bSheet: on a page of its own, or on the
            // combined page it is part of, app-binder-combine.js)
            this._bSheet(book, side, subject, null, () => this._bScreenPage(book, subject, pos, side));
            // a group's or a member's sheet is wired where any screen of
            // the wall carries circuits (the carrier holds them all)
            const s = subject && this._bSubject(subject);
            const wall = !s ? [] : s.kind === 'layer' ? [s.layers[0]] : (s.carriers || s.layers);
            const unwired = side === 'power' && !!wall.length
                && !wall.some(l => this._bHasPower(l, (book.list.byScreen || {})[l.id] || {}));
            if (wiring && !unwired) {
                const sides = { power: side === 'power', data: side === 'data' };
                this._bSheet(book, 'wiring', subject, sides, () => this._bWiringPage(book, subject, pos, sides));
            }
        };
        // A GROUP ROUTED AS ONE SCREEN prints by its tab's Names switch,
        // side by side (2026-10-01, _bGroupUnits): one sheet for the group
        // or a sheet per member - never the carrier alone, which dropped
        // the member that carries nothing of its own. The group's sheets
        // stand where its first member's would.
        const order = sheets.map(e => e.layer);
        const posOf = new Map(sheets.map(e => [e.layer, e.pos]));
        const printed = new Set();
        // The Header/Footer sheet: one per SCREEN with header or footer
        // bars, after that screen's own sheets - or, for a group whose
        // Header/Footer tab names it by GROUP (the same Names switch the
        // Power and Data sheets follow, _bRigGroupPlans), ONE sheet for the
        // whole group: every member and its bars on one map, the bars
        // tallied together. It stands after the group's last screen's
        // sheets (a group routed as one prints its sheets together, so
        // that is right after them).
        const rigPlans = opts.rigging !== false ? this._bRigGroupPlans(opts) : new Map();
        const rigLast = new Map();
        for (const rp of rigPlans.values()) {
            if (rp.mode !== 'group') continue;
            let last = null, at = -1;
            for (const m of rp.members) {
                const i = order.indexOf(m);
                if (i > at) { at = i; last = m; }
            }
            if (last) rigLast.set(last, rp);
        }
        const rig = (screen, pos) => {
            if (opts.rigging === false) return;
            const rp = screen && screen.group_id != null ? rigPlans.get(String(screen.group_id)) : null;
            const page = (s) => {
                if (simple) drawings.push(...this._bSimpleDrawings(book, s, pos, 'rigging'));
                else this._bSheet(book, 'rigging', s, null, () => this._bRiggingPage(book, s, pos));
            };
            if (rp && rp.mode === 'group') {
                if (rigLast.get(screen) === rp) page(this._bRigGroupSubject(rp));
                return;
            }
            if (this._bHasRigging(screen)) page(screen);
        };
        for (const { layer, pos } of sheets) {
            const gp = this._bGroupPlanOf(book, layer);
            if (gp) {
                if (printed.has(gp.id)) continue;
                printed.add(gp.id);
                for (const [subject, side] of this._bGroupUnits(book, gp, order, scopeLayer)) {
                    emit(subject, (subject.anchor && posOf.get(subject.anchor)) || pos, side);
                }
                const at = (m) => { const i = order.indexOf(m); return i < 0 ? order.length : i; };
                for (const m of gp.members.slice().sort((a, b) => at(a) - at(b))) {
                    if (!scopeLayer || m === scopeLayer) rig(m, posOf.get(m) || pos);
                }
                continue;
            }
            const scr = list.byScreen[layer.id];
            if (scr) {
                if (opts.sides.power && (this._bHasPower(layer, scr) || this._bCannotFit(layer))) emit(layer, pos, 'power');
                if (opts.sides.data && this._bHasData(layer, scr)) emit(layer, pos, 'data');
            }
            rig(layer, pos);
        }
        if (drawings.length) this._bSimplePrint(book, drawings);
        // THE FIBER PAGES (owner, 2026-11-03, and 2026-12-16: a bubble per
        // cable with its links fanning into it, then a strand map per
        // cable): the show's, right after the screens and before the
        // pull sheets (owner, 2026-11-04: "the fiber patch sheet also
        // needs to come before the pull sheets"), only where fiber is
        // used and only when asked (opts.fiber - the dialog's Fiber checkbox).
        // The CAT SNAKE page follows it, on the same checkbox, where an XD link
        // rides a Cat snake (owner, 2026-11-18: with fiber or without).
        if (opts.fiber === true && !scopeLayer) {
            // ONE set of fiber sheets, all read from the Fiber Plan's barrels
            // (owner, 2026-12-20): the cable drawings, a barrel sheet per run
            // over barrels, the strand maps and the PULL LIST · FIBER
            // (app-binder-fiber.js). The Fiber Plan's own drawing stays on
            // its tab.
            this._bFiberSheets(book);
            this._bCatSnakeSheets(book);
        }
        if (opts.pull) this._bPullSheets(book, positions);
        const hardware = [];
        if (opts.hardware) {
            // The services first (2026-10-20): the house power, then the
            // distros it feeds. Nothing for a show with none.
            for (const s of (typeof this.getServices === 'function' ? this.getServices() : [])) {
                const g = this._bServiceGroup(book, s);
                if (g) hardware.push(g);
            }
            for (const d of (typeof this.getDistros === 'function' ? this.getDistros() : [])) {
                const g = this._bDistroGroup(book, d);
                if (g) hardware.push(g);
            }
            for (const proc of (this._processorsResolved || [])) {
                const g = this._bProcessorGroup(book, proc);
                if (g) hardware.push(g);
                const bu = g && this._bBackupUnitGroup(book, proc, g.name);
                if (bu) hardware.push(bu);
            }
        }
        if (opts.pull) hardware.push(this._bTotalsGroup(book));
        this._bHardwareSheets(book, hardware);
        // THE NETWORK PAGE (owner, 2026-11-09): every processor and backup
        // unit with its IP, subnet, gateway and note, one place to set the
        // laptops up from - with the hardware, right after the processor
        // sheets, only where a unit has an IP and only when asked (the
        // dialog's Network checkbox). Never for one screen.
        if (opts.network === true && !scopeLayer) this._bNetworkSheets(book);
        return this._binderFinish(book);
    }

    _binderFinish(book) {
        this._bClosePage(book);
        // (a combined page still open, its last sheet gone, closed; on a
        // first dry pass, the combined pages worked out: app-binder-combine.js)
        this._bCombineFinish(book);
        return book;
    }

    _bHasPower(layer, scr) {
        return (scr.boxes || []).some(b => (b.circuits || []).length > 0)
            || (typeof this.screenCircuits === 'function' && this.screenCircuits(layer).length > 0);
    }

    _bHasData(layer, scr) {
        return (scr.ports || []).length > 0;
    }

    // A SCREEN THAT CANNOT FIT A CIRCUIT (owner, 2026-10-22: "Both"): one
    // panel draws more than one circuit carries at the packing percentage
    // (since 1.6.0 a row or column too big for one circuit is cut into
    // several, never refused), so it has
    // no circuits. Its power sheet still prints, this sentence in place
    // of its circuits, and the export says which screens and why - never
    // dropped without a word. "Cannot fit a circuit: 200 W panels, 120 V
    // / 10 A breaker, 8 A usable at 80%". Null for every other screen: one
    // with circuits, a hidden one, a custom-routed one (its drawn paths
    // are its circuits), a group member counted on its owner.
    _bCannotFit(layer) {
        const why = this._bCannotFitWhy(layer);
        return why ? why.note : null;
    }

    // { note, why, panel } behind _bCannotFit: `why` the note's figures
    // alone, `panel` true where ONE panel alone draws more than a circuit
    // carries, so no pattern helps.
    _bCannotFitWhy(layer) {
        if (!layer || (layer.type || 'screen') !== 'screen' || layer.visible === false) return null;
        if (typeof this.calculatePowerAssignments !== 'function' || typeof this.circuitCapacity !== 'function') return null;
        if (typeof this.usesCustomCircuits === 'function' && this.usesCustomCircuits(layer)) return null;
        if (typeof this.screenCircuits === 'function' && this.screenCircuits(layer).length) return null;
        const err = this.calculatePowerAssignments(layer).error;
        if (!err) return null;
        const cap = this.circuitCapacity(layer);
        const fmt = (w) => `${Math.round(Number(w) || 0).toLocaleString('en-US')} W`;
        // One panel over a circuit is the only power error: Organized cuts
        // a row or column too big for one circuit into several (1.6.0).
        const figures = {
            watts: fmt(typeof this.panelDrawWatts === 'function' ? this.panelDrawWatts(layer) : parseFloat(layer.panelWatts)),
            volts: cap.voltage, breaker: +cap.breakerA.toFixed(2), usable: +cap.amps.toFixed(2), pct: Math.round(cap.pct * 100),
        };
        const why = cap.pct < 1
            ? _t('{watts} panels, {volts} V / {breaker} A breaker, {usable} A usable at {pct}%', figures)
            : _t('{watts} panels, {volts} V / {breaker} A breaker, {usable} A usable', figures);
        return { note: _t('Cannot fit a circuit: {why}', { why }), why, panel: true };
    }

    // A SHEET SUBJECT'S cannot-fit note (_bSubject): a screen's own; on a
    // group routed as one - its sheet or a member's - the note of the
    // member that owns the walk (owner, 2026-10-23: the group's power
    // sheet prints the note too, never an empty CIRCUITS table).
    _bSubjectCannotFit(target) {
        const s = this._bSubject(target);
        if (s.kind === 'layer') return this._bCannotFit(s.layers[0]);
        for (const m of s.carriers || s.layers) {
            const note = this._bCannotFit(m);
            if (note) return note;
        }
        return null;
    }

    // The screens a binder with these options prints that cannot fit a
    // circuit (_bCannotFit): [{ layer, note, panel, name, group, sheets }],
    // in layer order - what the export warns about. `name` is what the
    // binder titles it: a group routed as one is its GROUP with its
    // screens, "MAIN WALL (WALL A, WALL B)", not the member that owns the
    // walk (`group` true). `sheets` is how many power sheets print it.
    binderCannotFit(opts) {
        const o = opts || this.readBinderOptions();
        if (!o.sides || !o.sides.power) return [];
        const scoped = o.scope && o.scope.kind === 'screen' ? String(o.scope.layerId) : null;
        const screens = typeof this._pullScreens === 'function' ? this._pullScreens()
            : ((this.project && this.project.layers) || []).filter(l => (l.type || 'screen') === 'screen');
        const shown = new Set(screens);
        const out = [];
        let groupPlans = null;
        for (const l of screens) {
            const why = this._bCannotFitWhy(l);
            if (!why) continue;
            const plan = typeof this.getAutoRoutePlan === 'function' ? this.getAutoRoutePlan(l, 'power') : null;
            const members = plan && Array.isArray(plan.members)
                ? plan.members.filter(m => shown.has(m)) : [l];
            if (scoped && !members.some(m => String(m.id) === scoped)) continue;
            const group = members.length > 1 && l.group_id != null
                ? ((this.project && this.project.groups) || []).find(g => g && String(g.id) === String(l.group_id))
                : null;
            const name = group
                ? `${group.name || group.id} (${members.map(m => m.name).join(', ')})` : l.name;
            // how many power sheets print it: a group by SCREENS prints one
            // per member (the scoped member's alone on a one-screen binder)
            let sheets = 1;
            if (group && !scoped) {
                if (!groupPlans) groupPlans = this._bGroupPlans(o);
                const gp = groupPlans.get(String(group.id));
                if (gp && gp.mode && gp.mode.power === 'screens') sheets = members.length;
            }
            out.push({ layer: l, note: why.note, why: why.why, panel: why.panel, name, group: !!group, sheets });
        }
        return out;
    }

    // A CIRCUIT OVER ITS LIMIT: its amps past the amps one circuit of its
    // screen carries (circuitCapacity - 80% of the breaker on a US screen).
    // The app's own test, the one that turns a circuit red in the tray and
    // hangs OVER on a 2fer on the wall (canvas _nferGangs) - so the binder's
    // tables, FACTS and export warning never disagree with the screen.
    // `layer` is the screen whose plan carries the circuit (the carrier).
    // `circuit` (its pull-list entry, or its plan leg) says whether it
    // reads at average (owner, 2026-12-14): planned by average power it is
    // judged on its average amps (`ampsAvg`, circuitLoadState).
    _bCircuitOver(layer, amps, ampsAvg = null, circuit = null) {
        return this._bCircuitState(layer, amps, ampsAvg, circuit) === 'over';
    }

    // 'over' or null for one circuit of `layer`.
    _bCircuitState(layer, amps, ampsAvg = null, circuit = null) {
        if (!layer || typeof this.circuitCapacity !== 'function') return null;
        const cap = this.circuitCapacity(layer).amps;
        const readsAvg = !!(circuit && circuit.readsAvg);
        if (typeof this.circuitLoadState === 'function') return this.circuitLoadState(cap, amps, ampsAvg, readsAvg);
        return cap > 0 && Number(amps) > cap + 1e-9 ? 'over' : null;
    }

    // A circuit's AMPS cell: the figure, "· OVER" after it when it is past
    // its limit (_bCircuitOver), as the map's tag says it. A circuit
    // planned by average power prints its average against its breaker,
    // "17.1 A of 20 A" (owner, 2026-12-14).
    _bAmpsFigure(amps, ampsAvg = null, circuit = null) {
        if (circuit && circuit.readsAvg && ampsAvg != null && typeof this.circuitAvgText === 'function') {
            return this.circuitAvgText(ampsAvg, circuit.breakerA);
        }
        return this._bNum(amps, 1);
    }

    _bAmpsCell(layer, amps, ampsAvg = null, circuit = null) {
        const fig = this._bAmpsFigure(amps, ampsAvg, circuit);
        const state = this._bCircuitState(layer, amps, ampsAvg, circuit);
        return state === 'over' ? `${fig} · ${_t('OVER')}` : fig;
    }

    // The screens a binder with these options prints whose circuits are
    // over their limit (owner QA, 1.6.0: a custom wall drawn at 19.9 A on
    // 20 A breakers printed clean while the app showed it red):
    // [{ layer, name, circuits: [label], top, limit }] in layer order -
    // `top` the most any of them draws, `limit` how a sentence names the
    // circuit (circuitLimitText). The export warns, never refuses.
    binderOverCircuits(opts) {
        const o = opts || this.readBinderOptions();
        if (!o.sides || !o.sides.power) return [];
        if (typeof this.getSocaPlan !== 'function' || typeof this.circuitCapacity !== 'function') return [];
        const scoped = o.scope && o.scope.kind === 'screen' ? String(o.scope.layerId) : null;
        const screens = typeof this._pullScreens === 'function' ? this._pullScreens()
            : ((this.project && this.project.layers) || []).filter(l => (l.type || 'screen') === 'screen');
        const shown = new Set(screens);
        const out = [];
        for (const l of screens) {
            const legs = (this.getSocaPlan(l) || []).flatMap(s => s.legs || [])
                .filter(leg => this._bCircuitOver(l, leg.amps, leg.ampsAvg, leg));
            if (!legs.length) continue;
            if (scoped) {
                const plan = typeof this.getAutoRoutePlan === 'function' ? this.getAutoRoutePlan(l, 'power') : null;
                const members = plan && Array.isArray(plan.members) ? plan.members.filter(m => shown.has(m)) : [l];
                if (!members.some(m => String(m.id) === scoped)) continue;
            }
            // planned by average power, every one of them, the figure is
            // their average, as their cells print it (owner, 2026-12-14)
            const atAvg = legs.every(leg => leg.readsAvg && leg.ampsAvg != null);
            out.push({ layer: l, name: l.name, circuits: legs.map(leg => leg.label),
                       top: Math.max(...legs.map(leg => Number(atAvg ? leg.ampsAvg : leg.amps) || 0)),
                       ...(atAvg ? { atAvg: true } : {}),
                       limit: typeof this.circuitLimitText === 'function' ? this.circuitLimitText(l) : '' });
        }
        return out;
    }

    // The export's warning for them: one message, every screen with its
    // circuits named (the first few, then how many more). '' when none.
    binderOverWarning(opts) {
        const list = this.binderOverCircuits(opts);
        if (!list.length) return '';
        const some = (xs) => (xs.length <= 4 ? xs.join(', ')
            : _t('{names} and {n} more', { names: xs.slice(0, 4).join(', '), n: xs.length - 4 }));
        // the limit said once where every screen shares it
        const limits = [...new Set(list.map(x => x.limit))];
        const one = limits.length === 1 && limits[0];
        const screens = list.map(x => {
            const n = x.circuits.length;
            const v = { screen: x.name, amps: this._bNum(x.top, 1), limit: x.limit, circuits: some(x.circuits) };
            if (!one && x.limit) {
                return x.atAvg
                    ? _tn('{screen}, {n} circuit up to {amps} A at average power on {limit} ({circuits})',
                          '{screen}, {n} circuits up to {amps} A at average power on {limit} ({circuits})', n, v)
                    : _tn('{screen}, {n} circuit up to {amps} A on {limit} ({circuits})',
                          '{screen}, {n} circuits up to {amps} A on {limit} ({circuits})', n, v);
            }
            return x.atAvg
                ? _tn('{screen}, {n} circuit up to {amps} A at average power ({circuits})',
                      '{screen}, {n} circuits up to {amps} A at average power ({circuits})', n, v)
                : _tn('{screen}, {n} circuit up to {amps} A ({circuits})',
                      '{screen}, {n} circuits up to {amps} A ({circuits})', n, v);
        }).join('; ');
        return one ? _t('Circuits over their limit print marked OVER: {screens}. Each is {limit}.', { screens, limit: one })
            : _t('Circuits over their limit print marked OVER: {screens}.', { screens });
    }

    // The export's warning: each such screen and why, one sentence each.
    // Where one panel alone is more than a circuit carries, no pattern
    // helps, and the warning says so rather than offering one.
    binderCannotFitWarning(opts) {
        // The screens with no power figure (owner, 2026-11-16) are named
        // after the ones that cannot fit, in the same plain words: their
        // watts are left out until they are typed. Weight is not named:
        // the binder prints no weight (owner, 2026-11-17).
        const missing = this._bMissingFiguresWarning(opts);
        const fits = this._bCannotFitSentence(opts);
        return [fits, missing].filter(Boolean).join(' ');
    }

    // The screens a binder with these options prints whose panel has no
    // power figure (power side only): { power }, a list of names in layer
    // order. A hidden screen, and one with no panel that hangs, is not in it.
    binderMissingFigures(opts) {
        const o = opts || this.readBinderOptions();
        const scoped = o.scope && o.scope.kind === 'screen' ? String(o.scope.layerId) : null;
        const screens = typeof this._pullScreens === 'function' ? this._pullScreens()
            : ((this.project && this.project.layers) || []).filter(l => (l.type || 'screen') === 'screen');
        const shown = new Set(screens);
        const out = { power: [] };
        for (const l of screens) {
            if (!l || l.visible === false) continue;
            if (!(l.panels || []).some(p => p && !p.blank && !p.hidden)) continue;
            if (scoped) {
                const plan = typeof this.getAutoRoutePlan === 'function' ? this.getAutoRoutePlan(l, 'power') : null;
                const members = plan && Array.isArray(plan.members) ? plan.members.filter(m => shown.has(m)) : [l];
                if (!members.some(m => String(m.id) === scoped)) continue;
            }
            const name = l.name || _t('a screen');
            if (o.sides && o.sides.power && typeof this.hasPanelPower === 'function' && !this.hasPanelPower(l)) {
                out.power.push(name);
            }
        }
        return out;
    }

    // "This screen has no power figure: WALL. Type its watts in Power
    // Settings."; '' with none.
    _bMissingFiguresWarning(opts) {
        const m = this.binderMissingFigures(opts);
        const screens = { names: m.power.join(', ') };
        const screenText = !m.power.length ? ''
            : m.power.length === 1 ? _t('This screen has no power figure: {names}. Type its watts in Power Settings.', screens)
                : _t('These screens have no power figure: {names}. Type their watts in Power Settings.', screens);
        const boxes = typeof this.boxPowerUnfigured === 'function' && m.power !== undefined
            ? this.boxPowerUnfigured() : [];
        const boxNames = { names: boxes.join(', ') };
        const boxText = !boxes.length ? ''
            : boxes.length === 1 ? _t('This breakout box has no power figure: {names}. It adds nothing to the circuit.', boxNames)
                : _t('These breakout boxes have no power figure: {names}. They add nothing to the circuit.', boxNames);
        return [screenText, boxText].filter(Boolean).join(' ');
    }

    // The cannot-fit part of the warning: each such screen and why.
    _bCannotFitSentence(opts) {
        const list = this.binderCannotFit(opts);
        if (!list.length) return '';
        const one = list.length === 1;
        const panels = list.filter(x => x.panel);
        const fix = panels.length < list.length
            ? _t('Fix in Power Settings: higher voltage or amperage, or another pattern.')
            : _t('Fix in Power Settings: higher voltage or amperage.');
        const none = !panels.length ? ''
            : panels.length < list.length
                ? _t('No pattern helps {screens}: one panel alone draws more than a circuit carries.',
                     { screens: panels.map(x => x.name).join(', ') })
                : one ? _t('No pattern helps: one panel alone draws more than a circuit carries.')
                    : _t('No pattern helps: one panel alone draws more than their circuits carry.');
        // a group entry is a WALL, never "this screen"; its sheets are one
        // or one per member
        const said = { list: list.map(x => `${x.name}: ${x.why}`).join('; ') };
        const single = one && list[0].sheets === 1;
        const what = !one ? _t("These screens can't fit their circuits, so their power sheets say so: {list}.", said)
            : list[0].group
                ? (single ? _t("This wall can't fit its circuits, so its power sheet says so: {list}.", said)
                    : _t("This wall can't fit its circuits, so its power sheets say so: {list}.", said))
                : (single ? _t("This screen can't fit its circuits, so its power sheet says so: {list}.", said)
                    : _t("This screen can't fit its circuits, so its power sheets say so: {list}.", said));
        return [what, fix, none].filter(Boolean).join(' ');
    }

    // ---- grouped screens ----------------------------------------------------

    // A GROUP ROUTED AS ONE SCREEN keeps every port and circuit on ONE
    // member - the carrier - and its peers carry none of their own, so a
    // set made a sheet per member with something on it printed the carrier
    // alone, its map the carrier's wall alone, its tables the whole group's
    // (owner, 2026-10-01: "when i print a grouped screen it doesnt include
    // WALL SL in the binder. this is bad and needs fixing"). Such a group now
    // prints by its tab's NAMES switch, each side on its own ("say power is
    // set to label by group name then power will be by group and if data is
    // set to screens then it will be 2 different"):
    //   group    ONE sheet for the group on that side, titled by the group's
    //            name, its map every member as it sits on the canvas, its
    //            rulers numbering straight through, its tables and FACTS the
    //            group's
    //   screens  a sheet per member, titled by the member, its map that
    //            member alone, its tables what lands on its cabinets - a port
    //            or circuit crossing members listed on each, saying where the
    //            rest of it is ("also on WALL SL")
    //   both     asked per group at export ("if set to both then ask per
    //            group"): the dialog's Groups row, saved in
    //            project.binder.groupSheets, read through readBinderOptions
    // A group whose members each carry their own (not routed as one) keeps
    // its per-member sheets whatever the switch says.
    //
    // { id, name, group, members, routed: {power, data}, mode: {power, data},
    //   asks: {power, data} } per group, by id - `mode` null on a side that
    // is not routed as one, `asks` true where the tab says Both.
    _bGroupPlans(opts) {
        const out = new Map();
        const groups = (this.project && this.project.groups) || [];
        if (!groups.length || typeof this.getGroupMembers !== 'function') return out;
        const shown = new Set(this._pullScreens());
        const answers = (opts && opts.groupSheets && typeof opts.groupSheets === 'object')
            ? opts.groupSheets : this.getBinderInfo().groupSheets;
        const canvasOf = (l) => l.show_canvas_id || l.canvas_id || null;
        for (const g of groups) {
            if (!g || g.id == null) continue;
            const members = this.getGroupMembers(g).filter(m => shown.has(m));
            // A wall drawn across two canvases is no one picture, and
            // crossing never spans them (getPathScopeLayers).
            if (members.length < 2 || !members.every(m => canvasOf(m) === canvasOf(members[0]))) continue;
            const routed = { power: this._bRoutedAsOne(members, 'power'),
                             data: this._bRoutedAsOne(members, 'data') };
            if (!routed.power && !routed.data) continue;
            const mode = { power: null, data: null }, asks = { power: false, data: false };
            for (const side of ['power', 'data']) {
                if (!routed[side]) continue;
                // The group's OWN value for that tab (per group since
                // 2026-11-04), through the one reader the canvas uses.
                const tab = this.groupNameDisplayFor(side === 'power' ? 'power' : 'data-flow', g);
                asks[side] = tab === 'both';
                const asked = (answers[g.id] || {})[side];
                mode[side] = tab === 'both' ? (asked === 'screens' ? 'screens' : 'group') : tab;
            }
            out.set(String(g.id), { id: g.id, name: g.name || String(g.id), group: g, members,
                                    routed, mode, asks });
        }
        return out;
    }

    // Is this side of the wall routed as ONE screen - does any member's port
    // or circuit land on another member's cabinets? An automatic walk across
    // the group (getAutoRoutePlan: data unless the group's "Route data as
    // one screen" is off, power where the members match) and hand-drawn runs
    // stepping onto a peer both count; members each on their own runs do not.
    _bRoutedAsOne(members, side) {
        const kind = side === 'power' ? 'power' : 'data';
        if (typeof this.isServedByPeerRouting === 'function'
                && members.some(m => this.isServedByPeerRouting(m, kind))) return true;
        const ids = new Set(members.map(m => String(m.id)));
        for (const m of members) {
            const items = side === 'power'
                ? ((typeof this.screenCircuits === 'function') ? this.screenCircuits(m) : [])
                : this._pullPortRuns(m);
            for (const it of items) {
                if ((it.layers || []).some(l => l && String(l.id) !== String(m.id) && ids.has(String(l.id)))) return true;
            }
        }
        return false;
    }

    // The Header/Footer sheets of a group follow the Header/Footer tab's
    // NAMES switch, the way the Power and Data sheets follow theirs:
    //   group    ONE sheet for the group, titled by the group's name, its
    //            map every member with its bars as it sits on the canvas,
    //            its tables the bars of every member tallied together
    //   screens  a sheet per member with bars, as before
    //   both     asked per group at export, saved beside the Power and
    //            Data answers in project.binder.groupSheets (`rigging`)
    // Bars hang on each screen of their own, so there is no "routed as one"
    // test here: any group of two or more shown screens on one canvas with
    // a bar on any of them qualifies.
    // { id, name, group, members, mode, asks } per group, by id.
    _bRigGroupPlans(opts) {
        const out = new Map();
        const groups = (this.project && this.project.groups) || [];
        if (!groups.length || typeof this.getGroupMembers !== 'function') return out;
        const shown = new Set(this._pullScreens());
        const answers = (opts && opts.groupSheets && typeof opts.groupSheets === 'object')
            ? opts.groupSheets : this.getBinderInfo().groupSheets;
        const canvasOf = (l) => l.show_canvas_id || l.canvas_id || null;
        for (const g of groups) {
            if (!g || g.id == null) continue;
            const tab = this.groupNameDisplayFor('rigging', g);
            const members = this.getGroupMembers(g).filter(m => shown.has(m));
            if (members.length < 2 || !members.every(m => canvasOf(m) === canvasOf(members[0]))) continue;
            if (!members.some(m => this._bHasRigging(m))) continue;
            const asked = (answers[g.id] || {}).rigging;
            const mode = tab === 'both' ? (asked === 'screens' ? 'screens' : 'group') : tab;
            out.set(String(g.id), { id: g.id, name: g.name || String(g.id), group: g, members,
                                    mode, asks: tab === 'both' });
        }
        return out;
    }

    _bRigGroupSubject(rp) {
        return { kind: 'group', name: rp.name, id: rp.members[0].id, groupId: rp.id,
                 layers: rp.members, carriers: rp.members, members: rp.members,
                 member: null, anchor: null };
    }

    _bGroupPlanOf(book, layer) {
        if (!book.groups || !book.groups.size || !layer || layer.group_id == null) return null;
        return book.groups.get(String(layer.group_id)) || null;
    }

    // The group's sheets, in the order the set runs them: [[subject, side]].
    // A side printed by the GROUP is one sheet; a side by SCREENS a sheet per
    // member whenever anything in the group is on that side - every member,
    // so the one carrying nothing of its own still prints (the bug); a side
    // not routed as one, a sheet per member with something of its own, as
    // before. Where neither side is the group's, each member runs Power then
    // Data the way an ungrouped screen does; otherwise the Power sheets come
    // first, then the Data. A one-screen scope prints the group's sheet that
    // holds the screen, or the screen's own.
    _bGroupUnits(book, gp, order, scopeLayer) {
        const at = (m) => { const i = order.indexOf(m); return i < 0 ? order.length : i; };
        const members = gp.members.slice().sort((a, b) => at(a) - at(b));
        const own = (m, side) => {
            const scr = book.list.byScreen[m.id];
            return !!scr && (side === 'power' ? this._bHasPower(m, scr) || !!this._bCannotFit(m)
                : this._bHasData(m, scr));
        };
        const inScope = (m) => !scopeLayer || m === scopeLayer;
        const group = this._bGroupSubject(gp);
        const member = (m) => this._bMemberSubject(gp, m);
        const units = (side) => {
            if (!book.opts.sides[side]) return [];
            const any = gp.members.some(m => own(m, side));
            if (gp.mode[side] === 'group') return any && members.some(inScope) ? [[group, side]] : [];
            if (gp.mode[side] === 'screens') return any ? members.filter(inScope).map(m => [member(m), side]) : [];
            return members.filter(m => inScope(m) && own(m, side)).map(m => [this._bSubject(m), side]);
        };
        const power = units('power'), data = units('data');
        if (gp.mode.power === 'group' || gp.mode.data === 'group') return [...power, ...data];
        const out = [];
        for (const m of members) {
            for (const u of power) if (u[0].anchor === m) out.push(u);
            for (const u of data) if (u[0].anchor === m) out.push(u);
        }
        return out;
    }

    _bGroupSubject(gp) {
        return { kind: 'group', name: gp.name, id: gp.members[0].id, groupId: gp.id,
                 layers: gp.members, carriers: gp.members, members: gp.members,
                 member: null, anchor: null };
    }

    _bMemberSubject(gp, m) {
        return { kind: 'member', name: m.name, id: m.id, groupId: gp.id,
                 layers: [m], carriers: gp.members, members: gp.members,
                 member: m, anchor: m };
    }

    // What a screen sheet is OF: a screen as before (`kind` 'layer'), a group
    // printed as one ('group') or one member of a group printed by screens
    // ('member'). `layers` are the screens its map draws, `carriers` the
    // screens whose ports and circuits it reads, `members` the group's
    // screens kept drawn while it paints (the walk across the group is only
    // the group's while every member is on the wall), `member` the screen
    // whose cabinets decide what is listed, `id` the plan's layerId.
    _bSubject(target) {
        if (target && target.kind && Array.isArray(target.layers)) return target;
        return { kind: 'layer', name: target.name, id: target.id, groupId: null,
                 layers: [target], carriers: [target], members: [target], member: null, anchor: target };
    }

    _bSameLayer(a, b) {
        return !!a && !!b && (a === b || String(a.id) === String(b.id));
    }

    // The screen each drawn cabinet of a run or circuit is on: its own entry
    // in `layers` where the item carries one (a run crossing members), else
    // the screen that owns the item.
    _bItemLayers(carrier, panels, layers) {
        const out = [];
        (panels || []).forEach((p, i) => {
            if (!p || p.hidden) return;
            out.push((layers && layers[i]) || carrier);
        });
        return out;
    }

    // Where the rest of a crossing item is, on a member's sheet: "also on
    // WALL SL" - the snake heading's "also" (snakeElsewhere) said of a
    // screen; '' where it is all on this member.
    _bAlsoOn(s, ls) {
        if (s.kind !== 'member') return '';
        const names = s.members
            .filter(m => !this._bSameLayer(m, s.member) && ls.some(l => this._bSameLayer(l, m)))
            .map(m => m.name);
        return names.length ? _t('also on {names}', { names: names.join(', ') }) : '';
    }

    // The ports a sheet lists: [{ carrier, run, also }] - every run of its
    // carriers, on a member's sheet only those landing on its cabinets.
    _bSubjectRuns(s) {
        const out = [];
        for (const carrier of s.carriers) {
            for (const run of this._pullPortRuns(carrier)) {
                if (s.kind === 'layer') { out.push({ carrier, run, also: '' }); continue; }
                const ls = this._bItemLayers(carrier, run.panels, run.layers);
                if (s.kind === 'member' && !ls.some(l => this._bSameLayer(l, s.member))) continue;
                out.push({ carrier, run, also: this._bAlsoOn(s, ls) });
            }
        }
        return out;
    }

    // The multis a sheet lists: [{ carrier, box, also: Map(circuit -> text) }]
    // - the pull list's own units, a member's holding only the circuits that
    // land on its cabinets.
    _bSubjectBoxes(book, s) {
        const out = [];
        for (const carrier of s.carriers) {
            const scr = book.list.byScreen[carrier.id];
            if (!scr) continue;
            if (s.kind === 'layer') {
                for (const box of scr.boxes || []) out.push({ carrier, box, also: new Map() });
                continue;
            }
            const byNum = new Map(((typeof this.screenCircuits === 'function') ? this.screenCircuits(carrier) : [])
                .map(c => [c.num, c]));
            for (const box of scr.boxes || []) {
                const also = new Map();
                const circuits = (box.circuits || []).filter(c => {
                    const circuit = byNum.get(c.num);
                    const ls = circuit ? this._bItemLayers(carrier, circuit.panels, circuit.layers) : [carrier];
                    if (s.kind === 'member' && !ls.some(l => this._bSameLayer(l, s.member))) return false;
                    const text = this._bAlsoOn(s, ls);
                    if (text) also.set(c.num, text);
                    return true;
                });
                if (s.kind === 'member' && !circuits.length) continue;
                out.push({ carrier, box: s.kind === 'member' ? { ...box, circuits } : box, also });
            }
        }
        return out;
    }

    // The CABLES THIS SCREEN rows: the screen's own (the pull list's
    // attribution); the group's, every member's merged the way the pull
    // list merges; a MEMBER's, the cables landing on its own cabinets
    // (owner, 2026-10-01: "separate them. if the data or power splits then
    // mention it on both. pull sheets only account for one though not
    // double") - read off every member's rows tagged with the screens each
    // cable lands on (the pull list's `rowsOn`), a cable crossing into
    // another member listed on both with `also` saying where the rest of it
    // is. The pull list and its totals count each cable once whatever this
    // prints.
    _bSubjectRows(book, s, side) {
        const of = (l) => ((book.list.byScreen[l.id] || {}).rows || []);
        const pick = (rows) => rows.filter(r => (side === 'power' ? (r.side || 'power') === 'power' : r.side === 'data'));
        if (s.kind === 'group') return pick(this._pullMergeRows(s.members.flatMap(of)));
        if (s.kind !== 'member') return pick(of(s.layers[0]));
        const mine = String(s.member.id);
        const byAlso = new Map();          // also text -> rows
        for (const carrier of s.carriers) {
            for (const r of pick((book.list.byScreen[carrier.id] || {}).rowsOn || [])) {
                const on = (r.on || [carrier.id]).map(String);
                if (!on.includes(mine)) continue;
                const also = this._bAlsoOn(s, s.members.filter(m => on.includes(String(m.id))));
                if (!byAlso.has(also)) byAlso.set(also, []);
                byAlso.get(also).push(r);
            }
        }
        const out = [];
        for (const also of ['', ...[...byAlso.keys()].filter(Boolean)]) {
            for (const r of this._pullMergeRows(byAlso.get(also) || [])) out.push({ ...r, also });
        }
        return out;
    }

    // The CABLES THIS SCREEN table: CABLE, LENGTH, QTY - a cable crossing into
    // another member reading "Cat6 · also on WALL SL", wrapped under its
    // type. A cable nobody gave a length (a TAC, a home run) says "no
    // length" in LENGTH, as the pull sheet says it in Notes.
    _bCableTable(book, s, side, emptyText = null) {
        const rows = this._bSubjectRows(book, s, side);
        const crossing = rows.some(r => r.also);
        return this._bTableLines(book, {
            title: _t('Cables this screen'),
            cols: [{ title: _t('cable'), w: 1.7, ...(crossing ? { list: 2 } : { lend: true }) },
                   { title: _t('length'), w: 0.7, borrow: 'len' },
                   { title: _t('qty'), w: 0.6, align: 'right', lend: true }],
            rows: rows.length
                ? rows.map(r => ({ cells: [r.also ? `${this._bType(r.type)} · ${r.also}` : this._bType(r.type),
                                           r.length || (this.pullSaysNoLength(r.notes) ? _t('no length') : ''),
                                           this._bQty(r.qty)] }))
                : [{ cells: [emptyText || _t('no cables typed'), '', ''] }],
        });
    }

    // The group's FACTS figures: _bScreenFacts across its members - every
    // panel, watt and pixel summed once, the size the union of the walls.
    _bGroupFacts(members) {
        const fs = members.map(m => this._bScreenFacts(m));
        const r = window.canvasRenderer;
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (const m of members) {
            const b = r ? r.getLayerBounds(m) : null;
            if (!b) continue;
            x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y);
            x2 = Math.max(x2, b.x + b.width); y2 = Math.max(y2, b.y + b.height);
        }
        const sum = (k) => fs.reduce((a, f) => a + (f[k] || 0), 0);
        const voltage = fs.length ? fs[0].voltage : 0;
        const watts = sum('watts');
        const active = sum('active');
        const sizes = [...new Set(members.map(m => `${m.cabinet_width}×${m.cabinet_height}`))];
        // the service's line-to-line voltage (1.5, bug fix 3), each leg's
        // on line-to-neutral circuits (threePhaseAmpsFor)
        return {
            active, equivalent: sum('equivalent'), watts, voltage,
            amps1: voltage > 0 ? watts / voltage : 0,
            amps3: this.threePhaseAmpsFor(watts, members.length ? members[0] : voltage),
            pixels: sum('pixels'),
            width: Number.isFinite(x1) ? x2 - x1 : 0, height: Number.isFinite(y1) ? y2 - y1 : 0,
            screenText: `${members.map(m => `${m.columns} × ${m.rows}`).join(' + ')} · ${_tn('{n} panel', '{n} panels', active)}`
                + ` · ${sizes.join(' / ')} px`,
        };
    }

    // ---- the screen order ---------------------------------------------------

    // The screens in the order the sheets run: the positions in their
    // order (beaches first, in the Beaches panel's order), a position's
    // own screens sorted by the project's screen order (_bOrderScreens).
    // The LOOSE screens - each its own position in the pull list, one per
    // screen in layer order - are one group here: a run of them sorts
    // together, so a show with no beaches (his buddy's seven walls) runs
    // A, B, C … and not the layer list. Each keeps its own position for
    // the sheet's name. [{ layer, pos }]
    // A screen GROUP on no beach joins that run too, under every order:
    // sorting the group's position on its own printed a show with groups
    // in the layer array's order whatever the order said (1.7.0: "set to
    // top to bottom for screens order and is not printing in that order";
    // the owner, 2026-11-08: alphabetical, port and circuit order too).
    // Its sheets then stand where its first member sorts (_binderBook
    // prints a group at its first member).
    _bScreenRun(book, positions) {
        const out = [];
        let loose = [];
        const flush = () => {
            if (!loose.length) return;
            const byId = new Map(loose.map(e => [e.layer, e.pos]));
            for (const layer of this._bOrderScreens(book, loose.map(e => e.layer))) out.push({ layer, pos: byId.get(layer) });
            loose = [];
        };
        for (const { pos, own } of positions) {
            const key = String(pos.key || '');
            if (key.startsWith('layer:') || (pos.groupId != null && !key.startsWith('beach:'))) {
                for (const layer of own) loose.push({ layer, pos });
                continue;
            }
            flush();
            for (const layer of this._bOrderScreens(book, own)) out.push({ layer, pos });
        }
        flush();
        return out;
    }

    // THE POSITIONS IN THE ORDER THE SCREEN SHEETS RUN (owner, 2026-12-03:
    // the overview's POSITIONS table and the pull sheets follow the Screen
    // order as the CONTENTS and the screen sheets do). A screen on no
    // beach is a position of its own, and the run sorts those together
    // (_bScreenRun), so the pull list's own order - the layer array's -
    // printed "UPSTAGE, SR, SL, DJ BOOTH" beside a CONTENTS running "DJ
    // BOOTH, SR, SL, UPSTAGE" under "bottom to top". Each position stands
    // where its first screen's sheets do; those with no screen in the run
    // (a beach with only gear on it) after them, in the pull list's order,
    // as the pull list keeps a device location last. `posOf` reads the
    // pull list's position off an item. A new array; the one given is
    // left as it is.
    // THE PULL LIST'S POSITIONS IN THE SCREEN ORDER, off the binder (release
    // QA, 2026-12-03: the binder's pull sheets followed the Screen order
    // while the Pull Sheet editor and the workbook kept the layer array's):
    // the order the binder's pull sheets run in, worked out the way
    // _binderBook works it - each position where its first screen's sheets
    // stand under project.binder.screenOrder (_bScreenRun), one with no
    // screen of its own after them in the list's order. `list` the pull
    // list (its positions and byScreen). The positions' indexes, in order.
    pullPositionOrder(list) {
        const all = (list && list.positions) || [];
        const idx = all.map((_p, i) => i);
        if (all.length < 2 || typeof this.getBinderInfo !== 'function') return idx;
        try {
            const layers = new Map(((this.project && this.project.layers) || []).map(l => [String(l.id), l]));
            const book = { meta: { binder: this.getBinderInfo() }, list: { byScreen: {}, ...list } };
            const positions = [];
            for (const pos of all) {
                const members = (pos.layerIds || []).map(id => layers.get(String(id))).filter(Boolean);
                const own = (pos.memberIds || pos.layerIds || []).map(id => layers.get(String(id))).filter(Boolean);
                if (members.length) positions.push({ pos, members, own });
            }
            const sheets = this._bScreenRun(book, positions);
            return this._bPositionsInRun(idx, sheets, (i) => all[i]);
        } catch (e) {
            return idx;
        }
    }

    _bPositionsInRun(items, sheets, posOf = (p) => p) {
        const first = new Map();
        sheets.forEach((e, i) => { if (!first.has(e.pos)) first.set(e.pos, i); });
        return items.map((it, i) => ({ it, i, key: first.has(posOf(it)) ? first.get(posOf(it)) : Infinity }))
            .sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? -1 : 1) || (a.i - b.i)).map(k => k.it);
    }

    // A beach's screens in the order project.binder.screenOrder names
    // (2026-09-08, his buddy on seven walls "A - OffSR IMAG" … "G - E3
    // Delay": "i'd want raster A first, then in alphabetical order"):
    //   alpha      by name, natural - "A - …" before "B - …", 2 before 10
    //   layers     the Screens panel's order, top to bottom - the panel as
    //              it is drawn in the views the sheets come from
    //              (_bPanelScreenOrder: canvases, then newest-on-top inside
    //              each, then screen groups gathered)
    //   layers-up  that list read bottom to top
    //   data       by the screen's first port: processor order, then card
    //              slot, then socket - a screen on card 1 socket 1 first;
    //              screens with no port after those, alphabetical
    //   power      by the screen's first circuit: distro order, then multi
    //              number, then circuit; screens with none after, alphabetical
    // The beaches come first either way: this sorts WITHIN a beach (and
    // the loose group). Never the array it is given.
    _bOrderScreens(book, layers) {
        const order = (book.meta.binder && book.meta.binder.screenOrder) || 'alpha';
        const name = (l) => String(l.name == null ? '' : l.name);
        const byName = (a, b) => name(a).localeCompare(name(b), undefined, { numeric: true, sensitivity: 'base' })
            || String(a.id).localeCompare(String(b.id), undefined, { numeric: true });
        if (order === 'layers' || order === 'layers-up') {
            const panel = this._bPanelScreenOrder();
            const at = (l) => { const i = panel.indexOf(l); return i < 0 ? panel.length : i; };
            const dir = order === 'layers' ? 1 : -1;
            return [...layers].sort((a, b) => (dir * (at(a) - at(b))) || byName(a, b));
        }
        if (order === 'data' || order === 'power') {
            const keys = new Map(layers.map(l => [l, order === 'data'
                ? this._bFirstPortKey(l) : this._bFirstCircuitKey(book, l)]));
            return [...layers].sort((a, b) => {
                const ka = keys.get(a), kb = keys.get(b);
                if (ka && kb) {
                    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
                    return byName(a, b);
                }
                if (ka || kb) return ka ? -1 : 1;
                return byName(a, b);
            });
        }
        return [...layers].sort(byName);
    }

    // The Screens panel's rows in the order the eye reads them, TOP FIRST
    // (2026-09-09: "top to bottom does bottom to top actually"). The panel
    // is not the layer array reversed - that was the old assumption, and it
    // inverted the moment a show had more than one canvas. It is three
    // passes, and this walks the same three over the model so 'layers'
    // follows what is on screen whatever the show is built from:
    //   1. renderLayers reverses the layer array (newest on top)
    //   2. regroupLayersByCanvas deals the rows into CANVAS groups, the
    //      canvases in their own array order, each group holding its
    //      canvas's rows in that reversed order
    //   3. regroupLayersByGroup lifts a screen group's rows to sit
    //      together at the FIRST member's place - only the members sharing
    //      that member's canvas move; one on another canvas stays put
    // The canvas a row is dealt to is its SHOW canvas (show_canvas_id ||
    // canvas_id): the panel as Show Look, Data Flow and Power draw it.
    // The binder's sheets are those views - every map is drawn
    // on the screen's show canvas and a group prints as one only when its
    // members share one (_bGroupPlans) - so the order is the one the
    // sheets' own pictures sit in, the same whichever tab is open at
    // export (Pixel Map and Cabinet ID deal by canvas_id, which moved a
    // screen with a show override; 1.7.0).
    // 'layers-up' is this list read the other way.
    _bPanelScreenOrder() {
        const all = (this.project && this.project.layers) || [];
        const reversed = [...all].reverse();
        const canvases = (this.project && this.project.canvases) || [];
        const canvasOf = (l) => l.show_canvas_id || l.canvas_id;
        let out = [];
        if (canvases.length) {
            const placed = new Set();
            canvases.forEach(c => reversed.forEach(l => {
                if (canvasOf(l) !== c.id) return;
                out.push(l);
                placed.add(l);
            }));
            // A row whose canvas is not in the list is not drawn in any
            // group; it keeps the flat order after them rather than
            // vanishing from the plan.
            reversed.forEach(l => { if (!placed.has(l)) out.push(l); });
        } else {
            out = reversed;
        }
        for (const g of (this.project && this.project.groups) || []) {
            const ids = new Set((g && g.layer_ids) || []);
            const members = out.filter(l => ids.has(l.id));
            if (members.length < 2) continue;
            const home = canvasOf(members[0]);
            const own = members.filter(l => canvasOf(l) === home);
            if (own.length < 2) continue;
            const mine = new Set(own);
            const firstAt = out.indexOf(own[0]);
            out = [
                ...out.slice(0, firstAt).filter(l => !mine.has(l)),
                ...own,
                ...out.slice(firstAt).filter(l => !mine.has(l)),
            ];
        }
        return out;
    }

    // [processor index, card slot, socket] of the screen's first placed
    // port - the least of its ports' - or null when none is placed.
    _bFirstPortKey(layer) {
        const asg = ((this._assignment && this._assignment.screens) || [])
            .find(s => String(s.layerId) === String(layer.id));
        const procs = this._processorsResolved || [];
        let best = null;
        for (const p of (asg && asg.ports) || []) {
            if (!p || !p.cardId) continue;
            const home = this._bPortHome(p.cardId, p.port);
            if (!home) continue;
            const pi = procs.findIndex(x => x && x.id === home.proc.id);
            const slot = (home.proc.slots || []).findIndex(s => s && s.card && s.card.id === home.card.id);
            const socket = parseInt(p.port, 10);
            const k = [pi < 0 ? procs.length : pi, slot < 0 ? 0 : slot, Number.isFinite(socket) ? socket : 0];
            if (!best || this._bKeyLess(k, best)) best = k;
        }
        return best;
    }

    // [distro index, multi number, circuit] of the screen's first circuit
    // on a distro - the least of them - or null when it has none.
    _bFirstCircuitKey(book, layer) {
        const scr = book.list.byScreen[layer.id];
        const distros = (typeof this.getDistros === 'function') ? this.getDistros() : [];
        let best = null;
        for (const box of (scr && scr.boxes) || []) {
            if (!box || !box.distroId) continue;
            const di = distros.findIndex(d => d && d.id === box.distroId);
            for (const c of box.circuits || []) {
                const k = [di < 0 ? distros.length : di, Number(box.number) || 0, Number(c.tail) || 0];
                if (!best || this._bKeyLess(k, best)) best = k;
            }
        }
        return best;
    }

    _bKeyLess(a, b) {
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
        return false;
    }

    // The sheet's frame in page pixels: the border, the title block, the
    // drawing area.
    //
    // With the title block switched off ("so we need to have a way to turn
    // off the frame and extra text like overview and designer on the
    // binder. Sometime having more screen real estate is better that way
    // the screens fill the pdf", 2026-09-11) the column is not there at
    // all: `tb` has no width, and the drawing area takes the whole sheet
    // inside the same small margin - TB_W wider than before. The sheet
    // keeps its own naming at the foot (the view bubble and the subject
    // heading); nothing else of the block survives.
    //
    // A QUARTER INCH ROUND THE SHEET (2026-11-08, on a Letter set printed
    // with the block off: "there is just a ton of room in the margins top
    // and bottom and the sides too"): the ink stops PAD from the paper's
    // edge, what an office printer reaches, and no further in. With the
    // block that ink is the border, the drawing DA_PAD inside it so it
    // never touches the rule; with the block off there is no rule to
    // clear, and the drawing takes the sheet to PAD - it used to keep the
    // border's inset too, 0.4 in of blank paper all round.
    //
    // WITH THE BLOCK ON, A HAIR INSIDE THE RULE (2026-11-08, the same set
    // with the block on: "we can fit so much more here"): the drawing
    // stood 0.15 in inside the border on every side. It now stands DA_PAD
    // (0.05 in) inside it at the top and the sides, what keeps its ink
    // off the 3-unit rule; at the foot it keeps DA_FOOT, the strip the
    // "rev 1.0" line prints in at the border's corner. The title block
    // column is where it was.
    _bGeo(sheet, titleBlock) {
        const W = sheet.w, H = sheet.h;
        const on = titleBlock !== false;
        const border = { x: PAD, y: PAD, w: W - PAD * 2, h: H - PAD * 2 };
        const tb = { x: W - PAD - (on ? TB_W : 0), y: PAD, w: on ? TB_W : 0, h: H - PAD * 2 };
        const inset = on ? DA_PAD : 0, foot = on ? DA_FOOT : 0;
        const da = { x: PAD + inset, y: PAD + inset, w: tb.x - PAD - inset * 2, h: H - PAD * 2 - inset - foot };
        return { W, H, border, tb, da, titleBlock: on };
    }

    // A map sheet's frame: `geo` with the VIEW BAND across the head of its
    // drawing area (VIEW_BAND, drawn by _bPageFrame) and the drawing area
    // under it, that much shorter. `side` is 'front' or 'rear'. A geo that
    // already has its band is returned as it is.
    _bViewBandGeo(geo, side) {
        if (geo.viewBand) return geo;
        const da = geo.da;
        const cut = VIEW_BAND.h + VIEW_BAND.gap;
        return { ...geo, viewBand: { side: side === 'rear' ? 'rear' : 'front', x: da.x, y: da.y, w: da.w, h: VIEW_BAND.h },
                 da: { ...da, y: da.y + cut, h: Math.max(0, da.h - cut) } };
    }

    // The side the set's maps are drawn from, as the band names it.
    _bBandSide(book) {
        return book && book.meta && book.meta.view === 'rear' ? 'rear' : 'front';
    }

    // A drawing's room less the stage line's at its foot (STAGE), its
    // height cap (hMax) with it.
    _bLessStageLine(area) {
        if (!area) return area;
        const out = { ...area };
        if (Number.isFinite(area.h)) out.h = Math.max(0, area.h - STAGE.h);
        if (Number.isFinite(area.hMax)) out.hMax = Math.max(0, area.hMax - STAGE.h);
        return out;
    }

    // ---- sheets: number, paint, frame, close --------------------------------

    // A sheet. `spec` names it ({ kind, title, sheetTitle, view?, layerId,
    // subject, layout, cols, scale?, extent?, coverage?, names? });
    // `body(page, scaled)` draws its drawing area through book.ctx - on a
    // painting pass, for the sheet being painted: the book canvas sized to
    // the sheet at book.scale, the frame (border, title block) drawn, then
    // the body - through the recording context, so the sheet's display
    // list is written as the canvas is painted. What the body draws inside
    // `scaled(fn)` is laid out at the base sizes and painted at spec.scale
    // (the fill, > 1): the context scaled about the drawing area's corner
    // so base coordinates land scaled on the page - and book.fill says so,
    // for the logs (_bLogXY); a map sheet paints its map outside it, in
    // page units. At 1 `scaled` is a plain call. The title block, drawn
    // before, is the same on every sheet. The plan (dry) and the sheets
    // not being painted only take their number.
    _bPage(book, spec, body) {
        // (a sheet drawn in its place on a combined page: app-binder-combine.js)
        if (book.combineCur) return this._bCombinePage(book, spec, body);
        const page = this._bNewPage(book, spec);
        const index = page.index;
        // (a page left out of the binder is painted only when asked for by
        // itself: Show Paperwork's Removed pages)
        const painting = !book.dry && book.realCtx && (book.only == null ? !page.removed : this._bOnly(book, index));
        if (painting) {
            page.painting = true;
            book.canvas.width = book.geo.W * book.scale;
            book.canvas.height = book.geo.H * book.scale;
            page.ops = [];
            page.images = {};
            book.ctx = this._bRecCtx(book, page);
            this._bPageFrame(book, page);
            body(page, this._bScaled(book, page));
        } else {
            book.ctx = this._bDryCtx(book.measureCtx);
        }
        this._bClosePage(book);
        return page;
    }

    // A new page of the set, open (book.page): its number in its series,
    // its unit and its place in the binder.
    _bNewPage(book, spec) {
        this._bClosePage(book);
        const index = book.pages.length;
        // the series: the overview's and the screens' fixed, every later
        // subject's the next number on from the highest yet (SUBJECT)
        const subject = SUBJECT[spec.kind] || spec.kind;
        let series = SERIES[subject] || book.seriesOf[subject];
        if (!series) {
            series = book.seriesOf[subject] = Math.max(SERIES.screens, ...Object.values(book.seriesOf)) + 1;
        }
        book.series[series] = (book.series[series] || 0) + 1;
        // the sheet title in caps, as the block and the contents print it
        const page = { index, number: `${series}.${book.series[series]}`, painting: false,
                       w: book.geo.W, h: book.geo.H, ...spec,
                       sheetTitle: this._bCaps(spec.sheetTitle || spec.title || '') };
        // its place in the binder as the show's page order has it (Show
        // Paperwork): its key, its number and whether it is left out
        this._bKeyPage(book, page, spec);
        book.pages.push(page);
        book.page = page;
        return page;
    }

    // The `scaled(fn)` a sheet's body draws its base-size part through
    // (_bPage): fn painted at the page's fill scale about the drawing
    // area's corner, a plain call at 1.
    _bScaled(book, page) {
        const s = page.scale || 1;
        return (fn) => {
            // (under 1 only on a sheet too narrow for a Fiber page or the
            // Cat snake page, app-binder-fiber.js; every other is 1 or more)
            if (!(s > 0) || s === 1) { fn(); return; }
            const da = book.geo.da;
            book.fill = { s, x: da.x, y: da.y, e: da.x - s * da.x, f: da.y - s * da.y };
            book.ctx.save();
            book.ctx.translate(da.x, da.y);
            book.ctx.scale(s, s);
            book.ctx.translate(-da.x, -da.y);
            try { fn(); } finally { book.ctx.restore(); book.fill = null; }
        };
    }

    // The sheet's white, its border, the title block, the rev in the
    // corner. With the title block off the sheet is the white and the
    // drawing alone: no border rule, no column, no rev line - the sheet
    // names itself at the foot, where its body draws the view bubble and
    // the subject heading. (A Fiber sheet's QR code is in the title block,
    // or without one in the sheet's corner: app-fiber-code.js.)
    _bPageFrame(book, page) {
        const ctx = book.ctx;
        const { W, H, border, da, titleBlock } = book.geo;
        ctx.setTransform(book.scale, 0, 0, book.scale, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, W, H);
        // (a map sheet's VIEW BAND last, after the title block)
        if (!titleBlock) {
            if (book.fiberCode) this._bfCodeCorner(book);
            if (book.geo.viewBand) this._bViewBand(book, book.geo.viewBand);
            return;
        }
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.setLineDash([]);
        ctx.strokeRect(border.x, border.y, border.w, border.h);
        this._bTitleBlock(book, page);
        // The revision in the sheet's corner (the title block's REVISIONS
        // are the history; this is the number the file wears).
        this._bText(book, _t('rev {rev}', { rev: book.meta.rev }), da.x, border.y + border.h - 9,
                    { size: SZ.foot, color: MUTED });
        if (book.geo.viewBand) this._bViewBand(book, book.geo.viewBand);
    }

    // THE VIEW BAND across the head of a map sheet's drawing area (VIEW_BAND):
    // the fill edge to edge, the words in white capitals on its middle,
    // shrunk only where a narrow sheet cannot hold them at full size.
    _bViewBand(book, band) {
        const ctx = book.ctx;
        const side = VIEW_BANDS[band.side] ? band.side : 'front';
        const look = { ...VIEW_BANDS[side], words: _t(VIEW_BANDS[side].words),
                       ...(book.meta.palette === 'printer' ? { fill: VIEW_BANDS_PRINTER[side] } : {}) };
        ctx.fillStyle = look.fill;
        ctx.fillRect(band.x, band.y, band.w, band.h);
        const room = band.w - VIEW_BAND.pad * 2;
        const opts = { size: VIEW_BAND.size, weight: 800, align: 'center', color: '#ffffff',
                       maxWidth: room, shrink: true, minSize: 24 };
        // (the size _bText will shrink it to, so the capitals can be
        // centered on the band's middle: cap height ~0.72 em)
        const mc = book.measureCtx;
        let size = VIEW_BAND.size;
        mc.font = this._bFont(size, 800);
        while (size > 24 && mc.measureText(look.words).width > room + 0.5) {
            size -= 0.5;
            mc.font = this._bFont(size, 800);
        }
        const width = mc.measureText(look.words).width;
        const words = this._bText(book, look.words, band.x + band.w / 2, band.y + band.h / 2 + size * 0.36, opts);
        if (book.log && book.page && book.page.painting) {
            book.log.viewBand = { side: band.side, words, fill: look.fill, color: '#ffffff', size, width,
                                  x: band.x, y: band.y, w: band.w, h: band.h };
        }
    }

    // THE STAGE LINE under a map drawing (STAGE): "< STAGE LEFT" from the
    // wall's left edge, "STAGE RIGHT >" to its right edge on a rear sheet
    // (the words the other way round on a front one), on the line whose
    // top is `top`, never past `room`'s sides. Where the wall is too narrow
    // for both at its edges, the pair stands centered under it, `gap` apart;
    // where the room is too narrow even for that, the words shrink.
    _bStageLine(book, side, wall, room, top) {
        if (!book.page || !book.page.painting || !wall || !(wall.w > 0) || !room) return;
        const rear = side === 'rear';
        const left = `< ${rear ? _t('STAGE LEFT') : _t('STAGE RIGHT')}`;
        const right = `${rear ? _t('STAGE RIGHT') : _t('STAGE LEFT')} >`;
        const mc = book.measureCtx;
        const widths = (size) => {
            mc.font = this._bFont(size, 800);
            return [mc.measureText(left).width, mc.measureText(right).width];
        };
        let size = STAGE.size;
        let [wl, wr] = widths(size);
        while (size > STAGE.min && wl + wr + STAGE.gap > room.w) {
            size -= 1;
            [wl, wr] = widths(size);
        }
        const lo = room.x, hi = room.x + room.w;
        let x0 = Math.max(lo, wall.x), x1 = Math.min(hi, wall.x + wall.w);
        if (x1 - x0 < wl + wr + STAGE.gap) {
            // centered under the wall, kept inside the room
            const total = wl + wr + STAGE.gap;
            const start = Math.max(lo, Math.min(hi - total, wall.x + wall.w / 2 - total / 2));
            x0 = start;
            x1 = start + total;
        }
        // the capitals centered on the line (cap height ~0.72 em)
        const y = top + STAGE.h / 2 + size * 0.36;
        const opts = { size, weight: 800 };
        this._bText(book, left, x0, y, { ...opts, align: 'left' });
        this._bText(book, right, x1, y, { ...opts, align: 'right' });
        if (book.log) {
            book.log.stage = { side: rear ? 'rear' : 'front', size, top, h: STAGE.h, y,
                               left: { text: left, x0, x1: x0 + wl, y0: y - size * 0.72, y1: y },
                               right: { text: right, x0: x1 - wr, x1, y0: y - size * 0.72, y1: y },
                               wall: { x: wall.x, y: wall.y, w: wall.w, h: wall.h } };
        }
    }

    // The painted sheet as its record - what the PDF route replays:
    //   { name, width, height,                        the sheet in page units
    //     page_size: [in x 72, in x 72],              the PDF page in points
    //     ops: [...],                                 the display list (_bRecCtx)
    //     images: { id: 'data:image/png;base64,…' } } the bitmaps its image ops name
    // plus `dataUrl`, the painted canvas as a PNG, when the book asked for
    // bitmaps (encoding a 6800-px sheet is real work, so only a caller
    // that reads it pays for it).
    _bClosePage(book) {
        const page = book.page;
        if (!page) return;
        if (page.painting && book.canvas) {
            const rec = {
                name: page.title, width: book.geo.W, height: book.geo.H,
                // (a sheet turned to portrait is a portrait page of the PDF)
                page_size: book.geo.turned ? [book.sheet.pt[1], book.sheet.pt[0]] : [book.sheet.pt[0], book.sheet.pt[1]],
                ops: page.ops || [], images: page.images || {},
            };
            if (book.bitmaps) rec.dataUrl = book.canvas.toDataURL('image/png');
            book.records.push(rec);
            // where the record stands in the binder (renderBinderPages puts
            // the records in the show's page order), and a picture of the
            // sheet for whoever asked for one (Show Paperwork)
            (book.recordAt || (book.recordAt = [])).push(Number.isFinite(page.at) ? page.at : page.index);
            book.lastCanvas = book.canvas;
            if (book.run && typeof book.run.thumb === 'function') book.run.thumb(page, book.canvas);
            this._bAstray(book, page, rec.ops);
        }
        book.page = null;
        book.ctx = null;
    }

    // NOTHING DRAWN WITHOUT A PLACE (2026-12-18). A drawing command whose
    // place or size is no number draws nothing, and a breakout box, its
    // runs and its name went missing from a Power Wiring sheet with no
    // word anywhere. Every sheet's display list is read as it closes: any
    // command with a value that is not a number is a warning in the log,
    // with the first few, and the sheet is noted in book.records.astray
    // ({ page, sheet, ops }) for whoever asked for the sheets.
    _bAstray(book, page, ops) {
        const bad = (v, depth) => {
            if (typeof v === 'number') return !Number.isFinite(v);
            if (!v || typeof v !== 'object' || depth > 2) return false;
            for (const k in v) if (bad(v[k], depth + 1)) return true;
            return false;
        };
        let n = 0;
        const first = [];
        for (const o of ops || []) {
            if (!bad(o, 0)) continue;
            n++;
            if (first.length < 5) first.push({ op: o.op, ...(o.text != null ? { text: String(o.text).slice(0, 60) } : {}) });
        }
        if (!n) return;
        const sheet = page.sheetTitle || page.title || '';
        (book.records.astray || (book.records.astray = [])).push({ page: page.number, sheet, ops: n });
        sendClientLog('binder_sheet_astray', { page: page.number, sheet, kind: page.kind || null, ops: n, first },
                      { level: 'warn', area: 'binder',
                        msg: `Binder ${sheet}: ${n} drawing command${n === 1 ? '' : 's'} with no place, missing from the sheet` });
    }

    // ---- the title block ----------------------------------------------------

    // The column down the sheet's right edge, top to bottom: the logo
    // (only when one is set - without one the box does not exist),
    // REVISIONS, the show block, the people, the sheet title, the sheet
    // number and the date. Every section a fixed height in inches but
    // REVISIONS, which takes what the sheet leaves - the tall box. A blank
    // field prints its label and nothing else. A Fiber sheet with a QR code
    // on it (app-fiber-code.js) has it at the foot of that box, and the
    // table over it is as much shorter.
    _bTitleBlock(book, page) {
        const ctx = book.ctx;
        const { tb } = book.geo;
        const m = book.meta;
        const b = m.binder;
        const pad = 18;
        const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
        const logo = m.logo && m.logo.width > 0 && m.logo.height > 0 ? m.logo : null;
        const hLogo = logo ? clamp(Math.round(tb.h * 0.16), 220, 360) : 0;
        // The people, top to bottom: each a label with its lines under it -
        // a name's one line always (blank prints the label alone), the
        // project manager's phone and email only where typed (a blank one
        // left a gap above Drafter, 2026-10-17), the Engineer only where
        // one is set (getEngineerName). Label to first line 30, line to
        // line 28, last line to the next label 48; the section ends 54
        // under its last line - Designer, a manager with phone and email,
        // and Drafter come to the 330 the section always was.
        const people = [
            [_t('Designer:'), [b.designer]],
            [_t('Project Manager:'), [b.projectManager.name,
                                      ...[b.projectManager.phone, b.projectManager.email].filter(Boolean)]],
            [_t('Drafter:'), [b.drafter]],
            ...(m.engineer ? [[_t('Engineer:'), [m.engineer]]] : []),
        ];
        const peopleAt = [];
        let py = 34;
        for (const [label, values] of people) {
            peopleAt.push({ label, y: py, values: values.map((v, k) => ({ text: v, y: py + 30 + k * 28 })) });
            py += 30 + (values.length - 1) * 28 + 48;
        }
        const hShow = 170, hPeople = py - 48 + 54, hTitle = 90, hNumber = 150;
        const hCode = book.fiberCode ? this._bfCodeHeight(book.fiberCode) : 0;
        const hRev = Math.max(120, tb.h - (hLogo + hShow + hPeople + hTitle + hNumber) - hCode);
        const rule = (y) => { ctx.fillStyle = INK; ctx.fillRect(tb.x, y - 1, tb.w, 3); };
        // the column's own left edge
        ctx.fillStyle = INK;
        ctx.fillRect(tb.x - 1, tb.y, 3, tb.h);
        const x = tb.x, w = tb.w;
        const inner = w - pad * 2;
        let y = tb.y;
        const sections = {};

        // 1. the logo, fitted inside its box and centered
        if (logo) {
            this._bLogo(book, logo, { x, y, w, h: hLogo }, pad);
            sections.logo = { y, h: hLogo };
            y += hLogo; rule(y);
        }

        // 2. REVISIONS: No · Date · By · Description, the log in order
        this._bText(book, _t('Revisions:'), x + pad, y + 32, { size: SZ.tbLabel, weight: 700, maxWidth: inner });
        // Every column stands on its middle, its heading and its rows
        // (owner, 2026-10-18: "center every column in every binder table").
        const cols = [[0, _t('No.')], [0.13, _t('Date')], [0.38, _tc('By', 'who')], [0.56, _t('Description')]];
        const cx = (f) => x + pad + f * inner;
        const ends = [...cols.slice(1).map(([f]) => f), 1];
        const mid = (j) => (cx(cols[j][0]) + cx(ends[j])) / 2;
        const room = (j) => (ends[j] - cols[j][0]) * inner - 8;
        cols.forEach(([, t], j) => this._bText(book, t, mid(j), y + 62,
                                               { size: SZ.tbSmall, weight: 400, align: 'center', maxWidth: room(j) }));
        ctx.fillStyle = RULE;
        ctx.fillRect(x + pad, y + 68, inner, 2);
        ctx.strokeStyle = RULE;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([]);
        for (const [f] of cols.slice(1)) {
            ctx.beginPath();
            ctx.moveTo(cx(f), y + 44);
            ctx.lineTo(cx(f), y + hRev - pad);
            ctx.stroke();
        }
        // A long description wraps inside its row - up to three lines,
        // 22 apart - rather than being cut to "Logo and revision …"
        // (2026-09-08); the box is tall. Logged once, whole, like a
        // two-line cell. Rows follow as tall as they are, as many as fit.
        const descW = 0.44 * inner - 8;
        let ry = y + 96, printed = 0;
        const linesOf = (r) => this._bWrap(book, r.description, SZ.tbSmall, 400, descW, 3);
        let revisions = b.revisions;
        if (hCode) {
            // the shorter table gives up its oldest rows, never the newest
            const tall = (list) => list.reduce((s, r) => s + 30 + (linesOf(r).length - 1) * 22, 0);
            while (revisions.length > 1 && 66 + tall(revisions) > hRev - 4) revisions = revisions.slice(1);
        }
        for (const r of revisions) {
            const lines = linesOf(r);
            if (ry + (lines.length - 1) * 22 > y + hRev - 4) break;
            this._bText(book, String(r.no || b.revisions.indexOf(r) + 1), mid(0), ry, { size: SZ.tbSmall, align: 'center', maxWidth: room(0) });
            this._bText(book, r.date, mid(1), ry, { size: SZ.tbSmall, align: 'center', maxWidth: room(1) });
            this._bText(book, r.by, mid(2), ry, { size: SZ.tbSmall, align: 'center', maxWidth: room(2) });
            lines.forEach((t, k) => this._bText(book, t, mid(3), ry + k * 22,
                                                { size: SZ.tbSmall, align: 'center', log: false }));
            if (book.log && page.painting) {
                book.log.texts.push(r.description);
                if (book.log.textInfo) book.log.textInfo.push({ text: r.description, size: SZ.tbSmall, weight: 400 });
            }
            ry += 30 + (lines.length - 1) * 22;
            printed++;
        }
        sections.revisions = { y, h: hRev, rows: printed };
        y += hRev; rule(y);
        if (hCode) {
            this._bfCodeColumn(book, x, y, w);
            sections.code = { y, h: hCode };
            y += hCode; rule(y);
        }

        // 3. the show: name, VENUE, dates
        this._bText(book, m.show, x + w / 2, y + 50, { size: SZ.tbShow, weight: 700, align: 'center', maxWidth: inner, shrink: true });
        this._bText(book, b.venue, x + w / 2, y + 88, { size: SZ.tbCell, upper: true, align: 'center', maxWidth: inner, shrink: true });
        ctx.fillStyle = RULE;
        ctx.fillRect(x, y + 108, w, 2);
        this._bText(book, b.dates, x + w / 2, y + 146, { size: SZ.tbCell, align: 'center', maxWidth: inner });
        sections.show = { y, h: hShow };
        y += hShow; rule(y);

        // 4. the people
        for (const who of peopleAt) {
            this._bText(book, who.label, x + pad, y + who.y, { size: SZ.tbLabel, weight: 700, maxWidth: inner });
            for (const v of who.values) {
                this._bText(book, v.text, x + pad + 40, y + v.y, { size: SZ.tbCell, maxWidth: inner - 40 });
            }
        }
        sections.people = { y, h: hPeople };
        y += hPeople; rule(y);

        // 5. the sheet title
        this._bSheetTitle(book, page.sheetTitle || page.title, x + w / 2, y, inner);
        sections.title = { y, h: hTitle };
        y += hTitle; rule(y);

        // 6. the sheet number and the drawing date, either side of the
        //    diagonal
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x, y + hNumber);
        ctx.lineTo(x + w, y);
        ctx.stroke();
        // (each beside the diagonal: a longer word shrinks to its side)
        this._bText(book, _t('Sheet Number'), x + pad, y + 34, { size: SZ.tbCell, maxWidth: w * (1 - 38 / hNumber) - pad - 8, shrink: true });
        // The number stands high enough in its triangle that two digits
        // after the point clear the diagonal: at y + 108 "2.10" ran its 0
        // into the line, and with a wiring sheet behind every map three
        // screens reach 2.10. Its room is the width left of the diagonal a
        // little under the baseline; a longer number than that shrinks.
        const numberY = y + 96;
        const under = numberY + SZ.tbNumber * 0.14 - y;
        const numberRoom = w * (1 - under / hNumber) - pad - 8;
        this._bText(book, page.number, x + pad, numberY,
                    { size: SZ.tbNumber, weight: 800, maxWidth: numberRoom, shrink: true });
        this._bText(book, m.date, x + w - pad, y + hNumber - 40, { size: SZ.tbSmall, weight: 700, align: 'right' });
        this._bText(book, _t('Drawing Date'), x + w - pad, y + hNumber - 14, { size: SZ.tbSmall, align: 'right', maxWidth: w * 0.6, shrink: true });
        sections.number = { y, h: hNumber };
        if (book.log && page.painting) book.log.titleBlock = { ...tb, sections };
    }

    // THE TITLE BLOCK'S SHEET TITLE in its 90-tall box: on one line,
    // shrinking a little (to 20 px); a title too long for that (owner, 2026-10-22:
    // "… · POWER WIRING · FRONT …" lost its view) goes on two lines at a
    // " · ", the dot staying on the first, each line shrinking on its own
    // (to 21 px) - then three lines at 21 px, four at 17, then five at 14
    // (the binder's floor), broken at its " · " and its ", " (a combined
    // sheet's list, "PROCESSORS · H9 A, H9 B, …", 2026-10-23: six
    // processors on an ARCH C sheet cut at 14 px; round 6: twelve lost
    // their "PULL LIST") and, only inside a piece too long for a line, at
    // its words. A WORD too long for any line (a 52-letter name with no
    // spaces) breaks at its letters, the last resort, tried only once no
    // size holds the title whole without it. The sheet's kind - the last
    // " · " piece, "PULL LIST", the view - is never lost: a title too long
    // even for five lines at 14 cuts its list ("…") and keeps the kind on
    // the last line. Logged as one text, the whole title (a hard break
    // joined back with no space).
    _bSheetTitle(book, text, cx, y, maxWidth) {
        const opts = { size: SZ.tbTitle, weight: 700, upper: true, align: 'center', maxWidth, shrink: true };
        const t = this._bCaps(String(text == null ? '' : text));
        const ctxM = book.measureCtx;
        const width = (str, size) => { ctxM.font = this._bFont(size, 700); return ctxM.measureText(str).width; };
        if (width(t, 20) <= maxWidth) return this._bText(book, text, cx, y + 58, opts);
        const pieces = t.split(' · ');
        // the pieces a line may break after: " · " and ", " keep their
        // mark on the line before
        const tokenize = (str) => str.split(/(?<=(?: ·|,) )/);
        // `str` packed greedily onto lines that fit at `size`; a token too
        // long for a line of its own breaks at its words and, with `hard`,
        // a word too long for a line at its letters. [{ text, hard }] -
        // `hard` where the line ends inside a word.
        const pack = (str, size, hard) => {
            const out = [];
            let cur = '';
            const put = (piece) => {
                if (!cur || width((cur + piece).trim(), size) <= maxWidth) { cur += piece; return; }
                out.push({ text: cur.trim(), hard: !/\s$/.test(cur) });
                cur = piece;
            };
            const letters = (word) => {
                // the word's letters onto the current line and the next ones
                for (const ch of word) {
                    if (cur && width((cur + ch).trim(), size) > maxWidth) {
                        out.push({ text: cur.trim(), hard: !/\s$/.test(cur) });
                        cur = '';
                    }
                    cur += ch;
                }
            };
            for (const tok of tokenize(str)) {
                if (width(tok.trim(), size) <= maxWidth) { put(tok); continue; }
                for (const w of tok.split(/(?<= )/).flatMap(lrdI18n.pieces)) {
                    if (hard && width(w.trim(), size) > maxWidth) letters(w);
                    else put(w);
                }
            }
            if (cur.trim()) out.push({ text: cur.trim(), hard: false });
            return out;
        };
        const fits = (lines, size) => lines.every(l => width(l.text, size) <= maxWidth);
        let best = null;
        for (let k = 1; k < pieces.length; k++) {
            const a = `${pieces.slice(0, k).join(' · ')} ·`, b = pieces.slice(k).join(' · ');
            const wa = width(a, 26), wb = width(b, 26);
            // the line holding the view fits whole where any split lets it
            const score = [wb > maxWidth ? 1 : 0, Math.max(wa, wb)];
            if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && score[1] < best.score[1])) {
                best = { a, b, score };
            }
        }
        // the layouts in the order tried: [lines, size, top, step, size packed at]
        const layouts = [[2, 26, 40, 34, 21], [3, 21, 30, 26, 21], [4, 17, 24, 20, 17], [5, 14, 18, 16, 14]];
        let lines = null, size = 26, top = 40, step = 34;
        if (best) {
            const two = [{ text: best.a, hard: false }, { text: best.b, hard: false }];
            if (fits(two, 21)) lines = two;
        }
        for (const hard of [false, true]) {
            for (const [n, sz, tp, st, at] of layouts) {
                if (lines) break;
                const packed = pack(t, at, hard);
                if (packed.length <= n && fits(packed, at)) { lines = packed; size = sz; top = tp; step = st; }
            }
        }
        if (!lines) {
            // too long even for five lines at 14: the list is cut, the kind
            // keeps the last line
            [size, top, step] = [14, 18, 16];
            const kind = pieces.length > 1 ? pieces[pieces.length - 1] : '';
            const head = kind ? `${pieces.slice(0, -1).join(' · ')} ·` : t;
            const kindLines = kind ? pack(kind, 14, true) : [];
            const room = Math.max(1, 5 - kindLines.length);
            const body = pack(head, 14, true);
            if (body.length > room) {
                ctxM.font = this._bFont(14, 700);
                const cut = body.slice(0, room);
                const last = cut[room - 1];
                cut[room - 1] = { text: this._bFit(ctxM, `${last.text}${last.hard ? '' : ' '}${body[room].text}`,
                                                    maxWidth), hard: false };
                lines = [...cut, ...kindLines].slice(0, 5);
            } else {
                lines = [...body, ...kindLines];
            }
        }
        const drawn = lines.map((line, k) => this._bText(book, line.text, cx, y + top + k * step,
            { ...opts, upper: false, size, log: false }));
        const whole = drawn.map((d, k) => d + (k < drawn.length - 1 ? (lines[k].hard ? '' : ' ') : '')).join('');
        if (book.log && book.page && book.page.painting) {
            book.log.texts.push(whole);
            if (book.log.textInfo) book.log.textInfo.push({ text: whole, size, weight: 700 });
        }
        return whole;
    }

    // The logo fitted inside its box, centered, through the recorder's
    // image op so it reaches the PDF (mask='auto' there keeps a
    // transparent PNG clean).
    _bLogo(book, logo, box, pad) {
        const iw = logo.width, ih = logo.height;
        const k = Math.min((box.w - pad * 2) / iw, (box.h - pad * 2) / ih);
        const w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
        const x = Math.round(box.x + (box.w - w) / 2), y = Math.round(box.y + (box.h - h) / 2);
        book.ctx.drawImage(logo, x, y, w, h);
        if (book.log && book.page && book.page.painting) book.log.logo = { x, y, w, h };
    }

    // ---- the recording context ----------------------------------------------

    // A context that paints AND writes down what it painted. It wraps the
    // book's real context - every call and property goes through, so the
    // canvas is painted exactly as before (the tests and any preview read
    // its pixels) - and records each drawing op as an entry of the sheet's
    // display list, in PAGE units (book.scale undone) with colors as hex:
    //   { op: 'rect', x, y, w, h, fill }                 fillRect
    //   { op: 'rect', x, y, w, h, stroke, width }        strokeRect
    //   { op: 'line', points: [[x, y]…], width, dash, stroke }
    //                                     one per subpath of beginPath … stroke
    //   { op: 'text', text, x, y, size, weight, align, baseline, color, rotate }
    //                                     rotate in radians; x, y the anchor
    //                                     where the text is drawn, already
    //                                     through the translate / rotate pair
    //                                     the brackets' labels use - the list
    //                                     carries no raw transforms
    //   { op: 'image', id, x, y, w, h }   the bitmap once in page.images[id]
    //                                     (a canvas carrying _binderDataUrl -
    //                                     the logo - gives its PNG as is)
    // and any of them may carry `clip: { x, y, w, h }`, the rectangle it is
    // cut to - ctx.rect(…) then ctx.clip(), kept until the restore() that
    // matches the save() before it (a wiring sheet's cable tag at the map's
    // edge, cut as the map image is, _bwTagsOnTop).
    // The transform is tracked in page space: setTransform(scale, …) is the
    // sheet's identity, translate, rotate and scale (the fill, _bPage)
    // compose onto it, save and restore stack it - widths, heights, line
    // widths, dashes and type sizes are recorded through the scale in
    // force, so a sheet painted at the fill scale is written in the page
    // units it lands in. Nothing else the binder draws with needs tracking
    // (grep `ctx\.` here: no arcs - the view bubble's circle is a polyline
    // - no fills of paths).
    _bRecCtx(book, page) {
        const t = book.realCtx;
        const ops = page.ops;
        const images = page.images;
        const S = book.scale;
        // the current transform in page units, and its stack
        let xf = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
        const stack = [];
        const map = (x, y) => [xf.a * x + xf.c * y + xf.e, xf.b * x + xf.d * y + xf.f];
        // the clip in force (page units, or null) and the rect of the path
        // being built, which a clip() takes
        let clip = null;
        let pathRect = null;
        const push = (o) => {
            if (clip) o.clip = { x: round(clip.x), y: round(clip.y), w: round(clip.w), h: round(clip.h) };
            ops.push(o);
        };
        const mul = (m, n) => ({
            a: m.a * n.a + m.c * n.b, b: m.b * n.a + m.d * n.b,
            c: m.a * n.c + m.c * n.d, d: m.b * n.c + m.d * n.d,
            e: m.a * n.e + m.c * n.f + m.e, f: m.b * n.e + m.d * n.f + m.f,
        });
        const rotation = () => {
            const r = Math.atan2(xf.b, xf.a);
            return Math.abs(r) < 1e-9 ? 0 : r;
        };
        // the uniform scale in force (exact where nothing is turned)
        const k = () => (xf.b === 0 && xf.c === 0 ? Math.abs(xf.a) : Math.hypot(xf.a, xf.b));
        const round = (v) => Math.round(v * 100) / 100;
        // a color as #rrggbb: the binder sets hex; anything else is read
        // back from the real context, which serializes opaque colors as
        // hex and the rest as rgb(a)
        const hex = (v) => {
            let s = String(v == null ? '' : v).trim();
            if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
            if (/^#[0-9a-f]{3}$/i.test(s)) return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
            const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(s);
            if (m) {
                return '#' + [m[1], m[2], m[3]].map(n => Math.max(0, Math.min(255, +n)).toString(16).padStart(2, '0')).join('');
            }
            return '#000000';
        };
        const fillHex = () => hex(t.fillStyle);
        const strokeHex = () => hex(t.strokeStyle);
        // the font the real context holds, as it serializes it: "bold 24px
        // …", "800 24px …", "24px …"
        const font = () => {
            const f = String(t.font || '');
            const m = /(?:^|\s)(bold|bolder|normal|\d{3})\s+(\d+(?:\.\d+)?)px/.exec(f)
                || /(\d+(?:\.\d+)?)px/.exec(f);
            if (!m) return { size: SZ.cell, weight: 400 };
            if (m.length === 2) return { size: parseFloat(m[1]), weight: 400 };
            const w = m[1] === 'bold' ? 700 : m[1] === 'bolder' ? 900 : m[1] === 'normal' ? 400 : parseInt(m[1], 10);
            return { size: parseFloat(m[2]), weight: w };
        };
        let subpaths = [];
        let imageSeq = 0;
        const methods = {
            setTransform(a, b, c, d, e, f) {
                xf = { a: a / S, b: b / S, c: c / S, d: d / S, e: e / S, f: f / S };
                return t.setTransform(a, b, c, d, e, f);
            },
            translate(x, y) {
                xf = mul(xf, { a: 1, b: 0, c: 0, d: 1, e: x, f: y });
                return t.translate(x, y);
            },
            rotate(r) {
                const cs = Math.cos(r), sn = Math.sin(r);
                xf = mul(xf, { a: cs, b: sn, c: -sn, d: cs, e: 0, f: 0 });
                return t.rotate(r);
            },
            scale(sx, sy) {
                const y = sy == null ? sx : sy;
                xf = mul(xf, { a: sx, b: 0, c: 0, d: y, e: 0, f: 0 });
                return t.scale(sx, y);
            },
            save() { stack.push({ xf: { ...xf }, clip }); return t.save(); },
            restore() {
                if (stack.length) ({ xf, clip } = stack.pop());
                return t.restore();
            },
            rect(x, y, w, h) {
                const c = [map(x, y), map(x + w, y), map(x, y + h), map(x + w, y + h)];
                const xs = c.map(p => p[0]), ys = c.map(p => p[1]);
                const r = { x: Math.min(...xs), y: Math.min(...ys),
                            w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
                // (a path of one rect and nothing else is a rect to clip to)
                pathRect = pathRect === null && !subpaths.length ? r : false;
                return t.rect(x, y, w, h);
            },
            clip(...a) {
                if (pathRect && !subpaths.length) {
                    const x0 = Math.max(pathRect.x, clip ? clip.x : -Infinity);
                    const y0 = Math.max(pathRect.y, clip ? clip.y : -Infinity);
                    const x1 = Math.min(pathRect.x + pathRect.w, clip ? clip.x + clip.w : Infinity);
                    const y1 = Math.min(pathRect.y + pathRect.h, clip ? clip.y + clip.h : Infinity);
                    clip = { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
                }
                return t.clip(...a);
            },
            fillRect(x, y, w, h) {
                const [px, py] = map(x, y);
                const s = k();
                push({ op: 'rect', x: round(px), y: round(py), w: round(w * s), h: round(h * s), fill: fillHex() });
                return t.fillRect(x, y, w, h);
            },
            strokeRect(x, y, w, h) {
                const [px, py] = map(x, y);
                const s = k();
                push({ op: 'rect', x: round(px), y: round(py), w: round(w * s), h: round(h * s),
                       stroke: strokeHex(), width: round(t.lineWidth * s) });
                return t.strokeRect(x, y, w, h);
            },
            beginPath() { subpaths = []; pathRect = null; return t.beginPath(); },
            moveTo(x, y) { subpaths.push([map(x, y).map(round)]); return t.moveTo(x, y); },
            lineTo(x, y) {
                if (!subpaths.length) subpaths.push([]);
                subpaths[subpaths.length - 1].push(map(x, y).map(round));
                return t.lineTo(x, y);
            },
            stroke() {
                const s = k();
                const width = round(t.lineWidth * s), dash = Array.from(t.getLineDash() || []).map(d => round(d * s));
                const stroke = strokeHex();
                for (const points of subpaths) {
                    if (points.length >= 2) push({ op: 'line', points, width, dash, stroke });
                }
                return t.stroke();
            },
            fillText(text, x, y, maxWidth) {
                const [px, py] = map(x, y);
                const f = font();
                push({ op: 'text', text: String(text), x: round(px), y: round(py),
                       size: round(f.size * k()), weight: f.weight,
                       align: t.textAlign || 'left', baseline: t.textBaseline || 'alphabetic',
                       color: fillHex(), rotate: rotation() });
                return maxWidth === undefined ? t.fillText(text, x, y) : t.fillText(text, x, y, maxWidth);
            },
            drawImage(img, ...args) {
                // the binder draws (img, x, y, w, h); the bitmap is taken
                // now, as the offscreen canvas is reused for the next map
                const [x, y, w, h] = args.length >= 5 ? args.slice(4) : args;
                const [px, py] = map(x, y);
                const s = k();
                const id = `img${++imageSeq}`;
                let data = null;
                try {
                    data = typeof img._binderDataUrl === 'string' ? img._binderDataUrl
                        : typeof img.toDataURL === 'function' ? img.toDataURL('image/png') : null;
                } catch (_) {}
                if (data) {
                    images[id] = data;
                    push({ op: 'image', id, x: round(px), y: round(py), w: round(w * s), h: round(h * s) });
                }
                return t.drawImage(img, ...args);
            },
        };
        return new Proxy(t, {
            get(target, k) {
                if (Object.prototype.hasOwnProperty.call(methods, k)) return methods[k];
                const v = target[k];
                return typeof v === 'function' ? v.bind(target) : v;
            },
            set(target, k, v) { target[k] = v; return true; },
        });
    }

    // A context that measures and does nothing else.
    _bDryCtx(measureCtx) {
        if (!this._binderDryProxy || this._binderDryProxyTarget !== measureCtx) {
            this._binderDryProxyTarget = measureCtx;
            this._binderDryProxy = new Proxy(measureCtx, {
                get(t, k) {
                    if (k === 'measureText') return t.measureText.bind(t);
                    const v = t[k];
                    return typeof v === 'function' ? () => {} : v;
                },
                set(t, k, v) { t[k] = v; return true; },
            });
        }
        return this._binderDryProxy;
    }

    // ---- text ---------------------------------------------------------------

    _bFont(size, weight) {
        return `${weight || 400} ${size}px ${FONT}${lrdPaperFonts.list()}, sans-serif`;
    }

    // Text in caps, as a heading prints it - every word but a cable
    // length's unit in a meters show: "STRAND MAP · TAC A · 100 m", never
    // "100 M" (a length reads the same on every paper, app-cable-units.js
    // cableLengthText: the figure, a space, m). A feet show is plain
    // caps - "100'" has nothing to lower.
    _bCaps(text) {
        const t = String(text == null ? '' : text);
        // φ stays lowercase in a heading, as every other figure prints it
        // ("AMPS 3φ", never "AMPS 3Φ" beside the overview's "3φ")
        const up = (x) => x.toUpperCase().replace(/Φ/g, 'φ');
        if (typeof this.cableUnit !== 'function' || this.cableUnit() !== 'm') return up(t);
        const re = /(^|[^\w.])(\d+(?:\.\d+)? m)(?!\w)/g;
        let out = '', last = 0, m;
        while ((m = re.exec(t))) {
            const at = m.index + m[1].length;
            out += up(t.slice(last, at)) + m[2];
            last = at + m[2].length;
        }
        return out + up(t.slice(last));
    }

    _bText(book, text, x, y, o) {
        const ctx = book.ctx;
        const opts = o || {};
        let t = String(text == null ? '' : text);
        if (opts.upper) t = this._bCaps(t);
        let size = opts.size || SZ.cell;
        ctx.font = this._bFont(size, opts.weight);
        // A heading shrinks a little before it is cut: "PANELS" in a narrow
        // column is still "PANELS".
        // (`minSize`: a heading that must never be cut - LENGTH in a crowded
        // table - may go smaller than that)
        // Text measured to fit a column is drawn whole in it: a column
        // painted a hair narrower than it was measured (its width summed
        // in another order) no longer shrinks a heading a pixel (QA
        // beta.5: CIRCUITS at 20 px under 21).
        const room = opts.maxWidth ? opts.maxWidth + 0.5 : 0;
        if (opts.shrink && room) {
            const floor = opts.minSize || 14;
            while (size > floor && ctx.measureText(t).width > room) {
                size -= opts.minSize ? 0.5 : 1;
                ctx.font = this._bFont(size, opts.weight);
            }
        }
        if (room) t = this._bFit(ctx, t, room);
        ctx.fillStyle = opts.color || INK;
        ctx.textAlign = opts.align || 'left';
        ctx.textBaseline = opts.baseline || 'alphabetic';
        ctx.fillText(t, x, y);
        if (book.log && book.page && book.page.painting && opts.log !== false) {
            book.log.texts.push(t);
            if (book.log.textInfo) book.log.textInfo.push({ text: t, size, weight: opts.weight || 400 });
        }
        return t;
    }

    // The width `text` takes drawn by _bText with these options - shrunk
    // and cut as it would be - so a piece drawn beside it (a strand's
    // swatch) can stand with it on a column's middle.
    _bTextWidth(book, text, o) {
        const ctx = book.measureCtx || book.ctx;
        const opts = o || {};
        let t = String(text == null ? '' : text);
        if (opts.upper) t = this._bCaps(t);
        let size = opts.size || SZ.cell;
        ctx.font = this._bFont(size, opts.weight);
        const room = opts.maxWidth ? opts.maxWidth + 0.5 : 0;
        if (opts.shrink && room) {
            while (size > 14 && ctx.measureText(t).width > room) {
                size -= 1;
                ctx.font = this._bFont(size, opts.weight);
            }
        }
        if (room) t = this._bFit(ctx, t, room);
        return ctx.measureText(t).width;
    }

    // Where a base-layout point lands on the page through the sheet's
    // fill scale (book.fill, _bPage) - the very arithmetic the recorder
    // does - so a log entry matches the op it describes; identity at 1.
    _bLogXY(book, x, y) {
        const f = book.fill;
        const round = (v) => Math.round(v * 100) / 100;
        if (!f) return [round(x), round(y)];
        return [round(f.s * x + f.e), round(f.s * y + f.f)];
    }

    _bLogRect(book, r) {
        const [x, y] = this._bLogXY(book, r.x, r.y);
        const s = book.fill ? book.fill.s : 1;
        const round = (v) => Math.round(v * 100) / 100;
        return { x, y, w: round(r.w * s), h: round(r.h * s) };
    }

    // A band's text on its lines (_bTableLines): one where it fits at the
    // cell size, else its " · " pieces packed onto lines that fit, a piece
    // no line holds going on at its words - as many lines as it takes, at
    // the table's one size (QA beta.5, 2026-11-03: a snake's heading was
    // shrunk to 19 px where the next one's was 20, and a band shrank to
    // 18 before it wrapped).
    _bBandLines(book, text, maxWidth, weight = 700) {
        const t = String(text == null ? '' : text);
        const ctxM = book.measureCtx;
        const width = (str) => { ctxM.font = this._bFont(SZ.cell, weight); return ctxM.measureText(str).width; };
        if (!t || width(t) <= maxWidth) return [t];
        const out = [];
        let cur = '';
        for (const piece of t.split(/(?<= ·) /)) {
            const next = cur ? `${cur} ${piece}` : piece;
            if (!cur || width(next) <= maxWidth) { cur = next; continue; }
            out.push(cur);
            cur = piece;
        }
        if (cur) out.push(cur);
        return out.flatMap(line => (width(line) <= maxWidth ? [line]
            : this._bCellLines(book, line, SZ.cell, weight, maxWidth, Infinity, true)));
    }

    // A band's stack (a box and its fiber, a snake's heading) laid into
    // `maxWidth` at the cell size: each text line on as many lines as it
    // takes (_bBandLines), { text, bold } - the stack's first line bold,
    // its own continuation too - and each input group's label wrapped at
    // its words where the group would not fit beside its strands
    // (_bFitGroups). What _bBandStack draws and _bStackLayout measures.
    _bWrapStack(book, list, maxWidth) {
        const groups = this._bFitGroups(book.measureCtx, (list || []).filter(t => t && typeof t === 'object' && t.group)
            .map(t => t.group), maxWidth, SZ.cell);
        let gi = 0;
        const out = [];
        (list || []).forEach((t, k) => {
            if (t && typeof t === 'object' && t.group) { out.push({ group: groups[gi++] }); return; }
            const bold = k === 0;
            for (const line of this._bBandLines(book, t, maxWidth, bold ? 700 : 400)) out.push({ text: line, bold });
        });
        return out;
    }

    // Words onto lines no wider than maxWidth, at most maxLines - the
    // last cut with … where more would follow - measured as _bText draws.
    _bWrap(book, text, size, weight, maxWidth, maxLines) {
        const ctxM = book.measureCtx;
        ctxM.font = this._bFont(size, weight);
        const words = lrdI18n.breaks(String(text == null ? '' : text).split(/\s+/).filter(Boolean));
        const lines = [];
        let cur = '';
        for (const w of words) {
            const t = lrdI18n.join(cur, w);
            if (cur && ctxM.measureText(t).width > maxWidth) { lines.push(cur); cur = lrdI18n.join('', w); }
            else cur = t;
        }
        if (cur) lines.push(cur);
        if (lines.length > maxLines) {
            const keep = lines.slice(0, maxLines);
            keep[maxLines - 1] = this._bFit(ctxM, lrdI18n.joinLines(lines.slice(maxLines - 1)), maxWidth);
            return keep;
        }
        return lines.length ? lines : [''];
    }

    _bFit(ctx, text, maxWidth) {
        if (ctx.measureText(text).width <= maxWidth) return text;
        let t = text;
        // (never through the middle of a character of two halves)
        while (t.length > 1 && ctx.measureText(t + '…').width > maxWidth) t = t.slice(0, /[\udc00-\udfff]$/.test(t) ? -2 : -1);
        return t + '…';
    }

    _bType(type) {
        return this.pullTypeText(type);
    }

    // en-US with thousands separators at any number of decimals
    // ("1,724.4"); toFixed alone printed "1724.4".
    _bNum(n, digits) {
        const v = Number(n);
        if (!Number.isFinite(v)) return '';
        const d = Number.isInteger(digits) && digits > 0 ? digits : 0;
        return (d === 0 ? Math.round(v) : v).toLocaleString('en-US',
            { minimumFractionDigits: d, maximumFractionDigits: d });
    }

    // A pull quantity: a count with thousands separators ("1,517"),
    // anything else as it came.
    _bQty(q) {
        const v = Number(q);
        return q !== null && q !== '' && Number.isFinite(v) ? this._bNum(v, 0) : String(q);
    }

    // A group's or a sheet's name where it runs on from the sheet before.
    _bCont(name) {
        return _t('{name} (cont.)', { name });
    }

    // The names on one sheet, each marked where it runs on.
    _bContNames(groups) {
        return groups.map(g => (g.cont ? this._bCont(g.name) : g.name)).join(', ');
    }

    // The unit a port sits on as a sheet heads it (unitWordFor): "card",
    // "processor", or the catalog's own word for one ("QD").
    _bUnitWord(proc, card = undefined) {
        const word = lrdI18n.english(() => this.unitWordFor(proc, card));
        return word === 'card' ? _t('card') : word === 'processor' ? _t('processor') : word;
    }

    // The word between an input and its box in the paper's language (" on "),
    // and whether the box is said first.
    _bOnWord() {
        const m = /\{(input|box)\}(.+)\{(?:input|box)\}/.exec(_t('{input} on {box}'));
        return m ? { word: m[2], boxFirst: m[1] === 'box' } : { word: '', boxFirst: false };
    }

    // ---- tables: lines, the packer, the layout ------------------------------

    // A cell split at the separators it is written with - ", " between the
    // members of a list, " · " between the things a cell says - each piece
    // keeping its own separator, so a line that continues ends in the comma
    // that says so.
    // A `words` column (a cable with its kind in brackets, a copper run's
    // warning) wraps between any two words instead.
    _bCellPieces(text, words) {
        const s = String(text == null ? '' : text);
        // 'on': "X1 on XD S1 A" breaks only after its " on " - a box's
        // name is never split, and the column asks for the name whole. A
        // language that says the box first ("XD S1 Aの" / "X1") breaks at
        // the last such word: the one before may be the name's own
        if (words === 'on') {
            const on = this._bOnWord();
            const at = on.boxFirst ? s.lastIndexOf(on.word) : s.indexOf(on.word);
            const cut = at < 0 || !on.word ? 0 : at + on.word.length;
            return cut && cut < s.length ? [s.slice(0, cut), s.slice(cut)] : [s];
        }
        // never break before a " · " - its dot stays with the word it
        // follows - nor between a number and its unit ("30 m", "400 A"),
        // so a length in stock pieces ("50 m+20 m") stays whole, nor
        // either side of a "×" ("16 × 16", "28× 2fer"), nor between a
        // name and its number ("Sending" / "Card 1", never "Sending Card" /
        // "1")
        if (words) {
            const out = [];
            for (const w of s.split(/(?<= )(?<!\d )(?<!× )(?!· )|(?<=\d )(?!· )(?!× )(?!(?:m|ft|A|V|W|kW|kVA)(?!\w))/)) {
                if (!w) continue;
                const last = out.length - 1;
                if (last >= 0 && /^\d+$/.test(w.trim()) && /[A-Za-z] $/.test(out[last])) out[last] += w;
                else out.push(w);
            }
            return out.flatMap(lrdI18n.pieces);
        }
        const out = [];
        let cur = '';
        for (let i = 0; i < s.length; i++) {
            cur += s[i];
            if ((s[i] === ',' || s[i] === '·') && s[i + 1] === ' ') {
                out.push(cur + ' ');
                cur = '';
                i++;
            }
        }
        if (cur) out.push(cur);
        return out;
    }

    // A LIST CELL onto lines: as many of its members per line as the column
    // holds, up to maxLines, and where more are left the last line SAYS HOW
    // MANY ("S1-3-1, S1-3-2, +14 more") - a circuit name cut in half on a
    // pull sheet is worse than useless (2026-09-09). Never returns a cut
    // string, so nothing ends in an ellipsis.
    // A WORDS cell never folds (owner, 2026-10-22): a name, a cable, a
    // length takes as many lines as it needs - "STAGE LEFT DISTRO 1-1"
    // printed "STAGE / LEFT +1 more", a fiber's "(duplex) no length"
    // went under "+2 more". And a list member too wide for a line on its
    // own wraps at its words rather than being cut ("SR DISTRO B →
    // WALL A" in LABEL); the fold counts members, never pieces of one.
    // `hard`: maxLines is the count to keep, a long member's extra lines
    // included (the draw pass, held to the lines its row was measured at:
    // adding a member's extra lines a second time printed more lines than
    // the row had and no fold, the leftovers squeezed into the last).
    // A member too wide for a line goes on at its words on lines of its
    // own, at the cell's own size - never two names on one line, never a
    // break beside a range's "…" ("CVT10-1 … 10-10"). It no longer shrinks
    // onto one line first (QA round 3, 2026-11-03: a card's BACKUP cell
    // printed its first line small and the rest full size). The fold shows
    // whole members only: a member it would cut is left out and counted in
    // "+N more".
    // The lines a plain list cell (`list: true`, a pull sheet's LABEL) may
    // take: every member of a short list, LIST_WHOLE names or fewer, so a
    // crew reads each name (release QA, 2026-12-03: four screens printed
    // "IMAG SR-1, IMAG SR-2, IMAG SR-5, +1 more"); a longer list, or one
    // the pull list already folded to its own "+N more", LIST_LINES and
    // then how many more.
    _bListCap(text) {
        const pieces = this._bCellPieces(String(text == null ? '' : text).trim(), false);
        const folded = this.pullMoreCount(pieces[pieces.length - 1]) !== null;
        return !folded && pieces.length <= LIST_WHOLE ? Math.max(LIST_LINES, pieces.length) : LIST_LINES;
    }

    _bCellLines(book, text, size, weight, maxWidth, maxLines, words, hard) {
        const ctxM = book.measureCtx;
        const font = this._bFont(size, weight);
        ctxM.font = font;
        const s = String(text == null ? '' : text).trim();
        const fits = (t) => ctxM.measureText(t).width <= maxWidth;
        if (!s || fits(s)) return [s];
        const pieces = this._bCellPieces(s, words);
        const join = (list) => list.join('').trim();
        if (words) {
            const rows = [];
            let cur = [];
            for (const p of pieces) {
                if (cur.length && !fits(join(cur.concat(p)))) { rows.push(cur); cur = [p]; }
                else cur.push(p);
            }
            if (cur.length) rows.push(cur);
            return rows.map(join);
        }
        // a member's words, a range "A … B" held as one, and a name's
        // number held to its word: "backs up Card 1" wraps as "backs up" /
        // "Card 1", never "backs up Card" / "1" (since QA round 3 retired
        // the shrink onto one line, a card's BACKUP cell wraps here)
        const wordsOf = (p) => {
            const out = [];
            for (const w of this._bCellPieces(p, true)) {
                const last = out.length - 1;
                if (last >= 0 && (w.trim() === '…' || out[last].trim().endsWith('…'))) out[last] += w;
                else if (last >= 0 && /^\d+$/.test(w.trim()) && /[A-Za-z] $/.test(out[last])) out[last] += w;
                else out.push(w);
            }
            // a range no line holds breaks after its "…" (nothing in a
            // table shrinks to fit, _bColWidths)
            return out.flatMap(w => (/ … /.test(w) && !fits(w.trim())
                ? w.split(/(?<=… )/).filter(Boolean) : [w]));
        };
        // every member as its lines, packed in order: members that fit a
        // line share lines; a member that does not has lines of its own
        const lines = [];             // { text: [pieces], m: [member idx], open }
        let extra = 0;
        pieces.forEach((p, m) => {
            const last = lines[lines.length - 1];
            if (fits(p.trim())) {
                if (last && last.open && fits(join(last.text.concat(p)))) {
                    last.text.push(p);
                    last.m.push(m);
                } else lines.push({ text: [p], m: [m], open: true });
                return;
            }
            const own = [];
            for (const w of wordsOf(p)) {
                const cur = own[own.length - 1];
                if (cur && fits(join(cur.concat(w)))) cur.push(w);
                else own.push([w]);
            }
            own.forEach(t => lines.push({ text: t, m: [m], open: false }));
            extra += own.length - 1;
        });
        const cap = hard ? maxLines : maxLines + extra;
        if (lines.length <= cap) return lines.map(l => join(l.text));
        // the first k members, whole, then "+N more" - on the last line
        // where it fits there, else on a line of its own. A list that
        // already ends in its own "+N more" (a long pull label,
        // _pullCompressNames) counts those N among the members left out.
        const owed = this.pullMoreCount(pieces[pieces.length - 1]);
        const more = owed !== null ? owed - 1 : 0;
        for (let k = pieces.length - 1; k >= 1; k--) {
            const end = lines.findIndex(l => l.m[0] >= k);
            const kept = (end < 0 ? lines : lines.slice(0, end)).map(l => {
                const at = l.m.findIndex(m => m >= k);
                return at < 0 ? l.text : l.text.slice(0, at);
            }).filter(t => t.length).map(join);
            if (kept.length > cap) continue;
            const tag = this.pullMoreText(pieces.length - k + more);
            const lastLine = kept[kept.length - 1];
            if (fits(`${lastLine} ${tag}`)) {
                return [...kept.slice(0, -1), `${lastLine} ${tag}`];
            }
            if (kept.length < cap) return [...kept, tag];
        }
        return lines.map(l => join(l.text));
    }

    // A PLAIN CELL that will not fit its column on one line, onto lines at
    // its words, so nothing that could wrap is cut (owner, 2026-10-22:
    // "Edison → po…" in a distro's TYPE, SCREENS narrowed by NAME, circuit
    // names - "prefer wrapping to cutting") - at the table's one size,
    // never shrunk first (QA beta.5, 2026-11-03: "Sending Card 1" printed
    // at 5 pt in a column of 8.6). A cell that says two things - the data
    // sheet's HOME RUN, "SR Primary 150' / SR Backup 150'" - breaks at its
    // " / " first, THE SEPARATOR STAYING ON THE FIRST LINE: two ends
    // stacked with the " / " dropped read as one thing said twice (the
    // live show A binder's HOME RUN column, 2026-09-09). null where the
    // cell stands on one line, or is one word.
    _bPlainLines(book, text, weight, maxWidth) {
        const s = String(text == null ? '' : text).trim();
        if (!s || (!/\s/.test(s) && lrdI18n.pieces(s).length < 2)) return null;
        const ctxM = book.measureCtx;
        ctxM.font = this._bFont(SZ.cell, weight);
        if (ctxM.measureText(s).width <= maxWidth) return null;
        const parts = s.split(' / ');
        const lines = parts.length === 2
            ? [`${parts[0]} /`, parts[1]].flatMap(p => this._bCellLines(book, p, SZ.cell, weight, maxWidth, Infinity, true))
            : this._bCellLines(book, s, SZ.cell, weight, maxWidth, Infinity, true);
        return lines.length > 1 ? lines : null;
    }

    // The columns' widths inside the column this block is MEASURED in: the
    // declared fractions, except that a column whose heading or whose
    // widest cell would be cut takes the room its neighbors are not using
    // - "CIRCUITS" printed "CIRC…" in the Screens table's six columns while
    // SCREEN sat half empty beside it (2026-09-09). Nothing is ever taken
    // below what its own content needs, so a table that already fits is
    // laid out exactly as it was. A list column asks only for its heading:
    // its list wraps and says how many more - unless the table asks for
    // its lists `whole` and the width holds every one of them on one line
    // (the pull sheet's columns, sized to their content), when a list
    // column asks for its widest list.
    //
    // A column that BORROWS (`borrow`: the cable tables' LENGTH, its old
    // heading "len" the value) is laid out as it was under its old heading,
    // so every other column keeps the width - and the wrapping - it had;
    // then it takes the room its whole heading needs from the spare of
    // the columns that LEND (`lend`: CABLE and QTY, whose text never wraps
    // or changes with their width), and past what they can spare, from
    // any column's room beyond its own content - never below it, so no
    // other cell changes. Where a crowded table has no room left anywhere
    // the heading shrinks to fit (`minSize`, _bText) - smaller,
    // never cut (owner, 2026-10-18: "LEN" → "LENGTH", widened as needed so
    // it is not truncated).
    //
    // ONE TYPE SIZE (QA beta.5, 2026-11-03: a box's band printed at 11.3 pt
    // beside one at 9.4, "Sending Card 1" at 5 pt, AT THE PROCESSOR at 5
    // pt under a 7.6 pt heading row): nothing in a table shrinks to fit
    // its column any more. A cell or a heading that does not fit WRAPS at
    // its words, and where the table cannot give every column its
    // content on one line, the room goes first to what cannot wrap - a
    // heading's widest word, a cell's widest word, a strand with its
    // swatch, an input's narrowest group (_bColNeeds' `least`) - then to
    // the cells (each list member, each plain cell on one line), and only
    // then to the headings on one line: a heading wrapping onto a second
    // line costs one line, a cell wrapping costs one in every row
    // (_bShareWidths).
    _bColWidths(book, cols, rows, width, padX, o = {}) {
        if (cols.some(c => c.borrow)) return this._bBorrowWidths(book, cols, rows, width, padX, o);
        const fr = cols.reduce((s, c) => s + (c.w || 1), 0) || 1;
        const px = cols.map(c => (c.w || 1) / fr * width);
        const sum = (a) => a.reduce((x, y) => x + y, 0);
        let need = this._bColNeeds(book, cols, rows, padX);
        if (o.whole) {
            const lists = this._bColNeeds(book, cols, rows, padX, true);
            if (sum(lists) <= width) need = lists;
        }
        // (an input column's groups wrap their labels before a cell wraps)
        const least = this._bColNeeds(book, cols, rows, padX, false, true);
        const heads = this._bColNeeds(book, cols, [], padX, false, true);
        const cells = this._bColNeeds(book, cols.map(c => ({ ...c, title: '' })), rows, padX)
            .map((n, i) => (cols[i].inputs ? least[i] : Math.max(n, heads[i])));
        return this._bShareWidths(px, [least, cells, need]);
    }

    // The columns' widths from their shares `px`. Where the width holds
    // every column's need (the last of `tiers`), each column that wants
    // more than its share takes it from the columns with room past theirs,
    // exactly as it always was. Where it does not, the columns short of a
    // tier are lifted to it tier by tier - every column to its first tier
    // (what it cannot do without: `least`, what wraps no further) before
    // any to its second, and so on - each lift taken from the columns'
    // room above their highest tier first, then above the next one down,
    // never below the tier being lifted to; past that a first tier wider
    // than the table is left short (the one case where something still
    // shrinks).
    _bShareWidths(px, tiers) {
        const sum = (a) => a.reduce((x, y) => x + y, 0);
        const need = tiers[tiers.length - 1];
        if (sum(need) <= sum(px) + 0.5) {
            const want = px.map((p, i) => Math.max(0, need[i] - p));
            const give = px.map((p, i) => Math.max(0, p - need[i]));
            const wantAll = sum(want), giveAll = sum(give);
            if (wantAll <= 0.5 || giveAll <= 0.5) return px.slice();
            const move = Math.min(wantAll, giveAll);
            return px.map((p, i) => p + move * (want[i] / wantAll) - move * (give[i] / giveAll));
        }
        // each tier at least the one under it
        const lv = [];
        tiers.forEach((t, k) => lv.push(t.map((v, i) => Math.max(v, k ? lv[k - 1][i] : 0))));
        const W = px.slice();
        for (let r = 0; r < lv.length; r++) {
            for (let d = lv.length - 1; d >= r; d--) {
                const want = W.map((w, i) => Math.max(0, lv[r][i] - w));
                const wantAll = sum(want);
                if (wantAll <= 0.01) break;
                const give = W.map((w, i) => Math.max(0, w - lv[d][i]));
                const giveAll = sum(give);
                if (giveAll <= 0.01) continue;
                const m = Math.min(wantAll, giveAll);
                for (let i = 0; i < W.length; i++) W[i] += m * want[i] / wantAll - m * give[i] / giveAll;
            }
        }
        return W;
    }

    // The columns as they were before a borrowing column's heading grew
    // (_bColWidths): its old heading in its place.
    _bUnborrowed(cols) {
        return cols.map(c => {
            if (!c.borrow) return c;
            const { borrow, ...rest } = c;
            return { ...rest, title: borrow };
        });
    }

    _bBorrowWidths(book, cols, rows, width, padX, o) {
        const was = this._bUnborrowed(cols);
        const W = this._bColWidths(book, was, rows, width, padX, o);
        // each column's content as the layout measured it: a `whole`
        // table's lists on one line where the width holds them all
        const sum = (a) => a.reduce((x, y) => x + y, 0);
        let needWas = this._bColNeeds(book, was, rows, padX);
        if (o.whole) {
            const lists = this._bColNeeds(book, was, rows, padX, true);
            if (sum(lists) <= width) needWas = lists;
        }
        const ctxM = book.measureCtx;
        cols.forEach((c, i) => {
            if (!c.borrow) return;
            const head = (size) => {
                ctxM.font = this._bFont(size, 700);
                // (rounded up: a hair short of it shrank LENGTH to 20.5 px)
                return Math.ceil(ctxM.measureText(this._bCaps(c.title || '')).width) + padX * 2;
            };
            const take = (want, from) => {
                const spare = from.map(j => Math.max(0, W[j] - needWas[j]));
                const all = spare.reduce((a, b) => a + b, 0);
                const got = Math.min(want, all);
                if (got <= 0) return 0;
                from.forEach((j, k) => { W[j] -= got * spare[k] / all; });
                W[i] += got;
                return got;
            };
            // the lenders first, then any column's room beyond its content
            for (const from of [cols.map((d, j) => (d.lend ? j : -1)).filter(j => j >= 0),
                                cols.map((d, j) => j).filter(j => j !== i)]) {
                const want = Math.max(needWas[i], head(SZ.th)) - W[i];
                if (want > 0.5) take(want, from);
            }
            // and past that, from the columns that WRAP (CABLE at its
            // words, LABEL at its members, a plain cell at its words),
            // down to their widest word: a heading shrunk to 10 px on a
            // Letter pull page is not readable (owner, 2026-10-22: "widen
            // or wrap"); a cell that wraps loses nothing, and a heading
            // keeps the others' size (QA beta.5: LENGTH at 20.5 px)
            const want = head(SZ.th) - W[i];
            if (want > 0.5) {
                const pieces = this._bColNeeds(book, was, rows, padX, false, true);
                const from = cols.map((d, j) => (j !== i && !d.tick && !d.parts && !d.inputs && !d.swatch ? j : -1))
                    .filter(j => j >= 0);
                const spare = from.map(j => Math.max(0, W[j] - pieces[j]));
                const all = spare.reduce((a, b) => a + b, 0);
                const got = Math.min(want, all);
                if (got > 0) {
                    from.forEach((j, k) => { W[j] -= got * spare[k] / all; });
                    W[i] += got;
                }
            }
        });
        return W;
    }

    // What each column needs so nothing in it is cut: its heading, its
    // widest cell - or, in a column that wraps, its widest piece (its
    // widest whole list where `whole`). `least`: the narrowest it can be
    // with nothing shrunk or cut, everything that wraps wrapped - its
    // heading's widest word, a plain cell's widest word, an input's
    // narrowest group (_bGroupLeastW).
    _bColNeeds(book, cols, rows, padX, whole = false, least = false) {
        const ctxM = book.measureCtx;
        const widest = (text) => this._bCellPieces(String(text), true)
            .reduce((m, p) => Math.max(m, ctxM.measureText(p.trim()).width), 0);
        return cols.map((c, i) => {
            if (c.tick) return 24 + padX * 2;
            // a heading wraps at its words (_bTableLines), never shrinks
            ctxM.font = this._bFont(SZ.th, 700);
            let n = !c.title ? 0
                : (least ? widest(this._bCaps(c.title)) : ctxM.measureText(this._bCaps(c.title)).width) + padX * 2;
            ctxM.font = this._bFont(SZ.cell, 400);
            for (const r of rows) {
                if (r.band !== undefined) continue;
                const cell = (r.cells || [])[i];
                if (cell == null || cell === '') continue;
                // A list column asks for its WIDEST MEMBER, not for the whole
                // list: the list wraps, but a member that will not fit a line
                // has nowhere to go and would be cut ("28× 2fer" in the
                // Screens table's SHARED column).
                const groups = c.inputs && r.inputs && r.inputs[i];
                if (groups && groups.length) {
                    // an input column asks for its widest group whole:
                    // the column's label width, then the widest strand -
                    // at least, each group's label wrapped at its words
                    n = Math.max(n, (least ? groups.reduce((m, g) => Math.max(m,
                        this._bGroupLeastW(ctxM, g, SZ.cell)), 0) + GROUP_PAD * 2
                        : this._bInputsNeed(book, rows, i)) + padX * 2);
                    ctxM.font = this._bFont(SZ.cell, 400);
                    continue;
                }
                const parts = c.parts && r.parts && r.parts[i];
                if (parts && parts.length) {
                    // a strand list asks for its widest strand, swatch and all
                    for (const p of this._bPartPieces(parts)) {
                        n = Math.max(n, ctxM.measureText(p.text).width + padX * 2
                            + (p.swatch ? SWATCH_W : 0));
                    }
                } else if (c.list && least) {
                    // a list member too wide for a line wraps at its words
                    // (_bCellLines), a range "A … B" breaking after its "…";
                    // a box said first, with its "の" or "의", stands whole
                    const own = c.words === 'on' && this._bOnWord().boxFirst ? this._bCellPieces(cell, 'on') : null;
                    n = Math.max(n, (own ? own.reduce((m, p) => Math.max(m, ctxM.measureText(p.trim()).width), 0)
                        : widest(cell)) + padX * 2);
                } else if (c.list && (whole || c.asksWhole)) {
                    // (`asksWhole`: a list column that asks for its cell on
                    // one line, the way a plain column does, and wraps only
                    // where the table cannot give it that - the pull
                    // tables' CABLE, the distro table's NAME)
                    n = Math.max(n, ctxM.measureText(String(cell).trim()).width + padX * 2);
                } else if (c.list) {
                    for (const piece of this._bCellPieces(cell, c.words)) {
                        n = Math.max(n, ctxM.measureText(piece.trim()).width + padX * 2);
                    }
                } else if (least && !c.swatch) {
                    // a plain cell wraps at its words (_bPlainLines)
                    n = Math.max(n, widest(cell) + padX * 2);
                } else {
                    n = Math.max(n, ctxM.measureText(String(cell)).width + padX * 2
                        + (c.swatch && r.swatch ? SWATCH_W : 0));
                }
            }
            return n;
        });
    }

    // A table as a list of LINES - a title, a heading, then bands and rows -
    // each knowing its height and how to draw itself at (x, y, w). The
    // packer below lays a block's lines into columns, the head lines
    // repeated wherever a block continues.
    //   spec = { title, note?, width, groups?, cols: [{ title, w, align, tick, list, swatch, rule }],
    //            rows: [ { band: 'text' } | { band: '', halves: [[line, ...], ...] }
    //                    | { cells: [...], bold?, swatch? } ] }
    // `groups` - [{ title, from, to }] - is a heading over a run of
    // columns (the data sheet's PRIMARY and BACKUP halves); a `rule`
    // column draws a vertical rule at its left edge, down the heading and
    // every row, so the halves read as two; a band with `halves` states
    // each group's own unit over its columns, a line each (the box, then
    // its fiber), side by side in one band.
    // A `swatch` column paints the row's swatch ({ base, tracer } - a fiber
    // strand's color and its tracer stripe) in front of its text. A `parts`
    // column paints a swatch in front of EACH strand of the cell where the
    // row carries them - `parts: { [col]: [{ text, swatch? }, ...] }`, the
    // cell's text being those texts joined with " · " - wrapping between
    // strands as a list does; a row without them reads as a list cell.
    // A `words` list column wraps between words rather than at " · ".
    // `titleShrink` lets a long title shrink a little rather than be cut.
    // `whole` (the pull sheet's tables) gives a list column the room for
    // its widest list on one line wherever the width holds them all.
    // Nothing in a table shrinks (_bColWidths): a heading, a cell, a band
    // too wide for its room wraps at its words.
    // `width` is the column the block is measured in (COL_W unless the
    // sheet's columns are another size) - a row that has to wrap knows its
    // height there, and a wider column at paint time simply wraps looser.
    // EVERY column stands its heading and its cells on its middle (owner,
    // 2026-10-18: "center every column in every binder table") - a wrapped
    // list each line, a strand list each line with its swatch, an input
    // column its outlined groups, the tick its box; a column's `align` is
    // no longer read. A band over a run of rows still reads from the
    // table's left edge: it heads the table, it is not a column.
    //
    // `fit` (the data sheet's Ports table): every column its CONTENT'S
    // width - its heading or its widest cell, and a band at least its
    // band's (_bFitColWidths) - and the table as wide as that, never
    // stretched across the column it sits in: at fixed shares OUTPUT ran
    // far wider than "S1 A · 1" and HOME RUN's "25'" sat stranded at the
    // left of a wide column (owner, 2026-10-18: "the non centered home
    // runs, and the waste of space in the same table … sizing it
    // dynamically"). Past `width` the columns share it by their needs.
    // The lines carry `naturalW`, the width the table takes.
    _bTableLines(book, spec) {
        const cols = spec.cols || [];
        const padX = 12;
        let mW = spec.width || COL_W;
        let W, grown = 0;
        if (spec.fit) {
            const need = this._bFitColWidths(book, spec, padX);
            const total = need.reduce((a, b) => a + b, 0);
            // `growTo`: how far past `width` the table may grow before it
            // wraps - a cell that used to shrink to stay inside `width`
            // takes the room instead, where the sheet has it
            mW = Math.max(mW, Math.min(total, spec.growTo || 0));
            if (total <= mW) W = need;
            else {
                // past that every column keeps what it cannot do without,
                // its cells and its bands wrapped (`least`), and the rest
                // of the room goes where it keeps most on one line - a
                // band too, which wraps at its " · " rather than shrinking
                // (QA beta.5: SNAKE A's heading at 19 px, B's at 20)
                const least = this._bFitColWidths(book, spec, padX, true).map((n, i) => Math.min(n, need[i]));
                const low = least.reduce((a, b) => a + b, 0);
                const room = Math.max(0, mW - low), want = total - low;
                W = low <= mW ? least.map((n, i) => n + (want > 0 ? room * (need[i] - n) / want : 0))
                    : least.map(n => n * mW / low);
            }
            mW = Math.min(total, mW);
        } else {
            // a table whose cells and headings cannot stand in `width` even
            // wrapped as far as they go grows to hold them (`minW`, read by
            // the sheet's columns, _bBlockMinW) rather than shrink them
            const least = this._bColNeeds(book, cols, spec.rows || [], padX, false, true)
                .reduce((a, b) => a + b, 0);
            if (least > mW + 0.5) grown = mW = Math.ceil(least);
            // ...and a band - a multi and its run, a unit - a little too
            // long for the table (up to BAND_GROW of its width) stands on
            // one line, the table growing to hold it, rather than wrap: it
            // used to shrink to 18 px; wrapped, a Letter power sheet's six
            // bands each took a second line and the map lost its room. A
            // band longer than that wraps - a table grown far wider sets
            // every sheet's type smaller.
            const ctxB = book.measureCtx;
            ctxB.font = this._bFont(SZ.cell, 700);
            const band = (spec.rows || []).reduce((m, r) => (typeof r.band === 'string' && r.band
                ? Math.max(m, ctxB.measureText(r.band).width + (r.sub ? 22 : 0) + padX * 2) : m), 0);
            if (band > mW + 0.5 && band <= mW * BAND_GROW) grown = mW = Math.ceil(band);
            W = this._bColWidths(book, cols, spec.rows || [], mW, padX, { whole: !!spec.whole });
        }
        // a fitted table is drawn at its own width in a wider column
        const tableW = (w) => (spec.fit ? Math.min(w, mW) : w);
        // NARROWER THAN IT WAS MEASURED (a map sheet laid with its tables at
        // their own width, _bMapLayout): never under `naturalW`, where every
        // cell and band stands on one line, so the rows keep their measured
        // heights; the columns are shared out afresh at that width, every
        // list whole, rather than scaled down - scaled, a column given room
        // past its content at the measured width could lend none of it and
        // a narrow one would cut its cells.
        const narrow = new Map();
        const widthsAt = (w) => {
            if (spec.fit || !(w < mW - 0.5) || !(lines.naturalW > 0)) return null;
            const key = Math.round(w * 100);
            if (!narrow.has(key)) {
                narrow.set(key, this._bColWidths(book, cols, spec.rows || [], Math.max(w, lines.naturalW), padX,
                                                 { whole: true }));
            }
            return narrow.get(key);
        };
        const layout = (w) => {
            const Wn = widthsAt(w);
            const k = Wn ? 1 : w / mW;
            let x = 0;
            return cols.map((c, i) => {
                const cw = (Wn || W)[i] * k;
                // every column stands on its middle, its heading and its
                // cells (owner, 2026-10-18: "center every column in every
                // binder table")
                const out = { x, w: cw, align: 'center', tick: !!c.tick };
                x += cw;
                return out;
            });
        };
        // where a column's text stands: its middle
        const anchor = (c, x) => x + c.x + c.w / 2;
        // A STRAND COLUMN'S ONE LEFT EDGE (owner, 2026-10-20: "i would like
        // it all to be centered but the color/number to all match in the X
        // coordinate"): the strand map's STRAND and FIBER CONNECTIONS' AT
        // THE PROCESSOR / AT THE BREAKOUT stand as one block on the column's
        // middle, as wide as the column's widest strand, and every line
        // starts at the block's left edge - the swatches (or the numbers,
        // on a cable labeled by number) in one line down the column. Each
        // line centered on its own used to set every swatch at a different x.
        const strandBlock = new Map();
        const strandBlockW = (i) => {
            if (strandBlock.has(i)) return strandBlock.get(i);
            const ctxM = book.measureCtx;
            let w = 0;
            for (const r of spec.rows || []) {
                if (r.band !== undefined) continue;
                const weight = r.bold ? 700 : 400;
                const parts = cols[i].parts && r.parts && r.parts[i];
                if (parts && parts.length) {
                    ctxM.font = this._bFont(SZ.cell, weight);
                    for (const piece of this._bPartPieces(parts)) {
                        w = Math.max(w, (piece.swatch ? SWATCH_W : 0) + ctxM.measureText(piece.text).width);
                    }
                } else if (cols[i].swatch) {
                    const cell = (r.cells || [])[i];
                    if (cell == null || cell === '') continue;
                    w = Math.max(w, (r.swatch ? SWATCH_W : 0) + this._bTextWidth(book, cell,
                        { size: SZ.cell, weight: r.swatch ? 700 : weight }));
                }
            }
            strandBlock.set(i, w);
            return w;
        };
        const lines = [];
        if (spec.title) {
            lines.push(lines.titleLine = { h: H4_H, head: true, draw: (ctx, x, y, cw) => {
                const w = tableW(cw);
                this._bText(book, spec.title, x, y + 30,
                            { size: SZ.h4, weight: 700, upper: true, maxWidth: w,
                              shrink: !!spec.titleShrink });
                ctx.fillStyle = RULE;
                ctx.fillRect(x, y + H4_H - 6, w, 2);
            } });
        }
        // `note`: one line of the table's own text under its title ("Also
        // on BK RACK"), repeated with the head where the block continues.
        if (spec.note) {
            lines.push({ h: ROW_H, head: true, draw: (ctx, x, y, cw) => {
                const w = tableW(cw);
                this._bText(book, spec.note, x, y + 27,
                            { size: SZ.cell, weight: 400, maxWidth: w });
            } });
        }
        const groups = spec.groups || [];
        const spanOf = (L, g) => ({ x: L[g.from].x, w: L[g.to].x + L[g.to].w - L[g.from].x });
        const rules = (ctx, L, x, y, h) => {
            cols.forEach((c, i) => {
                if (!c.rule || !L[i]) return;
                ctx.fillStyle = RULE;
                ctx.fillRect(x + L[i].x - 1, y, 2, h);
            });
        };
        if (groups.length) {
            lines.push({ h: TH_H, head: true, draw: (ctx, x, y, cw) => {
                const w = tableW(cw);
                const L = layout(w);
                for (const g of groups) {
                    const sp = spanOf(L, g);
                    this._bText(book, g.title, x + sp.x + sp.w / 2, y + 28,
                                { size: SZ.th, weight: 700, upper: true, align: 'center',
                                  maxWidth: sp.w - padX * 2, shrink: true });
                    ctx.fillStyle = RULE;
                    ctx.fillRect(x + sp.x + (g.from ? 6 : 0), y + TH_H - 4, sp.w - (g.from ? 6 : 0), 2);
                }
            } });
        }
        // A HEADING NEVER CUT AND NEVER SHRUNK (QA beta.5, 2026-11-03: AT
        // THE PROCESSOR at 5 pt beside OUTPUT at 7.6): one too wide for its
        // column wraps at its words, the heading row as tall as its
        // tallest, every heading standing on the row's foot. Only a single
        // word no column can hold still goes smaller (LENGTH in a crowded
        // table, `borrow` - "smaller, never cut", 2026-10-18).
        const headOf = (c, hw) => this._bCellLines(book, this._bCaps(c.title || ''), SZ.th, 700, hw, Infinity, true);
        const heads = cols.map((c, i) => (c.tick ? [''] : headOf(c, W[i] - padX * 2)));
        const headN = Math.max(1, ...heads.map(l => l.length));
        const thH = TH_H + (headN - 1) * TH_LINE;
        const th = { h: thH, head: true, draw: (ctx, x, y, cw) => {
            const w = tableW(cw);
            const L = layout(w);
            rules(ctx, L, x, y, thH);
            cols.forEach((c, i) => {
                if (c.tick) return;
                const ax = anchor(L[i], x);
                const hw = L[i].w - padX * 2;
                // (wider than it was measured, it may need fewer lines)
                let ls = Math.abs(hw - (W[i] - padX * 2)) < 0.5 ? heads[i] : headOf(c, hw);
                if (ls.length > headN) ls = [...ls.slice(0, headN - 1), lrdI18n.joinLines(ls.slice(headN - 1))];
                const o = { size: SZ.th, weight: 700, align: L[i].align, maxWidth: hw, shrink: true,
                            ...(c.borrow ? { minSize: 8 } : {}) };
                const top = y + 28 + (headN - ls.length) * TH_LINE;
                if (ls.length === 1) { this._bText(book, ls[0], ax, top, o); return; }
                const drawn = ls.map((t, k) => this._bText(book, t, ax, top + k * TH_LINE, { ...o, log: false }));
                // logged as ONE text, the whole heading, as a wrapped cell is
                if (book.log && book.page && book.page.painting) {
                    book.log.texts.push(drawn.join(' '));
                    if (book.log.textInfo) book.log.textInfo.push({ text: drawn.join(' '), size: SZ.th, weight: 700 });
                }
            });
            ctx.fillStyle = RULE;
            ctx.fillRect(x, y + thH - 4, w, 4);
        } };
        // `bandsLead`: the band over a run of rows - the unit and its fiber,
        // the multi and its run - reads ABOVE the column headings, which
        // follow it under every band (2026-09-26: "should put XD and fiber
        // info above where it says port and home runs etc reads werid
        // otherwise" / "same with distros"). A column the table runs on
        // into starts with the headings again (`contHeads`); a band and its
        // headings are never left at the foot of a column over nothing.
        const lead = !!spec.bandsLead;
        const topBand = (r) => r.band !== undefined && !r.sub;
        const underBand = { ...th, head: false, band: true };
        if (!lead || !(spec.rows || []).length || !topBand(spec.rows[0])) lines.push(th);
        // An input column's groups, each label wrapped at its words where
        // its group would not fit the column beside its strands
        // (_bFitGroups) - every row's together, so the strands stand in one
        // column down the table as they always did.
        const rows = (spec.rows || []).slice();
        cols.forEach((c, i) => {
            if (!c.inputs) return;
            const at = [];
            rows.forEach((r, k) => { if (r.inputs && r.inputs[i] && r.inputs[i].length) at.push(k); });
            if (!at.length) return;
            const fitted = this._bFitGroups(book.measureCtx, at.flatMap(k => rows[k].inputs[i]),
                                            W[i] - padX * 2, SZ.cell);
            let n = 0;
            for (const k of at) {
                const mine = fitted.slice(n, n + rows[k].inputs[i].length);
                n += mine.length;
                rows[k] = { ...rows[k], inputs: { ...rows[k].inputs, [i]: mine } };
            }
        });
        for (const r of rows) {
            if (r.halves || r.lines) {
                // A sub-band in halves (each half's snake) keeps the
                // sub-band's look: set in, no fill, a thin rule. A band of
                // `lines` is one stack across the whole width (a unit and
                // its fiber strand by strand, on a sheet with no halves).
                const sub = !!r.sub;
                const ind = sub ? 22 : 0;
                // each stack wrapped into the room it is measured in - the
                // whole width, or its half's columns - at the one size
                // (_bWrapStack); a wider column at paint time only has room
                // to spare
                const stackL = r.lines ? this._bWrapStack(book, r.lines, mW - ind - padX * 2) : null;
                const stackH = (r.halves || []).map((half, j) => (groups[j]
                    ? this._bWrapStack(book, half, W.slice(groups[j].from, groups[j].to + 1)
                        .reduce((a, b) => a + b, 0) - ind - padX * 2) : half));
                // a group stands on its lines and its gap (_bStackLayout)
                const tall = (list) => { const L = this._bStackLayout(list); return (L.lines - 1) * LIST_H + L.extra; };
                const h = BAND_H + (stackL ? tall(stackL) : stackH.reduce((m, half) => Math.max(m, tall(half)), 0));
                lines.push({ h, band: true, level: sub ? 'sub' : 'top', draw: (ctx, x, y, cw) => {
                    const w = tableW(cw);
                    const L = layout(w);
                    if (book.meta.palette === 'printer') {
                        ctx.fillStyle = INK;
                        ctx.fillRect(x + ind, y + 2, w - ind, sub ? 2 : 3);
                    } else if (!sub) {
                        ctx.fillStyle = BAND_BG;
                        ctx.fillRect(x, y, w, h - 4);
                    }
                    rules(ctx, L, x, y, h);
                    if (stackL) this._bBandStack(book, stackL, x + ind + padX, y + 31, w - ind - padX * 2);
                    stackH.forEach((half, j) => {
                        const g = groups[j];
                        if (!g) return;
                        const sp = spanOf(L, g);
                        this._bBandStack(book, half, x + sp.x + ind + padX, y + 31, sp.w - ind - padX * 2);
                    });
                    ctx.fillStyle = RULE;
                    ctx.fillRect(x + ind, y + h - 4, w - ind, sub ? 2 : 4);
                } });
                if (lead && topBand(r)) lines.push(underBand);
                continue;
            }
            if (r.band !== undefined) {
                // A SUB-BAND is a second level inside a band: the snake a
                // run of ports rides, named once over them (2026-09-09).
                // It is set in from the band's own edge and carries no
                // fill, so a reader sees at a glance which heading is the
                // unit and which is the loom hanging off it.
                const sub = !!r.sub;
                const ind = sub ? 22 : 0;
                // A band too long for one line (2026-10-23: "… FOR VIDEO1 ·
                // Socapex 208V TRUE1 breakout · no…" with a long distro
                // name) wraps at its " · " - the dot staying on the line
                // before - onto as many lines as it takes, at the cell
                // size, rather than being cut or shrunk (_bBandLines).
                const bandText = String(r.band == null ? '' : r.band);
                const bandLines = this._bBandLines(book, bandText, mW - ind - padX * 2);
                const bandH = BAND_H + (bandLines.length - 1) * LIST_H;
                lines.push({ h: bandH, band: true, level: sub ? 'sub' : 'top', draw: (ctx, x, y, cw) => {
                    const w = tableW(cw);
                    if (book.meta.palette === 'printer') {
                        ctx.fillStyle = INK;
                        ctx.fillRect(x + ind, y + 2, w - ind, sub ? 2 : 3);
                    } else if (!sub) {
                        ctx.fillStyle = BAND_BG;
                        ctx.fillRect(x, y, w, bandH - 4);
                    }
                    const room = w - ind - padX * 2;
                    bandLines.forEach((t, i) => this._bText(book, t, x + ind + padX, y + 31 + i * LIST_H,
                                { size: SZ.cell, weight: 700, shrink: true, maxWidth: room }));
                    ctx.fillStyle = RULE;
                    ctx.fillRect(x + ind, y + bandH - 4, w - ind, sub ? 2 : 4);
                } });
                if (lead && topBand(r)) lines.push(underBand);
                continue;
            }
            // A LIST column's cell wraps rather than being cut, so the row
            // is as tall as its longest list - measured in the column the
            // block is packed into; a wider column at paint time only ever
            // needs fewer lines.
            const weight = r.bold ? 700 : 400;
            const partsOf = (i) => (cols[i].parts && r.parts && r.parts[i] && r.parts[i].length
                ? r.parts[i] : null);
            // AN INPUT COLUMN (the Breakout boxes table's FIBER): each input
            // a group - its label centered beside its strands, outlined -
            // and the row as tall as its groups; every other cell of that
            // row sits centered on them rather than hanging at the top.
            const inputsAt = cols.findIndex((c, i) => c.inputs && r.inputs && r.inputs[i] && r.inputs[i].length);
            // a plain cell too long for its column wraps at its words
            // rather than being cut (_bPlainLines) - not a checkbox, a strand's
            // swatch cell or an input column, which draw their own way
            const plainAt = (i) => !cols[i].list && !cols[i].tick && !cols[i].swatch && i !== inputsAt;
            const wrapped = cols.map((c, i) => (partsOf(i)
                ? this._bPartLines(book, partsOf(i), weight, W[i] - padX * 2)
                : c.list && (r.cells || [])[i]
                    ? this._bCellLines(book, r.cells[i], SZ.cell, weight,
                                       W[i] - padX * 2, c.list === true ? this._bListCap(r.cells[i]) : c.list, c.words)
                    : plainAt(i) && (r.cells || [])[i]
                        ? this._bPlainLines(book, r.cells[i], weight, W[i] - padX * 2)
                        : null));
            const rowLines = wrapped.reduce((m, ls, i) => (i === inputsAt ? m : Math.max(m, ls ? ls.length : 1)), 1);
            const inLay = inputsAt >= 0 ? this._bInputsLayout(r.inputs[inputsAt]) : null;
            const h = inLay ? Math.max(ROW_H + (rowLines - 1) * LIST_H, inLay.height)
                : ROW_H + (rowLines - 1) * LIST_H;
            const cellLines = (i) => (partsOf(i) ? this._bPartLines(book, partsOf(i), weight, W[i] - padX * 2).length
                : wrapped[i] ? wrapped[i].length : 1);
            lines.push({ h, draw: (ctx, x, y0, cw) => {
                const w = tableW(cw);
                const L = layout(w);
                rules(ctx, L, x, y0, h);
                if (r.bold) { ctx.fillStyle = RULE; ctx.fillRect(x, y0, w, 3); }
                (r.cells || []).forEach((cell, i) => {
                    if (!L[i]) return;
                    if (i === inputsAt) {
                        const head = this._bInputsHead(book, rows, i);
                        this._bInputsCell(book, ctx, r.inputs[inputsAt], inLay, x + L[i].x + padX, y0,
                                          L[i].w - padX * 2, head, weight,
                                          this._bInputsWide(book, rows, i, head));
                        return;
                    }
                    const y = inLay ? y0 + Math.max(0, (h - ROW_H - (cellLines(i) - 1) * LIST_H) / 2) : y0;
                    if (L[i].tick) {
                        ctx.strokeStyle = INK;
                        ctx.lineWidth = 2;
                        ctx.strokeRect(x + L[i].x + (L[i].w - 24) / 2, y + 7, 24, 24);
                        return;
                    }
                    const ax = anchor(L[i], x);
                    const maxWidth = L[i].w - padX * 2;
                    if (partsOf(i)) {
                        this._bPartsCell(book, ctx, this._bPartLines(book, partsOf(i), weight, maxWidth),
                                         x + L[i].x + padX, y, maxWidth, weight, true, strandBlockW(i));
                        return;
                    }
                    // (a plain cell wrapped where it was measured may stand
                    // on one line in a wider column: then it is drawn as one)
                    // (a list at the width it was measured at draws the
                    // lines it was measured as; at another width it is held
                    // to the row's lines, its fold counting what is left)
                    const sameW = Math.abs(maxWidth - (W[i] - padX * 2)) < 0.5;
                    let ls = !wrapped[i] ? null
                        : cols[i].list ? (sameW ? wrapped[i]
                            : this._bCellLines(book, cell, SZ.cell, weight, maxWidth, rowLines,
                                               cols[i].words, true))
                            : this._bPlainLines(book, cell, weight, maxWidth);
                    // never past the row's measured height: in a column
                    // narrower than it was measured in, what would wrap
                    // below the last line joins it, shrunk to fit
                    if (ls && ls.length > rowLines) ls = [...ls.slice(0, rowLines - 1), lrdI18n.joinLines(ls.slice(rowLines - 1))];
                    if (ls) {
                        const drawn = ls.map((t, k) => this._bText(book, t, ax, y + 27 + k * LIST_H,
                            { size: SZ.cell, weight, align: L[i].align, maxWidth,
                              shrink: true, log: false }));
                        // Logged as ONE text, the whole cell, the way a
                        // two-line cell is: a reader of the sheet's texts
                        // sees one entry per cell however it wrapped.
                        if (book.log && book.page && book.page.painting) {
                            const t = drawn.join(' ');
                            book.log.texts.push(t);
                            if (book.log.textInfo) {
                                book.log.textInfo.push({ text: t, size: SZ.cell, weight });
                            }
                        }
                        return;
                    }
                    if (cols[i].swatch && (r.swatch || cell != null && cell !== '')) {
                        // the strand's cell tinted its own color and its
                        // name bold; the name stays, so a black-and-white
                        // print still says which strand it is
                        if (r.swatch) {
                            ctx.fillStyle = this._bTint(r.swatch.base, 0.24);
                            ctx.fillRect(x + L[i].x + 3, y + 3, L[i].w - 6, h - 7);
                        }
                        // the column's strands stand as one block on its
                        // middle (strandBlockW), every swatch - or number -
                        // at the block's left edge, the name never past the
                        // cell
                        const lead = r.swatch ? SWATCH_W : 0;
                        const o = { size: SZ.cell, weight: r.swatch ? 700 : weight, align: 'left',
                                    maxWidth: maxWidth - lead, shrink: true };
                        const sx = Math.max(x + L[i].x + padX, ax - Math.min(maxWidth, strandBlockW(i)) / 2);
                        if (r.swatch) this._bSwatch(ctx, r.swatch, sx, y + 27);
                        this._bText(book, cell, sx + lead, y + 27, o);
                        return;
                    }
                    // (a cell the measure said fits but the page's own
                    // metrics make a hair wider shrinks that hair rather
                    // than losing its last letters - shrinking touches only
                    // a cell that would otherwise be cut)
                    const o = { size: SZ.cell, weight, align: L[i].align,
                                maxWidth, shrink: true };
                    this._bText(book, cell, ax, y + 27, o);
                });
                if (!r.bold) { ctx.fillStyle = FAINT; ctx.fillRect(x, y0 + h - 2, w, 2); }
            } });
        }
        // where the table runs on into another column, its heads again -
        // the headings included, which a band-led table otherwise prints
        // only under its bands
        if (lead) lines.contHeads = [...lines.filter(l => l.head && l !== th), th];
        if (spec.fit) lines.naturalW = mW;
        else if (!grown) {
            // the width at which every cell (each list whole), every band,
            // every heading and the title stand on one line - a table of
            // the plain kinds only, and never past the width it was
            // measured at (a table that wraps there keeps that width)
            const plain = !groups.length && !cols.some(c => c.inputs || c.parts || c.swatch)
                && !(spec.rows || []).some(r => r.halves || r.lines || r.inputs || r.parts);
            if (plain) {
                const ctxN = book.measureCtx;
                const cells = this._bColNeeds(book, cols, spec.rows || [], padX, true).reduce((a, b) => a + b, 0);
                ctxN.font = this._bFont(SZ.cell, 700);
                const band = (spec.rows || []).reduce((m, r) => (typeof r.band === 'string' && r.band
                    ? Math.max(m, ctxN.measureText(r.band).width + (r.sub ? 22 : 0) + padX * 2) : m), 0);
                // (a bold row - a Total - in its own weight)
                const bold = (spec.rows || []).some(r => r.bold && r.cells)
                    ? this._bColNeeds(book, cols, (spec.rows || []).filter(r => r.bold && r.cells), padX, true)
                        .reduce((a, b) => a + b, 0) * 1.08 : 0;
                ctxN.font = this._bFont(SZ.h4, 700);
                const title = spec.title ? ctxN.measureText(this._bCaps(spec.title)).width : 0;
                ctxN.font = this._bFont(SZ.cell, 400);
                const note = spec.note ? ctxN.measureText(spec.note).width : 0;
                // (a few px of air: the page's metrics are a hair off the
                // measure's)
                const need = Math.ceil(Math.max(cells, band, bold, title, note) + 6);
                if (need <= mW) lines.naturalW = need;
            }
        }
        if (grown) lines.minW = grown;
        // The width it was measured at, and the same table measured at
        // another: a sheet whose columns come out wider than the table was
        // measured in (_bColumnSheets: a processor's CARDS grown past
        // COL_W) lays it again at that width, rather than draw rows each
        // as tall as a narrower column wrapped them - a pull list's rows
        // stood two lines tall with nothing on the second (QA 1.7.0).
        if (!spec.fit) {
            lines.madeW = mW;
            lines.remakeAt = (w) => this._bTableLines(book, { ...spec, width: w });
        }
        return lines;
    }

    // A fitted table's columns (`fit`, _bTableLines): each its content's
    // width (_bColNeeds), then a group of columns - PRIMARY, BACKUP - at
    // least as wide as the band standing over it (the unit's line, its
    // fiber groups, a snake's heading), a table without groups at least
    // as wide as its widest band; a band's extra spread evenly over the
    // columns under it, so a band is never shrunk to fit its columns.
    // `least`: the narrowest each can be, its cells and its bands wrapped
    // as far as they go (_bColNeeds' least, a band's widest word, an input
    // group's _bGroupLeastW) - what the table keeps past its `width`.
    _bFitColWidths(book, spec, padX, least = false) {
        const cols = spec.cols || [];
        const groups = spec.groups || [];
        const need = this._bColNeeds(book, cols, spec.rows || [], padX, false, least).map(n => Math.ceil(n));
        const ctxM = book.measureCtx;
        // a band's stack as _bBandStack draws it: its first line bold, an
        // input group its label column and widest strand in its outline
        const stackW = (list) => {
            let w = 0;
            (list || []).forEach((t, k) => {
                if (t && typeof t === 'object') return;
                ctxM.font = this._bFont(SZ.cell, k ? 400 : 700);
                const text = String(t == null ? '' : t);
                w = Math.max(w, least
                    ? this._bCellPieces(text, true).reduce((m, p) => Math.max(m, ctxM.measureText(p.trim()).width), 0)
                    : ctxM.measureText(text).width);
            });
            const gs = (list || []).filter(t => t && typeof t === 'object' && t.group).map(t => t.group);
            if (gs.length && least) {
                w = Math.max(w, ...gs.map(g => this._bGroupLeastW(ctxM, g, SZ.cell) + GROUP_PAD * 2));
            } else if (gs.length) {
                const head = this._bGroupsHead(ctxM, gs, SZ.cell);
                w = Math.max(w, this._bGroupsWide(ctxM, gs, SZ.cell, head) + GROUP_PAD * 2);
            }
            return w;
        };
        const widen = (from, to, want) => {
            const have = need.slice(from, to + 1).reduce((a, b) => a + b, 0);
            if (want <= have) return;
            const add = (want - have) / (to - from + 1);
            for (let i = from; i <= to; i++) need[i] = Math.ceil(need[i] + add);
        };
        for (const r of spec.rows || []) {
            const ind = r.sub ? 22 : 0;
            if (r.halves) {
                r.halves.forEach((half, j) => {
                    if (groups[j]) widen(groups[j].from, groups[j].to, stackW(half) + ind + padX * 2);
                });
            } else if (r.lines) {
                widen(0, cols.length - 1, stackW(r.lines) + ind + padX * 2);
            } else if (r.band) {
                widen(0, cols.length - 1, stackW([r.band]) + ind + padX * 2);
            }
        }
        return need;
    }

    // A fiber strand's swatch, SWATCH square, at x and centered on the text
    // standing on `baseline`: its color, the tracer past 12 as a stripe
    // across its middle, ringed in ink so White reads on white paper. The
    // tracer is a rect, not a filled path - the recorder writes rects and
    // lines only, and the corner triangle it used to be never reached the
    // PDF.
    _bSwatch(ctx, sw, x, baseline) {
        const S = SWATCH;
        const y = baseline - 8 - S / 2;
        ctx.fillStyle = sw.base || '#777777';
        ctx.fillRect(x, y, S, S);
        if (sw.tracer) {
            ctx.fillStyle = sw.tracer;
            ctx.fillRect(x, y + S * 0.36, S, S * 0.28);
        }
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x, y, S, S);
    }

    // A color mixed toward the paper: `k` of the color, the rest white.
    _bTint(hex, k) {
        const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
        if (!m) return '#eeeeee';
        const n = parseInt(m[1], 16);
        const ch = (v) => Math.round(255 - (255 - v) * k).toString(16).padStart(2, '0');
        return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
    }

    // A band's lines stacked from `baseline`, LIST_H apart: a text line as
    // it always read (the first bold; { text, bold } where _bWrapStack has
    // wrapped it), and an input group ({ group } - _bBoxBandLines) on as
    // many lines as it needs, a GROUP_GAP ahead of it: its strands a line
    // each, its label - the input over its cable - centered beside them, the
    // lot in a thin outline (_bDrawGroup). Every group's strands stand in
    // one column. A stack _bWrapStack laid into `maxWidth` fits it at the
    // cell size; only one that was not shrinks, the groups together.
    _bBandStack(book, lines, x, baseline, maxWidth) {
        const ctx = book.ctx;
        const groups = lines.filter(t => t && typeof t === 'object' && t.group).map(t => t.group);
        let size = SZ.cell, head = 0;
        if (groups.length) {
            const measure = (sz) => {
                head = this._bGroupsHead(ctx, groups, sz);
                return this._bGroupsWide(ctx, groups, sz, head) + GROUP_PAD * 2;
            };
            while (size > 14 && measure(size) > maxWidth) size -= 1;
            measure(size);
        }
        const lay = this._bStackLayout(lines);
        lines.forEach((t, k) => {
            const y = baseline + lay.y[k];
            if (!t || typeof t !== 'object' || !t.group) {
                const line = t && typeof t === 'object';
                this._bText(book, line ? t.text : t, x, y,
                            { size: SZ.cell, weight: (line ? t.bold : !k) ? 700 : 400, shrink: true, maxWidth });
                return;
            }
            this._bDrawGroup(book, ctx, t.group, x + GROUP_PAD, y, head, maxWidth - GROUP_PAD * 2, size, 400);
        });
    }

    // Where each entry of a band's stack stands from its first baseline: a
    // text line one LIST_H, a group its lines (_bGroupLines) and a
    // GROUP_GAP ahead of it, so one input's outline never touches the next
    // (nor the box's line above it). `lines` is the stack's height in
    // lines and `extra` what the gaps add to it.
    _bStackLayout(entries) {
        const y = [];
        let at = 0, n = 0;
        (entries || []).forEach((t) => {
            const g = t && typeof t === 'object' && t.group;
            if (g) at += GROUP_GAP;
            y.push(at + n * LIST_H);
            n += g ? this._bGroupLines(g) : 1;
        });
        return { y, lines: Math.max(1, n), extra: at };
    }

    // The label column a set of groups needs: its widest input or cable
    // word, and the gap before the strands.
    _bGroupsHead(ctx, groups, size) {
        ctx.font = this._bFont(size, 400);
        const gap = ctx.measureText('  ').width;
        let w = 0;
        for (const g of groups) {
            if (!(g.strands && g.strands.length)) continue;
            for (const t of this._bGroupLabel(g)) w = Math.max(w, ctx.measureText(t).width + gap);
        }
        return w;
    }

    // A group's label, a line each: the input over its cable, or those
    // wrapped at their words (`labels`, _bFitGroups).
    _bGroupLabel(g) {
        return g.labels || [g.head, g.sub].filter(Boolean);
    }

    // The narrowest a group of strands can be with nothing shrunk or cut:
    // its label's widest word, the gap, its widest strand - a group of
    // words alone its words, which never wrap.
    _bGroupLeastW(ctx, g, size) {
        ctx.font = this._bFont(size, 400);
        if (!(g.strands && g.strands.length)) return ctx.measureText(String(g.text || '')).width;
        const sw = SWATCH_W * size / SZ.cell;
        const word = this._bGroupLabel(g).flatMap(t => this._bCellPieces(t, true))
            .reduce((m, p) => Math.max(m, ctx.measureText(p.trim()).width), 0);
        const strand = g.strands.reduce((m, st) => Math.max(m, (st.swatch ? sw : 0) + ctx.measureText(st.text).width), 0);
        return word + ctx.measureText('  ').width + strand;
    }

    // A set of groups that share one label column (a band's inputs, an
    // input column's) laid into `maxWidth`, the outline's pad included:
    // where the widest label and the widest strand will not stand side by
    // side, every label too wide for the room the strands leave wraps at
    // its words (QA beta.5, 2026-11-03: "QUAD 2 (opticalCON QUAD)" was
    // shrunk to 20 px beside a box at 24, and its strand cut to "2 …").
    // The groups as they were where they fit.
    _bFitGroups(ctx, groups, maxWidth, size) {
        const strung = groups.filter(g => g.strands && g.strands.length);
        if (!strung.length) return groups;
        const head = this._bGroupsHead(ctx, strung, size);
        if (this._bGroupsWide(ctx, strung, size, head) + GROUP_PAD * 2 <= maxWidth) return groups;
        ctx.font = this._bFont(size, 400);
        const sw = SWATCH_W * size / SZ.cell;
        const gap = ctx.measureText('  ').width;
        const strand = Math.max(...strung.flatMap(g => g.strands.map(st => (st.swatch ? sw : 0) + ctx.measureText(st.text).width)));
        const pieces = (t) => this._bCellPieces(t, true);
        const word = Math.max(...strung.flatMap(g => this._bGroupLabel(g).flatMap(pieces).map(p => ctx.measureText(p.trim()).width)));
        const room = Math.max(word, maxWidth - GROUP_PAD * 2 - gap - strand);
        const wrap = (t) => {
            const out = [];
            let cur = '';
            for (const p of pieces(t)) {
                const next = (cur + p);
                if (cur && ctx.measureText(next.trim()).width > room) { out.push(cur.trim()); cur = p; } else cur = next;
            }
            if (cur.trim()) out.push(cur.trim());
            return out;
        };
        return groups.map(g => {
            if (!(g.strands && g.strands.length)) return g;
            const label = this._bGroupLabel(g);
            if (label.every(t => ctx.measureText(t).width <= room)) return g;
            return { ...g, labels: label.flatMap(wrap) };
        });
    }

    // The widest group: the label column, then its widest strand - a group
    // of words its words.
    _bGroupsWide(ctx, groups, size, head) {
        ctx.font = this._bFont(size, 400);
        const sw = SWATCH_W * size / SZ.cell;
        let w = 0;
        for (const g of groups) {
            if (!(g.strands && g.strands.length)) { w = Math.max(w, ctx.measureText(String(g.text || '')).width); continue; }
            for (const st of g.strands) w = Math.max(w, head + (st.swatch ? sw : 0) + ctx.measureText(st.text).width);
        }
        return w;
    }

    // ONE INPUT GROUP drawn, its first line's baseline at `top`: the
    // strands a line each in the column `head` leaves, each its swatch and
    // its name; the input over its cable centered down those lines; the
    // thin outline round the lot. A group of words alone ({ text }) is its
    // words on one line, outlined the same. Returns the texts it drew.
    // `log` false where the caller logs the cell as one text (a table's).
    // `boxW`: the outline that wide rather than the group's own (a centered
    // input column draws every group's outline alike, _bInputsCell).
    _bDrawGroup(book, ctx, g, x, top, head, maxWidth, size, weight, log = true, boxW = 0) {
        const drawn = [];
        const lines = this._bGroupLines(g);
        const bottom = top + (lines - 1) * LIST_H;
        if (!(g.strands && g.strands.length)) {
            drawn.push(this._bText(book, g.text || '', x, top, { size, weight, maxWidth, shrink: true, log }));
            ctx.font = this._bFont(size, weight);
            this._bGroupOutline(ctx, x, top, bottom,
                                boxW || Math.min(maxWidth, ctx.measureText(String(g.text || '')).width), size);
            return drawn;
        }
        const label = this._bGroupLabel(g);
        const mid = (top + bottom) / 2;
        label.forEach((t, k) => {
            const y = mid + (k - (label.length - 1) / 2) * LIST_H;
            drawn.push(this._bText(book, t, x, y, { size, weight, maxWidth: Math.max(1, head), shrink: true, log }));
        });
        const sw = SWATCH_W * size / SZ.cell;
        let wide = 0;
        g.strands.forEach((st, k) => {
            const y = top + k * LIST_H;
            let sx = x + head;
            if (st.swatch) { this._bSwatch(ctx, st.swatch, sx, y); sx += sw; }
            drawn.push(this._bText(book, st.text, sx, y,
                { size, weight, maxWidth: Math.max(1, x + maxWidth - sx), shrink: true, log }));
            ctx.font = this._bFont(size, weight);
            wide = Math.max(wide, (st.swatch ? sw : 0) + ctx.measureText(st.text).width);
        });
        this._bGroupOutline(ctx, x, top, bottom, boxW || Math.min(maxWidth, head + wide), size);
        return drawn;
    }

    // The widest group in an input column (_bGroupsWide over every row's
    // groups), its label column `head` included - the width a centered
    // column draws every outline at.
    _bInputsWide(book, rows, i, head) {
        return this._bGroupsWide(book.measureCtx, (rows || []).flatMap(r => (r.inputs || {})[i] || []), SZ.cell, head);
    }

    // AN INPUT COLUMN'S CELL (the Breakout boxes table's FIBER): its groups
    // (_bBoxInputGroups) from the row's top, each on its lines, a
    // GROUP_GAP between groups; the row's height to hold them.
    _bInputsLayout(groups) {
        const first = 31;
        let k = 0;
        const at = groups.map((g, gi) => {
            const n = this._bGroupLines(g);
            const from = first + k * LIST_H + gi * GROUP_GAP;
            k += n;
            return { from, to: from + (n - 1) * LIST_H };
        });
        const last = at.length ? at[at.length - 1].to : first;
        return { at, height: last + 8 + 6 };
    }

    // The widest label in an input column, so every row's strands stand
    // in one column under one another.
    _bInputsHead(book, rows, i) {
        return this._bGroupsHead(book.measureCtx, (rows || []).flatMap(r => (r.inputs || {})[i] || []), SZ.cell);
    }

    // What an input column needs: the label column, its widest strand, and
    // the outline's pad either side.
    _bInputsNeed(book, rows, i) {
        const groups = (rows || []).flatMap(r => (r.inputs || {})[i] || []);
        const head = this._bGroupsHead(book.measureCtx, groups, SZ.cell);
        return this._bGroupsWide(book.measureCtx, groups, SZ.cell, head) + GROUP_PAD * 2;
    }

    // An input column's cell drawn at (ax, y), logged as ONE text, the
    // whole cell, the way a list cell is. `wide` (a centered column): every
    // group's outline that wide - the column's widest group - and the lot
    // standing on the cell's middle, so the outlines line up one under
    // another and their labels and strands with them.
    _bInputsCell(book, ctx, groups, lay, ax, y, maxWidth, head, weight, wide = 0) {
        const drawn = [];
        const inner = maxWidth - GROUP_PAD * 2;
        const boxW = wide > 0 ? Math.min(inner, wide) : 0;
        const off = boxW ? Math.max(0, (inner - boxW) / 2) : 0;
        groups.forEach((g, gi) => {
            drawn.push(...this._bDrawGroup(book, ctx, g, ax + GROUP_PAD + off, y + lay.at[gi].from, head,
                                           inner - off, SZ.cell, weight, false, boxW));
        });
        if (book.log && book.page && book.page.painting) {
            const t = drawn.join(' ');
            book.log.texts.push(t);
            if (book.log.textInfo) book.log.textInfo.push({ text: t, size: SZ.cell, weight });
        }
    }

    // The thin outline round one input and its strands: from above the
    // first line's swatch to below the last line's text, `w` wide from x.
    _bGroupOutline(ctx, x, firstBaseline, lastBaseline, w, size = SZ.cell) {
        const S = SWATCH * size / SZ.cell;
        ctx.strokeStyle = MUTED;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x - GROUP_PAD, firstBaseline - S + 1 - GROUP_PAD / 2,
                       w + GROUP_PAD * 2, lastBaseline - firstBaseline + S + GROUP_PAD + 4);
    }

    // A `parts` cell's pieces as drawn: each strand's text with the " ·"
    // that says another follows on the same line (kept at the end of a line
    // that wraps, the way a list cell keeps its separator) - none before a
    // `brk` part, which starts a line of its own, so a strand-to-a-line
    // list reads "1 Blue" over "2 Orange" (2026-10-17) - and its swatch.
    _bPartPieces(parts) {
        return parts.map((p, j) => ({
            text: String(p.text) + (j < parts.length - 1 && !(parts[j + 1] || {}).brk ? ' ·' : ''),
            swatch: p.swatch || null, brk: !!p.brk }));
    }

    // A `parts` cell onto lines no wider than maxWidth: as many strands per
    // line as fit, a strand never split, a `brk` part on a new line. Every
    // strand is kept - a strand list is a link's two (an opticalCON's two and
    // "crosses inside").
    _bPartLines(book, parts, weight, maxWidth) {
        const ctxM = book.measureCtx;
        ctxM.font = this._bFont(SZ.cell, weight);
        const gap = ctxM.measureText(' ').width;
        const lines = [];
        let cur = [];
        let curW = 0;
        for (const p of this._bPartPieces(parts)) {
            const w = (p.swatch ? SWATCH_W : 0) + ctxM.measureText(p.text).width;
            if (cur.length && (p.brk || curW + gap + w > maxWidth)) {
                lines.push(cur);
                cur = [p];
                curW = w;
            } else {
                curW += (cur.length ? gap : 0) + w;
                cur.push(p);
            }
        }
        if (cur.length) lines.push(cur);
        return lines;
    }

    // A `parts` cell drawn: line by line, each strand its swatch then its
    // name, from the cell's left edge `ax` - or, `center`, as one block on
    // the cell's middle with every line starting at the block's left edge,
    // so the swatches stand in one line (2026-10-20). `blockW` is the
    // block's width - the column's widest line, so the whole column lines
    // up (_bTableLines' strandBlockW) - else this cell's widest. Logged as
    // ONE text, the whole cell, as a list cell is.
    _bPartsCell(book, ctx, lines, ax, y, maxWidth, weight, center = false, blockW = null) {
        const drawn = [];
        let left = ax;
        if (center) {
            ctx.font = this._bFont(SZ.cell, weight);
            const gap = ctx.measureText(' ').width;
            const widest = lines.reduce((m, line) => Math.max(m, line.reduce((s, p, j) => s + (j ? gap : 0)
                + (p.swatch ? SWATCH_W : 0) + ctx.measureText(p.text).width, 0)), 0);
            const bw = Math.max(widest, blockW || 0);
            left = ax + Math.max(0, (maxWidth - bw) / 2);
        }
        lines.forEach((line, k) => {
            let cx = left;
            line.forEach((p, j) => {
                if (j) {
                    ctx.font = this._bFont(SZ.cell, weight);
                    cx += ctx.measureText(' ').width;
                }
                if (p.swatch) {
                    this._bSwatch(ctx, p.swatch, cx, y + 27 + k * LIST_H);
                    cx += SWATCH_W;
                }
                const t = this._bText(book, p.text, cx, y + 27 + k * LIST_H,
                    { size: SZ.cell, weight, maxWidth: Math.max(1, ax + maxWidth - cx),
                      shrink: true, log: false });
                drawn.push(t);
                cx += ctx.measureText(t).width;
            });
        });
        if (book.log && book.page && book.page.painting) {
            const t = drawn.join(' ');
            book.log.texts.push(t);
            if (book.log.textInfo) book.log.textInfo.push({ text: t, size: SZ.cell, weight });
        }
    }

    // A KV value's words, split where it may wrap: at its spaces, except
    // the one between a number and its unit ("50 m", "125 ft", "400 A",
    // "208 V", "30.0 kW") and the ones inside a length written as stock
    // pieces ("50 m+20 m") - those stay on one line. A " · " stays at
    // the end of the line it follows, never starting the next ("· Z 20.7
    // A" - owner, 2026-10-22), and a leg's letter stays with its figure
    // ("Z 20.7").
    _bKvWords(v) {
        const GLUE = '\u0000';
        const text = String(v == null ? '' : v)
            .replace(/(\d) (?=(?:m|ft|A|V|W|kW|kVA)(?![\w]))/g, `$1${GLUE}`)
            .replace(/(\S) ·(?= |$)/g, `$1${GLUE}·`)
            .replace(/(^|· )(X|Y|Z|L[123]) (?=\d)/g, `$1$2${GLUE}`);
        return lrdI18n.breaks(text.split(' ').map(w => w.split(GLUE).join(' ')));
    }

    // A LINE OF TEXT over a table (the Data sheet's "Processor: USC A ·
    // 10.0.0.20"): bold, at the cell size, wrapped at its words in
    // `width` (never between a number and what holds to it, _bKvWords),
    // logged as one text. A head line: it goes with the table it heads.
    _bLineOfText(book, text, width = COL_W) {
        const ctxM = book.measureCtx;
        ctxM.font = this._bFont(SZ.cell, 700);
        const out = [];
        let cur = '';
        for (const word of this._bKvWords(text)) {
            const test = lrdI18n.join(cur, word);
            if (cur && ctxM.measureText(test).width > width) { out.push(cur); cur = lrdI18n.join('', word); } else cur = test;
        }
        if (cur) out.push(cur);
        const h = ROW_H + (out.length - 1) * LIST_H + 8;
        return [{ h, head: true, draw: (ctx, x, y, w) => {
            out.forEach((t, k) => this._bText(book, t, x, y + 27 + k * LIST_H,
                { size: SZ.cell, weight: 700, maxWidth: w, shrink: true, log: false }));
            if (book.log && book.page && book.page.painting) {
                book.log.texts.push(lrdI18n.joinLines(out));
                if (book.log.textInfo) book.log.textInfo.push({ text: lrdI18n.joinLines(out), size: SZ.cell, weight: 700 });
            }
        } }];
    }

    // A key/value block (the Facts) as lines.
    _bKvLines(book, title, pairs) {
        const lines = [];
        lines.push({ h: H4_H, head: true, draw: (ctx, x, y, w) => {
            this._bText(book, title, x, y + 30,
                        { size: SZ.h4, weight: 700, upper: true, maxWidth: w });
            ctx.fillStyle = RULE;
            ctx.fillRect(x, y + H4_H - 6, w, 2);
        } });
        // The key column is 150 wide, and wider only where a key would
        // reach its value: "Load @ 208 V" in the cell's bold is ~157 and
        // printed its V into the amps at 150. Measured in the bold the
        // key is drawn in; a key that leaves 4 of air (Redundancy, ~144)
        // keeps the column every block has always had.
        const ctxK = book.measureCtx;
        ctxK.font = this._bFont(SZ.cell, 700);
        const widest = pairs.reduce((m, [k]) => Math.max(m, ctxK.measureText(String(k)).width), 0);
        // (outside English a key keeps 14 of air: more of them come close)
        const keyW = widest > 150 - (lrdI18n.lang() === 'en' ? 4 : 14) ? Math.ceil(widest) + 16 : 150;
        // the width at which every value stands on one line (`naturalW`,
        // _bMapLayout): none where one wraps in COL_W
        ctxK.font = this._bFont(SZ.h4, 700);
        let natural = ctxK.measureText(this._bCaps(title)).width;
        for (const [k, v] of pairs) {
            // Values wrap onto as many lines as they need - never between a
            // number and its unit ("50 m", "400 A"), nor inside a length
            // written as stock pieces ("50 m+20 m").
            const words = this._bKvWords(v);
            const ctxM = book.measureCtx;
            const rowsOf = (w) => {
                // measured in the value's own type every time: the measure
                // context's font is whatever was set last, and a bold or a
                // larger one wrapped a line more at paint than was
                // measured - "Fed from"'s 125' printed over the Load row
                ctxM.font = this._bFont(SZ.cell, 400);
                const maxW = w - keyW - 8;
                const out = [];
                let cur = '';
                for (const word of words) {
                    const test = lrdI18n.join(cur, word);
                    if (cur && ctxM.measureText(test).width > maxW) { out.push(cur); cur = lrdI18n.join('', word); }
                    else cur = test;
                }
                if (cur) out.push(cur);
                return out.length ? out : [''];
            };
            // Height is measured against the tables' own column width; a
            // wider column wraps a little looser and clips nothing - the
            // row keeps its measured height. A narrower one never draws
            // past it: what would wrap below the row's last line joins
            // that line, shrunk to fit, so the row under it stays clear.
            const n = rowsOf(COL_W).length;
            // (a value that wraps in COL_W: the narrowest width that still
            // wraps it onto the lines it was measured on, every line whole)
            let least = COL_W;
            while (least - 4 > keyW + 8 && rowsOf(least - 4 - 6).length <= n) least -= 4;
            ctxK.font = this._bFont(SZ.cell, 400);
            natural = Math.max(natural, n > 1 ? least : keyW + 8 + ctxK.measureText(words.reduce(lrdI18n.join, '')).width);
            lines.push({ h: ROW_H * n, draw: (ctx, x, y, w) => {
                this._bText(book, k, x, y + 27, { size: SZ.cell, weight: 700 });
                let drawn = rowsOf(w);
                if (drawn.length > n) drawn = [...drawn.slice(0, n - 1), lrdI18n.joinLines(drawn.slice(n - 1))];
                drawn.forEach((t, i) => {
                    this._bText(book, t, x + keyW, y + 27 + i * ROW_H,
                                { size: SZ.cell, maxWidth: w - keyW, shrink: i === n - 1 });
                });
            } });
        }
        if (Number.isFinite(natural) && natural + 6 <= COL_W) lines.naturalW = Math.ceil(natural + 6);
        return lines;
    }

    // THE PACKER. Blocks in order into up to `maxCols` columns of height
    // `colH`: a block follows the one before it in the same column (a gap
    // between), moves whole to the next column where it would fit there
    // whole but not here, and is SPLIT at a line where it is taller than a
    // column - its head lines (the title, the heading row) repeated where
    // it continues, a band never left as the last line over nothing. What
    // no column holds comes back as `rest`, blocks again (the split
    // block's remainder headed), for the next sheet.
    // `colH` is one height for every column, or a function of the
    // column's index for columns of different heights (the wrap layout's
    // short columns beside the map and tall ones under it).
    // `wholeUnder` (the wrap layout's) keeps every block of that many
    // lines or fewer whole - the Facts, the Cables - moving it to the next
    // column, or to `rest`, rather than splitting it: only a long table
    // runs on from one column to the next.
    //   { cols: [{ h, items: [{ line, y }] }], rest: [{ lines }] }
    _bPack(blocks, colH0, maxCols, wholeUnder = 0) {
        const heightOf = typeof colH0 === 'function' ? colH0 : () => colH0;
        const cols = [];
        let col = null, colH = 0;
        const open = () => {
            if (cols.length >= maxCols) return false;
            colH = heightOf(cols.length);
            col = { h: 0, items: [] };
            cols.push(col);
            return true;
        };
        const rest = [];
        const queue = blocks.filter(b => b && (b.lines || []).length)
            .map(b => ({ lines: b.lines.slice(), contHeads: b.contHeads || b.lines.contHeads || null,
                         minW: this._bBlockMinW(b) }));
        while (queue.length) {
            const block = queue[0];
            // the lines a continuation starts with: a table's own list
            // where it has one (a band-led table's headings), else its
            // head lines
            const heads = block.contHeads || block.lines.filter(l => l.head);
            const total = block.lines.reduce((s, l) => s + l.h, 0);
            if (!col && !open()) break;
            let y = col.items.length ? col.h + BLOCK_GAP : 0;
            if (block.lines.length <= wholeUnder && y + total > colH) {
                if (!open()) break;
                continue;
            }
            if (col.items.length && y + total > colH
                    && total <= (cols.length < maxCols ? heightOf(cols.length) : colH)) {
                // whole in the next column rather than split here - judged
                // by THAT column's height, which in a wrap layout is not
                // this one's
                if (!open()) break;
                y = 0;
            }
            // how many lines fit from here
            let n = 0, fitH = 0;
            for (const l of block.lines) {
                if (y + fitH + l.h > colH) break;
                fitH += l.h; n++;
            }
            while (n > 0 && block.lines[n - 1].band) n--;
            // (a band repeated over a continuation is a head here: a column
            // holding only the heads and that band holds nothing)
            const useful = block.lines.slice(0, n).some(l => !l.head && !l.carried);
            if (!useful) {
                if (col.items.length) {
                    // this column is done; try the next
                    if (!open()) break;
                    continue;
                }
                // an empty column cannot hold even one row: force the
                // heads and the first row, so nothing loops forever
                const first = block.lines.findIndex(l => !l.head && !l.carried);
                n = Math.min(block.lines.length, (first < 0 ? heads.length : first) + 1);
                while (n < block.lines.length && block.lines[n - 1].band) n++;
            }
            for (const l of block.lines.slice(0, n)) {
                col.items.push({ line: l, y });
                y += l.h;
            }
            col.h = y;
            const remaining = block.lines.slice(n);
            if (remaining.length) {
                // the block continues: its heads again over what is left,
                // in a fresh column - and the band its first rows stand
                // under (_bCarryBands)
                block.lines = this._bCarryBands(heads, block.lines.slice(0, n), remaining, !!block.contHeads)
                    .concat(remaining);
                col = null;
                if (cols.length >= maxCols) break;
            } else {
                queue.shift();
            }
        }
        // a block running on keeps the column it asked for (minW): a Ports
        // table on its "(cont.)" sheet was squeezed into COL_W
        for (const b of queue) rest.push({ lines: b.lines, contHeads: b.contHeads, ...(b.minW ? { minW: b.minW } : {}) });
        return { cols, rest };
    }

    // THE BAND OVER A CONTINUED TABLE (2026-11-08, a Ports table the wrap
    // layout ran on beside its wall: the second half repeated the title
    // and the headings but not "XD A · trunk A · 10 ports", so its rows
    // read as no unit's). The heads a continuation starts with, the bands
    // still open at the split repeated after them: the last band above
    // the split and the last sub-band under it (the snake), each only
    // where the rows past the split still stand under it - a band or a
    // sub-band starting the remainder closes it. A band-led table
    // (`lead`: its band reads above its headings) puts the band before
    // the heading row, the sub-band after it, as its first column has
    // them. The copies are `carried`: heads to _bPack, which never leaves
    // one over nothing.
    _bCarryBands(heads, placed, remaining, lead) {
        const next = remaining[0];
        if (!next || next.level === 'top') return heads;
        let top = null, sub = null;
        for (let i = placed.length - 1; i >= 0; i--) {
            const l = placed[i];
            if (l.level === 'sub' && !sub && !top) sub = l;
            if (l.level === 'top') { top = l; break; }
        }
        if (next.level === 'sub') sub = null;
        if (!top && !sub) return heads;
        const copy = (l) => (l ? [{ ...l, carried: true }] : []);
        if (lead && heads.length) {
            return [...heads.slice(0, -1), ...copy(top), heads[heads.length - 1], ...copy(sub)];
        }
        return [...heads, ...copy(top), ...copy(sub)];
    }

    // The layout of a continuation's drawing area - tables only: the
    // blocks across the whole area in as many columns as fit its width
    // (widened to share it). Whatever the sheet cannot hold is
    // `pack.rest`, for the next. A block may ask for a wider column
    // (`minW` - the data sheet's Ports table, six columns of whole
    // names); every column on the sheet is then that wide.
    _bLayout(book, blocks) {
        const da = book.geo.da;
        const colW = Math.max(COL_W, ...blocks.map(b => this._bBlockMinW(b)));
        const across = Math.max(1, Math.floor((da.w + COL_GAP) / (colW + COL_GAP)));
        const wide = (da.w - (across - 1) * COL_GAP) / across;
        const pack = this._bPack(blocks, da.h, across);
        return { kind: 'tables', cols: across, colW: wide, top: da.y, pack,
                 colX: (i) => da.x + i * (wide + COL_GAP), mapArea: null };
    }

    // The column a block asks for: its own `minW` (the Ports table, Fiber
    // connections), or the width its table grew to rather than shrink a
    // cell (_bTableLines' `minW`).
    _bBlockMinW(b) {
        return Math.max((b && b.minW) || 0, (b && b.lines && b.lines.minW) || 0);
    }

    // The fill scale for a drawing of `extent` (base page units) in the
    // drawing area: the largest uniform scale that keeps it inside, up to
    // FILL_CAP, never under 1 (a drawing that already fills stays as it
    // is). Floored to a thousandth so the scaled extent never overshoots.
    _bFillScale(book, extent) {
        const da = book.geo.da;
        const v = Math.min(FILL_CAP, da.w / Math.max(1, extent.w), da.h / Math.max(1, extent.h));
        return Math.max(1, Math.floor(v * 1000) / 1000);
    }

    // The largest zoom a sheet's map paints at: MAP_ZOOM_CAP, or less on a
    // combined page, where screens of one size draw at one size
    // (book.zoomCap, app-binder-combine.js) - the paint's alone: the
    // sheet's layout is the one the page was weighed with, and the smaller
    // wall stands in the room it planned.
    _bZoomCap(book) {
        return book && book.zoomCap > 0 ? Math.min(MAP_ZOOM_CAP, book.zoomCap) : MAP_ZOOM_CAP;
    }

    // The map's geometry in `area`, at base, without painting: the sheet
    // being planned or painted is untouched (the dry context measures,
    // nothing logs).
    _bMeasureMap(book, spec, area) {
        if (typeof spec.measure !== 'function') return null;
        const savedCtx = book.ctx, savedPage = book.page;
        book.ctx = this._bDryCtx(book.measureCtx);
        book.page = null;
        try { return spec.measure(area) || null; } finally { book.ctx = savedCtx; book.page = savedPage; }
    }

    // The layout of a map sheet's drawing area for `blocks`, its fill
    // scale and its coverage. COVERAGE DECIDES (2026-09-08, on his buddy's
    // 9 x 5 IMAG walls at Tabloid: the map filled the width, the tables
    // sat at 1x in one column and the lower half of the sheet was empty;
    // on ARCH C the map was near its cap and the tables tiny under it -
    // "screens can enlarge and text can be bigger if it fills the space.
    // only get this small when there is tons of info"). Two layouts are
    // evaluated, each with the TABLES' type scale s in [1, FILL_CAP]
    // chosen for it, the map taking the room the tables leave - never the
    // other way round - and keeping at least MAP_MIN_FRAC of the area:
    //   side   - map left, tables right in k columns of their base width
    //            (the fewest that hold them whole, never past half the
    //            width): s = min(FILL_CAP, da.h / tablesH, the width the
    //            map's share leaves / (tablesW + gap)); the map fits the
    //            remaining width and the height over its bubble, zoom
    //            capped at 3x on the page
    //   stack  - map on top at full width, the tables under it side by
    //            side, one column per block (spread over the columns that
    //            fit when there are more blocks than columns, _bSpread):
    //            s = min(FILL_CAP, da.w / the row's width, the height the
    //            map's share leaves / (the tallest column + bubble +
    //            gap)); the map takes the height the row leaves
    // coverage = (the map's ink - the wall with its gutters - plus the
    // tables' box at s - their width by their tallest column) / the
    // drawing area; the larger wins, stack on a tie. A sheet whose tables fit at 1 in neither is "tons of info": it
    // stays at 1, the map over the tables in the columns that fit, the
    // rest (pack.rest) continuing on the next sheet.
    //
    // The map is painted in PAGE units (its zoom on the page; its rulers
    // and brackets at their inch sizes - the renderer's own labels grow
    // with the wall, which IS "screens can enlarge"); the tables and the
    // bubble are painted under the fill (_bPage's `scaled`) from BASE
    // coordinates, so `top`, `colW`, `colX` are base units and `toBase`
    // maps a page point into them. `mapArea` is page units.
    //
    // TABLES AS WIDE AS THEIR CONTENT WHERE THAT GIVES THE WALL MORE
    // (2026-11-08, on a 16 x 5 wall on Letter: "why on this export are the
    // margins so large? we can fit so much more here"). Every table used
    // to be stretched to COL_W (3.5 in) whatever it held, so a short wide
    // wall's four tables took two columns under it, the tallest pair
    // setting the height the wall lost, with a third of the sheet's width
    // empty beside the wall - and no column of tables fit there either, as
    // a 3.5 in column is wider than the room left. The layouts are tried
    // again with the columns as narrow as the widest table needs to print
    // every cell, band and heading on one line (_bNaturalColW): three
    // columns under the wall instead of two, or a column beside it. That
    // set takes the sheet only where its wall is NARROW_GAIN larger, so a
    // sheet already laid out well keeps its layout - or where it holds
    // every table on the sheet and the 3.5 in columns do not (their
    // "tons of info" stack sends tables on to a (cont.) sheet: its wall
    // is larger only for having left them off).
    _bMapLayout(book, spec, blocks) {
        const da = book.geo.da;
        const probe = this._bMeasureMap(book, spec, { x: da.x, y: da.y, w: da.w, h: da.h });
        const L = this._bMapLayoutAt(book, spec, blocks, 0, probe);
        const natural = this._bNaturalColW(blocks);
        if (!(natural > 0) || natural >= L.colWAsked - 1) return L;
        const N = this._bMapLayoutAt(book, spec, blocks, natural, probe);
        return !N.tonsOfInfo && (L.tonsOfInfo || N.map.zoom > L.map.zoom * NARROW_GAIN) ? N : L;
    }

    // The widest of the blocks' natural widths (_bTableLines' and
    // _bKvLines' `naturalW`: every cell, band and heading on one line),
    // never under a block's own minW; 0 where any block has none.
    _bNaturalColW(blocks) {
        let w = 0;
        for (const b of blocks) {
            if (!b || !(b.lines || []).length) continue;
            const n = b.lines.naturalW;
            if (!(n > 0)) return 0;
            w = Math.max(w, n, this._bBlockMinW(b));
        }
        return Math.ceil(w);
    }

    // One layout of the map sheet at a column width: `ask` the tables'
    // column (0: COL_W or the widest a block asks for, as always).
    _bMapLayoutAt(book, spec, blocks, ask, probe) {
        const da = book.geo.da;
        const colW = ask > 0 ? ask : Math.max(COL_W, ...blocks.map(b => this._bBlockMinW(b)));
        const across = Math.max(1, Math.floor((da.w + COL_GAP) / (colW + COL_GAP)));
        // (spec.keyH: the height a bracket key under the wall needs where
        // the map's own room could not hold it - _bMapSheets)
        const GUT = spec.gutter || MAP_GUTTER;
        const gutW = GUT.left + GUT.right;
        // (and the stage line under the map, _bMapSheets)
        const gutH = GUT.top + GUT.bottom + (spec.keyH || 0) + STAGE.h;
        const tallest = (pack) => pack.cols.reduce((m, c) => Math.max(m, c.h), 0);
        const clamp = (v) => Math.max(1, Math.min(FILL_CAP, Math.floor(v * 1000) / 1000));
        const minW = Math.round(da.w * MAP_MIN_FRAC), minH = Math.round(da.h * MAP_MIN_FRAC);
        const area = da.w * da.h;
        // The wall's own size, from one measure (_bMapLayout's); then its
        // fit in a room - the very arithmetic _bMap does, so the layout's
        // numbers are the paint's.
        const ww = probe && probe.zoom > 0 ? probe.wall.w / probe.zoom : 0;
        const wh = probe && probe.zoom > 0 ? probe.wall.h / probe.zoom : 0;
        const fit = (roomW, roomH) => {
            if (!(ww > 0 && wh > 0)) return { zoom: 0, w: Math.min(roomW, gutW), h: gutH };
            const zoom = Math.max(0, Math.min((roomW - gutW) / ww, (roomH - gutH) / wh, MAP_ZOOM_CAP));
            return { zoom, w: Math.ceil(ww * zoom) + gutW, h: Math.round(wh * zoom + gutH) };
        };
        const identity = (x, y) => [x, y];
        const toBase = (s) => (s > 1 ? (x, y) => [da.x + (x - da.x) / s, da.y + (y - da.y) / s] : identity);
        // THE WALL COMES FIRST, THE TYPE GROWS INTO WHAT IS LEFT (2026-09-20).
        // The type used to be swept down from its largest, giving room back
        // to the map only where that filled more of the sheet's HEIGHT. A
        // short table therefore grew until it filled the height by itself
        // and the wall never got its room back: on live show B, SR - MAIN
        // DATA (8 ports) printed its table at 1.7x beside a wall a third of
        // the sheet wide, while SR - MAIN POWER (22 circuits, a table that
        // cannot grow) printed the same wall at nearly twice the size - "power
        // is the size a wall of this size should be. not sure why the text
        // is so much bigger on the data screen with less info". So the map
        // takes the zoom it gets with the tables at 1, and the type grows
        // only while that costs the map nothing (a wall stopped by the
        // sheet's height has width to spare beside it; a wall stopped by
        // the width has height to spare under it).
        // "Costs nothing" is within 2 percent: the view bubble under the map
        // grows with the type, so every step of type costs a wall stopped by
        // the height a sliver, and a half percent rule froze the type at
        // 1.09 beside a small tall wall with half the sheet empty.
        const FREE = 0.98;
        // (from the hundredth at or under the top, never over it: rounded
        // up, a stack's 1.1557 became 1.16 and its table columns came out
        // narrower than the widths they were measured at - every cell in
        // them a pixel smaller, QA beta.5)
        const grow = (sMax, zoomOf) => {
            const top = clamp(sMax);
            const z1 = zoomOf(1);
            if (!(z1 > 0)) return top;
            for (let v = Math.floor(top * 100); v > 100; v--) {
                if (zoomOf(v / 100) >= z1 * FREE) return v / 100;
            }
            return 1;
        };

        // side: the fewest columns that hold the tables whole
        let side = null;
        const kmax = Math.floor((da.w / 2 + COL_GAP) / (colW + COL_GAP));
        for (let k = 1; k <= kmax && !side; k++) {
            const pack = this._bPack(blocks, da.h, k);
            if (pack.rest.length || !pack.cols.length) continue;
            const tablesW = k * colW + (k - 1) * COL_GAP, tablesH = tallest(pack);
            const sideZoom = (v) => fit(da.w - (tablesW + COL_GAP) * v, da.h - BUBBLE_H * v).zoom;
            const sideTop = Math.min(FILL_CAP, da.h / tablesH, (da.w - minW) / (tablesW + COL_GAP));
            let s = grow(sideTop, sideZoom);
            // A LONG table beside the wall may still grow to the foot of the
            // sheet: where the tables are the taller of the two, each step
            // of type fills more of the sheet, and it is taken while the
            // wall keeps FILL_KEEP of its best size. A SHORT table gains the
            // sheet nothing by growing (the wall is the taller, and only
            // gets shorter), so it stays where the wall left it - which is
            // what keeps a screen's Data wall the size of its Power wall.
            const zBest = sideZoom(1);
            for (let v = Math.round(s * 100) + 1; v <= Math.floor(clamp(sideTop) * 100); v++) {
                const t = v / 100;
                const g = fit(da.w - (tablesW + COL_GAP) * t, da.h - BUBBLE_H * t);
                if (tablesH * t <= g.h + BUBBLE_H * t) break;          // the wall is the taller: no gain
                if (!(g.zoom >= zBest * FILL_KEEP)) break;            // costs the wall too much
                s = t;
            }
            const roomW = da.w - (tablesW + COL_GAP) * s, roomH = da.h - BUBBLE_H * s;
            const m = fit(roomW, roomH);
            side = { kind: 'side', cols: k, colW, top: da.y, pack, scale: s,
                     // (hMax: the height the map may take, a bracket key
                     // under the wall included - beside the tables, down
                     // to the bubble's room; over them, the map's own)
                     mapArea: { x: da.x, y: da.y, w: roomW, h: roomH, hMax: roomH },
                     extent: { w: da.w, h: Math.max(m.h + BUBBLE_H * s, tablesH * s) },
                     coverage: (m.w * m.h + tablesW * tablesH * s * s) / area,
                     map: { zoom: m.zoom, w: m.w, h: m.h },
                     colX: (i) => da.x + roomW / s + COL_GAP + i * (colW + COL_GAP),
                     toBase: toBase(s) };
        }

        // stack: the blocks side by side under the map
        let stack = null;
        const spread = this._bSpread(blocks, across);
        const colH1 = da.h - minH - BUBBLE_H - COL_GAP;
        if (spread && tallest(spread) <= colH1) {
            const k = spread.cols.length;
            const rowW = k * colW + (k - 1) * COL_GAP, tablesH = tallest(spread);
            const stackZoom = (v) => fit(da.w, da.h - (tablesH + BUBBLE_H + COL_GAP) * v).zoom;
            const s = grow(Math.min(FILL_CAP, da.w / rowW,
                                    (da.h - minH) / (tablesH + BUBBLE_H + COL_GAP)), stackZoom);
            const mapH = da.h - (tablesH + BUBBLE_H + COL_GAP) * s;
            const m = fit(da.w, mapH);
            const wide = (da.w / s - (k - 1) * COL_GAP) / k;
            stack = { kind: 'stack', cols: k, colW: wide, top: da.y + m.h / s + BUBBLE_H + COL_GAP, pack: spread, scale: s,
                      mapArea: { x: da.x, y: da.y, w: da.w, h: mapH, hMax: m.h },
                      extent: { w: Math.max(m.w, da.w), h: m.h + (BUBBLE_H + COL_GAP + tablesH) * s },
                      coverage: (m.w * m.h + rowW * tablesH * s * s) / area,
                      map: { zoom: m.zoom, w: m.w, h: m.h },
                      colX: (i) => da.x + i * (wide + COL_GAP),
                      toBase: toBase(s) };
        }
        // wrap: the tables around the map (2026-09-26, "look at page 3 here
        // we are wasting tons of space due to the shape of the screen" /
        // "trim and wrap if need be"). Side and stack keep a block whole in
        // its column, so a long Ports table beside a wide, short wall held
        // the map to the width it left and emptied the sheet under it, and
        // under the wall it held the map to the height it left. Wrap splits
        // the tables across columns the packer's way: first the columns
        // BESIDE the map, as tall as the map and its bubble, then the
        // columns across the full width UNDER it. For each count of columns
        // beside (none is a stack that splits), the map's height is the
        // tallest whose leftovers still hold every table; the type grows the
        // way it does in side and stack, while it costs the map nothing.
        const wrapAt = (k1, v) => {
            const bubble = BUBBLE_H * v;
            const roomW = da.w - k1 * (colW + COL_GAP) * v;
            if (roomW < minW) return null;
            const acrossU = Math.max(1, Math.floor((da.w / v + COL_GAP) / (colW + COL_GAP)));
            const layFor = (mapH) => {
                const m = fit(roomW, mapH);
                const besideW = (da.w - m.w) / v - COL_GAP;
                const kB = k1 ? Math.max(0, Math.floor((besideW + COL_GAP) / (colW + COL_GAP))) : 0;
                const wideB = kB ? (besideW - (kB - 1) * COL_GAP) / kB : 0;
                const besideH = (m.h + bubble) / v;
                const underH = (da.h - m.h - bubble) / v - COL_GAP;
                const heights = (i) => (i < kB ? besideH : underH);
                const pack = this._bPack(blocks, heights, kB + (underH > 0 ? acrossU : 0), WRAP_WHOLE);
                return { m, kB, wideB, besideH, underH, pack };
            };
            let lo = minH, hi = da.h - bubble, best = null;
            const first = layFor(lo);
            if (first.pack.rest.length || !first.pack.cols.length) return null;
            best = first;
            for (let n = 0; n < 14 && hi - lo > 2; n++) {
                const mid = (lo + hi) / 2;
                const t = layFor(mid);
                if (!t.pack.rest.length && t.pack.cols.length) { best = t; lo = mid; } else hi = mid;
            }
            return best.m.zoom > 0 ? { ...best, k1, v } : null;
        };
        const wrapBest = (v) => {
            let b = null;
            for (let k1 = 0; k1 <= kmax; k1++) {
                const t = wrapAt(k1, v);
                if (t && (!b || t.m.zoom > b.m.zoom)) b = t;
            }
            return b;
        };
        let wrap = null;
        const w1 = wrapBest(1);
        if (w1) {
            let pick = w1;
            for (let v = Math.round(clamp(FILL_CAP) * 100); v > 100; v -= 5) {
                const t = wrapBest(v / 100);
                if (t && t.m.zoom >= w1.m.zoom * FREE) { pick = t; break; }
            }
            const { m, kB, wideB, besideH, pack, v } = pick;
            const acrossU = Math.max(1, Math.floor((da.w / v + COL_GAP) / (colW + COL_GAP)));
            const wideU = (da.w / v - (acrossU - 1) * COL_GAP) / acrossU;
            const underTop = da.y + besideH + COL_GAP;
            const inked = pack.cols.reduce((sum, c, i) => sum + c.h * (i < kB ? wideB : wideU), 0) * v * v;
            const lowest = pack.cols.reduce((mx, c, i) => Math.max(mx, (i < kB ? 0 : besideH + COL_GAP) + c.h), 0);
            wrap = { kind: 'wrap', cols: pack.cols.length, colW: wideU, top: da.y, pack, scale: v,
                     mapArea: { x: da.x, y: da.y, w: m.w, h: m.h, hMax: m.h },
                     extent: { w: da.w, h: Math.max(besideH, lowest) * v },
                     coverage: (m.w * m.h + inked) / area,
                     map: { zoom: m.zoom, w: m.w, h: m.h },
                     colX: (i) => (i < kB ? da.x + m.w / v + COL_GAP + i * (wideB + COL_GAP)
                                          : da.x + (i - kB) * (wideU + COL_GAP)),
                     colTop: (i) => (i < kB ? da.y : underTop),
                     colWOf: (i) => (i < kB ? wideB : wideU),
                     toBase: toBase(v) };
        }

        // The layout with the larger wall wins; where two walls are within
        // 3 percent of each other, the one that covers more of the sheet
        // (stack on a tie). Wrap takes the sheet only where its wall is
        // WRAP_GAIN larger: it is for the sheet side and stack leave half
        // empty, and a sheet they already lay out well keeps its layout
        // and its larger type.
        const kept = [stack, side].filter(Boolean);
        let pick = null;
        if (side && stack) {
            const zs = side.map.zoom, zt = stack.map.zoom;
            if (zs > zt * 1.03) pick = side;
            else if (zt > zs * 1.03) pick = stack;
            else pick = stack.coverage >= side.coverage ? stack : side;
        } else if (kept.length) {
            pick = kept[0];
        }
        if (wrap && (!pick || wrap.map.zoom > pick.map.zoom * WRAP_GAIN)) return { ...wrap, colWAsked: colW };
        if (pick) return { ...pick, colWAsked: colW };

        // tons of info: neither holds the tables at 1 - the map over the
        // tables in the columns that fit, the rest continuing
        const colH = Math.floor(da.h - BUBBLE_H - COL_GAP - minH);
        const pack = this._bPack(blocks, colH, across);
        const wide = (da.w - (across - 1) * COL_GAP) / across;
        const tablesH = tallest(pack);
        const mapH = da.h - BUBBLE_H - COL_GAP - tablesH;
        const m = fit(da.w, mapH);
        return { kind: 'stack', cols: across, colW: wide, top: da.y + m.h + BUBBLE_H + COL_GAP, pack, scale: 1,
                 tonsOfInfo: true, colWAsked: colW,
                 mapArea: { x: da.x, y: da.y, w: da.w, h: mapH, hMax: m.h },
                 extent: { w: da.w, h: m.h + BUBBLE_H + COL_GAP + tablesH },
                 coverage: (m.w * m.h + da.w * tablesH) / area,
                 map: { zoom: m.zoom, w: m.w, h: m.h },
                 colX: (i) => da.x + i * (wide + COL_GAP), toBase: identity };
    }

    // Blocks in order across up to `maxCols` columns, side by side - one
    // per block where they are few, else the consecutive split whose
    // tallest column is shortest (a stack's tables under its map). Nothing
    // splits: a block taller than the column is the caller's to refuse.
    // Null when there is nothing to lay. Same shape as _bPack's result.
    _bSpread(blocks, maxCols) {
        const items = blocks.filter(b => b && (b.lines || []).length)
            .map(b => ({ lines: b.lines, h: b.lines.reduce((s, l) => s + l.h, 0) }));
        if (!items.length) return null;
        const k = Math.min(items.length, Math.max(1, maxCols));
        const groupH = (i, j) => items.slice(i, j).reduce((s, b) => s + b.h, 0) + (j - i - 1) * BLOCK_GAP;
        let best = null;
        const walk = (start, left, cuts, worst) => {
            if (left === 1) {
                const h = Math.max(worst, groupH(start, items.length));
                if (!best || h < best.h) best = { h, cuts: cuts.slice() };
                return;
            }
            for (let end = start + 1; end <= items.length - (left - 1); end++) {
                cuts.push(end);
                walk(end, left - 1, cuts, Math.max(worst, groupH(start, end)));
                cuts.pop();
            }
        };
        walk(0, k, [], 0);
        const bounds = [0, ...best.cuts, items.length];
        const cols = [];
        for (let c = 0; c < bounds.length - 1; c++) {
            const col = { h: 0, items: [] };
            let y = 0;
            for (const b of items.slice(bounds[c], bounds[c + 1])) {
                if (col.items.length) y += BLOCK_GAP;
                for (const l of b.lines) { col.items.push({ line: l, y }); y += l.h; }
                col.h = y;
            }
            cols.push(col);
        }
        return { cols, rest: [] };
    }

    // The packed columns drawn where the layout put them.
    _bDrawLayout(book, L) {
        L.pack.cols.forEach((col, i) => {
            const x = L.colX(i);
            const top = L.colTop ? L.colTop(i) : L.top;
            const w = L.colWOf ? L.colWOf(i) : L.colW;
            for (const it of col.items) it.line.draw(book.ctx, x, top + it.y, w);
        });
    }

    // Subjects side by side on one sheet, a COLUMN each - a distro's, a
    // processor's tables under its name (the pull sheets lay their
    // positions out their own way, _bPullSheets) - as many as fit the
    // drawing area's width at base size, the next sheet taking the rest
    // ("for pulls and stuff we can combine those screens on the PDF",
    // 2026-09-08; the screens themselves stay one per sheet). A subject taller than a column takes
    // the columns it needs; taller than the sheet, it continues on the
    // next "(cont.)", its heads repeated, and leads that sheet, which
    // stays at 1. Otherwise the fill scale applies to the sheet as a
    // whole. `spec.page(groups)` names the sheet by what it carries;
    // `spec.colW` is the column (COL_W unless the subjects are narrower).
    //   groups: [{ kind, name, blocks }]
    _bColumnSheets(book, spec, groups) {
        const da = book.geo.da;
        const queue = groups.filter(g => g && (g.blocks || []).some(b => b && (b.lines || []).length))
            .map(g => ({ ...g, cont: false }));
        while (queue.length) {
            // (a block laid again for an earlier sheet asks for what it
            // asked for as built, `made`)
            const colW = Math.max(spec.colW || COL_W,
                                  ...queue.map(g => Math.max(0, ...g.blocks.map(b => this._bBlockMinW((b && b.made) || b)))));
            const across = Math.max(1, Math.floor((da.w + COL_GAP) / (colW + COL_GAP)));
            const placed = [];          // { group, cols, first }
            let used = 0, continues = false;
            // every table measured in the column it is drawn in: one
            // measured narrower is laid again at colW (_bTableLines'
            // remakeAt), so its rows are as tall as they print - from the
            // table as it was built (`made`) every time, as a sheet's
            // columns may come out narrower than the last sheet's were.
            // What runs on from it keeps that width (minW, _bPack's rest):
            // its rows were measured there.
            const fitTo = (b) => {
                const o = (b && b.made) || b;
                return o && o.lines && typeof o.lines.remakeAt === 'function' && o.lines.madeW < colW - 0.5
                    ? { ...o, made: o, minW: Math.max(o.minW || 0, colW), lines: o.lines.remakeAt(colW) } : o;
            };
            queue.forEach((g, k) => { queue[k] = { ...g, blocks: g.blocks.map(fitTo) }; });
            while (queue.length && used < across) {
                const g = queue[0];
                const pack = this._bPack(g.blocks, da.h - GROUP_H, across - used);
                if (!pack.cols.length) break;
                placed.push({ group: g, cols: pack.cols, first: used });
                used += pack.cols.length;
                queue.shift();
                if (pack.rest.length) {
                    queue.unshift({ ...g, blocks: pack.rest, cont: true });
                    continues = true;
                    break;
                }
            }
            if (!placed.length) break;
            const tallest = placed.reduce((m, p) => Math.max(m, ...p.cols.map(c => c.h)), 0);
            const extent = { w: used * colW + (used - 1) * COL_GAP, h: GROUP_H + tallest };
            // (`spec.fill` false: a list read down its rows, never blown up)
            const scale = continues || spec.fill === false ? 1 : this._bFillScale(book, extent);
            const heads = placed.map(p => (p.group.cont ? this._bCont(p.group.name) : p.group.name));
            const colX = (i) => da.x + i * (colW + COL_GAP);
            this._bPage(book, { ...spec.page(placed.map(p => p.group)), layout: 'tables', cols: used, scale, extent,
                                names: heads }, (page, scaled) => scaled(() => {
                placed.forEach((p, j) => {
                    const w = p.cols.length * colW + (p.cols.length - 1) * COL_GAP;
                    this._bGroupHead(book, heads[j], colX(p.first), da.y, w);
                    p.cols.forEach((col, i) => {
                        for (const it of col.items) it.line.draw(book.ctx, colX(p.first + i), da.y + GROUP_H + it.y, colW);
                    });
                });
            }));
        }
    }

    // A column's head: the subject's name over its tables, a rule under.
    _bGroupHead(book, name, x, y, w) {
        const ctx = book.ctx;
        this._bText(book, name, x, y + 38, { size: SZ.group, weight: 700, upper: true, maxWidth: w, shrink: true });
        ctx.fillStyle = INK;
        ctx.fillRect(x, y + GROUP_H - 10, w, 3);
    }

    // A map sheet: the map as a numbered view in page units, the bubble
    // and the tables beside or under it at the sheet's fill scale
    // (_bMapLayout), the rest continuing on table-only sheets at 1.
    // `spec.draw(area)` paints the map into the area and returns the rect
    // it used; `spec.measure(area)` gives its geometry without painting.
    //
    // A power map whose brackets need a key the map's room cannot hold
    // (_bBracketGutter's keyShort: a wide, short wall over its tables)
    // is laid out again with the key's height reserved under the wall, a
    // few times over while the key's columns change with the room.
    //
    // The sheet wears the VIEW BAND (_bViewBandGeo), and the map is drawn
    // in its room less the stage line at its foot (_bLessStageLine), the
    // line printed there under the wall (_bStageLine) and the bubble under
    // the line. The "(cont.)" sheets of tables alone have neither.
    _bMapSheets(book, spec0, blocks) {
        const side = this._bBandSide(book);
        const spec = { ...spec0,
            measure: typeof spec0.measure === 'function' ? (area) => spec0.measure(this._bLessStageLine(area)) : spec0.measure,
            draw: (area) => spec0.draw(this._bLessStageLine(area)) };
        // the VIEW BAND over the sheet: the frame banded while it is laid
        // out and painted (_bViewBandGeo); its "(cont.)" sheets have none
        const frame = book.geo;
        book.geo = this._bViewBandGeo(frame, side);
        const L0 = this._bMapLayout(book, spec, blocks);
        let L = L0;
        const shortOf = (lay) => {
            const g = this._bMeasureMap(book, spec, lay.mapArea);
            return g && g.bracketFit ? g.bracketFit.keyShort : 0;
        };
        for (let i = 0, keyH = 0; i < 3 && spec.kind === 'power'; i++) {
            const short = shortOf(L);
            if (!short) break;
            keyH = Math.max(keyH + 20, Math.ceil(short));
            L = this._bMapLayout(book, { ...spec, keyH }, blocks);
            L.mapArea = { ...L.mapArea, keyH };
            // (round 8) the room reserved and the key still short - a stack
            // too deep for the sheet's width, not its height: the layout
            // as it was, the brackets' last resort (_bBracketGutter)
            if (i === 2 && shortOf(L)) L = { ...L0, mapArea: { ...L0.mapArea, lastResort: true } };
        }
        const view = ++book.views;
        // (in a combined page's cell, app-binder-combine.js: `zoom`, the
        // wall's as it paints in its room, and `crowded`, a sheet whose
        // tables would not sit beside or under its map at their own size -
        // what the page weighs)
        const cell = book.geo.cell ? { zoom: (this._bMeasureMap(book, spec, L.mapArea) || {}).zoom || 0,
                                       crowded: !!L.tonsOfInfo } : {};
        this._bPage(book, { ...spec, view, layout: L.kind, cols: L.cols, scale: L.scale, extent: L.extent,
                            coverage: L.coverage, ...cell }, (page, scaled) => {
            const used = spec.draw(L.mapArea) || L.mapArea;
            this._bStageLine(book, side, used.geo ? used.geo.wall : used, L.mapArea, used.y + used.h);
            scaled(() => {
                const [bx, by] = L.toBase(L.mapArea.x + 20, used.y + used.h + STAGE.h + 8);
                const [ex] = L.toBase(L.mapArea.x + L.mapArea.w, used.y);
                this._bViewBubble(book, view, spec.viewName, bx, by, spec.note, ex - bx);
                this._bDrawLayout(book, L);
            });
        });
        book.geo = frame;
        let rest = L.pack.rest;
        while (rest.length) {
            const C = this._bLayout(book, rest);
            this._bPage(book, { ...spec0, title: this._bCont(spec0.title),
                                sheetTitle: _t('{name} (cont.)').split('{name}').map(t => t.toUpperCase()).join(spec0.sheetTitle),
                                layout: C.kind, cols: C.cols },
                        () => this._bDrawLayout(book, C));
            rest = C.pack.rest;
        }
    }

    // The view's bubble under its map: a circle with the number, the name
    // in caps over a short rule beside it. `note` (a data sheet's
    // _bDataCableNote, "Port cables: etherCON") is one line under the
    // rule, inside the bubble's room (BUBBLE_H), no wider than `room`.
    // `right`: a line of words at the room's right edge, level with the name
    // or, where the name leaves it too little, with the note under it
    // (_bSimpleProcLine); wrapped onto both where neither holds it whole.
    _bViewBubble(book, number, name, x, y, note = null, room = null, right = null) {
        // (the views number in the binder's order too: the show's page
        // order gives the sheet's view its number, _bKeyPage)
        const page = book.page;
        if (page && page.viewNumber != null && page.view === number) number = page.viewNumber;
        const ctx = book.ctx;
        const r = 34;
        const cx = x + r, cy = y + r + 4;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.setLineDash([]);
        ctx.beginPath();
        for (let i = 0; i <= 36; i++) {
            const a = i / 36 * Math.PI * 2;
            const px = cx + r * Math.cos(a), py = cy + r * Math.sin(a);
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.stroke();
        this._bText(book, String(number), cx, cy + 11, { size: SZ.viewNumber, weight: 700, align: 'center' });
        const nx = cx + r + 22;
        // The name as wide as the bubble's room lets it stand, where the
        // caller gives one: shrunk to it, then cut. A long screen name on
        // a letter sheet whose type the fill grows (a Header/Footer sheet
        // at 2.3x) ran its bubble's name and rule into the title block,
        // 2026-11-17. The rule under it no longer than that room either.
        const nameRoom = Number.isFinite(room) ? Math.max(240, room - (nx - x)) : 0;
        const nameOpts = { size: SZ.view, weight: 700, upper: true,
                           ...(nameRoom ? { maxWidth: nameRoom, shrink: true } : {}) };
        const label = this._bText(book, name, nx, cy + 2, nameOpts);
        const labelW = this._bTextWidth(book, name, nameOpts);
        const ruleW = Math.max(240, Math.min(Math.ceil(labelW) + 40, nameRoom || Infinity));
        ctx.fillStyle = INK;
        ctx.fillRect(nx, cy + 12, ruleW, 3);
        let noteText = null;
        if (note) {
            const maxWidth = Math.max(240, (Number.isFinite(room) ? room : Infinity) - (nx - x));
            noteText = this._bText(book, note, nx, cy + 44, { size: SZ.foot, weight: 400, maxWidth, shrink: true });
        }
        let said = null;
        if (right && Number.isFinite(room)) {
            const edge = x + room, o = { size: SZ.cell, weight: 400 };
            const w = this._bTextWidth(book, right, o);
            const free = [edge - (nx + ruleW) - COL_GAP,
                          edge - (nx + (noteText ? this._bTextWidth(book, noteText, { size: SZ.foot, weight: 400 }) : 0)) - COL_GAP];
            const ys = [cy + 2, cy + 44];
            const at = free.findIndex(f => w <= f);
            const lines = at >= 0 ? [[right, ys[at], free[at]]]
                : this._bCellLines(book, right, SZ.cell, 400, Math.max(1, Math.min(...free)), 2, false)
                    .map((t, i) => [t, ys[i], free[i]]);
            for (const [t, ty, f] of lines) {
                this._bText(book, t, edge, ty, { ...o, align: 'right', maxWidth: Math.max(1, f), shrink: true, log: false });
            }
            if (book.log && book.page && book.page.painting) {
                book.log.texts.push(right);
                if (book.log.textInfo) book.log.textInfo.push({ text: right, size: SZ.cell, weight: 400 });
                const widest = Math.max(...lines.map(([t]) => this._bTextWidth(book, t, o)));
                said = { text: right, x: edge - widest, y: lines[0][1] - SZ.cell * 0.74, w: widest,
                         h: lines[lines.length - 1][1] - lines[0][1] + SZ.cell * 0.8 };
            }
        }
        if (book.log && book.page && book.page.painting) {
            const [px, py] = this._bLogXY(book, cx, cy);
            book.log.bubble = { number, name: label, note: noteText, x: px, y: py,
                                r: r * (book.fill ? book.fill.s : 1), ...(said ? { right: said } : {}) };
        }
    }

    // ---- the map bitmaps ----------------------------------------------------

    // A map bitmap's pixels per page unit: MAP_DPI, or the sheet's own
    // density where that is lower (book.scale; an ARCH sheet's is 1). The
    // wiring sheet reads its discs back off the bitmap at this same figure
    // (app-binder-wiring.js _bwPaintMap).
    _bMapScale(book) {
        return Math.min((book && book.scale) || 2, MAP_DPI / PX_PER_IN);
    }

    // The project's visible layers in the order render() paints them:
    // canvas by canvas (project.canvases order, a hidden canvas skipped),
    // each canvas's layers bottom to top; a project with no canvases paints
    // its layers as listed.
    _bMapDrawOrder() {
        const r = window.canvasRenderer;
        const on = ((this.project && this.project.layers) || []).filter(l => l && l.visible);
        const canvases = (this.project && Array.isArray(this.project.canvases)) ? this.project.canvases : [];
        if (!canvases.length) return on;
        const out = [];
        for (const c of canvases) {
            if (!c || c.visible === false) continue;
            for (const l of on) if (r._effectiveLayerCanvasId(l) === c.id) out.push(l);
        }
        return out;
    }

    // Why the map render() just drew cannot go as a split pair
    // (_bLayMapBitmap), or null when it can. A split paints every cabinet
    // fill on the map first and everything else over them, where render()
    // paints the layers bottom to top and each screen whole - its fills,
    // then its borders, runs, discs, tags and name. The two agree only
    // where nothing painted before a fill lies under that fill, so the map
    // stays one PNG when:
    //   - an image or text layer is painted before a screen: a picture or
    //     a caption under the cabinets would come out on top of them;
    //   - a Power or Data map carries more than one screen (a group's
    //     sheets): each member's runs, discs, tags and brackets are painted
    //     before the next member's fills and reach over the seam onto them;
    //   - the show map carries a screen group: its one label spans the
    //     whole wall, painted with one member, under the others' fills;
    //   - two screens overlap: the upper one's fills cover the lower one's
    //     borders and lettering;
    //   - two cabinets of one screen overlap, the same inside the screen;
    //   - a cabinet is hidden on a map painted without the per-cabinet clip
    //     (`clipped` false: a screen's own sheets, ignoreRasterBounds): its
    //     dashed ghost outline straddles its edge, and the half that falls
    //     on a neighbor painted after it is under that neighbor's fill.
    // Everything else is painted after every fill it could touch: a
    // screen's borders sit inside its own cabinets, its name and sizes are
    // clipped to its own bounds, and the crossing runs, the held-back group
    // names, the error overlays and the BACK VIEW badge come after every
    // screen. What the PAGE has under the map is _bInkUnderMap's.
    _bMapSplitBlocker({ view, clipped }) {
        const r = window.canvasRenderer;
        const order = this._bMapDrawOrder();
        const isScreen = (l) => (l.type || 'screen') === 'screen';
        const screens = order.filter(isScreen);
        if (!screens.length) return null;
        const top = order.lastIndexOf(screens[screens.length - 1]);
        if (order.some((l, i) => i < top && !isScreen(l))) return 'an image or text layer under a screen';
        if (view !== 'show-look' && screens.length > 1) return 'more than one screen';
        if (screens.length > 1 && typeof this.groupMembersOf === 'function') {
            const on = new Set(screens);
            if (screens.some(l => this.groupMembersOf(l).filter(m => on.has(m)).length > 1)) return 'a screen group';
        }
        const canvases = (this.project && Array.isArray(this.project.canvases)) ? this.project.canvases : [];
        const rects = screens.map(l => {
            const cid = r._effectiveLayerCanvasId(l);
            const ws = r._canvasWorkspace(canvases.find(c => c && c.id === cid) || null);
            // the box the screen is drawn in on this map: turned on the show
            // map, as it hangs; a screen sheet's map is one screen
            if (view === 'show-look' && typeof this._bShowDrawnBox === 'function') {
                const d = this._bShowDrawnBox(l);
                return { x: ws.wx + d.x, y: ws.wy + d.y, w: d.w, h: d.h };
            }
            const b = r.getLayerBounds(l);
            const { dx, dy } = r.getLayerRenderOffset(l);
            return { x: ws.wx + b.x + dx, y: ws.wy + b.y + dy, w: b.width, h: b.height };
        });
        const meet = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-6
            && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1e-6;
        for (let i = 0; i < rects.length; i++) {
            for (let j = i + 1; j < rects.length; j++) if (meet(rects[i], rects[j])) return 'two screens overlap';
        }
        if (screens.some(l => this._bCabinetsOverlap(l))) return 'two cabinets overlap';
        if (!clipped && screens.some(l => (l.panels || []).some(p => p && p.hidden))) return 'a hidden cabinet';
        return null;
    }

    // Whether any two of a screen's cabinets overlap - a shared edge is not
    // an overlap: a sweep along x, holding the cabinets still open there.
    _bCabinetsOverlap(layer) {
        const ps = (layer.panels || []).filter(p => p && p.width > 0 && p.height > 0)
            .sort((a, b) => a.x - b.x);
        const open = [];
        for (const p of ps) {
            for (let i = open.length - 1; i >= 0; i--) {
                if (open[i].x + open[i].width <= p.x + 1e-6) open.splice(i, 1);
            }
            if (open.some(q => Math.min(q.y + q.height, p.y + p.height) - Math.max(q.y, p.y) > 1e-6)) return true;
            open.push(p);
        }
        return false;
    }

    // Whether the page already carries ink under a map's rect (`rect` in
    // the context's units, as drawImage takes it) - anything but a fill of
    // `matte`, the sheet's white or the overview's gray, and anything a
    // later matte fill covers whole - by the display list written so far.
    // A split pair's JPEG is opaque and would hide it.
    // Text is measured in the sheet's own face and given an em above and
    // below its anchor; turned text, a square round the anchor its width
    // and an em either way.
    _bInkUnderMap(book, rect, matte) {
        const t = book.realCtx.getTransform();
        const S = book.scale || 1;
        const [x, y, w, h] = rect;
        const xs = [x, x + w].map((u, i) => (t.a * u + t.c * [y, y + h][i] + t.e) / S);
        const ys = [x, x + w].map((u, i) => (t.b * u + t.d * [y, y + h][i] + t.f) / S);
        const R = { x: Math.min(...xs), y: Math.min(...ys), w: Math.abs(xs[1] - xs[0]), h: Math.abs(ys[1] - ys[0]) };
        const meets = (b) => Math.min(b.x + b.w, R.x + R.w) - Math.max(b.x, R.x) > 0.01
            && Math.min(b.y + b.h, R.y + R.h) - Math.max(b.y, R.y) > 0.01;
        const covers = (b) => b.x <= R.x + 0.01 && b.y <= R.y + 0.01
            && b.x + b.w >= R.x + R.w - 0.01 && b.y + b.h >= R.y + R.h - 0.01;
        let found = null;
        for (const op of (book.page && book.page.ops) || []) {
            let b;
            if (op.op === 'rect' && !op.stroke) {
                // a fill of the matte: whatever it covers whole is gone, and
                // it is the very color the JPEG is flattened onto
                if (op.fill === matte) { if (covers(op)) found = null; continue; }
                b = op;
            } else if (op.op === 'rect') {
                // a stroked rect is its four edges, not its inside
                const p = (op.width || 0) / 2;
                const edges = [{ x: op.x - p, y: op.y - p, w: op.w + p * 2, h: p * 2 },
                               { x: op.x - p, y: op.y + op.h - p, w: op.w + p * 2, h: p * 2 },
                               { x: op.x - p, y: op.y - p, w: p * 2, h: op.h + p * 2 },
                               { x: op.x + op.w - p, y: op.y - p, w: p * 2, h: op.h + p * 2 }];
                if (edges.some(meets)) found = 'ink under the map';
                continue;
            } else if (op.op === 'line') {
                const px = op.points.map(p => p[0]), py = op.points.map(p => p[1]);
                const pad = (op.width || 0) / 2;
                b = { x: Math.min(...px) - pad, y: Math.min(...py) - pad,
                      w: Math.max(...px) - Math.min(...px) + pad * 2, h: Math.max(...py) - Math.min(...py) + pad * 2 };
            } else if (op.op === 'text') {
                // its own context: the book's carries the sheet's font state
                const mc = this._binderInkMeasure
                    || (this._binderInkMeasure = document.createElement('canvas').getContext('2d'));
                mc.font = this._bFont(op.size, op.weight);
                const tw = mc.measureText(op.text).width, sz = op.size || 0;
                if (op.rotate) {
                    const n = Math.max(tw, sz) + sz;
                    b = { x: op.x - n, y: op.y - n, w: n * 2, h: n * 2 };
                } else {
                    const left = op.align === 'center' ? op.x - tw / 2
                        : (op.align === 'right' || op.align === 'end') ? op.x - tw : op.x;
                    // a whole em above and below the anchor covers every baseline
                    b = { x: left - 2, y: op.y - sz * 1.2, w: tw + 4, h: sz * 2.4 };
                }
            } else {
                b = { x: op.x, y: op.y, w: op.w, h: op.h };
            }
            if (meets(b)) found = 'ink under the map';
        }
        return found;
    }

    // Lays the map bitmap `off` - render()'s whole render of the map, the
    // renderer still set up for it - into the sheet at `rect` through the
    // recording context, as whichever comes out smaller:
    //   - one PNG of `off`, lossless, exactly as drawn; or
    //   - its SPLIT PAIR at the same rect: the cabinet fills alone (the
    //     Panels stage) flattened onto `matte` - the color the page has
    //     under the map - as a JPEG, and everything else (every other
    //     stage) as a transparent PNG laid over it. The text, runs, discs,
    //     tags and borders stay lossless; only the fills take the JPEG,
    //     and a gradient's smooth ramp is where PNG costs a dozen times as
    //     much (2026-11-03: a gradient show's binder posted 253 MB as PNGs,
    //     13 MB split; a flat show's PNGs stay the smaller).
    // The pair is tried only where it shows the same map: nothing but the
    // matte under it on the page (_bInkUnderMap) and nothing `blocker()`
    // names (the painter's _bMapSplitBlocker). book.log, where kept, gets
    // one entry per map in `mapBitmaps`.
    _bLayMapBitmap(book, off, rect, matte, blocker) {
        const single = off.toDataURL('image/png');
        const blocked = this._bInkUnderMap(book, rect, matte) || (blocker ? blocker() : null);
        const passes = this._binderSplitCanvases
            || (this._binderSplitCanvases = [document.createElement('canvas'), document.createElement('canvas')]);
        try {
            const pair = blocked ? null : this._bSplitMapPair(off, matte, passes);
            const pairLen = pair ? pair[0].length + pair[1].length : null;
            const split = !!pair && pairLen < single.length;
            if (book.log) {
                (book.log.mapBitmaps || (book.log.mapBitmaps = [])).push(
                    { split, blocked: blocked || null, png: single.length, pair: pairLen });
            }
            // the export's log: this sheet's map (sizes only)
            if (book.run && Array.isArray(book.run.mapLog)) {
                // (its page in the binder: the show's page order puts the
                // sheets in their places once they are painted)
                const at = book.edit && book.page && Number.isFinite(book.page.at) ? book.page.at : book.records.length;
                book.run.mapLog.push({ page: at + 1, w: off.width, h: off.height,
                    enc: split ? 'jpeg+png' : 'png', kb: Math.round((split ? pairLen : single.length) * 3 / 4 / 1024) });
            }
            if (split) {
                passes.forEach((c, i) => {
                    c._binderDataUrl = pair[i];
                    book.ctx.drawImage(c, ...rect);
                });
            } else {
                off._binderDataUrl = single;
                book.ctx.drawImage(off, ...rect);
            }
        } finally {
            delete off._binderDataUrl;
            // the pair's canvases are a whole map each: let them go now
            for (const c of passes) { delete c._binderDataUrl; c.width = 0; c.height = 0; }
        }
    }

    // The split pair of the map in `off`: two more renders, the fills alone
    // onto passes[0] and everything else onto passes[1], at off's size and
    // the renderer's transform; the fills flattened onto `matte` (a JPEG has
    // no alpha) and both encoded - [JPEG, PNG] data URLs - or null when the
    // renderer names no stages. The passes are quiet: the label registry is
    // put aside and _binderQuietPass turns the wiring sheet's disc watch
    // away, so what the painter read off the whole render stands alone.
    _bSplitMapPair(off, matte, passes) {
        const r = window.canvasRenderer;
        // (only the stages the map itself was rendered with: a wiring
        // sheet's map leaves its name plate to a pass of its own,
        // _bPlatePass)
        const only = r.renderStages;
        const stages = ((window.CanvasRenderer && window.CanvasRenderer.RENDER_STAGES) || [])
            .filter(n => !only || only.has(n));
        if (!stages.includes('Panels')) return null;
        // 'Canvas outline' is drawn only when the stage list asks for it;
        // 'Background' is the export's own clear
        const over = stages.filter(n => n !== 'Panels' && n !== 'Background' && n !== 'Canvas outline');
        const saved = { canvas: r.canvas, ctx: r.ctx, stages: r.renderStages,
                        probe: r.labelProbe, radii: r._labelProbeRadii };
        this._binderQuietPass = true;
        r.labelProbe = null;
        r._labelProbeRadii = null;
        try {
            [[['Panels'], passes[0]], [over, passes[1]]].forEach(([names, c]) => {
                c.width = off.width;
                c.height = off.height;
                r.canvas = c;
                r.ctx = c.getContext('2d', { alpha: true });
                r.renderStages = new Set(names);
                r.render();
            });
        } finally {
            r.canvas = saved.canvas;
            r.ctx = saved.ctx;
            r.renderStages = saved.stages;
            r.labelProbe = saved.probe;
            r._labelProbeRadii = saved.radii;
            this._binderQuietPass = false;
        }
        const fx = passes[0].getContext('2d');
        fx.save();
        fx.setTransform(1, 0, 0, 1, 0, 0);
        fx.globalCompositeOperation = 'destination-over';
        fx.fillStyle = matte;
        fx.fillRect(0, 0, passes[0].width, passes[0].height);
        fx.restore();
        return [passes[0].toDataURL('image/jpeg', MAP_JPEG_QUALITY), passes[1].toDataURL('image/png')];
    }

    // THE NAME PLATE'S OWN PASS (_bPaintMap's `_binderPlatesLater`): the
    // map's 'Screen name' stage alone - the plate and the lines under it,
    // exactly as the app draws them on that tab - onto a canvas the size
    // of the map's bitmap `off`, at the renderer's transform, so it lies
    // on the map pixel for pixel. Not quiet: its text goes to the sheet's
    // map log and its ink to the sheet's overlay line, as the map's did.
    // { canvas, ink: [x1, y1, x2, y2] in the canvas's pixels, null where
    // nothing was drawn, `whole` where it drew other than boxes and text
    // and so is laid whole }. The renderer's probe is set aside: the plate
    // is no entry of the label registry, and the walls' edges the render
    // notes were noted once already.
    _bPlatePass(book, off, mapStages) {
        const r = window.canvasRenderer;
        // (a canvas of its own each time: what this pass hangs on its
        // context, and what the sheet's overlay line hangs there, is this
        // sheet's alone)
        const c = document.createElement('canvas');
        c.width = off.width;
        c.height = off.height;
        const cx = c.getContext('2d', { alpha: true });
        const out = { canvas: c, ink: null, whole: false };
        // (an image or text layer over the plate is cut out of it: no ink)
        const cutting = () => cx.globalCompositeOperation === 'destination-out';
        // (the bubbles a plate covers, drawn over it: inside its own ink, and
        // the map's lettering already)
        const again = () => !!r._markReplay;
        const grow = (x, y, w, h) => {
            if (cutting() || again()) return;
            const m = cx.getTransform();
            for (const [px, py] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
                const X = m.a * px + m.c * py + m.e, Y = m.b * px + m.d * py + m.f;
                if (!Number.isFinite(X) || !Number.isFinite(Y)) continue;
                out.ink = out.ink ? [Math.min(out.ink[0], X), Math.min(out.ink[1], Y),
                                     Math.max(out.ink[2], X), Math.max(out.ink[3], Y)] : [X, Y, X, Y];
            }
        };
        const fillRect = cx.fillRect.bind(cx), fillText = cx.fillText.bind(cx);
        cx.fillRect = (x, y, w, h) => { grow(x, y, w, h); return fillRect(x, y, w, h); };
        cx.fillText = (t, x, y, w) => {
            const mt = cx.measureText(String(t));
            const left = mt.actualBoundingBoxLeft || 0, right = mt.actualBoundingBoxRight || mt.width;
            const up = mt.actualBoundingBoxAscent || 0, down = mt.actualBoundingBoxDescent || 0;
            grow(x - left, y - up, left + right, up + down);
            if (book.log && book.log.mapTexts && !cutting() && !again()) book.log.mapTexts.push(String(t));
            return w === undefined ? fillText(t, x, y) : fillText(t, x, y, w);
        };
        // anything else put down: the canvas is laid whole
        for (const k of ['fill', 'stroke', 'strokeRect', 'strokeText', 'drawImage']) {
            const real = cx[k].bind(cx);
            cx[k] = (...a) => {
                if (!cutting() && !again()) { out.whole = true; out.ink = [0, 0, c.width, c.height]; }
                return real(...a);
            };
        }
        const saved = { canvas: r.canvas, ctx: r.ctx, stages: r.renderStages,
                        probe: r.labelProbe, radii: r._labelProbeRadii };
        r.labelProbe = null;
        r._labelProbeRadii = null;
        try {
            r.canvas = c;
            r.ctx = cx;
            r.renderStages = new Set(['Screen name']);
            r.knockOutOverlays = true;
            r.render();
        } finally {
            r.knockOutOverlays = false;
            r.canvas = saved.canvas;
            r.ctx = saved.ctx;
            r.renderStages = mapStages;
            r.labelProbe = saved.probe;
            r._labelProbeRadii = saved.radii;
        }
        return out;
    }

    // The name plate's canvas (_bPlatePass) laid on the sheet at `rect`
    // ([x, y, w, h], the map bitmap's own rect), over everything the sheet
    // drew before it: cut to the ink it holds (`ink`, its pixels, a hair
    // past it for the type's anti-aliasing), so the record carries a small
    // picture. The sheet's log gets the plate's place in page units.
    _bLayPlates(book, canvas, rect, ink) {
        if (!canvas || !rect || !ink || !canvas.width || !canvas.height) return null;
        const [rx, ry, rw, rh] = rect;
        const sx = canvas.width / Math.max(1e-6, rw), sy = canvas.height / Math.max(1e-6, rh);
        const pad = 3;
        const x1 = Math.max(0, Math.floor(ink[0]) - pad), y1 = Math.max(0, Math.floor(ink[1]) - pad);
        const x2 = Math.min(canvas.width, Math.ceil(ink[2]) + pad), y2 = Math.min(canvas.height, Math.ceil(ink[3]) + pad);
        if (x2 <= x1 || y2 <= y1) return null;
        const crop = this._binderPlateCrop || (this._binderPlateCrop = document.createElement('canvas'));
        crop.width = x2 - x1;
        crop.height = y2 - y1;
        crop.getContext('2d').drawImage(canvas, x1, y1, x2 - x1, y2 - y1, 0, 0, x2 - x1, y2 - y1);
        const at = { x: rx + x1 / sx, y: ry + y1 / sy, w: (x2 - x1) / sx, h: (y2 - y1) / sy };
        try {
            crop._binderDataUrl = crop.toDataURL('image/png');
            book.ctx.drawImage(crop, at.x, at.y, at.w, at.h);
        } finally {
            delete crop._binderDataUrl;
            crop.width = 0;
            crop.height = 0;
        }
        if (book.log) (book.log.plates || (book.log.plates = [])).push({ ...at });
        return at;
    }

    // ---- the map ------------------------------------------------------------

    // The screen's map through the canvas renderer, in exportMode, in the
    // binder's palette, with the screen-name plate off (the title block
    // names the screen; the plate sat over the circuit labels), onto an
    // offscreen canvas that is then laid into the sheet's map area.
    // Returns the sheet geometry - where a processor-coord rect of this
    // layer lands on the sheet - so the rulers and the brackets can be
    // drawn around it in sheet space. `area` is { x, y, w, h }: the wall
    // scales uniformly to fit it between the gutters (capped at
    // MAP_ZOOM_CAP) and the area actually used comes back as geo.area.
    //
    // Print density: the offscreen canvas is _bMapScale(book) times the
    // map's sheet size - times the sheet's fill scale, where the drawing
    // is painted larger (book.fill) - and the renderer draws at that times
    // the zoom, so the wall's text and lines come out at MAP_DPI on the
    // paper whatever the fill. Only the bitmap's density is set here: the
    // map's place, its type sizes and line widths are in page units and
    // never move with it. geo.extent is the map's compact extent in the
    // area: the wall with its gutters, and the height used.
    _bMap(book, layer, view, area, gutter) {
        // The set's one View choice, for the length of this paint: the
        // renderer mirrors a Power, Data or Header/Footer map when ITS
        // canvas's perspective key says 'back', so every canvas (and the project
        // root, the legacy single-canvas keys) is set to the binder's side
        // and put back afterwards - the workspace's own Front / Back
        // toggles read exactly as before, nothing is persisted. A caller
        // with a bare book (a test's) reads as front.
        const side = VIEW_PERSPECTIVE[book && book.meta && book.meta.view] || 'front';
        return this._bWithPerspective(side, () => this._bPaintMap(book, layer, view, area, gutter));
    }

    // Every canvas's perspective keys and the project root's set
    // to `side` ('front' or 'back') while `fn` runs, then every value put
    // back - a key that was absent is absent again - whatever fn did or
    // threw. The renderer is the only reader; no PUT, no undo entry.
    _bWithPerspective(side, fn) {
        const proj = this.project;
        if (!proj || typeof proj !== 'object') return fn();
        const holders = [proj, ...(Array.isArray(proj.canvases) ? proj.canvases : [])]
            .filter(h => h && typeof h === 'object');
        const saved = holders.map(h => [h, PERSPECTIVE_KEYS.map(k =>
            [Object.prototype.hasOwnProperty.call(h, k), h[k]])]);
        try {
            for (const h of holders) for (const k of PERSPECTIVE_KEYS) h[k] = side;
            return fn();
        } finally {
            for (const [h, vals] of saved) {
                PERSPECTIVE_KEYS.forEach((k, i) => {
                    const [had, v] = vals[i];
                    if (had) h[k] = v; else delete h[k];
                });
            }
        }
    }

    // `target` is a screen, or a sheet subject (_bSubject): a GROUP draws
    // every member as it sits on the canvas, framed on their union; a
    // MEMBER of a group printed by screens is framed on its own wall with
    // the rest of the group still on (hidden, the walk across the group
    // would fall apart and the member would draw a routing of its own -
    // getAutoRoutePlan skips a hidden member) and everything of the other
    // members cut off the bitmap: their cabinets, and whatever stands
    // outside this member's wall and its gutters, but for the labels that
    // reach this wall, which print whole (_bAstride, _bRestoreLabels). The
    // Names switch reads the sheet's own choice while it paints - 'group'
    // on a group sheet, 'screens' on a member's.
    _bPaintMap(book, target, view, area, gutter) {
        const r = window.canvasRenderer;
        const subject = this._bSubject(target);
        const layer = subject.layers[0];
        // the gutters: the rulers' and the brackets' room by default; a
        // caller that draws neither (the wiring sheet) passes its own
        // (or an area that names its own, a simple map's)
        let G = gutter || area.gutter || MAP_GUTTER;
        book.bracketBase = area.gutter ? BR_BASE_SIMPLE : BR_BASE;
        const S = this._bMapScale(book) * ((book.fill && book.fill.s) || 1);
        const canvases = (this.project && Array.isArray(this.project.canvases)) ? this.project.canvases : [];
        const saved = {
            canvas: r.canvas, ctx: r.ctx, exportMode: r.exportMode, transparent: r.exportTransparentBg,
            printer: r.printerMode, viewMode: r.viewMode, zoom: r.zoom, panX: r.panX, panY: r.panY,
            hideNames: r.hideScreenNames,
            ignoreRaster: r.ignoreRasterBounds, noBadge: r.binderNoBadge,
            stages: r.renderStages,
            rigRoom: r.riggingTopRoom, rigRoomBelow: r.riggingBottomRoom, rigSolo: r.riggingSolo,
            rigSides: r.riggingSideRooms, rigTags: r.riggingTagRooms, tagRoom: r.tagRoom,
            active: this.project ? this.project.active_canvas_id : null,
            canvasVis: canvases.map(c => [c, c.visible]),
            layerVis: (this.project.layers || []).map(l => [l, l.visible]),
            nameForce: this._nameDisplayForce,
        };
        let inner = {
            x: area.x + G.left, y: area.y + G.top,
            w: area.w - G.left - G.right,
            h: (Number.isFinite(area.h) ? area.h : Infinity) - G.top - G.bottom,
        };
        let geo = null;
        // the screens' visibility as the user left it, for the labels that
        // compare names across the show (distroLabel) while the map below
        // hides every screen but its subject's
        const hadVis = this._labelVisibility;
        if (!hadVis) this._labelVisibility = new Map(saved.layerVis);
        try {
            r.viewMode = view;
            const cid = (layer.show_canvas_id || layer.canvas_id) || null;
            const canvas = canvases.find(c => c && c.id === cid) || null;
            canvases.forEach(c => { c.visible = (canvas ? c.id === canvas.id : true); });
            if (canvas && this.project) this.project.active_canvas_id = canvas.id;
            const on = new Set(subject.members);
            (this.project.layers || []).forEach(l => { if (!on.has(l)) l.visible = false; });
            subject.members.forEach(l => { l.visible = true; });
            // A group's sheet draws the wall by its group name and a
            // member's sheet by the screen's own, whatever the group's
            // Names value: pinned on the one reader (groupNameDisplayFor)
            // for this view while the map draws, the project untouched.
            if (subject.kind !== 'layer') {
                this._nameDisplayForce = { [view]: subject.kind === 'group' ? 'group' : 'screens' };
            }
            const ws = r._canvasWorkspace(canvas);
            const mirrored = !!(canvas && r._isCanvasMirrored(canvas));
            const crw = canvas ? ((canvas.show_raster_width) || canvas.raster_width || 0) : 0;
            const offs = new Map(subject.members.map(l => [l, r.getLayerRenderOffset(l)]));
            // Each screen's turn on this sheet's view, as the renderer turns
            // its picture about the wall's middle (canvas.js _layerDrawFrame,
            // _turnSource): a Power or Data map the screen as it hangs (its
            // Show Look rotation), a Header/Footer map its Pixel Map's.
            const turnOf = (l) => (typeof r._layerDrawFrame === 'function' ? r._layerDrawFrame(l) : null);
            const turns = new Map(subject.members.map(l => [l, turnOf(l)]));
            // A processor-coord rect of a screen (this layer unless named),
            // in the canvas's drawn frame: turned with the screen's picture
            // (a quarter turn swaps its width and height), then mirrored
            // around the raster's right edge on a Back view.
            const local = (px, py, pw, ph, l = layer) => {
                const fr = turns.has(l) ? turns.get(l) : turnOf(l);
                if (fr && fr.rot) {
                    const c = r._drawnPoint(fr, px + pw / 2, py + ph / 2);
                    if (fr.swap) [pw, ph] = [ph, pw];
                    px = c.x - pw / 2;
                    py = c.y - ph / 2;
                }
                const { dx, dy } = offs.get(l) || r.getLayerRenderOffset(l);
                return { x: mirrored ? crw - (px + dx + pw) : px + dx, y: py + dy, w: pw, h: ph };
            };
            const boundsOf = (l) => { const b = r.getLayerBounds(l); return local(b.x, b.y, b.width, b.height, l); };
            let wall = boundsOf(layer);
            for (const l of subject.layers.slice(1)) {
                const w = boundsOf(l);
                const x1 = Math.min(wall.x, w.x), y1 = Math.min(wall.y, w.y);
                wall = { x: x1, y: y1, w: Math.max(wall.x + wall.w, w.x + w.w) - x1,
                         h: Math.max(wall.y + wall.h, w.y + w.h) - y1 };
            }
            const ww = Math.max(1, wall.w), wh = Math.max(1, wall.h);
            // What stands astride a member's edge reaches past its wall by
            // this much, in the wall's own units: the wall is framed with
            // it, so a label kept whole on the sheet stays on the sheet.
            // A Header/Footer sheet of one screen whose bars cross a group's
            // seam: the part over the neighbor is drawn too (dashed), so the
            // wall is framed with it.
            let over = subject.kind === 'member'
                ? this._bMemberOverhang(book, subject, view, ws, wall)
                : (view === 'rigging' && subject.kind === 'layer' ? this._bRiggingOverhang(layer, mirrored) : NO_OVERHANG);
            // A power map's multi bands stacked a row higher (two brackets
            // that meet end to end, _bBandRowsOver): the gutter holds one
            // row, so the rows over it are framed with the wall, as an
            // overhang at its head - the second pill's glyphs were cut by
            // the bitmap's top edge. Not on a sheet that draws no gutter
            // (the wiring sheet), whose bitmap is the wall alone.
            const bandLift = !gutter && view === 'power' ? this._bBandRowsOver(subject.layers) : 0;
            if (bandLift > 0) over = { ...over, top: over.top + bandLift };
            // The powered breakout boxes' tags stand outside the wall, in
            // rows: framed with it. A wiring sheet draws each box as a block
            // of its own instead, and a member's sheet its own boxes only.
            r.boxPowerOff = !!gutter;
            r.boxPowerOnly = subject.kind === 'member' ? new Set([layer.id]) : null;
            const over0 = over, G0 = G, inner0 = inner;
            let fw = 0, fh = 0, tagReach = NO_OVERHANG;
            // A power map's brackets (_bBoxBrackets) get the room they
            // need: where a deep stack or a crowded side will not fit the
            // gutter even at its closest step, the gutter grows that side
            // and the wall draws smaller (round 6: a 36 x 6 wall's single
            // circuit multis ran off the sheet and over the title block).
            // Where every label fits whole at the gutter's own size the
            // wall keeps its size; a lone bracket's label may still use
            // the free space beside it, so it can print larger than it
            // once did. Where labels will not fit whole, the brackets
            // take short tags and a key (_bBracketGutter): a key under
            // the wall takes its height from the gutter's foot, never
            // past the height the sheet's layout gave the map (hCap).
            let bracketCompact = 0;
            let bracketFit = null;
            let zoom = 0;
            const roomOf = (g) => ({ x: area.x + g.left, y: area.y + g.top, w: area.w - g.left - g.right,
                                     h: (Number.isFinite(area.h) ? area.h : Infinity) - g.top - g.bottom });
            const frame = () => {
                over = { left: Math.max(over0.left, tagReach.left), right: Math.max(over0.right, tagReach.right),
                         top: Math.max(over0.top, tagReach.top), bottom: Math.max(over0.bottom, tagReach.bottom) };
                fw = ww + over.left + over.right;
                fh = wh + over.top + over.bottom;
                G = G0;
                inner = inner0;
                // (the rulers stand in the tags' own gap: the gutter over
                // the wall is not theirs any more)
                if (r.boxTagGap && tagReach.top > 0 && G.top > TAG_GUTTER) {
                    G = { ...G, top: TAG_GUTTER };
                    inner = roomOf(G);
                }
                if (!gutter && view === 'power' && book.list) {
                    const fit = this._bBracketGutter(book, subject, layer, wall, local, area, G, ww, wh, over);
                    bracketCompact = fit.compact;
                    bracketFit = fit;
                    if (fit.G !== G || fit.hCap) {
                        G = fit.G;
                        inner = roomOf(G);
                        if (fit.hCap) inner.h = Math.min(inner.h, fit.hCap - G.top - G.bottom);
                    }
                }
                // One zoom for both axes - the wall is never scaled
                // non-uniformly: it fits the area, and never past the cap.
                zoom = Math.min(inner.w / fw, inner.h / fh, this._bZoomCap(book));
            };
            // THE RULERS BY THE WALL (owner, 2026-12-16: "the hash numbering
            // of the panels should be under the XD marking not above it at
            // the top"): the breakout boxes' tags stand off the wall by the
            // room the rulers take on paper (canvas-power.js boxTagGap, in
            // the wall's own units), so the gap follows the zoom and the
            // zoom the gap. Not over a map that draws its multi bands there,
            // whose own leg ruler names the columns.
            r.boxTagGap = r.boxTagClear = null;
            if (!gutter) tagReach = this._bBoxPowerReach(book, subject, view, ws, wall);
            frame();
            // (the cabinets in the wall's own units, as the sheet draws them)
            const inWall = { mirrored, swapOf: (l) => { const fr = turns.get(l || layer); return !!(fr && fr.swap); },
                             rect: (px, py, pw, ph, on) => {
                                 const q = local(px, py, pw, ph, on || layer);
                                 return { ...q, x: q.x - wall.x, y: q.y - wall.y };
                             } };
            let ruled = !subject.layers.some(l => l.showSocaBrackets === true) && (tagReach.top > 0 || tagReach.left > 0);
            // The line along the wall's edge over the columns a box feeds is a
            // quarter of the label size thick: the rulers start right past it
            // where that is more than the room they leave by the wall.
            const size = Math.max(12, ...subject.layers.map(l => l.powerLabelSize || 14));
            const lift = () => Math.max(0, 0.25 * size * zoom - 9);
            const near = tagReach;
            for (let i = 0; ruled && i < 4; i++) {
                const had = r.boxTagGap;
                const need = { top: (COL_RULER_H + 12 + lift()) / zoom, left: (this._bRulerBand(book, subject).left + lift()) / zoom };
                if (had && had.top >= need.top && (!(tagReach.left > 0) || had.left >= need.left)) break;
                // (in steps of a twentieth, so one layout's is another's)
                const step = (v) => Math.pow(1.05, Math.ceil(Math.log(v) / Math.log(1.05) - 1e-9));
                r.boxTagGap = { top: step(need.top), left: tagReach.left > 0 ? step(need.left) : 0 };
                r.boxTagClear = this._bRulerClear(book, subject, inWall, (COL_RULER_H + 12 + lift()) / r.boxTagGap.top);
                tagReach = this._bBoxPowerReach(book, subject, view, ws, wall);
                frame();
            }
            // (tags that kept to the wall, and left no such room: the rulers
            // stand past them)
            if (ruled && tagReach.top > 0 && tagReach.top <= near.top + 0.01 && r.boxTagGap.top > size * 0.65) {
                ruled = false;
                r.boxTagGap = r.boxTagClear = null;
                tagReach = this._bBoxPowerReach(book, subject, view, ws, wall);
                frame();
            }
            const drawW = wall.w * zoom, drawH = wall.h * zoom;
            const reach = { left: over.left * zoom, right: over.right * zoom,
                            top: over.top * zoom, bottom: over.bottom * zoom };
            const used = { x: area.x, y: area.y, w: area.w,
                           h: Math.round(drawH + reach.top + reach.bottom + G.top + G.bottom) };
            // the wall's sheet origin, the frame centered across the room
            const ox = inner.x + (inner.w - fw * zoom) / 2 + reach.left;
            const oy = inner.y + reach.top;
            const toPage = (lx, ly) => ({ x: ox + (lx - wall.x) * zoom, y: oy + (ly - wall.y) * zoom });
            geo = {
                zoom, wall: { x: ox, y: oy, w: drawW, h: drawH }, mirrored, area: used,
                // past the wall on each side, in sheet units, and the
                // labels standing astride its edge (filled in as it paints)
                reach, astride: [],
                extent: { x: ox - reach.left - G.left, y: area.y,
                          w: Math.ceil(fw * zoom) + G.left + G.right, h: used.h },
                // does this sheet draw `l` turned a quarter (its rows run
                // across the sheet): the turn the map was painted with
                swapOf: (l) => { const fr = turns.get(l || layer); return !!(fr && fr.swap); },
                rect: (px, py, pw, ph, onLayer) => {
                    const l = local(px, py, pw, ph, onLayer || layer);
                    const p = toPage(l.x, l.y);
                    return { x: p.x, y: p.y, w: l.w * zoom, h: l.h * zoom };
                },
                // how tight the brackets sit, their tags and key
                // (_bBracketGutter)
                bracketCompact,
                bracketFit,
                // how far the rulers stand off the wall past their own gap
                rulerLift: { top: ruled && tagReach.top > 0 ? lift() : 0, left: ruled && tagReach.left > 0 ? lift() : 0 },
                // what a box of ink (sheet units) has to clear to stay on the
                // sheet: everything is kept but on a member's sheet, which
                // keeps its own wall and gutters and none of another member's
                keep: () => true,
            };
            // A member's sheet: what is cut off its bitmap - every other
            // member's wall - and the room it keeps, its own wall with the
            // gutters (a hair past them where the gutter is none).
            let cut = null;
            if (subject.kind === 'member') {
                const pad = 8;
                // (and the multi bands stacked over the gutter's one row)
                const lift = bandLift * zoom;
                // (and its breakout boxes' tags)
                const side = { left: Math.max(G.left, tagReach.left * zoom), right: Math.max(G.right, tagReach.right * zoom),
                               top: Math.max(G.top + lift, tagReach.top * zoom),
                               bottom: Math.max(G.bottom, tagReach.bottom * zoom) };
                const keep = { x: ox - side.left - pad, y: oy - side.top - pad,
                               w: drawW + side.left + side.right + pad * 2, h: drawH + side.top + side.bottom + pad * 2 };
                const peers = subject.members.filter(l => l !== layer).map(l => {
                    const b = r.getLayerBounds(l);
                    return geo.rect(b.x, b.y, b.width, b.height, l);
                });
                const meets = (a, b) => Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x)
                    && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y);
                const inside = (a, b) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5
                    && a.x + a.w <= b.x + b.w + 0.5 && a.y + a.h <= b.y + b.h + 0.5;
                geo.keep = (box) => meets(box, keep) && !peers.some(pr => inside(box, pr));
                cut = { keep, peers };
            }
            if (book.page && book.page.painting) {
                if (book.log) {
                    // in page units (a map sheet paints its map outside the
                    // fill, so this is the identity; a fill on the context
                    // would carry through): the wall as it lands, its zoom
                    // on the page, the sheet's fill scale, the area the
                    // bitmap is laid in - the image op's very rect
                    const F = (book.fill && book.fill.s) || 1;
                    book.log.map = { ...this._bLogRect(book, geo.wall), zoom: zoom * F, baseZoom: zoom,
                                     scale: (book.page && book.page.scale) || 1,
                                     area: this._bLogRect(book, used) };
                }
                const off = this._binderMapCanvas || (this._binderMapCanvas = document.createElement('canvas'));
                off.width = Math.max(1, Math.round(used.w * S));
                off.height = Math.max(1, Math.round(used.h * S));
                const offCtx = off.getContext('2d', { alpha: true });
                // One canvas, one context for every sheet: drop the last
                // sheet's listeners first, or each sheet's wrapped the one
                // before it and an earlier sheet's log went on collecting
                // every later sheet's lettering.
                delete offCtx.fillText;
                delete offCtx.setLineDash;
                if (book.log) {
                    const oT = offCtx.fillText.bind(offCtx), oD = offCtx.setLineDash.bind(offCtx);
                    offCtx.fillText = (t, x, y, w) => { book.log.mapTexts.push(String(t)); return oT(t, x, y, w); };
                    offCtx.setLineDash = (d) => { book.log.dashes.push(Array.from(d || [])); return oD(d); };
                }
                r.canvas = off;
                r.ctx = offCtx;
                r.exportMode = true;
                r.exportTransparentBg = true;
                r.hideScreenNames = binderHidesNames(view);
                // no BACK badge on the map: the sheet's VIEW BAND says it
                r.binderNoBadge = true;
                // This sheet is ONE screen on its own page: the processor's
                // raster is not what bounds it, and clipping panels to the
                // raster cut the wall wherever a screen stood further down or
                // across the canvas than the raster reaches (2026-09-11).
                r.ignoreRasterBounds = true;
                r.printerMode = book.meta.palette === 'printer';
                // The Rigging sheet's header bars take the strip above the
                // wall: the gutter's height, in canvas units at this zoom.
                // (less the part of it that is the bend angles', past the
                // bars: _bRiggingGutter's `tags`)
                const tags = (view === 'rigging' && G.tags) || NO_OVERHANG;
                r.riggingTopRoom = view === 'rigging' ? Math.max(0, G.top - 8 - tags.top) / zoom : null;
                r.riggingBottomRoom = view === 'rigging' ? Math.max(0, G.bottom - 8 - tags.bottom) / zoom : null;
                // A screen whose picture is turned (as it hangs, its Show Look rotation)
                // has its bars beside the wall: each side's strip, the sheet's
                // left and right swapped on a mirrored rear view.
                const room = (g, t) => Math.max(0, g - 8 - t) / zoom;
                r.riggingSideRooms = view === 'rigging' ? {
                    top: room(G.top, tags.top), bottom: room(G.bottom, tags.bottom),
                    left: room(mirrored ? G.right : G.left, tags.left), right: room(mirrored ? G.left : G.right, tags.right),
                } : null;
                r.riggingTagRooms = tags === NO_OVERHANG ? null : { left: tags.left / zoom, right: tags.right / zoom,
                                                                    top: tags.top / zoom, bottom: tags.bottom / zoom };
                // A sheet of one screen draws its row's bars over it, a
                // neighbor's too, and dashes what carries on over the
                // neighbor (canvas-rigging.js renderRiggingBars).
                r.riggingSolo = view === 'rigging' && subject.kind === 'layer';
                // The renderer draws at S times the sheet zoom (its world
                // transform is zoom and pan alone, so a scaled context
                // would not survive it); the wall's local origin lands at
                // (ox - area.x, oy - area.y) in sheet units.
                r.zoom = zoom * S;
                r.panX = ((ox - area.x) - (ws.wx + wall.x) * zoom) * S;
                r.panY = ((oy - area.y) - (ws.wy + wall.y) * zoom) * S;
                // a cable tag centered on a port of the wall's end column may
                // reach past the wall as far as the sheet has room beside it
                const past = gutter || subject.kind === 'member' ? null
                    : this._bTagRoom(book, layer, view, subject, { geo, used, over, local, wall });
                r.tagRoom = past && { x1: mirrored ? crw - past.x2 : past.x1, x2: mirrored ? crw - past.x1 : past.x2,
                                      y1: wall.y, y2: wall.y + wall.h };
                // The map draws its OWN lettering above the wall (a multi
                // band pill, its leg ruler). The binder then draws its
                // column ruler in the same strip and had been printing
                // its numbers inside the pill - "S1-1" read "S1-4" on a
                // real export. Take the map's own top ink, in sheet
                // units, so the ruler can stand clear of it.
                // Re-entrant on purpose: a caller may already be probing this
                // very render (the label-collision suite does), and taking
                // the probe away from it would leave it with nothing.
                const outerProbe = r.labelProbe;
                const outerLen = outerProbe ? outerProbe.length : 0;
                const probe = outerProbe || ((typeof r.startLabelProbe === 'function')
                    ? r.startLabelProbe() : null);
                // THE NAME PLATE ON TOP (owner, 2026-12-03: "Just put it on
                // top. Keep plates where they are in the app."). A sheet
                // that lays its own ink over the map - a wiring sheet's
                // runs, then its cable tags - asks for the plate apart
                // (`_binderPlatesLater`, app-binder-wiring.js _bwPaintMap):
                // the map renders without its 'Screen name' stage, and that
                // stage alone renders onto a canvas of its own at the same
                // size and transform, so the plate stands exactly where its
                // tab has it, mirrored on a rear sheet as the map is. The
                // sheet lays it after everything else (_bLayPlates), and
                // over it only the bubbles and cable tags it would cover
                // (2026-12-28). The tab's Screen Name switch is the only way
                // off.
                const stagesAll = (window.CanvasRenderer && window.CanvasRenderer.RENDER_STAGES) || [];
                const platesLater = this._binderPlatesLater && !binderHidesNames(view)
                    && stagesAll.includes('Screen name') ? this._binderPlatesLater : null;
                const mapStages = platesLater
                    ? new Set(stagesAll.filter(n => n !== 'Screen name' && n !== 'Canvas outline' && n !== 'Background'
                                                   && (!saved.stages || saved.stages.has(n))))
                    : saved.stages;
                r.renderStages = mapStages;
                r.render();
                const boxes = probe ? (outerProbe ? outerProbe.slice(outerLen) : r.endLabelProbe()) : [];
                const plate = platesLater ? this._bPlatePass(book, off, mapStages) : null;
                if (platesLater) {
                    platesLater.canvas = plate && plate.ink ? plate.canvas : null;
                    platesLater.ink = plate ? plate.ink : null;
                    platesLater.rect = [area.x, area.y, used.w, used.h];
                }
                if (cut) {
                    // the other members off the bitmap, then everything past
                    // this member's own room - off the plate's canvas too
                    const px = (rc) => [(rc.x - area.x) * S, (rc.y - area.y) * S, rc.w * S, rc.h * S];
                    for (const c of [off, plate && plate.ink ? plate.canvas : null]) {
                        if (!c) continue;
                        const cx = c.getContext('2d');
                        cx.save();
                        cx.setTransform(1, 0, 0, 1, 0, 0);
                        cx.globalCompositeOperation = 'destination-out';
                        cx.fillStyle = '#000000';
                        // a peer's wall, its outline, and what hangs a little
                        // past its edge, never into this member's. Nor into
                        // the room straight over, under or beside this
                        // member's own wall, where its breakout boxes' tags
                        // and their lines stand: there the peer's wall and its
                        // outline alone (2026-12-16: the line along the wall's
                        // edge stopped short next to the other member).
                        const w = geo.wall;
                        for (const pr of cut.peers) {
                            const aside = pr.x + pr.w <= w.x + 1 || pr.x >= w.x + w.w - 1;
                            const above = pr.y + pr.h <= w.y + 1 || pr.y >= w.y + w.h - 1;
                            for (const [m, own] of [[2, [w]],
                                [24, [w, ...(aside ? [{ ...w, y: area.y, h: used.h }] : []), ...(above ? [{ ...w, x: area.x, w: used.w }] : [])]]]) {
                                cx.save();
                                for (const o of own) {
                                    cx.beginPath();
                                    cx.rect(0, 0, c.width, c.height);
                                    cx.rect(...px(o));
                                    cx.clip('evenodd');
                                }
                                cx.fillRect(...px({ x: pr.x - m, y: pr.y - m, w: pr.w + 2 * m, h: pr.h + 2 * m }));
                                cx.restore();
                            }
                        }
                        cx.globalCompositeOperation = 'destination-in';
                        cx.fillRect(...px(cut.keep));
                        cx.restore();
                    }
                    // what stands astride the wall's edge comes back whole
                    const astride = this._bAstride(boxes, px(geo.wall));
                    this._bRestoreLabels(off, view, astride, px(geo.wall));
                    geo.astride = astride.map(b => ({ x: area.x + b.x / S, y: area.y + b.y / S,
                                                      w: b.w / S, h: b.h / S }));
                }
                // a tag past the wall's edge: the wall's outline breaks for it
                if (r.tagRoom) {
                    const w = geo.wall;
                    const tags = boxes.filter(b => b && (b.kind === 'tag' || b.kind === 'gang'));
                    geo.astride = this._bAstride(tags, [(w.x - area.x) * S, (w.y - area.y) * S, w.w * S, w.h * S])
                        .map(b => ({ x: area.x + b.x / S, y: area.y + b.y / S, w: b.w / S, h: b.h / S }));
                }
                if (book.log) {
                    // the breakout boxes' tags and their lines to the wall,
                    // where they stand on the sheet
                    const items = (r._boxPowerPlan && r._boxPowerPlan.items) || [];
                    const lineAt = (f) => {
                        const a = toPage(f[0] - ws.wx, f[1] - ws.wy), b = toPage(f[2] - ws.wx, f[3] - ws.wy);
                        return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
                    };
                    book.log.boxLines = items.filter(it => it.feed).map(it => lineAt(it.feed));
                    // ...and those along the wall's edge
                    book.log.boxSpans = items.filter(it => it.spanLine).map(it => lineAt(it.spanLine));
                    book.log.boxTags = boxes.filter(b => b && b.kind === 'box').map(b => ({ text: b.text,
                        x: area.x + b.x / S, y: area.y + b.y / S, w: b.w / S, h: b.h / S }));
                }
                if (probe) {
                    let minY = Infinity, minX = Infinity;
                    for (const b of boxes) {
                        // (a breakout box's tag stands past the rulers)
                        if (!b || (ruled && b.kind === 'box')) continue;
                        if (cut && !geo.keep({ x: area.x + b.x / S, y: area.y + b.y / S,
                                               w: (b.w || 0) / S, h: (b.h || 0) / S })) continue;
                        if (typeof b.y === 'number') minY = Math.min(minY, b.y);
                        if (typeof b.x === 'number') minX = Math.min(minX, b.x);
                    }
                    geo.mapInkTop = minY === Infinity ? null : area.y + minY / S;
                    geo.mapInkLeft = minX === Infinity ? null : area.x + minX / S;
                    geo.mapArea = { x: area.x, y: area.y, w: used.w, h: used.h };
                }
                // Laid at the map's sheet size, at the map's own density
                // (_bMapScale) - as one PNG or as its split pair. Only this
                // sheet's own screens are on (the rest were hidden above).
                this._bLayMapBitmap(book, off, [area.x, area.y, used.w, used.h], '#ffffff',
                    () => (cut ? 'a group member sheet'
                        : this._bMapSplitBlocker({ view, clipped: false })));
            }
        } finally {
            saved.canvasVis.forEach(([c, v]) => { c.visible = v; });
            saved.layerVis.forEach(([l, v]) => { l.visible = v; });
            if (!hadVis) this._labelVisibility = null;
            if (this.project) this.project.active_canvas_id = saved.active;
            if (subject.kind !== 'layer') this._nameDisplayForce = saved.nameForce;
            r.canvas = saved.canvas;
            r.ctx = saved.ctx;
            r.exportMode = saved.exportMode;
            r.exportTransparentBg = saved.transparent;
            r.hideScreenNames = saved.hideNames;
            r.ignoreRasterBounds = saved.ignoreRaster;
            r.tagRoom = saved.tagRoom;
            r.binderNoBadge = saved.noBadge;
            r.boxPowerOff = false;
            r.boxPowerOnly = null;
            r.boxTagGap = r.boxTagClear = null;
            r.renderStages = saved.stages;
            r.printerMode = saved.printer;
            r.riggingTopRoom = saved.rigRoom;
            r.riggingBottomRoom = saved.rigRoomBelow;
            r.riggingSideRooms = saved.rigSides;
            r.riggingTagRooms = saved.rigTags;
            r.riggingSolo = saved.rigSolo;
            r.viewMode = saved.viewMode;
            r.zoom = saved.zoom;
            r.panX = saved.panX;
            r.panY = saved.panY;
        }
        return geo;
    }

    // How far a power map's multi bands stand over the one row its gutter
    // holds, in the wall's own units: the most any of `layers` stacks
    // (canvas-power.js socaBandLift), 0 with no renderer.
    _bBandRowsOver(layers) {
        const r = window.canvasRenderer;
        if (!r || typeof r.socaBandLift !== 'function') return 0;
        return Math.max(0, ...(layers || []).map(l => r.socaBandLift(l) || 0));
    }

    // ---- past the wall's edge ------------------------------------------------

    // How far to the left and the right a Power or Data map's cable tags may
    // reach past the wall and still stand clear on the sheet: { x1, x2 } in
    // the canvas's drawn frame, or null on a sheet with none. On the left
    // the row ruler's band is kept outside them (_bRulersDraw stands it off
    // the map's ink); both sides stop short of the multis' brackets, where
    // there are any, and of the drawing's own room. A side the breakout
    // boxes' tags or a label astride the wall already reach past gives none.
    _bTagRoom(book, layer, view, subject, { geo, used, over, local, wall }) {
        if (view !== 'power' && view !== 'data-flow') return null;
        const scr = book.list && book.list.byScreen ? book.list.byScreen[layer.id] : null;
        const spans = view === 'power' && book.list
            ? this._bBracketSpans(book, layer, scr, subject, (px, py, pw, ph, on) => local(px, py, pw, ph, on || layer)) : [];
        const right = (sp) => (sp.x1 + sp.x2) / 2 >= wall.x + wall.w / 2;
        const base = book.bracketBase || BR_BASE;
        const HAIR = 4;
        const side = (free, bracket, held) => (held > 0 ? 0
            : Math.max(0, Math.min(free, bracket === null ? Infinity : bracket - BR_TICK) - HAIR));
        const w = geo.wall;
        const l = side(w.x - used.x - this._bRulerBand(book, subject).left,
                       spans.some(sp => !right(sp)) ? base.L - this._bRulerBand(book, subject).left : null, over.left);
        const r = side(used.x + used.w - w.x - w.w, spans.some(right) ? base.R : null, over.right);
        return { x1: wall.x - l / geo.zoom, x2: wall.x + wall.w + r / geo.zoom };
    }

    // ---- a member's edge -----------------------------------------------------

    // The labels of the map that stand astride a member's wall, from the
    // label registry's `boxes` (the bitmap's pixels) and the wall's rect
    // [x, y, w, h] in the same: lettering that reaches the wall and past
    // it. A circuit or port shared with the next member puts its disc, its
    // cable tag and its 2fer pill on the seam, so each is half on this
    // member's wall and half on the next. Rulers, bands and a cabinet's own
    // lettering are not labels of the wall's cabling, and a wall edge is a
    // line, not ink.
    _bAstride(boxes, [wx, wy, ww, wh]) {
        return (boxes || []).filter(b => {
            if (!b || NOT_ASTRIDE.has(b.kind)) return false;
            const meets = Math.min(b.x + b.w, wx + ww) - Math.max(b.x, wx) > 0.5
                && Math.min(b.y + b.h, wy + wh) - Math.max(b.y, wy) > 0.5;
            const inside = b.x >= wx - 0.5 && b.y >= wy - 0.5
                && b.x + b.w <= wx + ww + 0.5 && b.y + b.h <= wy + wh + 0.5;
            return meets && !inside;
        });
    }

    // How far the labels astride a member's wall reach past it on each
    // side, in the wall's own units, whatever the sheet's zoom: the same
    // render the sheet paints, read for its label boxes alone at a size of
    // its own, so a dry plan and the paint frame the wall alike. Quiet: the
    // caller's label probe and the wiring sheet's disc watch stay as they
    // were, and nothing it draws reaches a sheet. Kept on the book per
    // member and side, the layout asking many times over.
    _bMemberOverhang(book, subject, view, ws, wall) {
        const r = window.canvasRenderer;
        const memo = book.memberOverhang || (book.memberOverhang = new Map());
        const key = `${subject.member && subject.member.id}|${view}`;
        if (memo.has(key)) return memo.get(key);
        if (typeof r.startLabelProbe !== 'function') return NO_OVERHANG;
        const { boxes, z } = this._bProbeMap(book, view, ws, wall);
        const over = { ...NO_OVERHANG };
        const W = wall.w * z, H = wall.h * z;
        for (const b of this._bAstride(boxes, [0, 0, W, H])) {
            over.left = Math.max(over.left, -b.x / z);
            over.top = Math.max(over.top, -b.y / z);
            over.right = Math.max(over.right, (b.x + b.w - W) / z);
            over.bottom = Math.max(over.bottom, (b.y + b.h - H) / z);
        }
        memo.set(key, over);
        return over;
    }

    // How far the tags of the powered breakout boxes reach past the wall on
    // each side, in the wall's own units (canvas-power.js _planBoxPower):
    // the wall is framed with them, so every row of them is on the sheet
    // (owner, 2026-12-15: the rows over a wall were cut by the map's edge).
    // Read off the same quiet render, kept on the book per subject.
    _bBoxPowerReach(book, subject, view, ws, wall) {
        const r = window.canvasRenderer;
        if (view !== 'power' || !this.project || !this.project.boxPower || typeof r._planBoxPower !== 'function'
                || !this.boxPowerPlacements().length) return NO_OVERHANG;
        const memo = book.boxPowerReach || (book.boxPowerReach = new Map());
        const gap = r.boxTagGap ? `|${r.boxTagGap.top.toFixed(2)},${r.boxTagGap.left.toFixed(2)}` : '';
        const key = `${subject.kind}|${subject.member ? subject.member.id : subject.layers.map(l => l.id).join(',')}${gap}`;
        if (memo.has(key)) return memo.get(key);
        const { tags } = this._bProbeMap(book, view, ws, wall);
        const over = { ...NO_OVERHANG };
        if (tags) {
            const pad = 6;
            const x = tags.x - ws.wx - wall.x, y = tags.y - ws.wy - wall.y;
            over.left = Math.max(0, pad - x);
            over.top = Math.max(0, pad - y);
            over.right = Math.max(0, x + tags.w + pad - wall.w);
            over.bottom = Math.max(0, y + tags.h + pad - wall.h);
        }
        memo.set(key, over);
        return over;
    }

    // One quiet render of the map the sheet is about to paint, at a size of
    // its own: { boxes (its label registry, in pixels), z (pixels to one of
    // the wall's units), tags (the breakout boxes' tags in all, on the
    // page, or null) }.
    _bProbeMap(book, view, ws, wall) {
        const r = window.canvasRenderer;
        const z = Math.min(1, OVERHANG_PROBE_PX / Math.max(1, wall.w, wall.h));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.ceil(wall.w * z));
        c.height = Math.max(1, Math.ceil(wall.h * z));
        const saved = { canvas: r.canvas, ctx: r.ctx, exportMode: r.exportMode, transparent: r.exportTransparentBg,
                        hideNames: r.hideScreenNames, ignoreRaster: r.ignoreRasterBounds, printer: r.printerMode,
                        zoom: r.zoom, panX: r.panX, panY: r.panY, probe: r.labelProbe, radii: r._labelProbeRadii };
        let boxes = [], tags = null;
        this._binderQuietPass = true;
        try {
            r.canvas = c;
            r.ctx = c.getContext('2d', { alpha: true });
            r.exportMode = true;
            r.exportTransparentBg = true;
            r.hideScreenNames = binderHidesNames(view);
            r.ignoreRasterBounds = true;
            r.printerMode = book.meta.palette === 'printer';
            r.zoom = z;
            r.panX = -(ws.wx + wall.x) * z;
            r.panY = -(ws.wy + wall.y) * z;
            r.startLabelProbe();
            r.render();
            boxes = r.endLabelProbe();
            tags = r._boxPowerPlan ? r._boxPowerPlan.bounds : null;
        } finally {
            r.canvas = saved.canvas;
            r.ctx = saved.ctx;
            r.exportMode = saved.exportMode;
            r.exportTransparentBg = saved.transparent;
            r.hideScreenNames = saved.hideNames;
            r.ignoreRasterBounds = saved.ignoreRaster;
            r.printerMode = saved.printer;
            r.zoom = saved.zoom;
            r.panX = saved.panX;
            r.panY = saved.panY;
            r.labelProbe = saved.probe;
            r._labelProbeRadii = saved.radii;
            this._binderQuietPass = false;
        }
        return { boxes, z, tags };
    }

    // Puts the labels `astride` back on a member's bitmap `off` whole,
    // after the other members were cut off it. One more render does it:
    // the side's own stage alone, no cabinet under it, quiet as the split
    // pair's passes are (_bSplitMapPair) and at the renderer's transform,
    // so each label's ink lands on the very pixels the whole render gave
    // it. Only each label's own shape comes across, and only past the wall
    // (`wallPx` [x, y, w, h], a pixel inside it so the seam leaves no
    // hairline): another member's runs stay off the sheet.
    _bRestoreLabels(off, view, astride, wallPx) {
        if (!astride.length) return;
        const r = window.canvasRenderer;
        const stage = view === 'power' ? 'Power' : 'Data';
        const ink = this._binderInkCanvas || (this._binderInkCanvas = document.createElement('canvas'));
        ink.width = off.width;
        ink.height = off.height;
        const saved = { canvas: r.canvas, ctx: r.ctx, stages: r.renderStages,
                        probe: r.labelProbe, radii: r._labelProbeRadii };
        this._binderQuietPass = true;
        r.labelProbe = null;
        r._labelProbeRadii = null;
        try {
            r.canvas = ink;
            r.ctx = ink.getContext('2d', { alpha: true });
            r.renderStages = new Set([stage]);
            r.render();
        } finally {
            r.canvas = saved.canvas;
            r.ctx = saved.ctx;
            r.renderStages = saved.stages;
            r.labelProbe = saved.probe;
            r._labelProbeRadii = saved.radii;
            this._binderQuietPass = false;
        }
        const ic = ink.getContext('2d');
        ic.save();
        ic.setTransform(1, 0, 0, 1, 0, 0);
        ic.globalCompositeOperation = 'destination-in';
        ic.beginPath();
        for (const b of astride) {
            // past the label's box by its rim: a tag's as it noted it, half
            // of it outside the box, the printer disc's stroke, and a color
            // disc has none
            const pad = b.rim ? b.rim * r.zoom + 1
                : b.kind === 'disc' && !r.printerMode ? 0.75 : Math.max(1.5, b.h * 0.03);
            const x = b.x - pad, y = b.y - pad, w = b.w + pad * 2, h = b.h + pad * 2;
            if (b.kind === 'disc') {
                ic.moveTo(x + w, y + h / 2);
                ic.arc(x + w / 2, y + h / 2, w / 2, 0, Math.PI * 2);
            } else {
                // a cable tag or a pill: a pill's round end, a stacked
                // tag's modest corner, both inside this
                const k = Math.min(h / 2, w / 2, b.h * 0.3);
                ic.moveTo(x + k, y);
                ic.arcTo(x + w, y, x + w, y + h, k);
                ic.arcTo(x + w, y + h, x, y + h, k);
                ic.arcTo(x, y + h, x, y, k);
                ic.arcTo(x, y, x + w, y, k);
                ic.closePath();
            }
        }
        ic.fillStyle = '#000000';
        ic.fill();
        ic.restore();
        const oc = off.getContext('2d');
        oc.save();
        oc.setTransform(1, 0, 0, 1, 0, 0);
        oc.beginPath();
        oc.rect(0, 0, off.width, off.height);
        oc.rect(wallPx[0] + 1, wallPx[1] + 1, wallPx[2] - 2, wallPx[3] - 2);
        oc.clip('evenodd');
        oc.drawImage(ink, 0, 0);
        oc.restore();
        ink.width = 0;
        ink.height = 0;
    }

    // A GROUP's rulers number straight through the wall ("both just depends
    // on label", 2026-10-01): the columns and the rows are the members'
    // cabinets as they stand on the sheet, gathered by position - a column
    // is the cabinets whose centers line up, whatever member they are on -
    // and numbered from the front's left (from the right on a Back view,
    // where the front's first column is drawn), the top row 1.
    _bRulersAcross(book, layers, geo) {
        const spans = this._bSpansAcross(layers, geo);
        if (spans) this._bRulersDraw(book, geo, spans.cols, spans.rows);
    }

    _bSpansAcross(layers, geo) {
        const rects = [];
        for (const l of layers) {
            for (const p of (l.panels || [])) {
                if (p && !p.hidden) rects.push(geo.rect(p.x, p.y, p.width, p.height, l));
            }
        }
        if (!rects.length) return null;
        const gather = (lo, size) => {
            const tol = Math.max(1, Math.min(...rects.map(size)) / 2);
            const sorted = rects.slice().sort((a, b) => (lo(a) + size(a) / 2) - (lo(b) + size(b) / 2));
            const out = [];
            for (const rc of sorted) {
                const c = lo(rc) + size(rc) / 2;
                const last = out[out.length - 1];
                if (last && c - last.c <= tol) {
                    last.a = Math.min(last.a, lo(rc)); last.b = Math.max(last.b, lo(rc) + size(rc));
                } else {
                    out.push({ c, a: lo(rc), b: lo(rc) + size(rc) });
                }
            }
            return out;
        };
        const xs = gather(r => r.x, r => r.w);
        if (geo.mirrored) xs.reverse();
        const cols = new Map(xs.map((c, i) => [i, { x1: c.a, x2: c.b }]));
        const rows = new Map(gather(r => r.y, r => r.h).map((c, i) => [i, { y1: c.a, y2: c.b }]));
        return { cols, rows };
    }

    // The rulers (numbering "2"): every column ticked above the wall, every
    // fifth and the two ends numbered bold; every row numbered bold down
    // the left. Positions come from the cabinets themselves, so a half
    // tile or a rotated member is numbered where it draws.
    _bRulers(book, layer, geo) {
        const spans = this._bSpansOf(layer, geo);
        if (spans) this._bRulersDraw(book, geo, spans.cols, spans.rows);
    }

    _bSpansOf(layer, geo) {
        const panels = (layer.panels || []).filter(p => p && !p.hidden);
        if (!panels.length) return null;
        // A picture turned a quarter on this sheet (the turn its map was
        // painted with, geo.swapOf) runs the wall's rows across the sheet
        // and its columns down it: each ruler numbers the cabinets
        // standing along it, by their own column or row.
        const swap = typeof geo.swapOf === 'function' ? geo.swapOf(layer)
            : [90, 270].includes(window.canvasRenderer ? window.canvasRenderer.pixelMapTurnDeg(layer) : 0);
        const cols = new Map(), rows = new Map();
        for (const p of panels) {
            const rc = geo.rect(p.x, p.y, p.width, p.height);
            const ck = swap ? p.row : p.col, rk = swap ? p.col : p.row;
            const c = cols.get(ck);
            if (!c) cols.set(ck, { x1: rc.x, x2: rc.x + rc.w });
            else { c.x1 = Math.min(c.x1, rc.x); c.x2 = Math.max(c.x2, rc.x + rc.w); }
            const rr = rows.get(rk);
            if (!rr) rows.set(rk, { y1: rc.y, y2: rc.y + rc.h });
            else { rr.y1 = Math.min(rr.y1, rc.y); rr.y2 = Math.max(rr.y2, rc.y + rc.h); }
        }
        return { cols, rows };
    }

    // The columns a ruler numbers: every fifth and the two at its ends.
    _bRuledCols(cols) {
        const keys = [...cols.keys()].sort((a, b) => a - b);
        return new Set(keys.filter((k, i) => (k + 1) % 5 === 0 || i === 0 || i === keys.length - 1));
    }

    // WHERE THE RULERS' NUMBERS STAND, along the wall's top and its left edge
    // in `geo`'s own units (`zoom` of them to the sheet's), so no line from a
    // breakout box's tag down to the wall strikes one (canvas-power.js
    // boxTagClear): { top: [[x1, x2]], left: [[y1, y2]] }.
    _bRulerClear(book, subject, geo, zoom) {
        const spans = subject.kind === 'group' ? this._bSpansAcross(subject.layers, geo) : this._bSpansOf(subject.layers[0], geo);
        if (!spans) return null;
        book.measureCtx.font = this._bFont(SZ.ruler, 700);
        const across = (k) => book.measureCtx.measureText(String(k + 1)).width / zoom / 2;
        const ruled = this._bRuledCols(spans.cols);
        return { top: [...spans.cols].filter(([k]) => ruled.has(k)).map(([k, c]) => [(c.x1 + c.x2) / 2 - across(k), (c.x1 + c.x2) / 2 + across(k)]),
                 left: [...spans.rows.values()].map(r => [(r.y1 + r.y2 - SZ.ruler / zoom) / 2, (r.y1 + r.y2 + SZ.ruler / zoom) / 2]) };
    }

    // The ticks and numbers for `cols` / `rows` (index -> sheet span), the
    // index + 1 printed.
    _bRulersDraw(book, geo, cols, rows) {
        const ctx = book.ctx;
        const colKeys = [...cols.keys()].sort((a, b) => a - b);
        const rowKeys = [...rows.keys()].sort((a, b) => a - b);
        // Above the map's OWN lettering, never through it. geo.mapInkTop is
        // the highest thing the map drew, in sheet units; on a data sheet
        // nothing stands above the wall and this is the wall's top as before.
        const lift = geo.rulerLift || { top: 0, left: 0 };
        const top = Math.min(geo.wall.y - lift.top - (lift.top ? 4 : 0),
                             typeof geo.mapInkTop === 'number' ? geo.mapInkTop - 4
                                                               : geo.wall.y);
        // ...and inside the drawing area, never over its head rule. The
        // column ruler needs COL_RULER_H of clear sheet above whatever the
        // map drew. A power sheet's map draws a multi band and its own leg
        // ruler up there and leaves about 14 of the 74 the gutter holds, so
        // there is no room for a second ruler: the map's own names those
        // columns already, and printing ours anyway put the numbers through
        // the band pill, then through the sheet's head rule when they moved
        // clear of it. Growing the gutter to hold both was the obvious fix
        // and the wrong one - it moved every map on every sheet and broke
        // the fill. A data sheet draws nothing above its wall and keeps its
        // ruler exactly as it was.
        const areaTop = (geo.mapArea && typeof geo.mapArea.y === 'number')
            ? geo.mapArea.y : null;
        const roomForCols = areaTop === null || (top - areaTop) >= COL_RULER_H;
        // A NUMBER IS NEVER STRUCK (release QA, 2026-12-03: on a simple
        // wiring sheet home runs struck "1", "5", "10" on the column ruler
        // and 4, 7, 10 on the row ruler). Where a run crosses a number on
        // its straight way out of the wall (`geo.knockout`, the runs' boxes
        // on a wiring sheet - drawn before the rulers), the number stands
        // on a white pad over the line, so it reads whole and the line goes
        // on either side of it.
        const knock = Array.isArray(geo.knockout) ? geo.knockout : [];
        const number = (text, x, y, align) => {
            if (book.log && book.page && book.page.painting) {
                // (each number's place, for the sheet's log)
                book.measureCtx.font = this._bFont(SZ.ruler, 700);
                const w = book.measureCtx.measureText(text).width;
                (book.log.rulers || (book.log.rulers = [])).push({ text,
                    x: align === 'right' ? x - w : align === 'center' ? x - w / 2 : x, y: y - SZ.ruler * 0.74, w, h: SZ.ruler * 0.74 });
            }
            if (knock.length) {
                book.measureCtx.font = this._bFont(SZ.ruler, 700);
                const w = book.measureCtx.measureText(text).width;
                const pad = 3;
                const bx = (align === 'right' ? x - w : align === 'center' ? x - w / 2 : x) - pad;
                const by = y - SZ.ruler * 0.74 - pad;
                const box = { x: bx, y: by, w: w + 2 * pad, h: SZ.ruler * 0.74 + 2 * pad };
                if (knock.some(k => Math.min(k.x + k.w, box.x + box.w) > Math.max(k.x, box.x)
                        && Math.min(k.y + k.h, box.y + box.h) > Math.max(k.y, box.y))) {
                    ctx.fillStyle = '#ffffff';
                    ctx.fillRect(box.x, box.y, box.w, box.h);
                    if (book.log) (book.log.rulerKnockouts || (book.log.rulerKnockouts = [])).push({ text, ...box });
                }
            }
            this._bText(book, text, x, y, { size: SZ.ruler, weight: 700, align });
        };
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        const ruled = this._bRuledCols(cols);
        if (roomForCols) colKeys.forEach((k) => {
            const c = cols.get(k);
            const cx = (c.x1 + c.x2) / 2;
            const bold = ruled.has(k);
            ctx.beginPath();
            ctx.moveTo(cx, top - 6);
            ctx.lineTo(cx, top - (bold ? 22 : 14));
            ctx.stroke();
            if (bold) number(String(k + 1), cx, top - 30, 'center');
        });
        // A thin baseline over the wall ties the ticks together.
        if (roomForCols) {
            ctx.beginPath();
            ctx.moveTo(geo.wall.x, top - 6);
            ctx.lineTo(geo.wall.x + geo.wall.w, top - 6);
            ctx.stroke();
        }
        // Beside the map's own lettering, never through it: a label disc on
        // the first column overhangs the wall's left edge, and the row ticks
        // were being drawn straight across it.
        let left = Math.min(geo.wall.x - lift.left - (lift.left ? 4 : 0),
                            typeof geo.mapInkLeft === 'number' ? geo.mapInkLeft - 4
                                                               : geo.wall.x);
        // ...and never left of the map's own room: a label box the render
        // reported past the bitmap's edge (a letter sheet's data map, its
        // tables gone under it) put the numbers off the sheet. Where the
        // room has no space left of the wall, they stand on its edge.
        if (geo.mapArea && typeof geo.mapArea.x === 'number' && rowKeys.length) {
            book.measureCtx.font = this._bFont(SZ.ruler, 700);
            const need = 20 + book.measureCtx.measureText(String(Math.max(...rowKeys) + 1)).width + 2;
            left = Math.max(left, Math.min(geo.wall.x, geo.mapArea.x + need));
        }
        rowKeys.forEach(k => {
            const rr = rows.get(k);
            const cy = (rr.y1 + rr.y2) / 2;
            ctx.beginPath();
            ctx.moveTo(left - 6, cy);
            ctx.lineTo(left - 14, cy);
            ctx.stroke();
            number(String(k + 1), left - 20, cy + 8, 'right');
        });
        // The wall's own outline, so the map reads as one thing on paper.
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        this._bWallOutline(ctx, geo);
    }

    // The wall's outline, its four edges each broken where a label stands
    // astride it (geo.astride): the line never runs through a label.
    _bWallOutline(ctx, geo) {
        const { x, y, w, h } = geo.wall;
        const astride = geo.astride || [];
        if (!astride.length) { ctx.strokeRect(x, y, w, h); return; }
        const edge = (x1, y1, x2, y2) => {
            const flat = y1 === y2;
            const at = flat ? y1 : x1;
            const gaps = astride
                .filter(b => (flat ? b.y <= at + 1 && b.y + b.h >= at - 1 : b.x <= at + 1 && b.x + b.w >= at - 1))
                .map(b => (flat ? [b.x - 2, b.x + b.w + 2] : [b.y - 2, b.y + b.h + 2]))
                .sort((a, b) => a[0] - b[0]);
            const end = flat ? x2 : y2;
            let from = flat ? x1 : y1;
            const piece = (a, b) => {
                if (b - a < 0.5) return;
                ctx.beginPath();
                ctx.moveTo(flat ? a : at, flat ? at : a);
                ctx.lineTo(flat ? b : at, flat ? at : b);
                ctx.stroke();
            };
            for (const [a, b] of gaps) {
                piece(from, Math.min(a, end));
                from = Math.max(from, b);
            }
            piece(from, end);
        };
        edge(x, y, x + w, y);
        edge(x + w, y, x + w, y + h);
        edge(x, y + h, x + w, y + h);
        edge(x, y, x, y + h);
    }

    // The brackets outside the wall: one per soca / L21-30 on the screen,
    // spanning the rows its circuits feed, on the side its circuits live,
    // labeled "SR1 · 125'" (the name and the home run - the band over the
    // circuits says the type).
    //
    // One bracket distance per side (2026-09-07, "why the socas on the
    // sides are offset"): a bracket steps out only when its row span truly
    // overlaps another's on the same side - two brackets that share an
    // edge (rows 1-6 over rows 7-11) sit at the same distance. A stepped
    // bracket takes the nearest free level. The text stays vertical,
    // centered on the span.
    //
    // On a grouped wall's sheet (`subject`, _bSubject) the multis are the
    // sheet's own (_bSubjectBoxes) and a bracket spans their cabinets on the
    // screens the map draws - every member's on a group sheet, the member's
    // own on a member's.
    //
    // The layout itself is _bBracketLayout's: the map (_bPaintMap) reads it
    // first, to leave the brackets the room they need, and this draws it.
    _bBoxBrackets(book, layer, scr, geo, subject) {
        const ctx = book.ctx;
        const spans = this._bBracketSpans(book, layer, scr, subject, geo.rect);
        const wallCx = geo.wall.x + geo.wall.w / 2;
        const area = geo.area || { y: geo.wall.y, h: geo.wall.h };
        const fit = geo.bracketFit || null;
        // the key, where the labels gave way to tags: under the wall (its
        // height off the labels' room) or right of the brackets (its width
        // off the right side's)
        const key = fit && fit.key ? fit.key : null;
        const keyB = key && key.place === 'B' ? key.h : 0;
        const keyR = key && key.place === 'R' ? key.w + KEY_GAP : 0;
        const L = this._bBracketLayout(book, spans.map(sp => ({ ...sp, side: (sp.x1 + sp.x2) / 2 >= wallCx ? 'R' : 'L' })),
                                       { top: area.y, bottom: area.y + area.h - keyB }, geo.bracketCompact || 0,
                                       fit ? fit.mode : null);
        // the room each side has, the wall to the map's own area edge: the
        // depth step closes up to keep every bracket inside it (2026-10-23,
        // round 6: a deep stack ran off the sheet and over the title block)
        const ax = geo.area ? geo.area.x : -Infinity;
        const aw = geo.area ? geo.area.w : Infinity;
        const reach = geo.reach || NO_OVERHANG;
        const avail = { R: ax + aw - (geo.wall.x + geo.wall.w + reach.right) - keyR, L: geo.wall.x - reach.left - ax };
        const step = { L: this._bBracketStep(L, 'L', avail.L), R: this._bBracketStep(L, 'R', avail.R) };
        for (const side of ['L', 'R']) {
            for (const b of L.placed[side]) {
                const { box, y1, y2, depth, ya, yb, room, lines } = b;
                // the label's middle: its bracket's, or slid inward along it
                // (an edge bracket's, _bBracketLayout)
                const mid = (ya + yb) / 2 + (b.shift || 0);
                const dir = side === 'R' ? 1 : -1;
                const x = side === 'R'
                    ? geo.wall.x + geo.wall.w + reach.right + L.base.R + depth * step.R
                    : geo.wall.x - reach.left - L.base.L - depth * step.L;
                this._bInkCount(book, 'gutter brackets');
                ctx.strokeStyle = INK;
                ctx.lineWidth = 3;
                ctx.setLineDash([]);
                ctx.beginPath();
                ctx.moveTo(x - dir * L.tick, ya);
                ctx.lineTo(x, ya);
                ctx.lineTo(x, yb);
                ctx.lineTo(x - dir * L.tick, yb);
                ctx.stroke();
                const drawn = [];
                ctx.save();
                // the baseline 9 in from the anchor: the first glyph L.off
                // out from the bracket's line
                ctx.translate(x + dir * (L.off + 9), mid);
                ctx.rotate(dir > 0 ? Math.PI / 2 : -Math.PI / 2);
                // the last line (the length, where it prints) nearest the
                // bracket, the name's lines further out, b.gap apart
                lines.forEach((ln, i) => {
                    const out = this._bText(book, ln.text, 0, 9 - (lines.length - 1 - i) * b.gap,
                        { size: ln.size, weight: 700, align: 'center', maxWidth: room });
                    drawn.push({ text: out, w: this._bTextWidth(book, out, { size: ln.size, weight: 700 }), size: ln.size });
                });
                ctx.restore();
                if (book.log && book.page && book.page.painting) {
                    const [lx, ly1] = this._bLogXY(book, x, y1);
                    const k = book.fill ? book.fill.s : 1;
                    const cy = this._bLogXY(book, x, mid)[1];
                    // the ink as drawn: the widest line, cut or not (a cut
                    // "D…" is wider than a room of one unit)
                    const half = Math.max(...drawn.map(d => d.w)) * k / 2;
                    // the label's ink across: from the first glyph's foot to
                    // the outermost line's caps
                    const near = x + dir * (L.off - 3), far = x + dir * (L.off + b.thick);
                    (book.log.brackets || (book.log.brackets = []))
                        .push({ name: box.name, side, depth, x: lx, y1: ly1, y2: this._bLogXY(book, x, y2)[1],
                                lines: drawn.map(d => d.text), sizes: drawn.map(d => d.size),
                                size: Math.min(...drawn.map(d => d.size)), step: step[side],
                                inkX1: this._bLogXY(book, Math.min(near, far, x - dir * L.tick), 0)[0],
                                inkX2: this._bLogXY(book, Math.max(near, far, x - dir * L.tick), 0)[0],
                                compact: L.compact,
                                room: room * k, labelY1: cy - half, labelY2: cy + half,
                                ...(b.tag ? { tag: b.tag, full: b.full } : {}),
                                ...(b.shift ? { shift: b.shift * k } : {}) });
                }
            }
        }
        if (key) {
            // right of the right side's outermost label, or under the wall
            // at the map's left, the bubble's edge
            let kx, ky;
            if (key.place === 'R') {
                const R = L.placed.R.length
                    ? L.base.R + L.depth.R * step.R + L.off + L.thick.R : 0;
                kx = geo.wall.x + geo.wall.w + reach.right + R + KEY_GAP;
                ky = geo.wall.y;
            } else {
                kx = (geo.area ? geo.area.x : geo.wall.x) + 20;
                ky = area.y + area.h - keyB + KEY_GAP;
            }
            this._bBracketKey(book, key, kx, ky);
        }
    }

    // THE KEY to a sheet's bracket tags: "KEY" over the tags in bold, each
    // with its full label ("SR12 · 125'", "SR12 · no length") beside it,
    // down `key.cols` columns. `key` is _bBracketKeySize's, placed.
    _bBracketKey(book, key, x, y) {
        const s = key.size;
        this._bText(book, _tc('KEY', 'legend'), x, y + Math.round(s * 1.1), { size: s + 2, weight: 700 });
        const head = Math.round((s + 2) * KEY_LINE);
        key.entries.forEach((e, i) => {
            const col = Math.floor(i / key.rows), row = i % key.rows;
            const cx = x + col * (key.colW + KEY_COL_GAP);
            const cy = y + head + row * key.lineH + s;
            this._bText(book, e.tag, cx, cy, { size: s, weight: 700 });
            this._bText(book, e.text, cx + key.tagW + KEY_TAG_GAP, cy, { size: s, maxWidth: key.textW + 1 });
        });
        if (book.log && book.page && book.page.painting) {
            book.log.bracketKey = { ...this._bLogRect(book, { x, y, w: key.w, h: key.h - (key.place === 'B' ? KEY_GAP : 0) }),
                                    place: key.place, size: s, cols: key.cols,
                                    entries: key.entries.map(e => ({ tag: e.tag, text: e.text, ...(e.tags ? { tags: e.tags } : {}) })) };
        }
    }

    // The gutter a power map leaves its brackets (_bPaintMap), and how
    // tight they sit: { G, compact }. `G` as it is where the brackets fit
    // it (the room beside a narrow wall counted) at their closest step,
    // smaller labels tried before a smaller wall (_bBracketLayout's
    // `compact`); else wider on the side that needs it - laid out again at
    // the smaller wall that makes, a few times over, so the rows it
    // shrinks are counted too. Never more than three quarters of the area
    // across, the wall keeping the rest.
    //
    // That layout stands where it prints every label WHOLE - the name and
    // its length - at 20 or more (compact 2 at most): every map that
    // printed so before prints exactly as it did. Otherwise (owner,
    // 2026-10-23), in this order:
    //   * labels at 20 or more, every one whole, an edge label free to
    //     slide inward along its own bracket: the gutter at its own size or
    //     grown a little (round 7: a 36 x 6 wall's three "UPSTAGE LEFT
    //     POWER DISTRO A1 · 125'" had dropped their length to fit a closer
    //     step) - the largest labels on a wall within 15 percent of the
    //     largest;
    //   * every bracket a short TAG and the map a KEY (_bBracketTags,
    //     _bBracketKey) - a dense map, a deep stack of long names, a label
    //     no room holds - where the tags can stand at 20 or more;
    //   * every label whole at the floor (a deep stack of short names:
    //     its tags would sit no larger than its labels), the gutter grown
    //     as far as three quarters of the area;
    //   * the tags at the floor;
    //   * the first layout, with `keyShort`: the height a key under the
    //     wall wants, for _bMapSheets to lay the sheet out again.
    // { G, compact, mode: { slide, tags }, key, hCap, keyShort }.
    _bBracketGutter(book, subject, layer, wall, local, area, G, ww, wh, over = NO_OVERHANG) {
        const scr = book.list && book.list.byScreen ? book.list.byScreen[layer.id] : null;
        const spans = this._bBracketSpans(book, layer, scr, subject, (px, py, pw, ph, on) => {
            const l = local(px, py, pw, ph, on || layer);
            return { x: l.x - wall.x, y: l.y - wall.y, w: l.w, h: l.h };
        });
        if (!spans.length) return { G, compact: 0 };
        const areaH = Number.isFinite(area.h) ? area.h : Infinity;
        // the wall's size and the map's height as the sheet's layout
        // planned them (_bMapLayout's fit; the key's height off the wall's
        // room where the sheet was laid out to hold one): a key under the
        // wall never pushes the bubble and the tables further down
        // (the wall framed with what stands astride its edges, _bPaintMap)
        const fw = ww + over.left + over.right, fh = wh + over.top + over.bottom;
        const z0 = Math.max(0, Math.min((area.w - G.left - G.right) / fw,
                                        (areaH - G.top - G.bottom - (area.keyH || 0)) / fh, this._bZoomCap(book)));
        const hCap = Number.isFinite(area.hMax) ? Math.min(area.hMax, areaH)
            : Number.isFinite(areaH) ? Math.round(fh * z0 + G.top + G.bottom) : Infinity;
        // the layout at gutter `g`, and how far each side is short of room
        // (`mode` and `key` past the first pass only)
        const at = (g, compact, mode = null, key = null) => {
            const kB = key && key.place === 'B' ? key.h : 0;
            const innerW = area.w - g.left - g.right;
            let innerH = areaH - g.top - g.bottom;
            if (kB) innerH = Math.min(innerH, hCap - g.top - g.bottom);
            const z = Math.min(innerW / fw, innerH / fh, this._bZoomCap(book));
            const slack = Math.max(0, (innerW - fw * z) / 2);
            const oy = area.y + g.top + over.top * z;
            const items = spans.map(sp => ({ box: sp.box, side: (sp.x1 + sp.x2) / 2 >= wall.w / 2 ? 'R' : 'L',
                                             y1: oy + sp.y1 * z, y2: oy + sp.y2 * z }));
            const foot = oy + (wall.h + over.bottom) * z + g.bottom;
            const lay = mode
                ? this._bBracketLayout(book, items, { top: area.y, bottom: foot - kB }, compact, mode)
                : this._bBracketLayout(book, items, { top: area.y, bottom: foot }, compact);
            let R = this._bBracketNeed(lay, 'R');
            if (key && key.place === 'R') R = (R ? R - BR_MARGIN : 0) + KEY_GAP + key.w + BR_MARGIN;
            return { L: this._bBracketNeed(lay, 'L'), R, slack, z, lay, drawH: (wall.h + over.top + over.bottom) * z };
        };
        const fitsAt = (n, g) => n.L <= g.left + n.slack + 0.5 && n.R <= g.right + n.slack + 0.5;
        // past the first pass: a real wall - a key never takes more than
        // half the size the brackets leave it (zKeep, below) - and a key
        // right of the brackets no taller than the wall and its foot
        let zKeep = 0;
        const fitsTo = (n, g, key) => fitsAt(n, g) && n.z > 0 && (!key || n.z >= zKeep * 0.5)
            && (!key || key.place !== 'R' || key.h <= n.drawH + g.bottom + 0.5);
        // the gutter grown, side by side, to the room the layout needs
        const grown = (compact, cap, mode = null, key = null, base = G) => {
            const g = { ...base };
            for (let i = 0; i < 6; i++) {
                const n = at(g, compact, mode, key);
                let more = false;
                for (const [side, k, other] of [['L', 'left', 'right'], ['R', 'right', 'left']]) {
                    const need = Math.min(n[side], cap - g[other]);
                    if (need > g[k] + n.slack + 0.5) { g[k] = need; more = true; }
                }
                if (!more) return { g, fits: true };
            }
            return { g, fits: false };
        };
        // the first pass, as it always was: closer steps and smaller labels
        // first, the wall as it is; then the wall smaller - the largest
        // labels whose gutters leave the wall three fifths of the area
        // across, else the tightest, the gutters never past three quarters
        const first = (() => {
            for (let compact = 0; compact <= 4; compact++) {
                const n = at(G, compact);
                if (fitsAt(n, G)) return { G, compact, n, fits: true };
            }
            for (let compact = 0; compact < 4; compact++) {
                const t = grown(compact, area.w * 0.4);
                if (t.fits && t.g.left + t.g.right <= area.w * 0.4 + 1) {
                    const n = at(t.g, compact);
                    if (fitsAt(n, t.g)) return { G: t.g, compact, n, fits: true };
                }
            }
            const g = grown(4, area.w * 0.75).g;
            return { G: g, compact: 4, n: null, fits: false };
        })();
        const allWhole = (lay) => ['L', 'R'].every(side => lay.placed[side].every(b => b.whole));
        const firstWhole = first.fits && allWhole(first.n.lay);
        if (firstWhole && first.compact <= 2) return { G: first.G, compact: first.compact };
        // ranked: every label whole; then the largest labels on a wall
        // within 15 percent of the largest, the larger wall on a tie
        const slide = { slide: true };
        const minSize = (lay) => Math.min(...['L', 'R'].flatMap(side =>
            lay.placed[side].flatMap(b => b.lines.map(l => l.size))));
        const ranked = [];
        const consider = (g, compact) => {
            const n = at(g, compact, slide);
            if (!fitsTo(n, g, null) || !allWhole(n.lay)) return;
            ranked.push({ G: g, compact, z: n.z, size: minSize(n.lay) });
        };
        for (let compact = 0; compact <= 2; compact++) consider(G, compact);
        for (let compact = 0; compact <= 2; compact++) {
            const t = grown(compact, area.w * 0.4, slide);
            if (t.fits && t.g.left + t.g.right <= area.w * 0.4 + 1) consider(t.g, compact);
        }
        if (ranked.length) {
            const zBest = Math.max(...ranked.map(r => r.z));
            const best = ranked.filter(r => r.z >= zBest * 0.85)
                .reduce((a, b) => (b.size > a.size || (b.size === a.size && b.z > a.z + 1e-9) ? b : a));
            return { G: best.G, compact: best.compact, mode: slide };
        }
        // tags plus a key: the key's type as large as costs the wall little
        // (within 8 percent of the best), right of the brackets or under
        // the wall, whichever leaves the larger wall. The tags by the
        // distros' codes first; where those fit nowhere (round 8: "SR-1-12"
        // down a dense wall), the brackets counted down the sheet
        // (_bBracketTags).
        const sets = [this._bBracketTags(spans)];
        if (sets[0].coded) sets.push(this._bBracketTags(spans, true));
        let tags = sets[0], mode = { slide: true, tags: tags.map }, runs = this._bBracketKeyRuns(tags.entries);
        const useSet = (t) => {
            tags = t;
            mode = { slide: true, tags: t.map };
            runs = this._bBracketKeyRuns(t.entries);
        };
        zKeep = Math.min(z0, (first.n || at(first.G, first.compact)).z);
        // (a key under the wall: the gutter's foot carries it)
        const baseOf = (key) => (key.place === 'B' ? { ...G, bottom: G.bottom + key.h } : G);
        // (`maxC`: no closer than that)
        const search = (key, maxC = 4) => {
            const base = baseOf(key);
            for (let compact = 0; compact <= maxC; compact++) {
                const n = at(base, compact, mode, key);
                if (fitsTo(n, base, key) && allWhole(n.lay)) return { G: base, compact, z: n.z, tag: minSize(n.lay) };
            }
            for (const cap of [0.4, 0.6, 0.75]) {
                for (let compact = 0; compact <= maxC; compact++) {
                    const t = grown(compact, area.w * cap, mode, key, base);
                    if (t.fits && t.g.left + t.g.right <= area.w * cap + 1) {
                        const n = at(t.g, compact, mode, key);
                        if (fitsTo(n, t.g, key) && allWhole(n.lay)) return { G: t.g, compact, z: n.z, tag: minSize(n.lay) };
                    }
                }
            }
            return null;
        };
        // every label whole at the floor (compact 3 or 4): the first layout
        // where it is; else, of the first layout where every label fits
        // whole as drawn and the gutter grown as far as three quarters, the
        // one leaving the largest wall (round 8: a 12 x 6 wall on A4 had
        // shrunk by a quarter, its labels no larger, where the first
        // layout's closer step already held them)
        const floorWhole = () => {
            if (firstWhole) return { G: first.G, compact: first.compact };
            let best = null;
            const offer = (o) => { if (!best || o.z > best.z + 1e-9) best = o; };
            if (!first.fits) {
                const n = at(first.G, first.compact);
                if (fitsTo(n, first.G, null) && allWhole(n.lay)) offer({ G: first.G, compact: first.compact, z: n.z });
            }
            for (const cap of [0.4, 0.6, 0.75]) {
                for (let compact = 3; compact <= 4; compact++) {
                    const t = grown(compact, area.w * cap, slide);
                    if (!t.fits || t.g.left + t.g.right > area.w * cap + 1) continue;
                    const n = at(t.g, compact, slide);
                    if (fitsTo(n, t.g, null) && allWhole(n.lay)) offer({ G: t.g, compact, mode: slide, z: n.z });
                }
            }
            if (!best) return null;
            const { z, ...out } = best;
            return out;
        };
        // a key of `entries` right of the brackets or under the wall, at each
        // type size: [{ G, compact, z, key, size }]
        const optionsFor = (entries, maxC = 4) => {
            const out = [];
            for (const size of KEY_SIZES) {
                const m = this._bBracketKeySize(book, entries, size);
                // right of the brackets: the fewest columns the map's
                // height holds, a few more where the wall comes out short
                const rowsMax = Math.max(1, Math.floor((areaH - G.top - m.head) / m.lineH));
                const c0 = Math.min(entries.length, Math.max(1, Math.ceil(entries.length / rowsMax)));
                for (let c = c0; c <= Math.min(entries.length, c0 + 3); c++) {
                    const key = this._bBracketKeyAt(m, c, 'R');
                    const r = search(key, maxC);
                    if (r) { out.push({ ...r, key, size }); break; }
                }
                // under the wall: as many columns as the map's width holds
                const keyB = this._bBracketKeyUnder(m, area.w);
                if (keyB.w <= area.w - 40 + 0.5) {
                    const r = search(keyB, maxC);
                    if (r) out.push({ ...r, key: keyB, size });
                }
            }
            return out;
        };
        // every tag on its own line; else (round 7: a hundred and twenty
        // multis on a sheet) a run of tags whose labels count up with them
        // on one line: "1 to 36" for "SR1 to SR36 · 125'"
        // - and a run on one line wherever that lets the key print larger
        // (round 8: sixty tags down a 10 x 60 wall's key at 14, where "1 to
        // 60" would read at 20)
        // (`big`: of those within 8 percent of the largest wall, tags at
        // 20 or more first)
        const choose = (all, big = false) => {
            if (!all.length) return null;
            const top = Math.max(...all.map(o => o.z));
            const near = all.filter(o => o.z >= top * 0.92);
            const options = big ? near.filter(o => o.compact <= 2) : near;
            const pick = KEY_SIZES.map(size => options.filter(o => o.size === size)).find(list => list.length);
            return pick ? pick.reduce((a, b) => (b.z > a.z + 1e-9 ? b : a)) : null;
        };
        let o = null, pool = [];
        for (const t of sets) {
            useSet(t);
            pool = optionsFor(tags.entries);
            o = choose(pool);
            if (runs.length < tags.entries.length && (!o || o.size < KEY_SIZES[0])) {
                // (never for tags set closer or smaller than they would be)
                const more = optionsFor(runs, o ? o.compact : 4).filter(x => !o || x.tag >= o.tag);
                const r = choose(more);
                if (r && (!o || r.size > o.size)) o = r;
                pool = pool.concat(more);
            }
            if (o) break;
        }
        if (o) {
            // a deep stack's tags sit as tight as its labels would: whole
            // labels at the floor read better than tags at the floor
            const floor = o.compact >= 3 ? floorWhole() : null;
            if (floor) return floor;
            // and tags at 20 or more better than tags at the floor, on much
            // the same wall (round 8: a key at 20 had set sixty tags at the
            // floor where one at 17 left them at 18.5)
            if (o.compact >= 3) o = choose(pool, true) || o;
            return { G: o.G, compact: o.compact, mode, key: o.key,
                     ...(o.key.place === 'B' ? { hCap } : {}) };
        }
        const floor = floorWhole();
        if (floor) return floor;
        // The last resort (round 8: sixty one-circuit multis across a 60 x
        // 6 wall, thirty deep a side, on Letter and A4 printed cut,
        // overlapping labels): where a key under the wall gained nothing
        // (_bMapSheets says so with area.lastResort), the tags at the
        // floor - a tag is never cut - with the key under the wall, the
        // gutters as wide as they need and the wall as large as that
        // leaves; the larger key on a wall within 8 percent of the largest.
        // Here the depth step may close by 2 of its spare 3 (_bBracketStep
        // closes it so): a tag still clears the next bracket's tick.
        for (const t of area.lastResort ? sets : []) {
            useSet(t);
            const out = [], close = [];
            const cap = area.w - 20;
            const loose = (n, side) => (n[side] ? n[side] - 2 * n.lay.depth[side] : 0);
            const holds = (n, g) => loose(n, 'L') <= g.left + n.slack + 0.5 && loose(n, 'R') <= g.right + n.slack + 0.5;
            for (const list of runs.length < tags.entries.length ? [tags.entries, runs] : [tags.entries]) {
                for (const size of KEY_SIZES) {
                    const keyB = this._bBracketKeyUnder(this._bBracketKeySize(book, list, size), area.w);
                    if (keyB.w > area.w - 40 + 0.5) continue;
                    const base = baseOf(keyB);
                    for (let compact = 3; compact <= 4; compact++) {
                        const gw = grown(compact, cap, mode, keyB, base);
                        const n0 = at(gw.g, compact, mode, keyB);
                        if (gw.fits && gw.g.left + gw.g.right <= cap + 1 && fitsAt(n0, gw.g) && n0.z > 0 && allWhole(n0.lay)) {
                            out.push({ G: gw.g, compact, z: n0.z, key: keyB, size });
                            continue;
                        }
                        // each side grown to the room it needs at the closer step
                        const g = { ...base };
                        let n = at(g, compact, mode, keyB);
                        for (let i = 0; i < 4 && !holds(n, g); i++) {
                            g.left = Math.max(base.left, loose(n, 'L'));
                            g.right = Math.max(base.right, loose(n, 'R'));
                            n = at(g, compact, mode, keyB);
                        }
                        if (g.left + g.right > cap + 1) continue;
                        if (holds(n, g) && n.z > 0 && allWhole(n.lay)) close.push({ G: g, compact, z: n.z, key: keyB, size });
                    }
                }
            }
            const r = choose(out.length ? out : close);
            if (r) return { G: r.G, compact: r.compact, mode, key: r.key, hCap };
        }
        useSet(sets[0]);
        // Nothing fits: the smallest key under the wall says how much room
        // it wants (keyShort - _bMapSheets lays the sheet out again with
        // that much under the map); meanwhile, and where that never comes,
        // the first layout.
        const m = this._bBracketKeySize(book, runs, KEY_SIZES[KEY_SIZES.length - 1]);
        return { G: first.G, compact: first.compact, keyShort: this._bBracketKeyUnder(m, area.w).h };
    }

    // THE TAGS for a sheet's brackets (owner, 2026-10-23), the clearest
    // that is unique on the sheet: the multi's own number ("12"); else,
    // where two distros share a number, the distro's code with it
    // (_bDistroTagCodes: "B12" for DISTRO B, "SL3" for SL; a code ending
    // in a digit takes a dash, "SR-1-12"); else, or `counted` (the codes'
    // tags too long for the sheet, _bBracketGutter), the brackets counted
    // down the sheet.
    // { coded, map: box -> tag, entries: [{ tag, text }] } - the key's
    // lines, the full label ("SR12 · 125'", "SR12 · no length") with each
    // tag; `coded` where the distros' codes made the tags.
    _bBracketTags(spans, counted = false) {
        const boxes = [];
        for (const sp of spans) if (!boxes.includes(sp.box)) boxes.push(sp.box);
        const num = (b) => Number(b.number);
        const numbered = boxes.every(b => Number.isFinite(num(b)) && num(b) > 0);
        const unique = (f) => new Set(boxes.map(f)).size === boxes.length;
        const distros = (this.project && Array.isArray(this.project.distros)) ? this.project.distros : [];
        const order = (b) => { const i = distros.findIndex(d => d && d.id === b.distroId); return i < 0 ? distros.length : i; };
        const codes = numbered && !unique(num) && !counted ? this._bDistroTagCodes() : null;
        const tagOf = (code, n) => (code ? `${code}${/\d$/.test(code) ? '-' : ''}${n}` : `${n}`);
        let list, coded = false;
        if (numbered && unique(num)) {
            list = boxes.slice().sort((a, b) => num(a) - num(b)).map(b => [b, '', num(b)]);
        } else if (codes && boxes.every(b => codes.get(b.distroId)) && unique(b => tagOf(codes.get(b.distroId), num(b)))) {
            list = boxes.slice().sort((a, b) => (order(a) - order(b)) || (num(a) - num(b)))
                .map(b => [b, codes.get(b.distroId), num(b)]);
            coded = true;
        } else {
            list = boxes.map((b, i) => [b, '', i + 1]);
        }
        return { coded, map: new Map(list.map(([b, code, n]) => [b, tagOf(code, n)])),
                 entries: list.map(([b, code, n]) => {
                     const f = this._bBracketFull(b);
                     return { tag: tagOf(code, n), text: f.full, name: f.name, len: f.len, num: n, code };
                 }) };
    }

    // EACH DISTRO'S TAG CODE (owner, 2026-10-23): from the distro's own
    // name, never its place on the sheet, so the same distro reads the
    // same on every sheet of the binder ("B12" is always DISTRO B's multi
    // 12). In order: its last word where that is short ("B" for DISTRO
    // B, "A" for UPSTAGE LEFT POWER DISTRO A) or a short one-word name
    // whole ("SL", "SR-1"); then its initials, from the first two on
    // ("SL" for STAGE LEFT, "VD" for VIDEO DISTRO; "UL" and "UR" for
    // UPSTAGE LEFT and UPSTAGE RIGHT POWER DISTRO A) - each distro
    // stepping on only while its code reads the same as another's, so a
    // code is as short as tells it apart. A distro no code tells apart
    // has none (the sheet then counts its brackets). Every distro that
    // prints is counted (_distroShownIds), by its display label
    // (distroLabel: two typed SRs read SR-1 and SR-2). distro id -> code.
    _bDistroTagCodes() {
        const all = typeof this.getDistros === 'function' ? this.getDistros() : ((this.project && this.project.distros) || []);
        const shown = typeof this._distroShownIds === 'function' ? this._distroShownIds() : null;
        const label = (d) => (typeof this.distroLabel === 'function' ? this.distroLabel(d)
            : (String(d.name || '').trim() || String(d.id || '')));
        const cands = new Map();
        for (const d of all) {
            if (!d || (shown && !shown.has(d.id))) continue;
            const words = String(label(d)).trim().split(/\s+/).filter(Boolean);
            const list = [];
            if (words.length === 1) {
                if (words[0].length <= 5) list.push(words[0]);
            } else if (words.length > 1) {
                const last = words[words.length - 1];
                if (last.length <= 3) list.push(last);
                const ini = words.map(w => (w.match(/[A-Za-z0-9]/) || [''])[0]).join('');
                for (let k = 2; k <= ini.length; k++) list.push(ini.slice(0, k));
            }
            cands.set(d.id, [...new Set(list)]);
        }
        const level = new Map([...cands.keys()].map(id => [id, 0]));
        const codeOf = (id) => cands.get(id)[level.get(id)] || null;
        for (let pass = 0; pass < 64; pass++) {
            const by = new Map();
            for (const id of cands.keys()) {
                const c = codeOf(id);
                if (c) (by.get(c) || by.set(c, []).get(c)).push(id);
            }
            let moved = false;
            for (const ids of by.values()) {
                if (ids.length < 2) continue;
                for (const id of ids) {
                    if (level.get(id) + 1 < cands.get(id).length) { level.set(id, level.get(id) + 1); moved = true; }
                }
            }
            if (!moved) break;
        }
        return new Map([...cands.keys()].map(id => [id, codeOf(id)]));
    }

    // A key's entries with each run of three or more tags whose labels
    // count up with them - the same code, numbers one apart, the same
    // name ending in the number, the same length - on one line: "1 to
    // 36", "UPSTAGE LEFT POWER DISTRO A1 to A36 · 125'" (`tags` lists the
    // run's own).
    _bBracketKeyRuns(entries) {
        const stem = (e) => (Number.isFinite(e.num) && String(e.name).endsWith(String(e.num))
            ? String(e.name).slice(0, -String(e.num).length) : null);
        const out = [];
        for (let i = 0; i < entries.length;) {
            let j = i;
            const p = stem(entries[i]);
            while (p !== null && j + 1 < entries.length) {
                const a = entries[j], b = entries[j + 1];
                if (b.code !== a.code || b.num !== a.num + 1 || b.len !== a.len || stem(b) !== p) break;
                j++;
            }
            if (j - i >= 2) {
                const a = entries[i], b = entries[j];
                const last = String(b.name).split(' ').pop();
                out.push({ tag: _t('{from} to {to}', { from: a.tag, to: b.tag }),
                           text: `${_t('{from} to {to}', { from: a.name, to: last })} · ${a.len}`,
                           tags: entries.slice(i, j + 1).map(e => e.tag) });
                i = j + 1;
            } else {
                out.push(entries[i]);
                i++;
            }
        }
        return out;
    }

    // A bracket's whole label: "SR1 · 125'", or "SR1 · no length" where
    // the multi has none, the way its band says it.
    _bBracketFull(box) {
        const name = String(box.name == null ? '' : box.name);
        const len = box.homeRun ? this.pullLengthText(box.homeRun, this.pullHomeRunKind(box)) : _t('no length');
        return { name, len, full: `${name} · ${len}` };
    }

    // The key's measures at type `size`: the widest tag (bold), the widest
    // label, a column, a line and the "KEY" heading.
    _bBracketKeySize(book, entries, size) {
        const tagW = Math.max(0, ...entries.map(e => this._bTextWidth(book, e.tag, { size, weight: 700 })));
        const textW = Math.max(0, ...entries.map(e => this._bTextWidth(book, e.text, { size })));
        return { entries, size, tagW, textW, colW: Math.ceil(tagW + KEY_TAG_GAP + textW),
                 lineH: Math.round(size * KEY_LINE), head: Math.round((size + 2) * KEY_LINE) };
    }

    // The key under the wall, as many columns as `w` holds (the map's
    // left 20 off), its rows as even as they go.
    _bBracketKeyUnder(m, w) {
        const n = m.entries.length;
        const across = Math.max(1, Math.floor((w - 40 + KEY_COL_GAP) / (m.colW + KEY_COL_GAP)));
        const rows = Math.ceil(n / Math.min(across, n));
        return this._bBracketKeyAt(m, Math.ceil(n / rows), 'B');
    }

    // The key down `cols` columns, right of the brackets ('R') or under the
    // wall ('B', its height counting the gap above it).
    _bBracketKeyAt(m, cols, place) {
        const rows = Math.ceil(m.entries.length / cols);
        const h = m.head + rows * m.lineH;
        return { ...m, cols, rows, place, w: cols * m.colW + (cols - 1) * KEY_COL_GAP,
                 h: place === 'B' ? h + KEY_GAP : h };
    }

    // Each multi's bracket span through `rect` (a processor-coord rect ->
    // sheet rect, as geo.rect): [{ box, x1, x2, y1, y2 }], the cabinets
    // of its circuits this map draws. Empty multis are left out.
    _bBracketSpans(book, layer, scr, subject, rect) {
        const s = subject && subject.kind !== 'layer' ? subject : null;
        const units = s ? this._bSubjectBoxes(book, s)
            : ((scr && scr.boxes) || []).map(box => ({ carrier: layer, box }));
        const circuitsOf = new Map();
        const byNumOf = (carrier) => {
            if (!circuitsOf.has(carrier)) {
                const list = (typeof this.screenCircuits === 'function') ? this.screenCircuits(carrier) : [];
                circuitsOf.set(carrier, new Map(list.map(c => [c.num, c])));
            }
            return circuitsOf.get(carrier);
        };
        // [panel, the screen it is on] of a circuit's cabinets this map draws
        const drawn = (c, carrier) => {
            const out = [];
            (c.panels || []).forEach((p, i) => {
                if (!p || p.hidden) return;
                const on = (c.layers && c.layers[i]) || carrier;
                if (s ? s.layers.some(l => this._bSameLayer(l, on)) : this._bSameLayer(on, layer)) out.push([p, on]);
            });
            return out;
        };
        const out = [];
        for (const { carrier, box } of units) {
            let x1 = Infinity, x2 = -Infinity, y1 = Infinity, y2 = -Infinity;
            const byNum = byNumOf(carrier);
            for (const c of box.circuits || []) {
                const circuit = byNum.get(c.num);
                if (!circuit) continue;
                for (const [p, on] of drawn(circuit, carrier)) {
                    const rc = rect(p.x, p.y, p.width, p.height, s ? on : undefined);
                    x1 = Math.min(x1, rc.x); x2 = Math.max(x2, rc.x + rc.w);
                    y1 = Math.min(y1, rc.y); y2 = Math.max(y2, rc.y + rc.h);
                }
            }
            if (!Number.isFinite(x1) || !Number.isFinite(y1)) continue;
            out.push({ box, x1, x2, y1, y2 });
        }
        return out;
    }

    // WHERE EACH BRACKET GOES AND WHAT ITS LABEL SAYS. `items` are
    // [{ box, side, y1, y2 }] in sheet units, `bounds` { top, bottom } the
    // map's own area. { placed: { L, R }, thick: { L, R }, depth: { L, R } }
    // - each placed bracket { box, side, y1, y2, ya, yb, depth, room,
    // lines: [{ text, size }], gap, thick }.
    //
    // A LABEL NEVER REACHES ITS NEIGHBOR'S (2026-10-23: on a dense map
    // "SR-1-1 · no length" ran into the next bracket's): it is centered on
    // its own bracket and may use the bracket's height and half the gap to
    // the next bracket on its side at its distance, either way - the
    // neighbor takes the other half. With no neighbor one way it may run
    // to the map's edge that way (round 6: a 58-letter name had a floor of
    // 80 and was cut). The label, in the order tried:
    //   * "SR1 · 125'" on one line, where it fits at full size;
    //   * the name, then the length on a line nearer the bracket, each
    //     shrinking to the room, never under BR_FLOOR (the binder's 14);
    //   * a name with spaces on up to three lines at its words, then the
    //     length;
    //   * the name alone (round 6: rather than "S…");
    //   * the name alone on up to three lines at its words.
    // Where a label will not fit even so, its bracket and every other one
    // at its distance step out by turns - one in two, one in three, up to
    // BR_LANES - so each has the room of the brackets between it and its
    // next neighbor (round 6: a 10 x 60 wall with a multi per circuit
    // printed sixty overlapping "S…"). Only a label no layout fits is cut,
    // inside its room, never over another.
    // `compact` (_bBracketGutter, for a stack too deep for its gutter): 1
    // keeps every label on one line, 2 caps it at 20, 3 at the floor, 4
    // also draws the ticks and the labels closer to their brackets
    // (BR_TIGHT), so the depth step closes up further.
    // Each placed label says whether it is WHOLE: the name and its length,
    // never cut (_bBracketGutter ranks layouts by it).
    // `mode` (_bBracketGutter, where the first layout leaves a label short
    // of whole; none draws exactly as above):
    //   * slide - a label whole nowhere else may slide inward along its
    //     own bracket, its middle never off the bracket: an edge
    //     bracket's has the map's edge one way and its neighbor the other
    //     (round 7: the last of thirty multis printed "DIST…" while every
    //     other label fitted). The placed bracket's `shift` says how far;
    //   * tags - box -> tag (_bBracketTags): the label is the tag alone,
    //     stepping out by turns up to BR_TAG_LANES; `tag` and `full` (the
    //     whole label, for the key) on the placed bracket.
    _bBracketLayout(book, items, bounds, compact = 0, mode = null) {
        const geom = compact >= 4 ? BR_TIGHT : { tick: BR_TICK, off: BR_OFF };
        const cap = compact >= 3 ? BR_FLOOR : compact >= 2 ? 20 : SZ.bracket;
        const top = Number.isFinite(bounds && bounds.top) ? bounds.top : -Infinity;
        const bottom = Number.isFinite(bounds && bounds.bottom) ? bounds.bottom : Infinity;
        const widths = new Map();
        const w28 = (t) => {
            if (!widths.has(t)) widths.set(t, this._bTextWidth(book, t, { size: SZ.bracket, weight: 700 }));
            return widths.get(t);
        };
        // the size `t` takes in `room`: full size, or shrunk to it, never
        // under the floor (null where it will not fit at the floor)
        const sizeFor = (t, room) => {
            const w = w28(t) * cap / SZ.bracket;
            if (w <= room) return cap;
            let s = Math.floor(cap * room / w * 2) / 2;
            while (s >= BR_FLOOR && this._bTextWidth(book, t, { size: s, weight: 700 }) > room) s -= 0.5;
            return s >= BR_FLOOR ? s : null;
        };
        // the name on up to three lines at its words, each sized to the room
        const wrap = (name, room) => {
            const words = lrdI18n.breaks(name.split(' '));
            if (words.length < 2) return null;
            const out = [];
            let cur = '';
            for (const w of words) {
                const next = lrdI18n.join(cur, w);
                if (!cur || w28(next) * BR_FLOOR / SZ.bracket <= room) { cur = next; continue; }
                out.push(cur);
                cur = lrdI18n.join('', w);
            }
            out.push(cur);
            if (out.length > 3) return null;
            const lines = out.map(t => ({ text: t, size: sizeFor(t, room) }));
            return lines.every(l => l.size) ? lines : null;
        };
        const tags = mode && mode.tags ? mode.tags : null;
        const labelOf = (box, room) => {
            if (tags) {
                const tag = String(tags.has(box) ? tags.get(box) : '');
                const s = sizeFor(tag, room);
                return s ? { lines: [{ text: tag, size: s }], ok: true, whole: true, tag }
                         : { lines: [{ text: tag, size: BR_FLOOR }], ok: false, whole: false, tag };
            }
            // a multi with no length says so, the way its band does
            const { name, len, full } = this._bBracketFull(box);
            if (w28(full) * cap / SZ.bracket <= room) return { lines: [{ text: full, size: cap }], ok: true, whole: true };
            if (compact) {
                // one line only: the whole label shrunk, else the name
                const sFull = sizeFor(full, room), sOnly = sizeFor(name, room);
                if (sFull) return { lines: [{ text: full, size: sFull }], ok: true, whole: true };
                if (sOnly) return { lines: [{ text: name, size: sOnly }], ok: true, whole: false };
                return { lines: [{ text: name, size: BR_FLOOR }], ok: false, whole: false };
            }
            const sName = sizeFor(name, room), sLen = sizeFor(len, room);
            if (sName && sLen) return { lines: [{ text: name, size: sName }, { text: len, size: sLen }], ok: true, whole: true };
            const wrapped = sName ? null : wrap(name, room);
            if (wrapped && sLen) return { lines: [...wrapped, { text: len, size: sLen }], ok: true, whole: true };
            if (sName) return { lines: [{ text: name, size: sName }], ok: true, whole: false };
            if (wrapped) return { lines: wrapped, ok: true, whole: false };
            return { lines: [{ text: name, size: BR_FLOOR }], ok: false, whole: false };
        };
        // a bracket's room among the others at its own distance
        const roomOf = (b, peers) => {
            let up = b.y1 - top - 2, down = bottom - b.y2 - 2, alone = true;
            for (const o of peers) {
                if (o === b) continue;
                if (o.y2 <= b.y1 + 4) { up = Math.min(up, (b.y1 - o.y2) / 2 - 5); alone = false; }
                else if (o.y1 >= b.y2 - 4) { down = Math.min(down, (o.y1 - b.y2) / 2 - 5); alone = false; }
            }
            const room = (b.y2 - b.y1) + 2 * Math.min(up, down);
            return Math.max(alone ? b.y2 - b.y1 - 6 : 0, room);
        };
        // the same room with the label free to slide along its own bracket
        // (mode.slide): from `lo` to `hi`, its middle never off the bracket
        const slideOf = (b, peers) => {
            let up = b.y1 - top - 2, down = bottom - b.y2 - 2;
            for (const o of peers) {
                if (o === b) continue;
                if (o.y2 <= b.y1 + 4) up = Math.min(up, (b.y1 - o.y2) / 2 - 5);
                else if (o.y1 >= b.y2 - 4) down = Math.min(down, (o.y1 - b.y2) / 2 - 5);
            }
            const lo = b.y1 - up, hi = b.y2 + down, mid = (b.ya + b.yb) / 2;
            const reach = Math.max(0, (b.yb - b.ya) / 2);
            const c = Math.min(Math.max((lo + hi) / 2, mid - reach), mid + reach);
            return { lo, hi, mid, room: Math.max(0, 2 * Math.min(c - lo, hi - c)) };
        };
        const slide = !!(mode && mode.slide);
        // past the first layout, whole labels count first
        const rank = (tried) => {
            const ok = tried.filter(t => t.ok).length;
            return mode ? tried.filter(t => t.whole).length * (tried.length + 1) + ok : ok;
        };
        const lanesMax = tags ? BR_TAG_LANES : BR_LANES;
        const placed = { L: [], R: [] }, thick = { L: 0, R: 0 }, depth = { L: 0, R: 0 };
        for (const side of ['L', 'R']) {
            // the levels by overlap, in the multis' order
            const levels = [];
            for (const it of items) {
                if (it.side !== side) continue;
                const crosses = (o) => Math.min(it.y2, o.y2) - Math.max(it.y1, o.y1) > 4;
                let lv = 0;
                while ((levels[lv] || []).some(crosses)) lv++;
                (levels[lv] || (levels[lv] = [])).push({ ...it, ya: it.y1 + 3, yb: it.y2 - 3 });
            }
            let at = 0;
            for (const level of levels) {
                const seq = level.slice().sort((a, b) => a.y1 - b.y1);
                // the fewest turns that let every label fit; else the most
                // labels fitting
                let best = null;
                for (let k = 1; k <= lanesMax && k <= seq.length; k++) {
                    const lanes = Array.from({ length: k }, (_, j) => seq.filter((_, i) => i % k === j));
                    const tried = seq.map((b, i) => {
                        const room = roomOf(b, lanes[i % k]);
                        const t = { b, room, lane: i % k, ...labelOf(b.box, room) };
                        if (!slide || t.whole) return t;
                        const sl = slideOf(b, lanes[i % k]);
                        if (sl.room <= room + 0.5) return t;
                        const u = labelOf(b.box, sl.room);
                        if (!(u.whole || (u.ok && !t.ok))) return t;
                        const w = Math.max(...u.lines.map(l => this._bTextWidth(book, l.text, { size: l.size, weight: 700 })));
                        const c = Math.min(Math.max(sl.mid, sl.lo + w / 2), sl.hi - w / 2);
                        return { b, room: sl.room, lane: i % k, ...u, shift: c - sl.mid };
                    });
                    const ok = rank(tried);
                    if (!best || ok > best.ok) best = { k, tried, ok };
                    if (mode ? tried.every(t => t.whole) : ok === seq.length) break;
                }
                for (const t of best.tried) {
                    const gap = Math.max(...t.lines.map(l => l.size));
                    const th = (t.lines.length - 1) * gap + 0.72 * gap;
                    const b = { ...t.b, depth: at + t.lane, room: t.room, lines: t.lines, gap, thick: th,
                                whole: !!t.whole,
                                ...(t.shift ? { shift: t.shift } : {}),
                                ...(tags ? { tag: t.tag, full: this._bBracketFull(t.b.box).full } : {}) };
                    placed[side].push(b);
                    thick[side] = Math.max(thick[side], th);
                    depth[side] = Math.max(depth[side], b.depth);
                }
                at += best.k;
            }
        }
        // the tags all one size on the sheet, the smallest any of them took
        // (an edge tag with the map's edge for room read larger than the
        // rest)
        if (tags) {
            const all = [...placed.L, ...placed.R];
            const size = Math.min(...all.flatMap(b => b.lines.map(l => l.size)));
            for (const side of ['L', 'R']) {
                thick[side] = 0;
                for (const b of placed[side]) {
                    b.lines = b.lines.map(l => ({ ...l, size }));
                    b.gap = size;
                    b.thick = 0.72 * size;
                    thick[side] = Math.max(thick[side], b.thick);
                }
            }
        }
        return { placed, thick, depth, compact, tick: geom.tick, off: geom.off, base: book.bracketBase || BR_BASE };
    }

    // The depth step on a side of this layout (_bBracketLayout) inside
    // `avail` (the wall to the map area's edge): BR_STEP where that fits,
    // else closed up as far as the labels allow - a label never reaching
    // the next bracket's ticks.
    _bBracketStep(layout, side, avail) {
        const D = layout.depth[side];
        const T = layout.thick[side];
        const min = layout.tick + layout.off + T + 3;
        const full = Math.max(BR_STEP, min);
        if (!D || !Number.isFinite(avail)) return full;
        const fit = (avail - layout.base[side] - layout.off - T - BR_MARGIN) / D;
        // (short of even the closest step - the gutter could not grow that
        // far - the sheet's edge wins over the ticks' clearance)
        return fit >= min ? Math.min(full, fit) : Math.max(0, fit);
    }

    // The room a side's brackets need at the closest step they allow,
    // from the wall out (_bPaintMap grows the gutter to it).
    _bBracketNeed(layout, side) {
        if (!layout.placed[side].length) return 0;
        const T = layout.thick[side];
        return layout.base[side] + layout.depth[side] * (layout.tick + layout.off + T + 3) + layout.off + T + BR_MARGIN;
    }

    // ---- the screen sheets --------------------------------------------------

    // The side the set's maps are drawn from, as a sheet names it: "Front
    // View" or "Rear View" (book.meta.view).
    _bViewName(book) {
        return book.meta.view === 'rear' ? _t('Rear View') : _t('Front View');
    }

    // Every screen sheet names the side its map is drawn from - the set's
    // one View choice: "WALL-A · POWER · REAR VIEW" as the view heading,
    // the title block's sheet title and the CONTENTS line alike, the plan
    // title "WALL-A - Power - Rear View". The wiring sheets, drawn from the
    // same side, name it the same way ("WALL-A · POWER WIRING · REAR
    // VIEW", app-binder-wiring.js); the overview stays OVERVIEW.
    // A group printed as one names the GROUP ("WALL · DATA · FRONT VIEW") and
    // a member printed by screens names the member; `target` is a screen or
    // a sheet subject (_bSubject).
    _bScreenPage(book, target, pos, view) {
        const s = this._bSubject(target);
        const layer = s.layers[0];
        const scr = book.list.byScreen[layer.id];
        const word = view === 'power' ? _t('Power') : _t('Data');
        const title = `${s.name} - ${word} - ${this._bViewName(book)}`;
        const sheetTitle = `${s.name} · ${word.toUpperCase()} · ${this._bViewName(book).toUpperCase()}`;
        const blocks = view === 'power'
            ? this._bPowerBlocks(book, s, scr)
            : this._bDataBlocks(book, s, scr);
        const mode = view === 'power' ? 'power' : 'data-flow';
        this._bMapSheets(book, {
            kind: view, title, sheetTitle, viewName: sheetTitle,
            note: view === 'data' ? this._bDataCableNote(s) : null,
            layerId: s.id, subject: s.name, position: pos.name,
            ...(s.groupId != null ? { groupId: s.groupId, layerIds: s.layers.map(l => l.id) } : {}),
            measure: (area) => this._bMap(book, s, mode, area),
            draw: (area) => {
                const geo = this._bScreenMap(book, s, view, area);
                return geo ? { ...geo.area, geo } : null;
            },
        }, blocks);
    }

    // A screen sheet's map painted in `area`: the Power or Data map
    // (`view`), its rulers - straight through a group ("both just depends
    // on label"), from 1 on a screen of its own - and on power the
    // brackets outside the wall. The Full map sheet paints it so, and a
    // simple sheet with its Wiring checkbox off paints the same
    // (_bSimpleMap). The map's geometry, or null.
    _bScreenMap(book, target, view, area) {
        const s = this._bSubject(target);
        const layer = s.layers[0];
        const geo = this._bMap(book, s, view === 'power' ? 'power' : 'data-flow', area);
        if (!geo) return null;
        if (s.kind === 'group') this._bRulersAcross(book, s.layers, geo);
        else this._bRulers(book, layer, geo);
        if (view === 'power') this._bBoxBrackets(book, layer, book.list.byScreen[layer.id], geo, s);
        return geo;
    }

    // The connector a data sheet's port tags leave out (owner, 2026-11-02:
    // the map's tags read the length alone, "25'", dataMapTagText): one
    // line under the screen's name, "Port cables: etherCON". A screen
    // whose typed cables mix connectors names each with the ports on it,
    // in port order, "Port cables: etherCON 1-10 · Cat6A 11" - a port's
    // backup cable counted under its port's number. Snakes carry no
    // connector on their tags and are not counted; null with no typed
    // cable on the sheet, and then no line is printed.
    _bDataCableNote(target) {
        const subject = this._bSubject(target);
        const byWord = new Map();               // word -> Set of port numbers
        const add = (c, num) => {
            if (!c || c.kind !== 'cable' || !c.name) return;
            if (!byWord.has(c.name)) byWord.set(c.name, new Set());
            byWord.get(c.name).add(num);
        };
        for (const { carrier, run } of this._bSubjectRuns(subject)) {
            if (typeof this.dataPortCableForScreen === 'function') {
                add(this.dataPortCableForScreen(carrier, run.num), run.num);
            }
            if (typeof this.dataPortBackupCableForScreen === 'function') {
                add(this.dataPortBackupCableForScreen(carrier, run.num), run.num);
            }
        }
        if (!byWord.size) return null;
        if (byWord.size === 1) return _t('Port cables: {cables}', { cables: [...byWord.keys()][0] });
        const parts = [...byWord.entries()]
            .map(([word, nums]) => ({ word, nums: [...nums].sort((a, b) => a - b) }))
            .sort((a, b) => a.nums[0] - b.nums[0] || a.word.localeCompare(b.word))
            .map(g => `${g.word} ${this._fmtTails(g.nums)}`);
        return _t('Port cables: {cables}', { cables: parts.join(' · ') });
    }

    // ---- the header/footer sheets -------------------------------------------

    // A screen with bars of its own, or a neighbor's bar reaching over it
    // across a group's seam.
    _bHasRigging(layer) {
        if (!layer || (layer.type || 'screen') !== 'screen') return false;
        if ((Array.isArray(layer.riggingBars) && layer.riggingBars.length > 0)
                || (Array.isArray(layer.riggingFooterBars) && layer.riggingFooterBars.length > 0)) return true;
        // a screen whose only bars are corner pieces
        if (typeof this.riggingCornerPiecesOf === 'function' && this.riggingCornerPiecesOf(layer).length) return true;
        // one that bends, bars or none: its angles are the crew's to set
        if (this._bBentWalls([layer]).length) return true;
        return typeof this.riggingSharedBarsOf === 'function' && this.riggingSharedBarsOf(layer).length > 0;
    }

    // The bent walls (app-bends.js riggingBentWall) on a sheet of `layers`,
    // the ones with a bend it draws: [{ wall, layer, line }], `layer` the one
    // screen it is a sheet of (null for a group's), `line` the crew's: "Lock 3
    // joints at 5° (after panels 3, 6 and 9)." [] for flat ones.
    _bBentWalls(layers) {
        if (typeof this.riggingBentWall !== 'function') return [];
        const out = new Map();
        for (const l of layers) {
            const wall = this.riggingBentWall(l);
            if (!wall || !wall.row.layers.includes(l) || out.has(wall.row.key)) continue;
            const layer = layers.length === 1 ? l : null;
            // (never broken between "panel" and its number)
            const line = this.riggingCrewLine(wall, layer).replace(lrdI18n.lang() === 'en' ? /(panels?) (?=\d)/g : /(\S) (?=\d)/g, '$1\u00a0');
            if (line) out.set(wall.row.key, { wall, layer, line });
        }
        const list = [...out.values()];
        // (a group standing as two walls: each says which it is)
        return list.length < 2 ? list : list.map(b => ({ ...b, line: `${this._curveWallName(b.wall.row)}: ${b.line}` }));
    }

    // The map's gutters for a header/footer sheet: the default's room above
    // the wall for the header bars, and - only on a screen with footer bars
    // over it - room below it for them too. A screen whose picture is
    // turned (as it hangs, its Show Look rotation) has its bars on the picture's side
    // its wall's top or bottom turns to, and that side gets the room.
    // `base` is the gutters before the bars' room (the map's by default).
    _bRiggingGutter(target, base = MAP_GUTTER) {
        const has = (l, kind) => (typeof this.riggingSliceOf === 'function'
            ? this.riggingSliceOf(l, kind).length > 0
            : Array.isArray(l[kind === 'footer' ? 'riggingFooterBars' : 'riggingBars'])
                && l[kind === 'footer' ? 'riggingFooterBars' : 'riggingBars'].length > 0);
        const out = { ...base };
        for (const l of this._bSubject(target).layers) {
            const side = (s) => (typeof this.riggingPictureSide === 'function' ? this.riggingPictureSide(l, s) : s);
            if (has(l, 'footer')) out[side('bottom')] = Math.max(out[side('bottom')], MAP_GUTTER.top);
            if (has(l, 'header')) out[side('top')] = Math.max(out[side('top')], MAP_GUTTER.top);
        }
        // The angles of a wall that bends, past its bars (`tags`: their part
        // of each side's room). A flat wall's sheet has none of it.
        for (const bent of this._bBentWalls(this._bSubject(target).layers)) {
            const { row, both } = bent.wall;
            const side = this.riggingPictureSide(bent.layer || row.layers[0], row.kind === 'footer' ? 'bottom' : 'top');
            const room = both && (side === 'left' || side === 'right') ? BEND_TAGS.long : BEND_TAGS.h;
            const bars = row.placed.length > 0 || row.pieces.length > 0;
            out[side] = Math.max(out[side], (bars ? MAP_GUTTER.top : 8) + room);
            out.tags = { left: 0, right: 0, top: 0, bottom: 0, ...out.tags, [side]: room };
            if (side === 'top' || side === 'bottom') {
                const ends = both ? BEND_TAGS.wide : BEND_TAGS.side;
                out.left = Math.max(out.left, ends);
                out.right = Math.max(out.right, ends);
            }
        }
        return out;
    }

    // A bent wall's block on its Header/Footer sheet: the wall from above, as
    // it is built, and the crew's one line under it.
    _bBendBlock(book, target) {
        return this._bBentWalls(this._bSubject(target).layers).map(bent => this._bBendLines(book, bent));
    }

    _bBendLines(book, bent) {
        const text = bent.line;
        const wrap = (w) => this._bCellLines(book, text, SZ.cell, 700, w, Infinity, true);
        const plan = this._bWallPlan(book, bent);
        const lines = [];
        lines.push({ h: H4_H, head: true, draw: (ctx, x, y, w) => {
            this._bText(book, _t('Bends, from above'), x, y + 30, { size: SZ.h4, weight: 700, upper: true, maxWidth: w, shrink: true });
            ctx.fillStyle = RULE;
            ctx.fillRect(x, y + H4_H - 6, w, 2);
        } });
        lines.push({ h: plan.h + 10, draw: (ctx, x, y, w) => plan.draw(x, y + 6, w) });
        // (measured at the narrowest it is laid; a wider column wraps it
        // looser and clips nothing)
        const n = wrap(WALL_PLAN.w - 8).length;
        lines.push({ h: n * LIST_H + 8, draw: (ctx, x, y, w) => {
            const out = wrap(w - 4);
            out.forEach((t, k) => this._bText(book, t, x, y + 25 + k * LIST_H, { size: SZ.cell, weight: 700, maxWidth: w, shrink: true, log: false }));
            this._bLogLine(book, text);
        } });
        lines.naturalW = WALL_PLAN.w;
        return { lines, minW: WALL_PLAN.w };
    }

    // Lines of text logged as the one text they are.
    _bLogLine(book, text, size = SZ.cell) {
        if (!book.log || !book.page || !book.page.painting) return;
        book.log.texts.push(text);
        if (book.log.textInfo) book.log.textInfo.push({ text, size, weight: 700 });
    }

    // THE WALL FROM ABOVE on a sheet: { h, draw(x, y, w) }. The audience at
    // its foot, as on the tab, and on a rear sheet at its head, the whole
    // turned round, so its left is the drawing's left. The ends carry their
    // panels' numbers, the ones the crew line counts by; a dot is a bend, a
    // square a corner. On a sheet of one screen of a group the rest of the
    // wall is there in gray.
    _bWallPlan(book, bent) {
        const plan = this.riggingWallPlan(bent.layer || bent.wall.row.layers[0]);
        const back = VIEW_PERSPECTIVE[book && book.meta && book.meta.view] === 'back';
        const s = back ? -1 : 1;
        const pts = plan.pts.map(p => ({ x: s * p.x, y: s * p.y }));
        const { row } = plan;
        const k = bent.layer ? row.layers.indexOf(bent.layer) : -1;
        const from = k < 0 ? 0 : row.offsets[k], to = k < 0 ? row.width : from + row.panels[k];
        const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
        const x0 = Math.min(...xs), y0 = Math.min(...ys);
        const across = Math.max(1, Math.max(...xs) - x0), deep = Math.max(...ys) - y0;
        // the ends' numbers beside it, the audience's word over or under it
        // (under a corner an end may point that way too)
        // (and an end inside the wall has its number behind it)
        const pad = { x: 40, y: plan.corners.length ? 34 : to - from < row.width ? 28 : 16, word: 26 };
        const scaleAt = (w) => Math.min((w - 2 * pad.x) / across, deep > 0 ? (WALL_PLAN.h - 2 * pad.y) / deep : Infinity);
        const tall = (z) => Math.ceil(deep * z + 2 * pad.y);
        const h = tall(scaleAt(COL_W)) + pad.word;
        return { h, draw: (x, y, w) => {
            const ctx = book.ctx;
            const z = Math.min(scaleAt(w), scaleAt(COL_W));
            const ox = x + (w - across * z) / 2 - x0 * z;
            const oy = y + (back ? pad.word : 0) + (h - pad.word - deep * z) / 2 - y0 * z;
            const on = (p) => [ox + p.x * z, oy + p.y * z];
            const line = (list, color, width) => {
                ctx.strokeStyle = color;
                ctx.lineWidth = width;
                ctx.setLineDash([]);
                ctx.lineJoin = 'round';
                ctx.beginPath();
                list.forEach((p, i) => (i ? ctx.lineTo(...on(p)) : ctx.moveTo(...on(p))));
                ctx.stroke();
            };
            if (to - from < row.width) line(pts, FAINT, WALL_PLAN.line - 2);
            const mine = pts.slice(plan.at[from], plan.at[to] + 1);
            line(mine, INK, WALL_PLAN.line);
            ctx.fillStyle = INK;
            for (const q of plan.seams) {
                if (q.j + 1 < from || q.j + 1 > to) continue;
                const [cx, cy] = on({ x: s * q.x, y: s * q.y });
                ctx.beginPath();
                ctx.arc(cx, cy, 7, 0, Math.PI * 2);
                ctx.fill();
            }
            for (const q of plan.corners) {
                const [cx, cy] = on({ x: s * q.x, y: s * q.y });
                ctx.fillRect(cx - 7, cy - 7, 14, 14);
            }
            // each end's panel, straight out past the end, or behind the
            // wall where it runs on into the next screen
            const end = (p, next, n, last) => {
                const [ax, ay] = on(p), [bx, by] = on(next);
                const d = Math.hypot(ax - bx, ay - by) || 1;
                const ux = (ax - bx) / d, uy = (ay - by) / d;
                this._bText(book, String(n), ...(last ? [ax + ux * 22, ay + uy * 22] : [ax - ux * 16, ay - uy * 16 - s * 20]),
                            { size: 20, weight: 700, align: 'center', baseline: 'middle' });
            };
            if (mine.length > 1) {
                end(mine[0], mine[1], 1, from === 0);
                end(mine[mine.length - 1], mine[mine.length - 2], to - from, to === row.width);
            }
            this._bText(book, _t('Audience'), x + w / 2, back ? y + 18 : y + h - 4, { size: 20, align: 'center' });
        } };
    }

    // How far a one-screen Header/Footer sheet's bars reach past the wall
    // over a grouped neighbor, in the wall's own units (NO_OVERHANG when
    // none do). A rear view is mirrored, so left and right swap.
    //
    // A bar over a half column hangs past the wall too, at its full length
    // (app-rigging riggingBarSpan), so the wall is framed with it. A screen
    // whose picture is turned has its wall's left and right on the
    // picture's sides they turn to.
    _bRiggingOverhang(layer, mirrored) {
        if (!layer || typeof this.riggingSliceOf !== 'function') return NO_OVERHANG;
        const n = this.riggingWallPanels(layer);
        if (!n) return NO_OVERHANG;
        const cols = this.riggingColumns(layer);
        let left = 0, right = 0;
        for (const kind of ['header', 'footer']) {
            for (const b of this.riggingSliceOf(layer, kind)) {
                if (!b.shared && (b.start < 0 || b.start + b.size > n)) continue;
                const [x0, x1] = this.riggingBarSpan(cols, b.start, b.size);
                left = Math.max(left, -x0);
                right = Math.max(right, x1 - cols.total);
            }
        }
        if (left < 1e-6 && right < 1e-6) return NO_OVERHANG;
        const out = { left: 0, right: 0, top: 0, bottom: 0 };
        out[this.riggingPictureSide(layer, 'left')] += Math.max(0, left);
        out[this.riggingPictureSide(layer, 'right')] += Math.max(0, right);
        return mirrored ? { ...out, left: out.right, right: out.left } : out;
    }

    // The Header/Footer sheet for ONE screen (a group's members each have
    // their own): the wall as it stands with its header bars drawn above it
    // and its footer bars below, and a table of the bars each row takes. No
    // column or row rulers - the header bars take the strip above the wall
    // the rulers use on the Power and Data sheets, and each bar says its own
    // panel count.
    //
    // `target` is a screen, or a group subject (_bRigGroupSubject) when the
    // group prints as one: its map every member, its tables every member's
    // bars together.
    _bRiggingPage(book, target, pos) {
        const s = this._bSubject(target);
        const view = this._bViewName(book);
        const title = `${s.name} - ${_t('Header/Footer')} - ${view}`;
        const sheetTitle = `${s.name} · ${_t('Header/Footer').toUpperCase()} · ${view.toUpperCase()}`;
        const gutter = this._bRiggingGutter(s);
        const layer = s.kind === 'layer' ? s.layers[0] : s;
        this._bMapSheets(book, {
            kind: 'rigging', title, sheetTitle, viewName: sheetTitle,
            layerId: s.id, subject: s.name, position: pos.name,
            ...(s.groupId != null ? { groupId: s.groupId, layerIds: s.layers.map(l => l.id) } : {}),
            gutter,
            measure: (area) => this._bMap(book, layer, 'rigging', area, gutter),
            draw: (area) => {
                const geo = this._bMap(book, layer, 'rigging', area, gutter);
                return geo ? { ...geo.area, geo } : null;
            },
        }, this._bRiggingBlocks(book, s));
    }

    _bRiggingBlocks(book, target) {
        const layers = this._bSubject(target).layers;
        const list = (l, field) => (Array.isArray(l[field]) ? l[field] : []);
        // The corner pieces on each side, by the panels each covers (one
        // for a corner down a panel's middle, two for one on a seam): two
        // different parts, each its own line (owner, 2026-11-10).
        const pieces = (kind) => (typeof this.riggingCornersBySize === 'function'
            ? this.riggingCornersBySize(layers, kind) : {});
        const corner = { Header: pieces('header'), Footer: pieces('footer') };
        const rows = [['Header', layers.map(l => list(l, 'riggingBars'))],
                      ['Footer', layers.map(l => list(l, 'riggingFooterBars'))]]
            .filter(([word, lists]) => lists.some(bars => bars.length) || Object.keys(corner[word]).length);
        const notes = this._bRiggingNotes(target).map(n => ({ lines: this._bTableLines(book, {
            title: n.title,
            cols: [{ title: _t('note'), w: 1, list: 6, words: true }],
            rows: n.rows.map(text => ({ cells: [text] })),
        }) }));
        const blocks = rows.map(([word, lists]) => {
            const { total, bySize } = RiggingMath.tally(lists.filter(bars => bars.length));
            const kind = word === 'Footer' ? 'footer' : 'header';
            const lines = Object.keys(bySize).map(Number).sort((a, b) => b - a)
                .map(size => ({ cells: [RiggingMath.barName(size, kind), String(size), this._bQty(bySize[size])] }));
            // the corner pieces, in the same table
            let corners = 0;
            Object.keys(corner[word]).map(Number).sort((a, b) => a - b).forEach(size => {
                corners += corner[word][size];
                lines.push({ cells: [RiggingMath.cornerName(size, kind), String(size), this._bQty(corner[word][size])] });
            });
            lines.push({ cells: [_t('Total'), '', this._bQty(total + corners)], bold: true });
            return { lines: this._bTableLines(book, {
                title: kind === 'footer' ? _t('Footer bars') : _t('Header bars'),
                cols: [{ title: kind === 'footer' ? _t('footer bar') : _t('header bar'), w: 1.7 }, { title: _t('panels'), w: 0.8, align: 'right' },
                       { title: _t('qty'), w: 0.6, align: 'right' }],
                rows: lines,
            }) };
        });
        return [...notes, ...this._bBendBlock(book, target), ...blocks];
    }

    // What a Header/Footer sheet has to say over its tables - or, in Simple,
    // under its drawing: [{ title, rows: [sentence] }].
    _bRiggingNotes(target) {
        const layers = this._bSubject(target).layers;
        const notes = [];
        // Rows that no longer fit their wall say so, the way a screen that
        // cannot fit a circuit does; a row across a group's seam once.
        const seen = new Set();
        const misfits = layers.flatMap(l => this.riggingMisfits(l))
            .filter(m => !seen.has(m.key) && seen.add(m.key));
        if (misfits.length) {
            notes.push({ title: _t('Bars no longer fit'), rows: misfits.map(m => this.riggingMisfitLine(m, layers.length > 1)) });
        }
        // A sheet of one grouped screen: the bars that cross a seam onto a
        // neighbor, and the sheet that counts each (the screen it starts on).
        const shared = layers.length === 1 && typeof this.riggingSharedBarsOf === 'function'
            ? this.riggingSharedBarsOf(layers[0]) : [];
        if (shared.length) {
            const name = (l) => l.name || `Screen ${l.id}`;
            notes.push({ title: _t('Bars across screens'), rows: shared.map(s => {
                const v = { size: RiggingMath.sizeLow(s.size), from: name(s.from), to: name(s.to), owner: name(s.owner) };
                const an = RiggingMath.sizeArticle(s.size) === 'An';
                return s.kind === 'footer'
                    ? (an ? _t('An {size} footer bar runs from {from} onto {to}. It is counted on {owner}.', v)
                        : _t('A {size} footer bar runs from {from} onto {to}. It is counted on {owner}.', v))
                    : (an ? _t('An {size} header bar runs from {from} onto {to}. It is counted on {owner}.', v)
                        : _t('A {size} header bar runs from {from} onto {to}. It is counted on {owner}.', v));
            }) });
        }
        return notes;
    }

    // The band over a multi's circuits: "SR1 · Multi 208 · 125' · 6
    // circuits" - the type is Multi (user, 2026-09-08: "should be multi"),
    // and the length stands alone: a Multi's length IS its home run, so
    // "125' home run" said it twice ("saying home run is redundant").
    // Plus the circuits on it that belong to another screen - `sheetIds`
    // the screens the sheet already lists (a grouped wall's members), the
    // screen itself by default.
    _bBoxBand(book, layer, box, sheetIds = null) {
        const n = (box.circuits || []).length;
        const parts = [box.name, this._bBoxTypeText(box),
                       box.homeRun ? this.pullLengthText(box.homeRun, this.pullHomeRunKind(box)) : _t('no length'),
                       _tn('{n} circuit', '{n} circuits', n)];
        // A leg of a Soca two-fer says the splitter it leaves and the
        // splitter's own home run (owner, 2026-11-12).
        if (box.twofer) {
            parts.push(_t('leg {leg} of Soca two-fer {name}', { leg: box.twofer.leg, name: box.twofer.name }),
                       box.twofer.homeRun ? _t('{length} home run', { length: this.pullLengthText(box.twofer.homeRun, 'multi') })
                           : _t('no home run length'));
        }
        for (const [id, other] of Object.entries(book.list.byScreen)) {
            if (sheetIds ? sheetIds.has(String(id)) : String(id) === String(layer.id)) continue;
            for (const ob of other.boxes || []) {
                if (ob.key !== box.key || !box.distroId) continue;
                const legs = (ob.circuits || []).map(c => c.tail);
                if (!legs.length) continue;
                parts.push(`${_t('circuits {numbers}', { numbers: this._fmtTails(legs) })} · ${other.name}`);
            }
        }
        // ...and the breakout boxes on its open circuits (app-box-power.js)
        if (box.distroId && typeof this.boxPowerOnOutput === 'function') {
            const d = this.getDistros().find(x => String(x.id) === String(box.distroId));
            for (const { tail: no, p } of this.boxPowerOnOutput(d, box.number)) {
                parts.push(_t('circuit {number}', { number: no }), _t('breakout box {name}', { name: this.boxPowerChainShort(p.chain) }));
            }
        }
        return parts.join(' · ');
    }

    // What a box on the power sheet is (2026-10-21): a multi by its type
    // and the connector it breaks out to, "Multi 208 powerCON breakout"; a
    // DIRECT output by its one cable, "Edison → TRUE1"; a multi on no
    // distro has no type, "no distro".
    _bBoxTypeText(box) {
        if (!box) return _t('no distro');
        if (box.kind === 'direct') return box.cable || box.type || _t('no distro');
        if (!box.type) return _t('no distro');
        return _t('{type} breakout', { type: box.connector ? `${box.type} ${box.connector}` : box.type });
    }

    _bScreenFacts(layer) {
        const active = (layer.panels || []).filter(p => p && !p.blank && !p.hidden);
        const equivalent = active.reduce((s, p) => s + (typeof this.getPanelLoadFactor === 'function'
            ? this.getPanelLoadFactor(layer, p) : 1), 0);
        const bounds = window.canvasRenderer ? window.canvasRenderer.getLayerBounds(layer)
            : { width: 0, height: 0 };
        // the breakout boxes its circuits power too (app-box-power.js), so
        // the sheet's Load, the wall's and the show's agree
        // each panel at the screen's brightness (panelDrawWatts)
        const watts = (typeof this.panelDrawWatts === 'function' ? this.panelDrawWatts(layer) : (parseFloat(layer.panelWatts) || 0)) * equivalent
            + (typeof this.boxPowerScreenWatts === 'function' && layer.visible !== false
                ? this.boxPowerScreenWatts(layer) : 0);
        const voltage = parseFloat(layer.powerVoltage) || 0;
        // the service's line-to-line voltage (1.5, bug fix 3), each leg's
        // on line-to-neutral circuits (threePhaseAmpsFor)
        return {
            active: active.length, equivalent, watts, voltage,
            amps1: voltage > 0 ? watts / voltage : 0,
            amps3: this.threePhaseAmpsFor(watts, layer),
            pixels: active.reduce((s, p) => s + this.getPanelPixelArea(p), 0),
            width: bounds.width, height: bounds.height,
            screenText: `${layer.columns} × ${layer.rows} · ${_tn('{n} panel', '{n} panels', active.length)}`
                + ` · ${layer.cabinet_width}×${layer.cabinet_height} px`,
        };
    }

    // This screen's amps on each leg of ONE distro: the engine's own
    // per-circuit attribution - boxFeedLegAmps, the phasor walk
    // getDistroLoads runs over a whole service - run over this screen's
    // multis on that distro only, so a 208 V circuit lands on its leg pair
    // and a 110 V circuit on its one leg exactly as the tray's LEGS line
    // counts them. Null where the tray prints no LEGS line either: a
    // single-phase distro, or one the project does not hold.
    _bScreenLegsOn(layer, distroId) {
        return this._bSubjectLegsOn([layer], distroId);
    }

    // The same reading over several screens' multis at once - a grouped
    // wall's carriers, ONE phasor walk (leg amps do not add as magnitudes) -
    // and, where `listed` names circuits ("<layerId>:<circuit>"), only
    // those carrying amps: the rest keep their slot on the multi at 0 W, so
    // every listed circuit still lands on its own leg.
    _bSubjectLegsOn(layers, distroId, listed = null) {
        const distro = (typeof this.getDistros === 'function' ? this.getDistros() : [])
            .find(d => d && d.id === distroId);
        if (!distro || this.distroLegNames(distro).length < 2
                || typeof this.boxFeedLegAmps !== 'function') return null;
        const members = [];
        for (const layer of layers) {
            const assign = layer.powerSocaDistro || {};
            for (const s of this.getSocaPlan(layer)) {
                if (assign[s.soca] !== distroId) continue;
                members.push({ layer, s: listed ? { ...s, legs: s.legs.map(l => (listed.has(`${layer.id}:${l.circuit}`)
                    ? l : { ...l, watts: 0, ...(l.wattsAvg != null ? { wattsAvg: 0 } : {}) })) } : s });
            }
        }
        // each circuit at the figure it counts at in the distro's LEGS
        // line: its average where it reads at average (owner, 2026-12-17)
        return this.boxFeedLegAmps(distro, members, null, true);
    }

    // `target` is a screen or a sheet subject (_bSubject): a group's sheet
    // lists every member's multis and reads the group's figures; a member's
    // lists the circuits on its cabinets, each crossing one saying where the
    // rest of it is, and reads its own.
    _bPowerBlocks(book, target, scr) {
        const s = this._bSubject(target);
        const layer = s.layers[0];
        const grouped = s.kind !== 'layer';
        const blocks = [];
        const units = this._bSubjectBoxes(book, s);
        const sheetIds = grouped ? new Set(s.members.map(m => String(m.id))) : null;
        // Circuits, banded per soca / L21-30; NO. is the circuit's number
        // on its unit (the band says which).
        const rows = [];
        let crossing = false;
        // A Soca two-fer's pairs past the breaker they share (owner,
        // 2026-11-12): each circuit of the pair prints OVER, and the
        // FACTS sheet's notes say the pair (_bPowerNotes).
        const twOver = typeof this.twoferOverChecks === 'function' ? this.twoferOverChecks() : [];
        const twOverKeys = new Set(twOver.flatMap(r => r.keys));
        for (const { carrier, box, also } of units) {
            rows.push({ band: this._bBoxBand(book, carrier, box, sheetIds) });
            for (const c of box.circuits || []) {
                const where = also.get(c.num);
                if (where) crossing = true;
                // a circuit past its limit says OVER beside its amps, as
                // the map's tag does (_bAmpsCell)
                const amps = twOverKeys.has(`${carrier.id}:${c.num}`) && !this._bCircuitOver(carrier, c.amps, c.ampsAvg, c)
                    ? `${this._bAmpsFigure(c.amps, c.ampsAvg, c)} · ${_t('OVER')}` : this._bAmpsCell(carrier, c.amps, c.ampsAvg, c);
                // a breakout box riding it (app-box-power.js) is named in
                // full beside it
                const bx = this._bBoxPowerOnText(carrier, c.num);
                if (bx) crossing = true;
                const named = [c.label, where, bx].filter(Boolean).join(' · ');
                rows.push({ cells: [named, String(c.tail), this._bNum(c.tiles, 0),
                                    amps, c.cable || ''] });
            }
        }
        // a screen that cannot fit a circuit - or a group routed as one
        // whose wall cannot (the owner's note, on the group's sheet and
        // each member's) - says why in place of circuits
        const cannot = !rows.length ? this._bSubjectCannotFit(s) : null;
        if (cannot) {
            blocks.push({ lines: this._bTableLines(book, {
                title: _t('Circuits'),
                cols: [{ title: _t('note'), w: 1, list: 6, words: true }],
                rows: [{ cells: [cannot] }],
            }) });
        } else {
            // a crossing circuit's "· also on …" wraps under its name
            const cols = [{ title: _t('circuit'), w: 1.5, ...(crossing ? { list: 2 } : {}) }, { title: _tc('no.', 'number'), w: 0.6, align: 'right' },
                          { title: _t('panels'), w: 0.8, align: 'right' }, { title: _t('amps'), w: 0.8, align: 'right' },
                          { title: _t('cable'), w: 1.4 }];
            blocks.push({ lines: this._bTableLines(book, { title: _t('Circuits'), bandsLead: true, cols, rows }) });
        }
        // Below 100% brightness (owner, 2026-12-25, #133): the amps above
        // are an estimate, not verified, and one line says so.
        const bright = this._bBrightnessNote(s);
        if (bright) {
            blocks.push({ lines: this._bTableLines(book, {
                title: _t('Brightness'),
                cols: [{ title: _t('note'), w: 1, list: 6, words: true }],
                rows: [{ cells: [bright] }],
            }) });
        }
        // The breakout boxes its circuits power (app-box-power.js): each
        // box, where it is fed, its watts and its cable; a chain link says
        // the box before it.
        const bpRows = this._bBoxPowerRows([...new Set(units.map(u => u.carrier))]);
        if (bpRows.length) {
            blocks.push({ lines: this._bTableLines(book, {
                title: _t('Breakout box power'),
                cols: [{ title: _t('breakout box'), w: 1.2, words: true }, { title: _t('powered from'), w: 1.6, list: 2, words: true },
                       { title: _t('watts'), w: 0.6, align: 'right' }, { title: _t('cable'), w: 1.2 }],
                rows: bpRows,
            }) });
        }
        // Cables this screen (power side): nothing to list where it cannot
        // fit, and it says why rather than "no cables typed".
        blocks.push({ lines: this._bCableTable(book, s, 'power', cannot ? _t('no circuits, cannot fit') : null) });
        // (no FACTS here: the screen's figures and its warnings are a
        // row of the set's one FACTS sheet, _bFactsPage - owner, 2026-11-18:
        // "i dont think we need facts on all screens. maybe just an
        // overall facts page")
        // Gangs, only when the sheet's circuits have any.
        const shared = [];
        if (typeof this.screenCircuits === 'function') {
            for (const carrier of [...new Set(units.map(u => u.carrier))]) {
                const gangs = (book.list.byScreen[carrier.id] || {}).gangs || { twofer: 0, threefer: 0 };
                const wider = Object.values(gangs.wider || {}).reduce((a, n) => a + n, 0);
                if ((gangs.twofer || 0) + (gangs.threefer || 0) + wider <= 0) continue;
                const mine = new Map(units.filter(u => u.carrier === carrier)
                    .flatMap(u => (u.box.circuits || []).map(c => [c.num, c.amps])));
                const mineAvg = new Map(units.filter(u => u.carrier === carrier)
                    .flatMap(u => (u.box.circuits || []).map(c => [c.num, c.ampsAvg])));
                const mineCircuit = new Map(units.filter(u => u.carrier === carrier)
                    .flatMap(u => (u.box.circuits || []).map(c => [c.num, c])));
                for (const c of this.screenCircuits(carrier)) {
                    if (grouped && !mine.has(c.num)) continue;
                    const label = this.getPowerCircuitLabel(carrier, c.num);
                    if (Array.isArray(c.runIds) && c.runIds.length > 1) {
                        shared.push({ cells: [label, `${c.runIds.length}fer`,
                                              this._bAmpsCell(carrier, mine.get(c.num), mineAvg.get(c.num), mineCircuit.get(c.num))] });
                    }
                    // a breakout box's own 2fer at the head of the circuit
                    // (app-box-power.js, owner 2026-11-19), as the pull
                    // sheet lists it
                    const boxes = typeof this.boxPowerExtraTwofers === 'function'
                        ? this.boxPowerExtraTwofers(carrier, c.num) : [];
                    for (const p of boxes) {
                        shared.push({ cells: [`${label} · ${_t('breakout box {name}', { name: this.boxPowerTitle(p.head.box) })}`, '2fer',
                                              this._bAmpsCell(carrier, mine.get(c.num), mineAvg.get(c.num), mineCircuit.get(c.num))] });
                    }
                }
            }
        }
        if (shared.length) {
            blocks.push({ lines: this._bTableLines(book, {
                title: _t('Shared circuits'),
                cols: [{ title: _t('circuit'), w: 1.3 }, { title: _t('splitter'), w: 0.8 }, { title: _t('amps'), w: 0.8, align: 'right' }],
                rows: shared,
            }) });
        }
        return blocks;
    }

    // "breakout box XD SR A at the start, on a TRUE1 2fer, other leg to the
    // panels" - the boxes
    // riding circuit `num` of `layer`, for its row in the circuit list, a
    // box at the start with how it is wired in (app-box-power.js
    // boxPowerStartWiring: on its 2fer); '' with none.
    _bBoxPowerOnText(layer, num) {
        if (typeof this.boxPowerOnCircuit !== 'function') return '';
        const list = this.boxPowerOnCircuit(layer, num);
        if (!list.length) return '';
        const words = list.map(p => {
            const names = p.chain.map(e => this.boxPowerTitle(e.box)).join(' + ');
            const wiring = this.boxPowerStartWiring(p);
            const at = { names, place: this.boxPowerSpotWords(p.head) };
            return wiring ? _t('{names} at {place}, {wiring}', { ...at, wiring: wiring.words }) : _t('{names} at {place}', at);
        });
        const n = list.reduce((t, p) => t + p.chain.length, 0);
        return _tn('breakout box {names}', 'breakout boxes {names}', n, { names: words.join('; ') });
    }

    // The Breakout box power table's rows for the boxes riding any circuit
    // of `carriers`: [{ cells: [box, powered from, watts, cable] }].
    _bBoxPowerRows(carriers) {
        if (typeof this.boxPowerPlacements !== 'function') return [];
        const ids = new Set((carriers || []).map(l => String(l.id)));
        const rows = [];
        for (const p of this.boxPowerPlacements()) {
            if (!p.layer || !ids.has(String(p.layer.id)) || !this.boxPowerShown(p)) continue;
            for (const e of p.chain) {
                const w = this.boxPowerWattsAt(this.boxPowerSpec(e.box), p.volts);
                const cable = this.boxPowerCable(e.box.id);
                rows.push({ cells: [this.boxPowerTitle(e.box), this.boxPowerWhereText(e),
                                    w == null ? _t('no figure') : this._bNum(w, 0),
                                    this.boxPowerCableText(cable)] });
            }
        }
        return rows;
    }

    // The return end's parts: its label, the unit it lands on and that
    // unit's band key and band text (the key the primary's unit would
    // have, so an end on the SAME unit is known to be one), and the socket
    // as PRIMARY prints one, "CVT4K-S SR B · 1".
    _bBackupEnd(layer, portNum, bb) {
        const label = (typeof this.getPortLabelText === 'function')
            ? this.getPortLabelText(layer, portNum, 'return') : '';
        const home = this._bPortHome(bb.cardId, bb.port, bb.cvtId || null);
        let where = home && home.box ? this._bBoxTitle(home.box) : (bb.boxTitle || '');
        if (!where) {
            where = home ? home.unitTitle : (bb.cardTitle || this._bCardShort(bb.cardId));
        }
        const socket = bb.localPort != null ? bb.localPort : bb.port;
        const socketText = `${where} · ${socket}`;
        const shortSocket = home && home.box ? `${this._bBoxShort(home.box)} · ${socket}` : socketText;
        let key, bandParts, bandLines = null;
        if (home && home.box) {
            key = `box:${home.box.id}`; bandParts = this._bBoxBandParts(home.box);
            bandLines = this._bBoxBandLines(home.box);
        } else if (home) {
            key = `card:${home.card.id}`; bandParts = [this._bCardBandText(home)];
        } else {
            key = `card:${bb.cardId}`; bandParts = [bb.cardTitle || this._bCardShort(bb.cardId)];
        }
        return { label, socketText, shortSocket, name: label || socketText, key,
                 bandText: bandParts.join(' · '), bandParts, bandLines: bandLines || bandParts };
    }

    // What a sheet calls a breakout box: "CVT4K-S SR" - the model and the
    // name typed on it, the way a card reads "H9 SR"; unnamed, the title
    // the dock wears ("CVT4K-S A"). One implementation, the pull list's.
    _bBoxTitle(box) {
        return (typeof this.pullBoxTitle === 'function')
            ? this.pullBoxTitle(box) : (box.displayTitle || box.name || box.deviceName);
    }

    // The band over a box's ports: "CVT4K-S SR · OPT 1-2 · 16 ports · OPT
    // 1-2 TAC A (TAC 8) 1-4" - the trunk it hangs on as the card's face prints it, the
    // sockets it delivers, and its fiber (_bBoxFiberText).
    _bBoxBandText(box) {
        return this._bBoxBandParts(box).join(' · ');
    }

    // The same band as two lines, for a half-width band over the data
    // sheet's PRIMARY or BACKUP half: the box on the first, its fiber on
    // the second.
    _bBoxBandParts(box) {
        return [[this._bBoxTitle(box), this.outputTitle(box.trunkTitle),
                 _tn('{n} port', '{n} ports', box.portCount || (box.ports || []).length)]
                    .filter(Boolean).join(' · '),
                this._bBoxFiberText(box)];
    }

    // A box as a row names it under a band that already gave it in full:
    // the name typed on it - "USR A" - else its title.
    _bBoxShort(box) {
        return String(box.name || '').trim() || this._bBoxTitle(box);
    }

    // A box's fiber as the binder says it - each input by its port, the
    // cable's name (its kind in brackets the first time) and the strands,
    // "X1 TAC A (TAC 8) 9-10 · X2 TAC B (TAC 6) 1-2", copper by its port
    // and name "X1 Cat6A 1 150'" (fiberLinkSummary). With no
    // link: the 1.3 typed note as it always read ("12 Tac Fiber 250'", "no
    // fiber length" where only a type was typed), else "no fiber".
    _bBoxFiberText(box) {
        if (!box) return _t('no fiber');
        const links = typeof this.fiberLinkSummary === 'function' ? this.fiberLinkSummary(box) : '';
        if (links) return links;
        const fiber = (typeof this.pullBoxFiberText === 'function') ? this.pullBoxFiberText(box) : '';
        if (fiber) return fiber;
        return String(box.fiberType || '').trim() ? _t('no fiber length') : _t('no fiber');
    }

    // One strand as the binder prints it - STRAND MAP, FIBER CONNECTIONS,
    // a data sheet's band, the Breakout boxes table: its name
    // (fiberStrandName - a color, a number, a sub-unit, a typed name) and
    // its swatch, unless the cable reads in numbers: "If it is numbers only
    // then don't use colors as they won't have colors in real life" (owner,
    // 2026-10-17) - no swatch, and no tint in the strand map, anywhere.
    _bStrandPiece(n, cable) {
        // a Cat snake's channel has no color either ("Ch 3")
        return { text: this.fiberStrandName(n, cable),
                 swatch: this.fiberCableIsPlain(cable) ? null : this.fiberStrandSwatch(n, cable) };
    }

    // A box's fiber, one input at a time (fiberLinkInputs), or null where
    // no input is on a fiber cable - a box with no fiber, or copper only,
    // reads as it always did.
    _bBoxFiberInputs(box) {
        const inputs = box && typeof this.fiberLinkInputs === 'function' ? this.fiberLinkInputs(box) : [];
        return inputs.some(i => i.cable) ? inputs : null;
    }

    // A fiber cable as a box's inputs name it: its name, the cable's kind
    // and mode in short brackets the first time this box says it ("TAC A
    // (TAC 12 SM)", then "TAC A"; `typed` holds the cables said so far), or
    // its kind where it has no name.
    _bBoxCableWords(cable, typed) {
        let what = cable.name || this.fiberCableTypeText(cable);
        if (cable.name && !typed.has(cable.id)) what += ` (${this.fiberCableShortKind(cable, cable.name)})`;
        typed.add(cable.id);
        return what;
    }

    // A BOX'S INPUTS AS GROUPS (owner, 2026-10-17: "group each strand pair
    // with its input" - the input's label centered beside its strands, a thin
    // outline round them, each input its own): one per link in the box's
    // order (primaries, then the backup inputs), { head: 'X1', sub: 'TAC A
    // (TAC 8)', strands: [{ text, swatch }] } - the cable's kind in brackets
    // the first time this box names it, the strands in strand order (as
    // the box's one-line summary has them), named and swatched as the strand map has them
    // (_bStrandPiece). A copper link, or a cable with no strands picked, is
    // a group of its words alone, { text }; a link with neither is left
    // out. Null where no input is on a fiber cable - a box with no fiber,
    // or copper only, reads as it always did.
    _bBoxInputGroups(box, all = false) {
        const links = box && typeof this.fiberBoxLinks === 'function' ? this.fiberBoxLinks(box) : [];
        const named = !!(box && box.linkPortsDocumented);
        const linked = links.some(l => l.cable || l.copper);
        if (!links.some(l => l.cable) && !(all && named)) return null;
        // an input's name only where its maker prints one - never a
        // made-up "Link 1"
        const title = (l) => (named ? l.title : '');
        const typed = new Set();
        const out = [];
        for (const l of links) {
            if (l.copper) {
                const ft = this.parseCableLength(l.copper.ft);
                const over = this.copperOverText(l.copper);
                out.push({ text: [title(l), this.copperLinkWords(l.copper), Number.isFinite(ft) && ft > 0 ? this.pullLengthText(ft) : '']
                    .filter(Boolean).join(' ') + (over ? ` (${over})` : '') });
                continue;
            }
            if (!l.cable) {
                if (all && named) out.push({ text: _t('{input} no fiber', { input: l.title }) });
                continue;
            }
            const cable = l.cable;
            const what = this._bBoxCableWords(cable, typed);
            // in strand order, as the box's one-line summary lists them
            const set = [...new Set(((l.link && l.link.strands) || []).map(Number))]
                .filter(Number.isFinite).sort((x, y) => x - y);
            if (!set.length) { out.push({ text: [title(l), what].filter(Boolean).join(' ') }); continue; }
            out.push({ head: title(l), sub: what, strands: set.map(n => this._bStrandPiece(n, cable)) });
        }
        // a box with no link at all keeps its 1.3 typed note, after its inputs
        // ("no fiber length" where only a type was typed, as it always read)
        if (all && !linked) {
            const note = (typeof this.pullBoxFiberText === 'function' ? this.pullBoxFiberText(box) : '')
                || (String((box && box.fiberType) || '').trim() ? _t('no fiber length') : '');
            if (note) out.push({ text: note });
        }
        return out.length ? out : null;
    }

    // How many lines a group stands on: its strands, and never fewer than
    // its label's (the input over its cable, wrapped where it must be).
    _bGroupLines(g) {
        if (!(g.strands && g.strands.length)) return 1;
        return Math.max(g.strands.length, g.labels ? g.labels.length : (g.sub ? 2 : 1));
    }

    // THE BAND OVER A BOX'S PORTS (the data sheet): the box on the first
    // line, then each input as a group (_bBoxInputGroups) - { group } -
    // the input and its cable centered beside its strands, outlined, the way
    // the Breakout boxes table's FIBER reads (_bBandStack draws it). Null
    // where the box has no fiber: its band is _bBoxBandParts, word for word.
    _bBoxBandLines(box) {
        const groups = this._bBoxInputGroups(box);
        if (!groups) return null;
        return [this._bBoxBandParts(box)[0], ...groups.map(g => (g.strands ? { group: g } : g.text))];
    }

    // The same for the Breakout boxes table's FIBER cell, as `parts`: each
    // input's words on a line, then its strands a line each - stacked the
    // way Fiber connections stacks them. Null where the box has no fiber
    // (the cell reads its words).
    _bBoxFiberParts(box) {
        const inputs = this._bBoxFiberInputs(box);
        if (!inputs) return null;
        const out = [];
        inputs.forEach((inp, i) => {
            if (!inp.cable || !inp.strands.length) { out.push({ text: inp.text, brk: i > 0 }); return; }
            out.push({ text: inp.head, brk: i > 0 });
            inp.strands.forEach(n => out.push({ ...this._bStrandPiece(n, inp.cable), brk: true }));
        });
        return out;
    }

    // The Breakout boxes table's FIBER as input groups: one for EVERY
    // input the box takes (owner, 2026-10-17: the inputs never disappear),
    // so an input with nothing on it is a group of its name and "no fiber"
    // - and a box with no link anywhere keeps its 1.3 typed note, if any,
    // as one more group after them. Null where the box's maker names no
    // input and nothing is on a cable: the cell reads its words, as before.
    _bBoxFiberGroups(box) {
        return this._bBoxInputGroups(box, true);
    }

    // The redundancy bar's reading for a processor: "Per card", "Per port",
    // "Backed up → MX20 B" (the unit its one card mirrors onto), "A to B"
    // (an SX40 running one loop), "Off" - then its backup processor, "·
    // backed up by WALL SR BU".
    // (`withUnit` false: without the backup unit's name, on its own sheet)
    _bRedundancyText(proc, withUnit = true) {
        const level = (typeof this._procRedundancyLevel === 'function') ? this._procRedundancyLevel(proc) : 'off';
        // "Per card" only where the units are cards (unitWordFor)
        const word = level === 'card' ? lrdI18n.english(() => this.unitWordFor(proc)) : '';
        let text = word && word !== 'card'
            ? (word === 'processor' ? _t('Per processor') : _t('Per {unit}', { unit: word }))
            : REDUNDANCY_WORDS[level] ? _t(REDUNDANCY_WORDS[level]) : level;
        const procs = this._processorsResolved || [];
        if (level === 'fixed') {
            const marks = proc.redundancyPairMarks || [];
            const on = proc.redundancyPairs || marks;
            if (marks.length && on.length < marks.length) {
                text = on.map(m => _t('{from} to {to}', { from: m, to: String.fromCharCode(m.charCodeAt(0) + 1) })).join(', ');
            }
        }
        if (level === 'unit') {
            const one = (proc.slots || []).map(s => s.card).find(Boolean);
            const found = one && one.backupCardId && typeof this._otherCards === 'function'
                ? this._otherCards(one.id).find(x => x.card.id === one.backupCardId) : null;
            if (found && typeof this._backupUnitTitle === 'function') {
                text += ` → ${this._backupUnitTitle(found.proc, found.card)}`;
            }
        }
        // LOOP BOXES (a box on a copy OPT set to Backup) back ports up
        // whatever the bar says: where they are the only backup the unit's
        // ports have, they ARE its redundancy; beside a working shape they
        // are said after it.
        const cards = (proc.slots || []).map(s => s.card).filter(Boolean);
        if (typeof this._cardLoopBackups === 'function'
                && cards.some(c => this._cardLoopBackups(c).length)) {
            const shaped = cards.some(c => c.backupFor || (c.ports || []).some(p => p.backsUp
                || (p.backedBy && !p.backedBy.loop)));
            text = shaped ? `${text} · ${_t('backup boxes')}` : _t('Backup boxes');
        }
        if (proc.backupUnit && withUnit) text += ` · ${_t('backed up by {name}', { name: proc.backupUnit.name })}`;
        return text;
    }

    // The processor and card a socket sits on, for the data sheet's bands.
    // `unitTitle` is what the sheets PRINT - the unit named once
    // (dataUnitTitle: a NovaPro UHD Jr's card is the processor, so it is
    // "IMAG SR", not "IMAG SR IMAG SR"); `named` is false where nobody
    // typed a name and the model is standing in for one, so a band knows
    // not to print the model a second time beside it.
    // `cardTitle` is the part a wiring sheet's box names between the box
    // and its trunk (owner, 2026-10-29): on a card-based processor the
    // card, by name or else "Card 2" (cardShortName); on a one-box unit
    // the model and the name typed on it, "SX40 S3" - and nothing at all
    // where nobody named it, never "slot 1" or the bare model.
    // `slotNamed` is true where the card goes by Card N because nobody
    // named it: its model is said only where gear is pulled, so a band or
    // a box drops it.
    _bPortHome(cardId, socket, boxId = null) {
        const found = (typeof this._dockFindCard === 'function') ? this._dockFindCard(cardId) : null;
        if (!found) return null;
        const { proc, card } = found;
        const procTitle = proc.name || proc.deviceName || proc.id;
        const slot = (proc.slots || []).find(s => s.card && s.card.id === card.id);
        const typed = (typeof this.cardTypedName === 'function') ? this.cardTypedName(proc, card) : card.name;
        const model = String(proc.deviceName || '').trim();
        const slotNamed = this.procIsCardBased(proc) && !typed && !!this.cardSlotTitle(proc, card);
        let cardTitle;
        if (this.procIsCardBased(proc)) {
            cardTitle = this.cardShortName(proc, card)
                || (slot ? _t('slot {n}', { n: (slot.index || 0) + 1 }) : card.deviceName);
        } else if (this.cardIsUnitFace(proc, card)) {
            cardTitle = !typed ? ''
                : (!model || typed.toLowerCase().startsWith(model.toLowerCase()) ? typed : `${model} ${typed}`);
        } else {
            cardTitle = typed;
        }
        const unit = (typeof this.dataUnitTitle === 'function')
            ? this.dataUnitTitle(proc, card) : { title: `${procTitle} ${cardTitle}`, named: true };
        const n = parseInt(socket, 10);
        const port = (card.ports || []).find(p => p.number === n) || null;
        // The box that DELIVERS the port (its cvtId), never a backup box
        // carrying the same number again - none for the unit's own port -
        // unless `boxId` names the box: a backup end on a loop box
        // (backedBy's cvtId) is read on that box (_dataPortOwner).
        const named = boxId
            ? (card.cvts || []).find(c => c.id === boxId && (c.ports || []).some(p => p.number === n))
            : null;
        const box = named || (port
            ? (port.cvtId && (card.cvts || []).find(c => c.id === port.cvtId))
            : (card.cvts || []).find(c => (c.ports || []).some(p => p.number === n))) || null;
        return { proc, card, procTitle, cardTitle, box, port, slotNamed,
                 unitTitle: unit.title, named: unit.named };
    }

    // THE HEADING OVER A RUN OF PORTS ON A SNAKE: the loom as the bracket,
    // the tray and the pull sheet already name it - "SNAKE A · 6 channel ·
    // 100'" (snakeTagText) - once, over every port riding it. Null where
    // the end is not on a snake. Each end's loom heads its own half of the
    // data sheet's Ports table (2026-09-26), so a heading names one loom. A
    // snake reaching past this unit names the sockets it holds elsewhere,
    // so its channels and the rows under it never disagree.
    //
    // A SNAKE'S HOME RUN IS SAID ONCE ON A SHEET: a loom heading both
    // halves, or two sections, keeps its length to the first heading -
    // `said` holds the snakes already headed, in the order the sheet
    // prints - and the next names the loom and where the rest of it is.
    _bSnakeHeadText(cable, said = null) {
        if (!(cable && cable.kind === 'snake' && cable.snake)) return null;
        const again = !!(said && said.has(cable.snake.id));
        if (said) said.add(cable.snake.id);
        return this.snakeTagText(cable.snake, !again)
            + (typeof this.snakeElsewhere === 'function' && cable.owner
                ? this.snakeElsewhere(cable.snake, cable.owner)
                      .map(a => ` · ${_t('also {ports}', { ports: a.text })}`).join('')
                : '');
    }

    // The band over a card's ports: the unit, its model, how many ports -
    // "IMAG SR · NovaPro UHD Jr · 16 ports". Where nobody named the unit,
    // its title IS the model and the model column is dropped rather than
    // printed twice.
    // The ports a card has for the paper: the datasheet ceiling, except on
    // a box-fed unit (SX40, HELIOS), where a port exists only inside a
    // breakout box and the count is the boxes' sockets (2026-09-24).
    _bCardPortCount(card) {
        if (!card) return null;
        if (card.boxFed) return (card.ports || []).length;
        if (card.ceiling != null) return card.ceiling;
        return (card.ports || []).length || null;
    }

    _bCardBandText(home) {
        // a card going by Card N is not gear here: "H9 Card 1 · 16 ports"
        const model = home.slotNamed ? '' : (home.card.deviceName || '');
        const says = model && home.unitTitle.toLowerCase().includes(model.toLowerCase());
        return [home.unitTitle, says ? '' : model,
                _tn('{n} port', '{n} ports', this._bCardPortCount(home.card))]
            .filter(Boolean).join(' · ');
    }

    // A card by id as a sheet names it: the name somebody typed (the
    // unit's, for a one-box unit's face - cardTypedName), else "Card 2" on
    // a card-based processor (cardShortName) - never the device's long
    // model string.
    _bCardShort(cardId) {
        const found = (typeof this._dockFindCard === 'function') ? this._dockFindCard(cardId) : null;
        if (!found) return cardId || '';
        const short = this.cardShortName(found.proc, found.card);
        if (short) return short;
        const typed = (typeof this.cardTypedName === 'function')
            ? this.cardTypedName(found.proc, found.card) : found.card.name;
        if (typed) return typed;
        // a one-box unit has no slot to name: its model ("SX40")
        if (this.cardIsUnitFace(found.proc, found.card)) return this.dataUnitTitle(found.proc, found.card).title;
        const slot = (found.proc.slots || []).find(s => s.card && s.card.id === found.card.id);
        return slot ? _t('slot {n}', { n: (slot.index || 0) + 1 }) : found.card.deviceName;
    }

    // `target` is a screen or a sheet subject (_bSubject): a group's sheet
    // lists every member's ports, a member's the ports landing on its
    // cabinets - a port crossing into another member says where the rest of
    // it is ("also on WALL SL"), under its label.
    _bDataBlocks(book, target, scr) {
        const subject = this._bSubject(target);
        const layer = subject.layers[0];
        const blocks = [];
        const asgOf = (l) => ((this._assignment && this._assignment.screens) || [])
            .find(s => String(s.layerId) === String(l.id));
        const runs = this._bSubjectRuns(subject);
        // Two levels: the UNIT a port lands on (a card or a breakout box),
        // and inside it the SNAKE a run of its ports rides - one heading
        // each, in the order the ports come.
        //
        // A PORT IS ONE ROW, ITS BACKUP END BESIDE IT (2026-09-26, on an
        // SX40 sheet whose loop ends filled half the table with "backs up
        // USR A-n": "we can fit XD A and B next to each other in the same
        // table you already put what it's backing up", then "break the
        // table up half and half the xd A and b being directly on top of
        // each other is confusing"). This retires the 2026-09-12 rule that
        // gave a backup unit its own section. Where any port on the sheet
        // has a backup end, the table is two halves under PRIMARY and
        // BACKUP: each half its own PORT, OUTPUT and HOME RUN - both runs,
        // even where they read the same ("that only shows one extension")
        // - and each unit's band stands over its own half, the unit on one
        // line and its fiber on the next. PANELS is said once, at the end.
        // A sheet with no backup end prints the one half.
        // A box with fiber also carries its band strand by strand (`lines`,
        // _bBoxBandLines), drawn in place of its words.
        const bands = new Map();      // key -> { parts, lines, groups: Map, partners: Map }
        const band = (key, parts, lines = null) => {
            let b = bands.get(key);
            if (!b) { b = { parts, lines, groups: new Map(), partners: new Map() }; bands.set(key, b); }
            return b;
        };
        // A group keeps the cables its heading is read from, and the
        // heading is worded when the sheet is laid out, in print order -
        // so a snake heading two sections states its length in the first.
        const group = (b, key, primary, backup = null) => {
            let g = b.groups.get(key);
            if (!g) { g = { primary, backup, ports: [] }; b.groups.set(key, g); }
            return g;
        };
        const snakeId = (c) => (c && c.kind === 'snake' && c.snake ? c.snake.id : '');
        // An end's run. A snake is ONE home run carrying several ports -
        // "why is the same data written multiple times under the snake
        // under a specific port number" (2026-09-09) - so under its heading
        // an end on it carries only what is the PORT'S OWN, its extension
        // from the fan-out to the panel (blank with none); an end that is not
        // on a snake reads its whole run, because no heading said it.
        // An end with no home run typed is an empty cell.
        const runOf = (c, headed) => (headed && snakeId(c)
            ? (c.ext != null ? `+${this.cableText(c.ext, '', 'data')}` : '') : this.runText(c));
        const partnered = new Set();
        let split = false;
        for (const { carrier, run, also } of runs) {
            const asg = asgOf(carrier);
            const placed = asg && (asg.ports || []).find(p => p.number === run.num);
            const home = placed && placed.cardId ? this._bPortHome(placed.cardId, placed.port) : null;
            const cable = (typeof this.dataPortCableForScreen === 'function')
                ? this.dataPortCableForScreen(carrier, run.num) : null;
            // PANELS only: the pixels a port carries are the processor's
            // business, not the tech's at the wall (2026-09-26: "we dont
            // need to be putting the amount of pixels each port has").
            const panelsText = this._bNum((run.panels || []).length, 0);
            if (!home) {
                group(band('none', [_t('Not placed')]), `${snakeId(cable)}|`, cable)
                    .ports.push({ label: run.label, also, out: '', cable, back: null, panels: panelsText });
                continue;
            }
            // OUTPUT is where the port lands - the sending card ("H9 SR ·
            // 1") or, where a breakout box delivers it, the BOX instead
            // ("USR A · 3", its own silkscreen number) (2026-09-07: "list
            // the sending card order on primary and backup … if cvt's are
            // used then we will list those instead of sending card"). The
            // band over the half names the box in full.
            const socket = String(home.port && home.port.localNumber != null ? home.port.localNumber : placed.port);
            let key, out, b;
            if (home.box) {
                key = `box:${home.box.id}`;
                b = band(key, this._bBoxBandParts(home.box), this._bBoxBandLines(home.box));
                out = `${this._bBoxShort(home.box)} · ${socket}`;
            } else {
                key = `card:${home.card.id}`;
                b = band(key, [this._bCardBandText(home)]);
                out = `${home.unitTitle} · ${socket}`;
            }
            const bb = (home.port && home.port.backedBy) || null;
            const end = bb ? this._bBackupEnd(carrier, run.num, bb) : null;
            // The backup end's own run, as the backup card's or box's own ≡
            // sheet typed it.
            const backupCable = end && typeof this.dataPortBackupCable === 'function'
                ? this.dataPortBackupCable(bb) : null;
            if (end) {
                split = true;
                // A return on ANOTHER unit names that unit once, over the
                // backup half of the first primary band that sends a port
                // to it.
                if (end.key !== key && !partnered.has(end.key)) {
                    partnered.add(end.key);
                    b.partners.set(end.key, end.bandLines);
                }
            }
            group(b, `${snakeId(cable)}|${snakeId(backupCable)}`, cable, backupCable).ports.push({
                label: run.label, also, out, cable, panels: panelsText,
                back: end ? { label: end.label || '', out: end.shortSocket, cable: backupCable } : null,
            });
        }
        const said = new Set();
        const rows = [];
        for (const b of bands.values()) {
            if (split) {
                const back = [...b.partners.values()];
                rows.push({ band: '', halves: [b.lines || b.parts, back.length ? back.flat() : []] });
            } else if (b.lines) {
                rows.push({ band: '', lines: b.lines });
            } else {
                rows.push({ band: b.parts.join(' · ') });
            }
            for (const g of b.groups.values()) {
                // Each half's snake heads its own half: the primary's loom
                // over the primary's rows, the backup's over the backup's.
                if (split) {
                    const heads = [g.primary, g.backup].map(c => (snakeId(c)
                        ? this._bSnakeHeadText(c, said) : null));
                    if (heads.some(Boolean)) {
                        rows.push({ band: '', sub: true, halves: heads.map(t => (t ? [t] : [])) });
                    }
                } else {
                    const head = this._bSnakeHeadText(g.primary, said);
                    if (head) rows.push({ band: head, sub: true });
                }
                const headed = !!(snakeId(g.primary) || snakeId(g.backup));
                for (const p of g.ports) {
                    const left = [p.also ? `${p.label} · ${p.also}` : p.label, p.out, runOf(p.cable, headed)];
                    if (!split) { rows.push({ cells: [...left, p.panels], label: p.label }); continue; }
                    const right = p.back ? [p.back.label, p.back.out, runOf(p.back.cable, headed)] : ['', '', ''];
                    rows.push({ cells: [...left, ...right, p.panels], label: p.label });
                }
            }
        }
        // (a crossing port's "· also on …" wraps under the label, so the
        // label alone is what PORT is sized to)
        const crossing = runs.some(r => r.also);
        // OUTPUT ONLY WHERE IT SAYS SOMETHING (owner, 2026-10-18): where
        // every row of the sheet, both halves, names its output as its
        // port is named - "S1 A-1" landing on "S1 A · 1" - the column
        // repeats PORT and is left out. One output that says more (a
        // custom label, a sending card, a blank where nothing is placed) keeps
        // it, for every row. Read once, over the whole table, so a table
        // running on to its "(cont.)" sheet reads the same there.
        const named = (label, out) => {
            const key = (t) => String(t || '').replace(/\s*[·-]\s*/g, '-').trim();
            return !!out && key(label) === key(out);
        };
        const cellRows = rows.filter(r => r.cells);
        const repeats = cellRows.length > 0 && cellRows.every(({ cells: c, label }) => named(label, c[1])
            && (!split || (c[3] === '' && c[4] === '') || named(c[3], c[4])));
        const outAt = split ? [1, 4] : [1];
        const halfCols = (rule) => [{ title: _t('port'), rule, ...(crossing && !rule ? { list: 2 } : {}) },
                                    ...(repeats ? [] : [{ title: _t('output') }]),
                                    { title: _t('home run'), align: 'center' }];
        const n = repeats ? 2 : 3;      // columns a half
        // Past DATA_COL_W the table grows rather than shrink a cell or a
        // snake's heading to stay inside it (QA beta.5, 2026-11-03: "etherCON
        // no length" at 7.2 pt in a table of 8.6, two snakes' headings at
        // 19 and 20 px), as far as the sheet's drawing area; past that it
        // wraps at its words.
        const da = book.geo && book.geo.da;
        const ports = this._bTableLines(book, {
            title: _t('Ports'),
            width: DATA_COL_W,
            growTo: da ? Math.floor(da.w) : 0,
            fit: true,
            groups: split ? [{ title: _t('primary'), from: 0, to: n - 1 }, { title: _t('backup'), from: n, to: 2 * n - 1 }] : [],
            bandsLead: true,
            cols: [...halfCols(false), ...(split ? halfCols(true) : []),
                   { title: _t('panels'), align: 'center', rule: split }],
            rows: repeats ? rows.map(r => (r.cells ? { ...r, cells: r.cells.filter((c, i) => !outAt.includes(i)) } : r))
                : rows,
        });
        // THE PROCESSOR LINE over the Ports table (owner, 2026-12-03): the
        // units the screen's ports land on and their IPs, "Processor: USC A
        // · 10.0.0.20" (_bSubjectProcText) - the Data sheet's FACTS box
        // said it until 1.7; a Simple drawing says it at its foot,
        // _bSimpleProcLine. None where no port is
        // placed.
        // It stands at the right of the PORTS title's own line where the
        // table is wide enough for both, costing the drawing no height
        // (the sheet's wall keeps its size, and PORTS still heads its
        // column level with CABLES beside it); else on a line under the
        // title, wrapped in the table's width - a head line, so it never
        // stands alone at a column's foot.
        const proc = this._bSubjectProcText(subject);
        if (proc) {
            const text = _t('Processor: {name}', { name: proc });
            const tw = Math.floor(ports.naturalW > 0 ? ports.naturalW : COL_W);
            const ctxP = book.measureCtx;
            ctxP.font = this._bFont(SZ.h4, 700);
            const head = ctxP.measureText(this._bCaps(_t('Ports'))).width;
            ctxP.font = this._bFont(SZ.cell, 400);
            const title = ports[0] === ports.titleLine ? ports[0] : null;
            if (title && head + 32 + ctxP.measureText(text).width <= tw) {
                const draw = title.draw;
                const line = { ...title, draw: (ctx, x, y, cw) => {
                    draw(ctx, x, y, cw);
                    this._bText(book, text, x + Math.min(cw, tw), y + 30,
                                { size: SZ.cell, weight: 400, align: 'right' });
                } };
                ports[0] = line;
                ports.titleLine = line;
            } else {
                ports.splice(title ? 1 : 0, 0, ...this._bLineOfText(book, text, tw));
            }
        }
        // the sheet's columns widen to the table
        const portsW = Math.ceil(ports.naturalW);
        blocks.push(portsW > COL_W ? { minW: portsW, lines: ports } : { lines: ports });
        blocks.push({ lines: this._bCableTable(book, subject, 'data') });
        // (no FACTS here: the screen's pixels and ports are its row on the
        // set's one FACTS sheet, _bFactsPage)
        return blocks;
    }

    // ---- the overview (1.1) -------------------------------------------------

    // The show map as view 1 under a BAND of tables across the top -
    // POSITIONS, SHOW TOTALS and CONTENTS, the contents in as many
    // columns as draw the map largest (_bOverviewBand) - the map across
    // the whole width under the band, its bubble just under it. Nothing in
    // the band is cut: the overview never continues, and the contents
    // names every sheet of the set.
    _bOverviewPage(book) {
        const list = book.list;
        // The tables' columns, worked out first: every table is measured in
        // the column it is painted in. Measured in COL_W and painted in the
        // wider column, a CONTENTS title that fits on one line was given a
        // second line's height it never used (3.1 and 4.4 on a real show).
        // (under the FRONT view band: the overview is always the front)
        const da = this._bViewBandGeo(book.geo, 'front').da;
        const across = Math.max(1, Math.floor((da.w + COL_GAP) / (COL_W + COL_GAP)));
        const wide = (da.w - (across - 1) * COL_GAP) / across;
        const rows = list.positions.map(pos => {
            // A position's own screens with their counts; a device-only
            // position (a beach a distro or box sits on, no screen of its
            // own) names the screens whose gear was pulled onto it.
            const ownIds = pos.memberIds || pos.layerIds;
            const members = ownIds.map(id => book.layers.get(String(id))).filter(Boolean);
            const pulled = pos.layerIds.filter(id => !ownIds.includes(id))
                .map(id => book.layers.get(String(id))).filter(Boolean);
            const scrs = ownIds.map(id => list.byScreen[id]).filter(Boolean);
            const circuits = scrs.reduce((s, x) => s + (x.boxes || []).reduce((a, b) => a + (b.circuits || []).length, 0), 0);
            const ports = scrs.reduce((s, x) => s + (x.ports || []).length, 0);
            const screens = members.length ? members.map(l => l.name).join(', ')
                : (pulled.length ? _t('gear for {names}', { names: pulled.map(l => l.name).join(', ') }) : _t('no screens'));
            return { cells: [pos.name, screens, members.length ? String(circuits) : '',
                             members.length ? String(ports) : ''] };
        });
        const blocks = [];
        // POSITIONS AS WIDE AS ITS NAMES NEED (owner, 2026-11-18, on a
        // letter overview whose screen names stood three lines tall in a
        // narrow cell): the table may span more than one of the band's
        // columns - up to the width at which every name stands on one line
        // - and _bOverviewBand takes the widest that draws the map as
        // large, so the names wrap only where the map would pay for it.
        const posSpec = {
            title: _t('Positions'),
            cols: [{ title: _t('position'), w: 1 }, { title: _t('screens'), w: 1.6 },
                   { title: _t('circuits'), w: 0.6, align: 'right' }, { title: _t('ports'), w: 0.5, align: 'right' }],
            rows,
        };
        const posNatural = this._bTableLines(book, { ...posSpec, width: Math.floor(da.w) }).naturalW || da.w;
        const posOpts = [];
        for (let s = 1; s <= across; s++) {
            const room = s * wide + (s - 1) * COL_GAP;
            const w = s === 1 ? wide : Math.min(room, Math.max(wide, Math.ceil(posNatural)));
            posOpts.push({ slots: s, w, lines: this._bTableLines(book, { ...posSpec, width: w }) });
            if (room >= posNatural) break;
        }
        blocks.push({ lines: posOpts[0].lines, opts: posOpts });
        // The show's totals. The Load reads the way a screen sheet's own
        // does - amps 1φ · amps 3φ · kW, each screen's amps the ones
        // _bScreenFacts reads (its row on the FACTS sheet), summed. Amps never blend
        // across voltages (800 W at 110 V and 800 W at 208 V are not
        // 1600 W at either): the screens group by their voltage, one
        // voltage prints the one line, more than one prints a line per
        // voltage naming it, the way the canvas readout does (app-core.js
        // "Amps (1φ) @ 208V"), and the show's kW - the one figure that
        // does add up across voltages - keeps its own line under them. A
        // screen with no circuits draws nothing and joins no voltage.
        //
        // A group routed as one wall hands every circuit to its first
        // member: that member's circuits carry its peers' panels and the
        // peers carry none. Every screen on such a wall - the one whose
        // circuits carry a peer, and a peer any of whose panels ride
        // another screen's circuits - joins its voltage with the load ITS
        // OWN circuits carry (getCarriedPowerLoad), so the wall's panels
        // are counted once, at the voltage of the circuits that feed them:
        // never dropped with the peer that has no circuits, never counted
        // twice where a member also has circuits of its own. A screen that
        // routes alone reads its own panels, as it always has.
        // (hidden screens are off the wall: the screens the pull list
        // counts, so these totals equal the FACTS, the pull TOTALS and the
        // Panels blocks)
        const screens = typeof this._pullScreens === 'function' ? this._pullScreens()
            : (this.project.layers || []).filter(l => (l.type || 'screen') === 'screen' && l.visible !== false);
        const carried = new Map();
        const riding = new Set();
        if (typeof this.getCarriedPowerLoad === 'function') {
            for (const l of screens) {
                const c = this.getCarriedPowerLoad(l);
                carried.set(String(l.id), c);
                c.peerIds.forEach(id => riding.add(String(id)));
            }
        }
        let panels = 0, watts = 0, circuits = 0, ports = 0;
        const byVoltage = new Map();
        // screens whose panel has no power figure (owner, 2026-11-16): left
        // out of the Load and named under it, never counted as 0
        const noPower = [];
        for (const l of screens) {
            const f = this._bScreenFacts(l);
            panels += f.active; watts += f.watts;
            if (f.active > 0 && !(parseFloat(l.panelWatts) > 0)) noPower.push(l.name || _t('a screen'));
            const scr = list.byScreen[l.id];
            let mine = 0;
            if (scr) {
                mine = (scr.boxes || []).reduce((a, b) => a + (b.circuits || []).length, 0);
                circuits += mine;
                ports += (scr.ports || []).length;
            }
            const c = carried.get(String(l.id));
            const onWall = !!c && (c.peerIds.length > 0 || riding.has(String(l.id)));
            const w = onWall ? c.watts : f.watts;
            if (!(f.voltage > 0) || (onWall ? !(w > 0) : !(mine > 0))) continue;
            const bucket = byVoltage.get(f.voltage) || this._bPhaseBucket(f.voltage);
            bucket.watts += w;
            this._bPhaseAdd(bucket, w / f.voltage, this.threePhaseAmpsFor(w, l));
            byVoltage.set(f.voltage, bucket);
        }
        // The breakout boxes fed straight off a distro (app-box-power.js):
        // on no screen, so the show's Load takes them at their circuits'
        // voltage, the way getPowerCounts does.
        if (typeof this.boxPowerDistroFedLoads === 'function') {
            for (const b of this.boxPowerDistroFedLoads()) {
                if (!(b.watts > 0) || !(b.volts > 0)) continue;
                watts += b.watts;
                circuits += 1;
                const bucket = byVoltage.get(b.volts) || this._bPhaseBucket(b.volts);
                bucket.watts += b.watts;
                this._bPhaseAdd(bucket, b.watts / b.volts, this.threePhaseAmpsFor(b.watts, b.volts));
                byVoltage.set(b.volts, bucket);
            }
        }
        // Each voltage's amps as the FACTS sheet's TOTAL rows give them
        // (_bPhaseAdd): the 1φ and the 3φ figure, each over every load of
        // that voltage.
        const loadText = (b) => `${this._bNum(b.amps1, 1)} A 1φ · ${this._bNum(b.amps3, 1)} A 3φ · `
            + `${this._bNum(b.watts / 1000, 1)} kW`;
        const loads = [];
        const one = byVoltage.size === 1 ? [...byVoltage.values()][0] : null;
        if (one && Math.abs(one.watts - watts) < 0.5) {
            loads.push([_tc('Load', 'power'), loadText(one)]);
        } else {
            // Two voltages - or a screen with watts and no circuits, whose
            // kW is the show's but whose amps are nobody's: the voltage's
            // own line, then the show's kW.
            for (const b of byVoltage.values()) loads.push([_t('Load @ {volts} V', { volts: b.voltage }), loadText(b)]);
            loads.push([_tc('Load', 'power'), `${this._bNum(watts / 1000, 1)} kW`]);
        }
        // the distros the binder prints (_bDistroPrints): one with
        // nothing at all is not counted
        const distros = ((typeof this.getDistros === 'function') ? this.getDistros() : [])
            .filter(d => this._bDistroPrints(d));
        // the processors the binder prints (_bProcOffPaper)
        const procs = (this._processorsResolved || []).filter(p => !this._bProcOffPaper(p));
        blocks.push({ lines: this._bKvLines(book, _t('Show totals'), [
            [_t('Screens'), String(screens.length)],
            [_t('Panels'), this._bNum(panels, 0)],
            [_t('Circuits'), String(circuits)],
            [_t('Ports'), String(ports)],
            ...loads,
            // screens below 100% brightness: the Load is an estimate
            // (owner, 2026-12-25)
            ...(typeof this.brightnessNoteForAll === 'function' && this.brightnessNoteForAll(screens)
                ? [[_t('Brightness'), this.brightnessNoteForAll(screens)]] : []),
            ...(noPower.length || (typeof this.boxPowerUnfigured === 'function' && this.boxPowerUnfigured().length)
                ? [[_t('No power figure'), [...noPower, ...(typeof this.boxPowerUnfigured === 'function'
                    ? this.boxPowerUnfigured().map(name => _t('breakout box {name}', { name })) : [])].join(', ')]] : []),
            [_t('Distros'), String(distros.length)],
            [_t('Processors'), String(procs.length)],
        ]) });
        // The contents: every sheet of the set, from the plan the dry pass
        // made (a dry pass has none yet and lists nothing). A list too long
        // for this sheet beside the drawing goes, WHOLE, onto a CONTENTS
        // sheet of its own right after it (_bContentsSheets; owner,
        // 2026-11-18: never split between the two), and this sheet keeps
        // the positions, the totals and the drawing. Only a show whose
        // positions alone leave the drawing no room at all sends them
        // ahead of the contents.
        // ...and, beside SHOW TOTALS at the totals' own width, POSITIONS
        // taking the rest of the band's width (`fit`): the names on one
        // line without the band growing a table taller
        const totW = Math.ceil(blocks[1].lines.naturalW || COL_W);
        const fitW = Math.min(Math.ceil(posNatural), Math.floor(da.w - totW - COL_GAP));
        if (fitW > wide + 1) {
            posOpts.push({ slots: 1, fit: true, w: fitW, lines: this._bTableLines(book, { ...posSpec, width: fitW }) });
        }
        const contents = this._bContentsRows(book.plan);
        const probe = { positions: posOpts, totals: blocks[1].lines, across, wide };
        if (book.dry && !book.plan) book.overviewProbe = probe;
        const moved = this._bContentsMove(book, probe, contents);
        const posMoved = moved && !(this._bOverviewBand(book, posOpts, blocks[1].lines, null,
                                                        across, wide).area.h > 0);
        const band = this._bOverviewBand(book, posMoved ? null : posOpts, blocks[1].lines,
                                         moved ? null : contents.length ? contents : [{ cells: ['', ''] }], across, wide);
        const pack = { cols: band.cols, rest: [] };
        const L = { kind: 'overview', cols: across, colW: wide, top: da.y, pack,
                    colX: band.colX, colWOf: band.colW };
        const mapArea = band.area;
        const view = ++book.views;
        const frame = book.geo;
        book.geo = this._bViewBandGeo(frame, 'front');
        const word = _t('Overview'), caps = word.toUpperCase();
        this._bPage(book, { kind: 'overview', title: word, sheetTitle: caps, viewName: caps,
                            subject: book.meta.show, view, layout: 'overview', cols: across }, () => {
            this._bDrawLayout(book, L);
            const used = this._bShowMap(book, mapArea) || mapArea;
            // the stage line under the drawing, from the front (none where
            // the band left the drawing no room at all)
            if (mapArea.h > 0) this._bStageLine(book, 'front', used, mapArea, used.y + used.h);
            // the view's bubble just under the line, at the drawing's left
            this._bViewBubble(book, view, caps, Math.max(mapArea.x, used.x) + 20, used.y + used.h + STAGE.h + 8);
            // what the tests read: each table column's box, the band's
            // height and how the contents split
            if (book.log && book.log.map) {
                book.log.map.band = { h: band.h, contentsCols: band.contentsCols, layout: band.layout };
                book.log.map.tables = pack.cols.map((c, i) => ({ x: L.colX(i), y: da.y, w: L.colWOf(i), h: c.h }));
                book.log.map.positionsW = band.posW;
            }
        });
        book.geo = frame;
        if (moved) this._bContentsSheets(book, contents, wide, posMoved ? blocks[0].lines : null);
    }

    // The CONTENTS' rows: each sheet's number and title, as the plan has it.
    _bContentsRows(plan) {
        return (plan || []).map(p => ({ cells: [p.number, p.sheetTitle] }));
    }

    // Whether the contents leave the overview's sheet: the band with every
    // row of them in it, laid out every way it can be, leaves the drawing
    // no room under it - it would run off the sheet's foot.
    _bContentsMove(book, probe, contents) {
        if (!contents.length) return false;
        const band = this._bOverviewBand(book, probe.positions, probe.totals, contents, probe.across, probe.wide);
        if (!(band.area.h > 0)) return true;
        // a Simple set's drawings come before its page count: its long list
        // goes to a sheet of its own where it squeezes the show map (a
        // short one stays, whatever little it costs)
        if (!book.opts || book.opts.mode !== 'simple') return false;
        const alone = this._bOverviewBand(book, probe.positions, probe.totals, null, probe.across, probe.wide);
        return alone.zoom >= band.zoom * SIMPLE_CONTENTS_OWN;
    }

    // THE CONTENTS SHEETS (2026-11-17): a set too long for the overview's
    // CONTENTS lists its sheets on sheets of their own, right after it - in
    // the overview's columns, as many as the sheet holds, "(cont.)" past
    // the first, at the overview's own size.
    // `positions`: the overview's POSITIONS table where it went too, first.
    // ONE sheet where it can (owner, 2026-11-18: "the WHOLE CONTENTS moves
    // to its own sheet (1.2)"): where the overview's columns cannot hold
    // every row, it takes more, narrower columns - never under
    // CONTENTS_MIN_W - and runs on to a second sheet only past those.
    _bContentsSheets(book, rows, wide, positions = null) {
        const da = book.geo.da;
        const table = (w) => {
            const spec = { cols: [{ title: _t('sheet'), w: 0.4 }, { title: _t('title'), w: 1.6 }], rows, width: w };
            const count = _tn('{n} sheet', '{n} sheets', rows.length);
            const ls = this._bTableLines(book, { ...spec, title: count });
            // a column it runs on into says so, "42 SHEETS (CONT.)"
            ls.contHeads = this._bTableLines(book, { ...spec, title: this._bCont(count) })
                .filter(l => l.head);
            return ls;
        };
        let lines = table(wide);
        if (!positions) {
            const fits = (w, ls) => {
                const k = Math.max(1, Math.floor((da.w + COL_GAP) / (Math.floor(w) + COL_GAP)));
                return !this._bPack([{ lines: ls }], da.h - GROUP_H, k).rest.length;
            };
            if (!fits(wide, lines)) {
                for (let k = Math.round((da.w + COL_GAP) / (wide + COL_GAP)) + 1; ; k++) {
                    const w = (da.w - (k - 1) * COL_GAP) / k;
                    if (w < CONTENTS_MIN_W) break;
                    const ls = table(w);
                    if (fits(w, ls)) { lines = ls; wide = w; break; }
                }
            }
        }
        const groups = [{ kind: 'contents', name: _t('Contents'), blocks: [{ lines }] }];
        if (positions) groups.unshift({ kind: 'contents', name: _t('Positions'), blocks: [{ lines: positions }] });
        this._bColumnSheets(book, {
            colW: Math.floor(wide),
            fill: false,
            page: (gs) => {
                const label = this._bContNames(gs);
                return { kind: 'contents', title: label, sheetTitle: label.toUpperCase(), subject: book.meta.show };
            },
        }, groups);
    }

    // THE FACTS SHEET (owner, 2026-11-18: "i dont think we need facts on all
    // screens. maybe just an overall facts page"). Every screen's power and
    // data sheet used to carry a FACTS block; the set now carries ONE
    // table, right after the overview (and its CONTENTS sheet): a row per
    // screen - or per group where the binder prints the group as one
    // subject (_bGroupPlans: either side by GROUP) - in the order the
    // screen sheets run (`sheets`, _bScreenRun: the screen order the
    // project keeps), hidden screens printing nothing (they are not in it):
    //   SCREEN · SIZE (columns x rows) · PANELS · RESOLUTION (px) · WATTS ·
    //   AMPS 1φ · AMPS 3φ · CIRCUITS · POWER IN · PORTS · PROCESSOR
    // and a TOTAL row. POWER IN (owner, 2026-11-18: the facts the screen
    // sheets' FACTS carried before this one sheet): each distro the
    // screen's circuits come off and the screen's own amps on each leg
    // it draws on, "D1 · X 38.7 · Y 44.5" (_bFactsPowerIn). Amps never blend across voltages: one voltage sums
    // into the TOTAL row, more than one gives a TOTAL row per voltage
    // naming it, and the TOTAL row keeps the rest. Every screen prints its
    // 1φ and its 3φ amps, whatever distro it is on (owner, 2026-12-15:
    // "Show both everywhere"); a screen whose panel has no power figure (owner,
    // 2026-11-16) prints no watts, counts as nothing in the totals and is
    // named in the NOTES under the table - with every warning the screens'
    // FACTS carried: the circuits over their limit, a breaker over what
    // its circuits feed, a Soca two-fer pair over its breaker
    // (_bPowerNotes) - then the WALL LOAD of a grouped wall's circuits that
    // carry a peer's panels (_bFactsWallNotes), and a line per SERVICE the
    // screens draw from, its size and its whole load against its limit in
    // the Service sheet's words (_bFactsServiceNotes). The table runs on
    // to a second sheet only where one will not hold it, whole rows only
    // (_bColumnSheets).
    // One voltage's load: its watts and its 1φ and 3φ amps, each the sum of
    // the loads added to it (_bPhaseAdd), so a TOTAL row is its columns' sum
    // and the overview's Load line agrees with it.
    _bPhaseBucket(voltage) {
        return { voltage, watts: 0, amps1: 0, amps3: 0 };
    }

    _bPhaseAdd(b, amps1, amps3) {
        b.amps1 += amps1;
        b.amps3 += amps3;
        return b;
    }

    _bFactsPage(book, sheets) {
        const items = [];
        const seen = new Set();
        for (const { layer } of sheets) {
            const gp = this._bGroupPlanOf(book, layer);
            if (gp && (gp.mode.power === 'group' || gp.mode.data === 'group')) {
                if (seen.has(gp.id)) continue;
                seen.add(gp.id);
                items.push({ name: gp.name, layers: gp.members, subject: this._bGroupSubject(gp) });
                continue;
            }
            items.push({ name: layer.name, layers: [layer], subject: gp ? this._bMemberSubject(gp, layer) : layer });
        }
        if (!items.length) return;
        const list = book.list;
        const powered = (l) => (typeof this.hasPanelPower === 'function' ? this.hasPanelPower(l)
            : parseFloat(l.panelWatts) > 0);
        const hangs = (l) => (l.panels || []).some(p => p && !p.blank && !p.hidden);
        const rows = [], notes = [], said = new Set();
        const total = { panels: 0, watts: 0, circuits: 0, ports: 0, volts: new Map(), unvolted: false };
        const powerSide = !!(book.opts.sides && book.opts.sides.power);
        const used = new Set();
        for (const it of items) {
            const powerIn = this._bFactsPowerIn(book, it.subject);
            powerIn.ids.forEach(id => used.add(id));
            const f = it.layers.length > 1 ? this._bGroupFacts(it.layers) : this._bScreenFacts(it.layers[0]);
            const scrs = it.layers.map(l => list.byScreen[l.id]).filter(Boolean);
            const circuits = scrs.reduce((s, x) => s + (x.boxes || []).reduce((a, b) => a + (b.circuits || []).length, 0), 0);
            const ports = scrs.reduce((s, x) => s + (x.ports || []).length, 0);
            const missing = it.layers.filter(l => hangs(l) && !powered(l));
            const watts = f.watts > 0 ? f.watts : 0;
            const amps = watts > 0 && f.voltage > 0;
            rows.push({ cells: [
                it.name,
                it.layers.map(l => `${l.columns} × ${l.rows}`).join(' + '),
                this._bNum(f.active, 0),
                `${Math.round(f.width)} × ${Math.round(f.height)}`,
                watts > 0 ? this._bNum(watts, 0) : '',
                amps ? this._bNum(f.amps1, 1) : '',
                amps ? this._bNum(f.amps3, 1) : '',
                String(circuits),
                powerIn.text,
                String(ports),
                this._bSubjectProcText(it.subject),
            ] });
            total.panels += f.active; total.watts += watts; total.circuits += circuits; total.ports += ports;
            if (amps) {
                // a TOTAL row's amps are its column's: each figure summed
                // over the rows of its voltage (_bPhaseAdd)
                const v = total.volts.get(f.voltage) || this._bPhaseBucket(f.voltage);
                v.watts += watts;
                this._bPhaseAdd(v, f.amps1, f.amps3);
                total.volts.set(f.voltage, v);
            } else if (watts > 0) total.unvolted = true;
            // A note is said once per screen: every screen's own warning
            // stands under that screen, even where another's reads the
            // same ("Over: 22 circuits over 16 A" on two mirrored walls -
            // QA 1.7.0: one Set across the sheet listed only the first).
            // A wall load, naming every member it carries, is the whole
            // wall's and is said once for the sheet.
            const note = (text, wall = false) => {
                const key = wall ? `wall\u0000${text}` : `${it.name}\u0000${text}`;
                if (said.has(key)) return;
                said.add(key);
                notes.push({ cells: [it.name, text] });
            };
            if (missing.length) {
                note(it.layers.length > 1
                    ? _t('No power figure for {names}: watts left out of the totals. Type them in Power Settings.',
                         { names: missing.map(l => l.name).join(', ') })
                    : _t('No power figure: watts left out of the totals. Type them in Power Settings.'));
            }
            if (powerSide) {
                for (const [k, text] of this._bPowerNotes(book, it.subject)) note(`${k}: ${text}`);
                for (const text of this._bFactsWallNotes(book, it.subject)) note(text, true);
            }
            // panels a Clear Ports left unwired, not drawn yet
            // (app-clear-runs.js)
            if (book.opts.sides && book.opts.sides.data && typeof this.clearedRunsNotes === 'function') {
                for (const text of this.clearedRunsNotes(it.layers, 'data')) note(_t('Unwired: {text}', { text }));
            }
        }
        // The breakout boxes fed straight off a distro (app-box-power.js):
        // on no screen, so a row of their own, in the totals at their
        // circuits' voltage; a powered box with no figure is a note.
        // Its circuits are pulled like a screen's, one a feed however many
        // boxes are chained on it (owner, 2026-12-15).
        const fed = typeof this.boxPowerDistroFedLoads === 'function'
            ? this.boxPowerDistroFedLoads().filter(b => b.watts > 0 && b.volts > 0) : [];
        if (fed.length) {
            const w = fed.reduce((t, b) => t + b.watts, 0);
            const row = this._bPhaseBucket(0);
            const a3Of = (b) => this.threePhaseAmpsFor(b.watts, b.volts);
            for (const b of fed) this._bPhaseAdd(row, b.watts / b.volts, a3Of(b));
            const vs = [...new Set(fed.map(b => b.volts))];
            rows.push({ cells: [_tn('{n} breakout box on distros', '{n} breakout boxes on distros', fed.reduce((t, b) => t + b.boxes, 0)), '', '', '',
                                this._bNum(w, 0), vs.length === 1 ? this._bNum(row.amps1, 1) : '',
                                vs.length === 1 ? this._bNum(row.amps3, 1) : '', String(fed.length), '', '', ''] });
            total.watts += w;
            total.circuits += fed.length;
            for (const b of fed) {
                const v = total.volts.get(b.volts) || this._bPhaseBucket(b.volts);
                v.watts += b.watts;
                this._bPhaseAdd(v, b.watts / b.volts, a3Of(b));
                total.volts.set(b.volts, v);
            }
        }
        const unfigured = typeof this.boxPowerUnfigured === 'function' ? this.boxPowerUnfigured() : [];
        if (unfigured.length) {
            const names = { names: unfigured.join(', ') };
            notes.push({ cells: [_t('Breakout boxes'), unfigured.length === 1
                ? _t('No power figure for {names}: it adds nothing to the totals.', names)
                : _t('No power figure for {names}: they add nothing to the totals.', names)] });
        }
        if (powerSide) notes.push(...this._bFactsServiceNotes(used));
        const volts = [...total.volts.entries()].sort((a, b) => b[0] - a[0]);
        const one = volts.length === 1 && !total.unvolted ? volts[0][1] : null;
        if (!one) {
            for (const [v, b] of volts) {
                rows.push({ bold: true, cells: [_t('Total @ {volts} V', { volts: v }), '', '', '', this._bNum(b.watts, 0),
                                                this._bNum(b.amps1, 1), this._bNum(b.amps3, 1),
                                                '', '', '', ''] });
            }
        }
        rows.push({ bold: true, cells: [_t('Total'), '', this._bNum(total.panels, 0), '',
                                        total.watts > 0 ? this._bNum(total.watts, 0) : '',
                                        one ? this._bNum(one.amps1, 1) : '',
                                        one ? this._bNum(one.amps3, 1) : '',
                                        String(total.circuits), '', String(total.ports), ''] });
        // The table as wide as it needs - every cell on one line where the
        // drawing area holds that - and never wider than the drawing area,
        // where the names wrap at their words. A show with no screen on a
        // distro has no POWER IN column (where it has
        // several, a screen's distros wrap one to a line). POWER IN asks
        // for its whole cell on one line (`asksWhole`), "S1 · X 38.7 · Y
        // 44.5 · Z 31.9", and wraps only where the sheet cannot give it
        // that: measured by its pieces, it took its share and wrapped "S1
        // · X Y" / "Z" beside room to spare (QA 1.7.0).
        const da = book.geo.da;
        let cols = [{ title: _t('screen'), w: 2.2 }, { title: _t('size'), w: 1 }, { title: _t('panels'), w: 0.8 },
                    { title: _t('resolution'), w: 1.3 }, { title: _t('watts'), w: 1 }, { title: _t('amps 1φ'), w: 0.9 },
                    { title: _t('amps 3φ'), w: 0.9 }, { title: _t('circuits'), w: 0.9 }, { title: _t('power in'), w: 1.2, list: 4, words: true, asksWhole: true },
                    { title: _t('ports'), w: 0.8 },
                    { title: _t('processor'), w: 1.2, list: 4, words: true, asksWhole: true }];
        // (PROCESSOR: the units a screen's ports land on and their IPs,
        // _bSubjectProcText - none where no screen is placed)
        for (const at of [10, 8]) {
            if (!rows.every(r => r.cells[at] === '')) continue;
            cols = cols.filter((_c, i) => i !== at);
            rows.forEach(r => { r.cells = r.cells.filter((_c, i) => i !== at); });
        }
        const spec = {
            title: _tn('{n} screen', '{n} screens', items.reduce((n, it) => n + it.layers.length, 0)),
            cols, rows,
        };
        const room = Math.floor(da.w);
        const probe = this._bTableLines(book, { ...spec, width: room });
        const colW = Math.max(COL_W, Math.min(room, probe.naturalW > 0 ? Math.ceil(probe.naturalW) : room));
        const blocks = [{ lines: colW === room ? probe : this._bTableLines(book, { ...spec, width: colW }) }];
        if (notes.length) {
            blocks.push({ lines: this._bTableLines(book, {
                title: _t('Notes'),
                cols: [{ title: _t('screen'), w: 1 }, { title: _t('note'), w: 3, words: true }],
                rows: notes, width: colW,
            }) });
        }
        this._bColumnSheets(book, {
            colW,
            page: (gs) => {
                const label = this._bContNames(gs);
                return { kind: 'facts', title: label, sheetTitle: label.toUpperCase(), subject: book.meta.show };
            },
        }, [{ kind: 'facts', name: _t('Facts'), blocks }]);
    }

    // A FACTS row's POWER IN (owner, 2026-11-18): each distro the subject's
    // circuits come off, in tray order, and THIS SCREEN'S OWN AMPS on each
    // leg it draws on (owner, 2026-12-03, superseding the bare leg names
    // of 2026-11-19: "S1 · X 38.7 · Y 44.5 · Z 31.9", one decimal, as the
    // screen's Power sheet printed them in 1.6.0) - "D2 · L1 12.0 · L2
    // 12.0" on an EU distro, only the legs the screen draws on, the name
    // alone on a single-phase one, distros apart by a comma. The amps are
    // read as the 1.6.0 sheets read them (_bSubjectLegsOn: the engine's
    // phasor walk over this screen's multis on that distro only - a
    // grouped wall's carriers in one walk, a member only the circuits on
    // its cabinets). A leg's letter and its figure are held together by
    // a no-break space, so a wrapped cell never parts them.
    // { text, ids }: the cell, and the distros' ids.
    _bFactsPowerIn(book, target) {
        const s = this._bSubject(target);
        const units = this._bSubjectBoxes(book, s);
        const ids = new Set(units.map(u => u.box.distroId).filter(Boolean).map(String));
        if (!ids.size) return { text: '', ids: [] };
        const listed = s.kind === 'member'
            ? new Set(units.flatMap(u => (u.box.circuits || []).map(c => `${u.carrier.id}:${c.num}`))) : null;
        const distros = ((typeof this.getDistros === 'function' ? this.getDistros() : []) || [])
            .filter(d => d && ids.has(String(d.id)));
        const parts = distros.map(d => {
            // A single hot has no legs to name: the screen's own amps on
            // it, its circuits' amps summed - one wire carries them all
            // (release QA, 2026-12-03: a 120V 1φ distro's screen read "P1"
            // beside "S1 · X 25.2 · ..."). "P1 · 48.0".
            if (!this.distroLegNames(d).length) {
                const amps = units.filter(u => String(u.box.distroId) === String(d.id))
                    .reduce((t, u) => t + (u.box.circuits || []).reduce((a, c) => a + (typeof this.circuitReadAmps === 'function'
                        ? this.circuitReadAmps(c.amps, c.ampsAvg, c.readsAvg) : (Number(c.amps) || 0)), 0), 0);
                return amps > 0.05 ? `${this.distroLabel(d)} · ${this._bNum(amps, 1)}` : this.distroLabel(d);
            }
            const legs = s.kind === 'layer' ? this._bScreenLegsOn(s.layers[0], d.id)
                : this._bSubjectLegsOn(s.carriers, d.id, listed);
            const on = legs ? this.distroLegNames(d).filter(k => (Number(legs[k]) || 0) > 0.05) : [];
            const name = this.distroLabel(d);
            return on.length
                ? `${name} · ${on.map(k => `${this.distroLegLabel(d, k)}\u00a0${this._bNum(legs[k], 1)}`).join(' · ')}`
                : name;
        });
        return { text: parts.join(', '), ids: distros.map(d => String(d.id)) };
    }

    // THE PROCESSORS A SUBJECT'S PORTS LAND ON, with their IPs (owner,
    // 2026-12-03: "Both" - the FACTS sheet's PROCESSOR column and a line on
    // each screen's Data sheet; until 1.7 each Data sheet's FACTS box said
    // it, and the one FACTS sheet lost it): every processor a primary port
    // lands on, in the order the ports run, then any other a backup end
    // lands on, each unit named as its processor sheet and the Network
    // page name it (_bNetworkUnits: the processor's title, its backup unit
    // "<name> BU" or the name typed on it) and its IP after a dot, "USC A ·
    // 10.0.0.20" - the name alone where no IP is set. A processor's backup
    // unit is listed where the show has an IP anywhere (its sheet's
    // NETWORK table lists it then too). '' where no port is placed.
    _bSubjectProcText(target) {
        const s = this._bSubject(target);
        const asgs = (this._assignment && this._assignment.screens) || [];
        const procs = [];
        const add = (cardId) => {
            const found = cardId && typeof this._dockFindCard === 'function' ? this._dockFindCard(cardId) : null;
            if (found && found.proc && !procs.includes(found.proc)) procs.push(found.proc);
        };
        const backs = [];
        for (const { carrier, run } of this._bSubjectRuns(s)) {
            const asg = asgs.find(a => String(a.layerId) === String(carrier.id));
            const placed = asg && (asg.ports || []).find(p => p.number === run.num);
            if (!placed || !placed.cardId) continue;
            add(placed.cardId);
            const home = this._bPortHome(placed.cardId, placed.port);
            const bb = home && home.port && home.port.backedBy;
            if (bb && bb.cardId) backs.push(bb.cardId);
        }
        backs.forEach(add);
        if (!procs.length) return '';
        const units = typeof this._bNetworkUnits === 'function' ? this._bNetworkUnits() : [];
        const anyIp = units.some(u => !!u.ip);
        const parts = [];
        for (const proc of procs) {
            const mine = units.filter(u => u.procId === proc.id && (u.slot === 'main' || anyIp));
            if (!mine.length) { parts.push(this._bProcessorTitle(proc)); continue; }
            for (const u of mine) parts.push(u.ip ? `${u.name} · ${u.ip}` : u.name);
        }
        return parts.join(', ');
    }

    // A subject's WALL LOAD notes (the screen sheets' FACTS carried them as
    // a row): where a screen's circuits also carry a group peer's panels (a
    // wall routed as one, every circuit on its first member), the load
    // those circuits draw, every member's panels once, and the screens on
    // them - "Wall load: 12.3 A 1φ · 7.1 A 3φ · 2.6 kW · WALL L + WALL R".
    _bFactsWallNotes(book, target) {
        if (typeof this.getCarriedPowerLoad !== 'function') return [];
        const s = this._bSubject(target);
        const units = this._bSubjectBoxes(book, s);
        const carriers = s.kind === 'layer' ? [s.layers[0]]
            : (s.carriers || []).filter(c => s.kind === 'group' || units.some(u => u.carrier === c));
        const out = [];
        for (const carrier of carriers) {
            const c = this.getCarriedPowerLoad(carrier);
            if (!c || !c.peers.length) continue;
            out.push(_t('Wall load: {load}', { load: `${this._bNum(c.amps1, 1)} A 1φ · ${this._bNum(c.amps3, 1)} A 3φ · `
                + `${this._bNum(c.watts / 1000, 1)} kW · `
                + [carrier, ...c.peers].map(l => l.name).join(' + ') }));
        }
        return out;
    }

    // The SERVICE notes: a line for each service a FACTS row's distro
    // (`used`, their ids) counts on, as its Service sheet reads it - its
    // size, then its whole load against its limit (_bDistroLoadText), OVER
    // naming the leg - "Service: MAIN SERVICE" (owner, 2026-11-19), then
    // "400 A · 120/208V 3φ · load X 87.1 · Y 81.4 · Z 81.4 A · 3φ 83.4 A ·
    // 30.0 kW · limit 320 A (80% of 400 A)". A
    // service none of whose distros prints is off the binder, as its sheet
    // is (_bServiceGroup).
    _bFactsServiceNotes(used) {
        if (!used.size || typeof this.getServiceLoads !== 'function') return [];
        const services = typeof this.getServices === 'function' ? this.getServices() : [];
        const out = [];
        for (const load of this.getServiceLoads()) {
            const s = services.find(x => x.id === load.id);
            if (!s) continue;
            const printed = (load.distros || []).filter(r => this._bDistroPrints(r.distro));
            if (!printed.some(r => used.has(String(r.distro.id)))) continue;
            const rule = this.distroMainLimit(s);
            out.push({ cells: [_t('Service: {name}', { name: s.name || s.id }),
                [this.serviceSizeText(s), rule.main100 ? _t('100% rated') : '',
                 _t('load {load}', { load: this._bDistroLoadText(s, load) })].filter(Boolean).join(' · ')] });
        }
        return out;
    }

    // The brightness note of a sheet subject (_bSubject): its screens and
    // the screens whose circuits carry it, '' where all run at 100%.
    _bBrightnessNote(s) {
        if (!s || typeof this.brightnessNoteForAll !== 'function') return '';
        return this.brightnessNoteForAll([...new Set([...(s.layers || []), ...(s.members || []),
                                                      ...(s.carriers || [])].filter(Boolean))]);
    }

    // The warnings a screen's FACTS carried (now the FACTS sheet's NOTES):
    // [[label, text]] for the subject's circuits past their limit (each
    // judged on its own carrier's figure, _bCircuitOver: "22 circuits over
    // 16 A (80% of 20 A)" - QA 1.6.0-beta.4), a breaker larger than what
    // its circuits feed (owner, 2026-11-11, breakerOverChecks: the strip's
    // words, on every screen it names), and a Soca two-fer pair past the
    // breaker it shares (owner, 2026-11-12, twoferOverChecks).
    _bPowerNotes(book, target) {
        const s = this._bSubject(target);
        const layer = s.layers[0];
        const grouped = s.kind !== 'layer';
        const units = this._bSubjectBoxes(book, s);
        const overs = units.flatMap(u => (u.box.circuits || [])
            .filter(c => this._bCircuitOver(u.carrier, c.amps, c.ampsAvg, c))
            .map(() => u.carrier));
        const limitOf = (l) => {
            if (typeof this.circuitCapacity !== 'function') return '';
            const cap = this.circuitCapacity(l);
            const breaker = +cap.breakerA.toFixed(2);
            // held below the breaker by a connector (circuitCapacity cap)
            if (cap.cap) return `${+cap.amps.toFixed(2)} A`;
            return cap.pct >= 1 ? `${breaker} A`
                : _t('{amps} A ({pct}% of {breaker} A)', { amps: +cap.amps.toFixed(2), pct: Math.round(cap.pct * 100), breaker });
        };
        const overLimits = [...new Set(overs.map(limitOf).filter(Boolean))];
        const out = overs.length
            ? [[_tc('Over', 'limit'), overLimits.length
                ? _tn('{n} circuit over {limit}', '{n} circuits over {limit}', overs.length, { limit: overLimits.join(' / ') })
                : _tn('{n} circuit over the limit', '{n} circuits over the limit', overs.length)]] : [];
        const sheetLayers = new Set((grouped ? [...(s.members || []), ...(s.carriers || [])] : [layer])
            .filter(Boolean).map(l => String(l.id)));
        out.push(...(typeof this.breakerOverChecks === 'function' ? this.breakerOverChecks() : [])
            .filter(g => sheetLayers.has(String(g.layer.id)))
            .map(g => [_t('Breaker over'), g.text]));
        out.push(...(typeof this.twoferOverChecks === 'function' ? this.twoferOverChecks() : [])
            .filter(r => r.holders.some(h => h.layer && sheetLayers.has(String(h.layer.id))))
            .map(r => [_t('Two-fer over'), r.text]));
        // daisy chains past their TRUE1 thru's rating, and boxes that lost
        // their power when their panel stopped starting or ending a run
        // (app-box-power.js)
        out.push(...(typeof this.boxPowerChainChecks === 'function' ? this.boxPowerChainChecks() : [])
            .filter(w => w.layer && sheetLayers.has(String(w.layer.id)))
            .map(w => [_t('Breakout box'), w.text]));
        out.push(...(typeof this.boxPowerLost === 'function' ? this.boxPowerLost() : [])
            .filter(x => x.layer && sheetLayers.has(String(x.layer.id)))
            .map(x => [_t('Breakout box'), x.text]));
        // panels a Clear Circuits left unwired, not drawn yet
        // (app-clear-runs.js)
        if (typeof this.clearedRunsNotes === 'function') {
            const mine = (this.project.layers || []).filter(l => l && sheetLayers.has(String(l.id)));
            out.push(...this.clearedRunsNotes(mine, 'power').map(text => [_t('Unwired'), text]));
        }
        // below 100% brightness, the figures are an estimate (owner,
        // 2026-12-25)
        const bright = this._bBrightnessNote(s);
        if (bright) out.push([_t('Brightness'), bright]);
        return out;
    }

    // TABLES ACROSS THE TOP, THE DRAWING UNDER THEM (owner, 2026-11-02, on
    // page 1 of a real binder: "we have a ton of wasted space on page 1",
    // "always prefer a bigger drawing", then "Tables across the top" and
    // "can also split the page content into two columns"). The map used to
    // stand under a CONTENTS of 30-odd rows, small at the sheet's foot,
    // with the room under POSITIONS and SHOW TOTALS empty. Now the tables
    // share one band across the top and the map takes the whole width
    // under it. The band is tried in the sheet's columns every way that
    // holds it whole:
    //   - POSITIONS and SHOW TOTALS side by side, or one over the other,
    //     and the CONTENTS beside them in k columns of balanced height,
    //     its rows in order ("CONTENTS 1", "CONTENTS 2", ...);
    //   - all three run in order down the columns as short as they will
    //     go, the CONTENTS starting under SHOW TOTALS (a narrow sheet with
    //     two columns, where the first way leaves the CONTENTS one long
    //     column).
    // The way that draws the map largest wins. Where several draw it the
    // same - a map stopped by the sheet's width - the one with the fewest
    // contents columns does, then the one whose POSITIONS wrap least (the
    // table spanning more than one column where its names need it, owner
    // 2026-11-18), then the tables side by side before one over the
    // other. Every table is measured in the column it is painted in:
    // measured in the narrower COL_W, a contents title that prints on one
    // line took a second line's height.
    // `positions`: the POSITIONS table's ways - [{ slots, w, lines }], one
    // per span of the band's columns it may take (_bOverviewPage) - or null.
    // Returns { cols, h, area, contentsCols, layout, colX, colW, posW }: the
    // band's columns as _bDrawLayout takes them, its height, the map's room
    // under it, how many columns the contents took, which way won, each
    // column's left edge and width (the first wider where POSITIONS spans
    // more than one), and the width POSITIONS took.
    _bOverviewBand(book, positions, totals, contents, across, wide) {
        // (the overview wears the FRONT band, whoever asks: _bContentsMove
        // from the plan too)
        const da = this._bViewBandGeo(book.geo, 'front').da;
        const sum = (lines) => lines.reduce((s, l) => s + l.h, 0);
        const contentsTable = (title, rows) => this._bTableLines(book, {
            title, cols: [{ title: _t('sheet'), w: 0.4 }, { title: _t('title'), w: 1.6 }], rows, width: wide,
        });
        // the contents' rows' heights, as one table measures them: its
        // head lines (title, headings), then one line per row
        const whole = contentsTable(_t('Contents'), contents || [{ cells: ['', ''] }]);
        const headH = sum(whole.filter(l => l.head));
        const rowH = whole.filter(l => !l.head).map(l => l.h);
        const pos1 = positions ? positions[0] : null;
        const posH = pos1 ? sum(pos1.lines) : 0, totH = sum(totals);
        // the smallest height under which `fill(cap)` takes no more than
        // `n` columns, and what it fills
        const shortest = (fill, n, lo, hi) => {
            while (lo < hi) {
                const mid = Math.floor((lo + hi) / 2);
                if (fill(mid).length <= n) hi = mid; else lo = mid + 1;
            }
            return fill(lo);
        };
        // the contents' rows in order, a new part each time the next row
        // would take its column past `cap`
        const rowsIn = (cap) => {
            const parts = [];
            let h = 0;
            rowH.forEach((r, i) => {
                if (!parts.length || h + r > cap) { parts.push([]); h = headH; }
                parts[parts.length - 1].push(i);
                h += r;
            });
            return parts;
        };
        const tallestRow = Math.max(...rowH);
        const allRows = rowH.reduce((s, r) => s + r, 0);
        // Every candidate: a list of columns, each a list of items - 'P',
        // 'T' or a contents part (its rows' indexes) - and the POSITIONS way
        // its first column takes (`pos`, spanning `pos.slots` columns).
        const tries = [];
        const posWays = (free) => (positions || []).filter(p => !p.fit && p.slots <= free);
        if (!contents) {
            // (the contents on a sheet of its own: the two tables alone,
            // or the totals alone where the positions went with them)
            if (!positions) tries.push({ layout: 'stacked', cols: [['T']], pos: null });
            else {
                for (const pos of posWays(across - 1)) tries.push({ layout: 'side', cols: [['P'], ['T']], pos });
                // POSITIONS as wide as SHOW TOTALS beside it leaves (`fit`)
                for (const pos of positions.filter(p => p.fit)) tries.push({ layout: 'side', cols: [['P'], ['T']], pos });
                for (const pos of posWays(across)) tries.push({ layout: 'stacked', cols: [['P', 'T']], pos });
            }
        }
        for (let k = 1; contents && k <= Math.max(1, Math.min(contents.length, across)); k++) {
            const parts = shortest(rowsIn, k, headH + tallestRow, headH + allRows);
            if (parts.length !== k) continue;
            for (const pos of posWays(across - 1 - k)) {
                tries.push({ layout: 'side', cols: [['P'], ['T'], ...parts.map(p => [p])], pos });
            }
            for (const pos of posWays(across - k)) {
                tries.push({ layout: 'stacked', cols: [['P', 'T'], ...parts.map(p => [p])], pos });
            }
        }
        // all three in order down the columns, each column as short as
        // the band allows
        const runIn = (cap) => {
            const cols = [];
            let cur = null, part = null;
            const open = () => { cur = { items: [], h: 0 }; cols.push(cur); part = null; };
            const start = () => (cur.items.length ? cur.h + BLOCK_GAP : 0);
            open();
            for (const [key, h] of [['P', posH], ['T', totH]]) {
                if (cur.items.length && start() + h > cap) open();
                cur.h = start() + h;
                cur.items.push(key);
            }
            rowH.forEach((r, i) => {
                if (part && cur.h + r <= cap) { part.push(i); cur.h += r; return; }
                if (cur.items.length && start() + headH + r > cap) open();
                cur.h = start() + headH + r;
                part = [i];
                cur.items.push(part);
            });
            return cols.map(c => c.items);
        };
        if (contents) {
            tries.push({ layout: 'run', pos: pos1, cols: shortest(runIn, across, Math.max(posH, totH, headH + tallestRow),
                                                                  posH + totH + headH + allRows + 2 * BLOCK_GAP) });
        }
        // a column of blocks, one under the next
        const column = (blocks) => {
            const items = [];
            let y = 0;
            blocks.forEach((lines, i) => {
                if (i) y += BLOCK_GAP;
                for (const line of lines) { items.push({ line, y }); y += line.h; }
            });
            return { h: y, items };
        };
        const ext = this._bShowMapExtent();
        let best = null;
        for (const t of tries) {
            const slots = t.pos ? t.pos.slots : 1;
            if (!t.cols.length || (!(t.pos && t.pos.fit) && t.cols.length - 1 + slots > across)) continue;
            const parts = t.cols.flat().filter(it => Array.isArray(it));
            const tables = new Map(parts.map((p, i) => [p, contentsTable(
                parts.length > 1 ? _t('Contents {n}', { n: i + 1 }) : _t('Contents'), p.map(r => contents[r]))]));
            const cols = t.cols.map(items => column(items.map(it => (it === 'P' ? t.pos.lines
                : it === 'T' ? totals : tables.get(it)))));
            const h = cols.reduce((m, c) => Math.max(m, c.h), 0);
            const y = da.y + h + COL_GAP;
            // (and the stage line's height under the drawing, STAGE)
            const area = { x: da.x, y, w: da.w, h: Math.max(0, da.y + da.h - BUBBLE_H - STAGE.h - y) };
            const zoom = area.h > 0 ? Math.min(area.w / ext.w, area.h / ext.h, MAP_ZOOM_CAP) : 0;
            const pH = t.pos ? sum(t.pos.lines) : 0;
            const better = !best || zoom > best.zoom * (1 + 1e-9)
                || (zoom >= best.zoom * (1 - 1e-9) && parts.length === best.contentsCols && pH < best.pH - 0.5);
            if (better) {
                const first = t.pos && t.cols[0].includes('P') ? t.pos.w : wide;
                const fit = !!(t.pos && t.pos.fit);
                best = { cols, h, area, zoom, pH, contentsCols: parts.length, layout: t.layout,
                         posW: t.pos ? t.pos.w : 0,
                         colW: (i) => (i === 0 ? first : fit ? da.w - first - COL_GAP : wide),
                         colX: (i) => (i === 0 ? da.x : da.x + first + COL_GAP + (i - 1) * (wide + COL_GAP)) };
            }
        }
        return best;
    }

    // ---- simple mode --------------------------------------------------------

    // SIMPLE MODE (owner, 2026-11-18: a sheet per job to hand a stagehand).
    // The export's Full | Simple choice (project.binder.sheets.mode). Simple
    // keeps every sheet the set prints but the screens' own: each screen's
    // (or group's) Power, Power Wiring, Data and Data Wiring sheets become,
    // a side at a time, the drawings the Sheets row's two checkboxes ask for
    // (owner, 2026-12-15: "having it be two options as opposed to just one
    // is better", _bSimpleDraws):
    //   - Maps: the side's map, no wires, "SCREEN A · POWER · REAR VIEW";
    //   - Wiring: its wiring drawing, "SCREEN A · POWER WIRING · REAR VIEW"
    //     (the word is DATA, never SIGNAL) - after the map where both print;
    // and the bars' map, where it has header or footer bars. Rulers on every
    // drawing, no FACTS on any.
    //
    // NO TABLES (owner, 2026-12-16: a simple set "should only show power and
    // data maps as well as relevant fiber for it if need be", "since they
    // are for the stage hands and techs alot of times"). No CIRCUITS, PORTS
    // or CABLES, no bar list and no "(cont.)" sheet: every drawing has its
    // sheet to itself but for a few lines of its own:
    //   - power: the notes that warn (_bSimpleNotes) - a wall that cannot
    //     fit a circuit, circuits over their limit, a circuit a breakout box
    //     is on too - since nothing else on the sheet says them;
    //   - a data map: the fiber that feeds the screen, a line a breakout
    //     box (_bSimpleFiber; the wiring drawing's boxes carry their own);
    //   - the bars' map: the bars by size (_bSimpleTotals), and its notes.
    //
    // THE DRAWING FIRST (owner, 2026-12-15, of a 12 x 14 wall printed 1.8 in
    // wide: "this is all screwed up sizing wise"; "still too small"): those
    // lines stand under the wall or beside it, whichever draws it larger,
    // and the page itself turns to portrait where that draws a tall wall
    // SIMPLE_TURN wider (_bSimpleChoose).
    //
    // ON A COMBINED PAGE (app-binder-combine.js) a simple drawing is laid out
    // the same way in its cell, as its drawing area: never turned, its
    // lines with it (_bSimplePrint).
    //
    // A side's drawings, in order: [{ key, side, kind ('map' | 'wiring' |
    // 'rigging'), lay }]: `lay(k)` lays its sheet out with its lines at type
    // scale `k` and returns { at, print }, or null.
    _bSimpleDrawings(book, target, pos, side, o = {}) {
        const s = this._bSubject(target);
        const draws = this._bSimpleDraws(o);
        // a power side with nothing to wire (a wall that cannot fit a
        // circuit) prints its map, with the note saying why, whatever is
        // checked
        const wall = s.kind === 'layer' ? [s.layers[0]] : (s.carriers || s.layers);
        const none = side === 'power' && !!wall.length
            && !wall.some(l => this._bHasPower(l, (book.list.byScreen || {})[l.id] || {}));
        const kinds = side === 'rigging' ? ['rigging'] : none ? ['map']
            : ['map', 'wiring'].filter(k => (k === 'map' ? draws.maps : draws.wiring));
        return kinds.map(kind => {
            const key = `${side}|${kind}|${s.kind}|${s.id}`;
            // (its unit as the Full set's sheet of it has it, for a combined
            // page: app-binder-combine.js _bSheet)
            const unit = kind === 'wiring' ? { kind: 'wiring', sides: { power: side === 'power', data: side === 'data' } }
                : { kind: kind === 'rigging' ? 'rigging' : side, sides: null };
            return { key, side, kind, subject: s, unit, lay: (k) => (kind === 'rigging' ? this._bSimpleRigging(book, key, s, pos, k)
                : kind === 'map' ? this._bSimpleMap(book, key, s, pos, side, k)
                    : this._bSimpleWiring(book, key, s, pos, side)) };
        });
    }

    // Every drawing's sheet, in order. What one printed is kept from the
    // first pass over the set (book.memo): a later pass that does not paint
    // it - the plan settling its CONTENTS, a look at another sheet
    // (renderBinderPage) - only has it take its number again.
    // A drawing on a COMBINED PAGE (app-binder-combine.js) goes through
    // _bSheet like a Full sheet: laid out in its cell (book.geo.cell) as its
    // drawing area, never turned, and never from or into the memo of what
    // it printed on a page of its own - a cell's choice is not a page's.
    // The type sizes of the set's lines (`sizes`) are the set's, in a cell
    // too.
    _bSimplePrint(book, drawings) {
        const sizes = book.memo.get('sizes') || this._bStripSizes(drawings);
        book.memo.set('sizes', sizes);
        for (const d of drawings) {
            const one = () => this._bSimpleSheet(book, d, sizes);
            if (d.subject && d.unit) this._bSheet(book, d.unit.kind, d.subject, d.unit.sides, one);
            else one();
        }
    }

    // One simple drawing's sheet (_bSimplePrint).
    _bSimpleSheet(book, { key, side, lay }, sizes) {
        const from = book.pages.length;
        const cell = !!(book.geo && book.geo.cell);
        const known = cell ? null : book.memo.get(`sheet|${key}`);
        if (known && (book.dry || (book.only != null && !this._bOnly(book, from)))) {
            for (const p of known) {
                this._bPage(book, p, () => {});
                book.views++;
            }
            return;
        }
        const sheet = lay(sizes[side]);
        if (sheet) {
            const frame = book.geo;
            book.geo = sheet.at.geo;
            try { sheet.print(); } finally { book.geo = frame; }
        }
        if (book.dry && !cell) {
            // (its key, place and number it takes again: _bKeyPage)
            book.memo.set(`sheet|${key}`, book.pages.slice(from).map(({ index, number, painting, unitKey, unitPart,
                                                                         unitBase, pageKey, removed, at, ...p }) => p));
        }
    }

    // ONE TYPE SIZE for the fiber of a set's data maps, and one for its bars'
    // totals (read at arm's length, 2026-12-16): the largest of STRIP.sizes
    // at which no wall of the kind stands more than two of its lines lower
    // than at the smallest, and no box's fiber breaks that is whole there.
    // { data, rigging }, as scales of the cell size; a power drawing's notes
    // stay at it.
    _bStripSizes(drawings) {
        const out = { data: 1, rigging: 1 };
        for (const side of Object.keys(out)) {
            const scale = (i) => STRIP.sizes[i] / SZ.cell;
            let i = 0;
            for (const d of drawings) {
                if (d.side !== side || d.kind === 'wiring') continue;
                const least = d.lay(1);
                if (!least || !least.at.strip) continue;
                const fits = (k) => {
                    const s = d.lay(k);
                    return !!s && s.at.plan.wall.h >= least.at.plan.wall.h - k * (2 * LIST_H + STRIP.row)
                        && (least.at.strip.broken || !s.at.strip.broken);
                };
                while (i < STRIP.sizes.length - 1 && !fits(scale(i))) i++;
                out[side] = scale(i);
            }
        }
        return out;
    }

    // WHERE A SIMPLE DRAWING STANDS. `lay(w, h)` lays it out in the drawing
    // area's first w by h (the view bubble's room out of it) and returns
    // { wall, ... }, or null; `blocks` the lines that go with it
    // (_bStripLay). Weighed, on the sheet as it lies and turned to portrait
    // (_bTurnedGeo): the lines under the drawing, or beside it, whichever
    // draws the wall wider - the whole sheet where it has none - and lines
    // broken to stand beside it only where that draws it SIMPLE_TURN as wide
    // as whole ones would. The page turns where that draws the wall
    // SIMPLE_TURN as wide, so an ordinary wall's sheet never does. Returns { geo (banded), plan, drawH, w (the
    // drawing's width), strip (its lines, laid out, or null), beside, turned,
    // tried (each candidate's wall) }. `k`: the lines' type scale. `name` is
    // the drawing's: what was picked for it once is laid straight in the
    // passes after (book.memo).
    _bSimpleChoose(book, name, blocks, lay, k = 1) {
        // (a data sheet's bubble has its port cables or its processors
        // under the name)
        const bubble = name.startsWith('data') ? BUBBLE_H : BUBBLE_BARE;
        const frame = book.geo, side = this._bBandSide(book);
        // (in a combined page's cell, app-binder-combine.js: the cell as it
        // lies, never turned, and what is picked kept for that cell alone)
        const cell = frame && frame.cell;
        const key = `${name}|${k}${cell ? `|cell ${Math.round(cell.w)}x${Math.round(cell.h)}@${cell.k}` : ''}`;
        const pages = cell ? { flat: frame }
            : { flat: this._bViewBandGeo(frame, side), up: this._bViewBandGeo(this._bTurnedGeo(book), side) };
        const widths = blocks.length ? this._bStripWidths(book, blocks).map(w => Math.ceil(w * k)) : [];
        // `way`: 'alone', 'under', or a width of the lines beside the drawing
        const lie = (page, way) => {
            const geo = pages[page], { da } = geo;
            const beside = typeof way === 'number';
            const strip = way === 'alone' ? null : this._bStripLay(book, blocks, beside ? way : da.w, k);
            const drawH = da.h - bubble - (strip && !beside ? strip.h + STRIP.gap : 0);
            const w = beside ? Math.floor(da.w - strip.w - 2 * COL_GAP) : da.w;
            if (beside && (strip.h > drawH - STAGE.h || w < 0.35 * da.w)) return null;
            book.geo = geo;
            try {
                const plan = lay(w, drawH);
                return plan && plan.wall && plan.wall.w > 0
                    ? { geo, plan, drawH, w, strip, beside, page, way, bubble, turned: page === 'up' } : null;
            } finally { book.geo = frame; }
        };
        const known = book.memo.get(key);
        if (known) {
            const at = lie(known.page, known.way);
            if (at) return { ...at, tried: known.tried };
        }
        const tried = [];
        const wallW = (at) => at.plan.wall.w;
        const best = (page) => {
            let pick = null;
            for (const way of blocks.length ? ['under', ...widths] : ['alone']) {
                const at = lie(page, way);
                if (!at) continue;
                tried.push({ how: `${at.turned ? 'portrait, ' : ''}${at.beside ? 'beside' : way}`,
                             w: wallW(at), h: at.plan.wall.h, ...(at.plan.how ? { lay: at.plan.how } : {}) });
                // (a hair wider is no reason to break the lines up narrower)
                const worth = (q) => wallW(q) / (q.strip && q.strip.broken ? SIMPLE_TURN : 1);
                if (!pick || worth(at) > worth(pick) * 1.01) pick = at;
            }
            return pick;
        };
        const flat = best('flat'), up = pages.up ? best('up') : null;
        const pick = up && (!flat || wallW(up) >= wallW(flat) * SIMPLE_TURN) ? up : flat;
        if (!pick) return null;
        book.memo.set(key, { page: pick.page, way: pick.way, tried });
        return { ...pick, tried };
    }

    // The sheet turned to portrait: the frame, the title block column and
    // the drawing area of the same paper stood on its short side. The page
    // itself is portrait (_bClosePage), its drawing and its text upright.
    _bTurnedGeo(book) {
        const { w, h } = book.sheet;
        return { ...this._bGeo({ w: h, h: w }, book.geo.titleBlock), turned: true };
    }

    // THE PROCESSOR ON THE DRAWING (a data side's): "Processor: USC A ·
    // 10.0.0.20" at the foot of the drawing (_bSubjectProcText), as the Full
    // set's PORTS table heads it - a crew member can hold the drawing alone.
    // null on power, and where no port is placed.
    _bSimpleProcLine(s, side) {
        const proc = side === 'data' ? this._bSubjectProcText(s) : '';
        return proc ? _t('Processor: {name}', { name: proc }) : null;
    }

    // What every simple drawing's sheet says of itself to _bPage.
    _bSimpleSpec(s, pos, at, kind, title, sheetTitle, view, more = {}) {
        return { kind, title, sheetTitle, viewName: sheetTitle, view,
                 layerId: s.id, subject: s.name, position: pos ? pos.name : null,
                 ...(s.groupId != null ? { groupId: s.groupId, layerIds: s.layers.map(l => l.id) } : {}),
                 layout: 'simple', scale: 1, tried: at.tried, ...more };
    }

    // The foot of a simple drawing that ends at `o.top`: the stage line
    // right under it, the view bubble under that (`note`, `right`:
    // _bViewBubble's), both as wide as the drawing, then its lines - or the
    // lines beside it, at the drawing area's right. Logged as the sheet's
    // `simple`, with `drew` ('map' | 'wiring', none for the bars), its rulers
    // and its wall.
    _bSimpleFoot(book, at, o) {
        const { da } = book.geo;
        this._bStageLine(book, this._bBandSide(book), o.wall, { x: da.x, w: at.w }, o.top);
        this._bViewBubble(book, o.view, o.name, da.x + 20, o.top + STAGE.h + 4, o.note || null, at.w - 20, o.right || null);
        const strips = !at.strip ? []
            : at.beside ? this._bStripDraw(book, at.strip, da.x + da.w - at.strip.w, da.y)
                : this._bStripDraw(book, at.strip, da.x, o.top + STAGE.h + at.bubble + STRIP.gap);
        if (!book.log) return;
        book.log.simple = { ...(o.drew ? { drew: o.drew } : {}), drawH: at.drawH, rulers: o.rulers, strips,
                            beside: at.beside, turned: at.turned, tried: at.tried,
                            ...(o.drew === 'wiring' ? {} : { drawing: o.drawing || null, astride: o.astride || [] }),
                            wall: o.wall ? { x: o.wall.x, y: o.wall.y, w: o.wall.w, h: o.wall.h } : null };
    }

    // A side's WIRING drawing: the wiring sheet's, laid out to the largest
    // wall it can have (app-binder-wiring.js _bwBest), with the row and
    // column rulers the map sheets carry.
    _bSimpleWiring(book, key, s, pos, side) {
        const power = side === 'power';
        const scr = book.list.byScreen[s.layers[0].id] || {};
        const word = power ? _t('Power Wiring') : _t('Data Wiring');
        const title = `${s.name} - ${word}`;
        const sheetTitle = `${s.name} · ${word.toUpperCase()} · ${this._bViewName(book).toUpperCase()}`;
        // The drawing's room: the stage line at its foot (_bLessStageLine),
        // and the rulers' band kept clear beside the wall, not at the
        // drawing's head and left: the layout stands its lanes, rails and
        // boxes past the band, so no run travels along a ruler
        // (_bRulerBand, app-binder-wiring.js _bwLayHalf).
        const rulers = this._bRulerBand(book, s);
        const notes = power ? this._bSimpleNotes(book, s) : [];
        const choose = (clearing) => {
            const name = clearing ? `${key}|clear` : key;
            return this._bSimpleChoose(book, name, notes, (w, h) => {
                const { x, y } = book.geo.da;
                const A = { ...this._bLessStageLine({ x, y, w, h }), band: rulers,
                            // (in a combined page's cell: kept inside its sides, app-binder-wiring.js _bwBest)
                            ...(book.geo.cell ? { cell: true } : {}) };
                const P = this._bwBest(book, s, scr, power ? 'power' : 'signal', A, name, clearing);
                return P && P.geo ? { P, wall: P.geo.wall, how: P.how } : null;
            });
        };
        // NO RUN THROUGH A BOX (2026-12-18, app-binder-wiring.js
        // _bwPlanHalf): the page and the way chosen as they always were, and
        // only where that drawing - as it will be drawn - has a run through
        // a box, chosen again from the ways laid out clear of every box.
        let at = choose(false);
        if (at && this._bwThrough(this._bwAsDrawn(at.plan.P)).length
            && this._bwThrough(this._bwAsDrawn(at.plan.P.finish())).length) {
            const clear = choose(true);
            if (clear) at = clear;
        }
        if (!at) return null;
        const print = () => {
            const { da } = book.geo;
            const view = ++book.views;
            this._bPage(book, this._bSimpleSpec(s, pos, at, 'wiring', title, sheetTitle, view,
                                                { scale: at.plan.P.K, sides: { power, data: !power } }), () => {
                if (book.log) book.log.wiring = { halves: [] };
                const geo = this._bwDrawHalf(book, s, at.plan.P.finish());
                // the rulers on the wall's edges, in the band kept for them,
                // a number a run crosses on its way out of the wall knocked
                // out of the line (_bRulersDraw's `knockout`)
                const ruled = geo ? this._bSimpleRulers(book, s, {
                    ...geo, mapInkTop: geo.sheetInk ? geo.sheetInk.top : geo.wall.y,
                    mapInkLeft: geo.sheetInk ? geo.sheetInk.left : geo.wall.x,
                    knockout: geo.runBoxes || null }, { x: da.x, y: da.y, w: at.w, h: at.drawH }) : false;
                this._bSimpleFoot(book, at, { view, name: sheetTitle, wall: geo && geo.wall, top: da.y + at.drawH - STAGE.h,
                                              right: this._bSimpleProcLine(s, side), drew: 'wiring', rulers: ruled });
                // the screen's name plate last, over the runs, the tags, the
                // rulers and the wall's outline (_bwDrawHalf)
                if (geo && geo.layPlates) geo.layPlates();
            });
        };
        return { at, print };
    }

    // A side's MAP, painted as the Full map sheet paints it (_bScreenMap:
    // the cabinets, the circuit or port colors and numbers, the rulers, the
    // brackets on power; no wires). Named as the Full map sheet is.
    _bSimpleMap(book, key, s, pos, side, k) {
        const power = side === 'power';
        const view = this._bViewName(book);
        const word = power ? _t('Power') : _t('Data');
        const title = `${s.name} - ${word} - ${view}`;
        const sheetTitle = `${s.name} · ${word.toUpperCase()} · ${view.toUpperCase()}`;
        // The map's room: less the stage line, its own gutters holding its
        // rulers and brackets as on the Full sheet, no wider than those
        // need (SIMPLE_MAP_GUTTER, `area.gutter`).
        // `keyH`: the height a bracket key under the wall needs
        // (_bBracketGutter's keyShort, as _bMapSheets gives it).
        const gutter = power ? { ...SIMPLE_MAP_GUTTER.power,
                                 ...(s.layers.some(l => l.showSocaBrackets === true) ? SIMPLE_MAP_GUTTER.bands : {}) }
            : { ...SIMPLE_MAP_GUTTER.data, left: this._bRulerBand(book, s).left + 8 };
        const spec = { measure: (a) => this._bMap(book, s, power ? 'power' : 'data-flow', a) };
        const at = this._bSimpleChoose(book, key, power ? this._bSimpleNotes(book, s) : this._bSimpleFiber(s), (w, h) => {
            const { x, y } = book.geo.da;
            const room = { ...this._bLessStageLine({ x, y, w, h }), gutter };
            let area = room, g = this._bMeasureMap(book, spec, area);
            const short = () => (power && g && g.bracketFit ? g.bracketFit.keyShort || 0 : 0);
            for (let i = 0, keyH = 0; i < 3 && short(); i++) {
                keyH = Math.max(keyH + 20, Math.ceil(short()));
                area = { ...room, keyH };
                g = this._bMeasureMap(book, spec, area);
            }
            // the room reserved and the key still short: the brackets' last
            // resort (_bBracketGutter), as on the Full sheet
            if (short()) {
                area = { ...room, lastResort: true };
                g = this._bMeasureMap(book, spec, area);
            }
            return g ? { area, wall: g.wall, zoom: g.zoom || 0 } : null;
        }, power ? 1 : k);
        if (!at) return null;
        const print = () => {
            const { da } = book.geo;
            const no = ++book.views;
            this._bPage(book, this._bSimpleSpec(s, pos, at, side, title, sheetTitle, no,
                                                { sides: { power, data: !power }, zoom: at.plan.zoom || 0 }), () => {
                const geo = this._bScreenMap(book, s, side, at.plan.area);
                const used = geo ? geo.area : at.plan.area;
                // (a data sheet's bubble with its port cables line, as on
                // the Full sheet)
                this._bSimpleFoot(book, at, {
                    view: no, name: sheetTitle, wall: geo && geo.wall,
                    top: Math.min(used.y + used.h, da.y + at.drawH - STAGE.h),
                    note: power ? null : this._bDataCableNote(s), right: this._bSimpleProcLine(s, side),
                    drew: 'map', rulers: !!geo, astride: geo && geo.astride,
                    drawing: geo ? { x: used.x, y: used.y, w: used.w, h: used.h } : null });
            });
        };
        return { at, print };
    }

    // A simple Header/Footer sheet's room beside the wall: none, but where
    // a turned picture (as it hangs, its Show Look rotation) puts the bars on its left
    // or right - the sheet's other side on a rear view, which is drawn
    // mirrored. { left, right }.
    _bSimpleRiggingSides(book, s) {
        const beside = this._bRiggingGutter(s, NO_OVERHANG);
        const back = VIEW_PERSPECTIVE[book && book.meta && book.meta.view] === 'back';
        return { left: back ? beside.right : beside.left, right: back ? beside.left : beside.right };
    }

    // The simple Header/Footer sheet: the bars' map with the rulers, the
    // full sheet's notes (bars that no longer fit, bars across screens:
    // _bRiggingNotes) and the bars by size (_bSimpleTotals). Its name is the
    // full set's.
    _bSimpleRigging(book, key, s, pos, k) {
        const view = this._bViewName(book);
        const title = `${s.name} - ${_t('Header/Footer')} - ${view}`;
        const sheetTitle = `${s.name} · ${_t('Header/Footer').toUpperCase()} · ${view.toUpperCase()}`;
        const layer = s.kind === 'layer' ? s.layers[0] : s;
        // (a bent wall's crew line and its view from above among them)
        const bent = this._bBentWalls(s.layers);
        const blocks = [...this._bStripNotes([...this._bRiggingNotes(s).flatMap(n => n.rows.map(t => `${n.title}: ${t}`)),
                                              ...bent.map(b => b.line)]),
                        ...this._bSimpleTotals(s), ...bent.map(b => ({ kind: 'plan', plan: this._bWallPlan(book, b), rows: [] }))];
        // (the bars' room over and under the wall only: the rulers' room is
        // kept at the drawing's head and left, SIMPLE_RULER; beside the wall
        // too, where a turned picture puts its bars)
        const full = this._bRiggingGutter(s);
        const gutter = { top: full.top > MAP_GUTTER.bottom ? full.top : 0,
                         bottom: full.bottom > MAP_GUTTER.bottom ? full.bottom : 0, ...this._bSimpleRiggingSides(book, s),
                         ...(full.tags ? { tags: full.tags } : {}) };
        const at = this._bSimpleChoose(book, key, blocks, (w, h) => {
            const { x, y } = book.geo.da;
            const area = this._bLessStageLine({ x: x + SIMPLE_RULER.left, y: y + SIMPLE_RULER.top,
                                                w: w - SIMPLE_RULER.left, h: h - SIMPLE_RULER.top });
            const g = this._bMeasureMap(book, { measure: (m) => this._bMap(book, layer, 'rigging', m, gutter) }, area);
            return g ? { area, wall: g.wall, zoom: g.zoom || 0 } : null;
        }, k);
        if (!at) return null;
        const print = () => {
            const { da } = book.geo;
            const no = ++book.views;
            this._bPage(book, this._bSimpleSpec(s, pos, at, 'rigging', title, sheetTitle, no,
                                                { zoom: at.plan.zoom || 0 }), () => {
                const geo = this._bMap(book, layer, 'rigging', at.plan.area, gutter);
                // (the column ruler over the bars drawn above the wall, never
                // through them: the map's own ink starts at its area's head)
                let inked = geo && geo.area && geo.area.y < geo.wall.y
                    ? { ...geo, mapInkTop: Math.min(typeof geo.mapInkTop === 'number' ? geo.mapInkTop : geo.wall.y, geo.area.y) }
                    : geo;
                // (the row ruler left of the bars a turned picture puts on the
                // wall's left, never through them: its strip starts at the
                // frame's left edge)
                if (inked && gutter.left > 0 && geo.extent) {
                    inked = { ...inked, mapInkLeft: Math.min(typeof inked.mapInkLeft === 'number'
                        ? inked.mapInkLeft : geo.wall.x, geo.extent.x) };
                }
                const rulers = inked ? this._bSimpleRulers(book, s, inked, { x: da.x, y: da.y, w: at.w, h: at.drawH }) : false;
                const used = geo ? geo.area : at.plan.area;
                this._bSimpleFoot(book, at, {
                    view: no, name: sheetTitle, wall: geo && geo.wall,
                    top: Math.min(used.y + used.h, da.y + at.drawH - STAGE.h), rulers,
                    drawing: geo ? { x: used.x, y: used.y, w: used.w, h: used.h } : null });
            });
        };
        return { at, print };
    }

    // ---- the lines that go with a simple drawing ----------------------------

    // A BLOCK of them is { kind, rows }: rows of entries side by side, [main]
    // or [main, backup] (either may be null). An ENTRY is a list of
    // paragraphs, each a list of PIECES, { text, weight, swatch }, printed
    // with " · " between them. (The fiber's entries are rows of cells in
    // columns instead, _bFiberLay.) Never a table: no title, no headings.

    // The sentences of a power sheet that warn: why a wall has no circuit,
    // then what the Full set's FACTS sheet notes of it (_bPowerNotes), then a
    // circuit of its that a breakout box is powered from too
    // (boxPowerDistroClashes).
    _bSimpleNotes(book, target) {
        const s = this._bSubject(target);
        const notes = [this._bSubjectCannotFit(s), ...this._bPowerNotes(book, s).map(([k, text]) => `${k}: ${text}`)];
        if (typeof this.boxPowerDistroClashes === 'function') {
            const mine = new Set([...s.layers, ...(s.carriers || [])].map(l => String(l.id)));
            for (const d of this.getDistros() || []) {
                notes.push(...this.boxPowerDistroClashes(d).filter(c => mine.has(String(c.layerId))).map(c => c.text));
            }
        }
        return this._bStripNotes(notes);
    }

    // Sentences as a block, a line each, bold.
    _bStripNotes(notes) {
        const rows = [...new Set(notes.filter(Boolean))].map(text => [[[{ text, weight: 700 }]]]);
        return rows.length ? [{ kind: 'notes', rows }] : [];
    }

    // THE FIBER THAT FEEDS A SCREEN (owner, 2026-12-16: "relevant fiber for
    // it if need be"): a line for each breakout box its ports land on - its
    // name, then each input with its cable, its strands and their colors, and
    // the extension at the box: "XD USL A", "X1", "TAC A (TAC 24)", "10
    // Violet", "9 Yellow", "fan-out 50'" - and the box that backs it up
    // beside it or under it (_bFiberLay). [] where no box is on fiber: a
    // screen on copper, or straight off its processor.
    _bSimpleFiber(target) {
        const asgs = (this._assignment && this._assignment.screens) || [];
        const pairs = new Map();        // a primary's box id ('' for none) -> { box, backs: Map(id -> box) }
        for (const { carrier, run } of this._bSubjectRuns(this._bSubject(target))) {
            const asg = asgs.find(a => String(a.layerId) === String(carrier.id));
            const placed = asg && (asg.ports || []).find(p => p.number === run.num);
            const home = placed && placed.cardId ? this._bPortHome(placed.cardId, placed.port) : null;
            if (!home) continue;
            const id = home.box ? home.box.id : '';
            if (!pairs.has(id)) pairs.set(id, { box: home.box || null, backs: new Map() });
            const bb = home.port && home.port.backedBy;
            const end = bb ? this._bPortHome(bb.cardId, bb.port, bb.cvtId || null) : null;
            if (end && end.box) pairs.get(id).backs.set(end.box.id, end.box);
        }
        const said = new Set();         // each box once, however many ports it carries
        const entryOf = (box) => {
            if (!box || said.has(box.id)) return null;
            said.add(box.id);
            return this._bFiberEntry(box);
        };
        const rows = [];
        for (const { box, backs } of pairs.values()) {
            const main = entryOf(box);
            const others = [...backs.values()].map(entryOf).filter(Boolean);
            if (main || others.length) rows.push([main, others[0] || null]);
            for (const e of others.slice(1)) rows.push([null, e]);
        }
        return rows.length ? [{ kind: 'fiber', rows }] : [];
    }

    // A box's lines of it, each the cells of FIBER_COLS, the name on the first
    // alone: a line an input, and one more for every two strands past its
    // first two. They are the very inputs the wiring drawing's box prints
    // (app-binder-wiring.js _bwBoxInputs), so the two never disagree - each
    // strand as it plugs in AT THE BOX, a TAC's pair flipped from the
    // processor's end, an MTP's the legs it delivers - and the extension
    // after them. An input with no strands (copper, or none picked) has its
    // words in the cable's column. null where no input is on fiber.
    _bFiberEntry(box) {
        const links = typeof this.fiberBoxLinks === 'function' ? this.fiberBoxLinks(box).filter(l => l.cable || l.copper) : [];
        const name = { text: this._bBoxTitle(box), weight: 700 };
        if (!links.length) {
            // (a trunk typed on the box, with no cable of the show's)
            const typed = typeof this.pullBoxFiberText === 'function' ? this.pullBoxFiberText(box) : '';
            return typed ? [{ name, cable: { text: typed } }] : null;
        }
        if (!links.some(l => l.cable && !this._bfIsSnake(l.cable))) return null;
        return this._bwBoxInputs(box).flatMap(({ head, sub, strands }, i) => {
            const said = (this._bFiberExtensionParts(links[i])[0] || {}).said || '';
            // (only English takes a small letter here, and "MTP" none)
            const ext = (lrdI18n.lang() === 'en' && !/^[A-Z]{2}/.test(said) ? said.charAt(0).toLowerCase() + said.slice(1) : said).replace(/ · /g, ', ');
            const lit = sub ? strands : [];
            const first = { ...(i ? {} : { name }), ...(box.linkPortsDocumented ? { input: { text: head, weight: 700 } } : {}),
                            cable: { text: sub || strands.map(p => p.text).join(' ') }, one: lit[0], two: lit[1],
                            ...(ext ? { ext: { text: ext } } : {}) };
            const more = [];
            for (let k = 2; k < lit.length; k += 2) more.push({ one: lit[k], two: lit[k + 1] });
            return [first, ...more];
        });
    }

    // THE FIBER'S LINES IN COLUMNS (owner, 2026-12-16, of entries each broken
    // at a place of its own: "the fiber here is not uniform at the bottom so it
    // is harder to read"). Every box on the sheet has the same columns
    // (FIBER_COLS), each as wide as its widest cell there and starting at the
    // same place, with a gap between and nothing else; a cell with nothing to
    // say stays blank, and a column blank down the sheet is not there. `w`
    // wide:
    //   - a box on one line, its backup beside it, a rule between, where both
    //     halves hold their widest line - and pairs side by side where that
    //     takes fewer lines;
    //   - else a box a line, its backup right under it, a hairline between one
    //     pair and the next;
    //   - where not even one fits (beside a drawing), every line broken at
    //     the same columns (`broken`), set in past the first.
    // { w, h, entries: [{ x, y, lines }], rules: [{ x, y, w, h }], broken },
    // from 0, 0, its lines the pieces _bStripDraw draws.
    _bFiberLay(book, b, w) {
        const C = this._bFiberCols(book, b);
        const tall = (e) => (e ? e.length * C.parts.length : 0);
        const entries = [], rules = [];
        const entry = (e, x, y) => {
            if (!e) return;
            entries.push({ x, y, lines: e.flatMap(line => C.parts.map((part, n) => part.map(c => ({ c, p: line[c.key] }))
                .filter(({ p }) => p && p.text)
                .map(({ c, p }) => ({ text: p.text, weight: p.weight || 400, swatch: p.swatch || null, col: c.key,
                                      x: (n ? STRIP.indent : 0) + c.x - part[0].x, w: c.w })))) });
        };
        C.parts = [C.cols];
        const pairW = 2 * C.one + STRIP.pair;
        if (C.halves === 2 && pairW <= w) {
            let k = 1, best = Infinity;
            for (let n = 1; n <= b.rows.length && n * pairW + (n - 1) * STRIP.col <= w; n++) {
                let h = 0;
                for (let i = 0; i < b.rows.length; i += n) h += Math.max(...b.rows.slice(i, i + n).flat().map(tall)) * LIST_H + (i ? STRIP.row : 0);
                if (h < best - STRIP.row) { best = h; k = n; }
            }
            let y = 0;
            for (let i = 0; i < b.rows.length; i += k) {
                const row = b.rows.slice(i, i + k), h = Math.max(...row.flat().map(tall)) * LIST_H;
                if (i) y += STRIP.row;
                row.forEach(([main, back], j) => {
                    const x = j * (pairW + STRIP.col);
                    entry(main, x, y);
                    entry(back, x + C.one + STRIP.pair, y);
                    if (main && back) rules.push({ x: x + C.one + STRIP.pair / 2 - 1, y, w: 2, h });
                });
                y += h;
            }
            return { w: k * pairW + (k - 1) * STRIP.col, h: y, entries, rules, broken: false };
        }
        if (C.one > w) C.parts = this._bFiberBreak(C, w);
        const wide = this._bFiberPartsW(C.parts);
        let y = 0;
        b.rows.forEach((pair, i) => {
            if (i) {
                rules.push({ x: 0, y: y + STRIP.row / 2 - 0.5, w: wide, h: 1 });
                y += STRIP.row;
            }
            for (const e of pair) {
                entry(e, 0, y);
                y += tall(e) * LIST_H;
            }
        });
        return { w: wide, h: y, entries, rules, broken: C.parts.length > 1 };
    }

    // The columns of a block of fiber: { cols: [{ key, x, w }], one (how wide
    // a box's line stands), halves (2 where a box has its backup beside it) }.
    _bFiberCols(book, b) {
        const lines = b.rows.flat().filter(Boolean).flat();
        let x = 0;
        const cols = FIBER_COLS.map(key => {
            const cells = lines.map(l => l[key]).filter(p => p && p.text);
            if (!cells.length) return null;
            const w = Math.ceil(Math.max(...cells.map(p => {
                book.measureCtx.font = this._bFont(SZ.cell, p.weight || 400);
                return (p.swatch ? SWATCH_W : 0) + book.measureCtx.measureText(p.text).width;
            })));
            const c = { key, x, w };
            x += w + STRIP.cell;
            return c;
        }).filter(Boolean);
        return { cols, one: x - STRIP.cell, halves: b.rows.some(r => r[0]) && b.rows.some(r => r[1]) ? 2 : 1 };
    }

    // How wide lines broken into `parts` (runs of columns) stand.
    _bFiberPartsW(parts) {
        return Math.max(...parts.map((p, n) => (n ? STRIP.indent : 0) + p[p.length - 1].x + p[p.length - 1].w - p[0].x));
    }

    // The columns broken into as few lines as hold them `w` wide, the
    // narrowest such way, a link's two strands together where any way keeps
    // them so; `n`: into that many, whatever the width.
    _bFiberBreak({ cols }, w, n = 0) {
        let best = null;
        for (let mask = 0; mask < (1 << (cols.length - 1)); mask++) {
            const parts = [[]];
            cols.forEach((c, i) => {
                if (i && (mask & (1 << (i - 1)))) parts.push([]);
                parts[parts.length - 1].push(c);
            });
            if (n && parts.length !== n) continue;
            const wide = this._bFiberPartsW(parts);
            const cost = [!n && wide > w ? 1 : 0, parts.length, parts.some(p => p[0].key === 'two') ? 1 : 0, wide];
            const at = best ? cost.findIndex((v, i) => Math.abs(v - best.cost[i]) > 1e-6) : 0;
            if (!best || (at >= 0 && cost[at] < best.cost[at])) best = { parts, cost };
        }
        return best.parts;
    }

    // The header and footer bars by size, in the pull sheet's words (owner,
    // 2026-11-18: "Header foot should have total numbers of headers and
    // footers too"): "Header total 9 · 8 × Header Bar, Double · 1 × Header
    // Bar, Single", the footer's beside it, each corner piece with its side -
    // a group's whole wall once, a bar across a seam on the screen it starts
    // on (RiggingMath.tally over each screen's own row, as the Header/Footer
    // tab counts them).
    _bSimpleTotals(target) {
        const { layers } = this._bSubject(target);
        const row = [];
        for (const kind of ['header', 'footer']) {
            const lists = layers.map(l => (typeof this.riggingBarsOf === 'function' ? this.riggingBarsOf(l, kind) : []))
                .filter(b => b.length);
            const corners = typeof this.riggingCornersBySize === 'function' ? this.riggingCornersBySize(layers, kind) : {};
            const { total, bySize } = RiggingMath.tally(lists);
            const sizes = (by) => Object.keys(by).map(Number).sort((a, b) => a - b);
            const pieces = sizes(corners).reduce((n, size) => n + corners[size], 0);
            if (!(total + pieces)) continue;
            const qty = { qty: this._bQty(total + pieces) };
            row.push([[{ text: kind === 'footer' ? _t('Footer total {qty}', qty) : _t('Header total {qty}', qty), weight: 700 },
                       ...sizes(bySize).map(size => ({ text: `${this._bQty(bySize[size])} × ${RiggingMath.barName(size, kind)}` })),
                       ...sizes(corners).map(size => ({ text: `${this._bQty(corners[size])} × ${RiggingMath.cornerName(size, kind)}` }))]]);
        }
        return row.length ? [{ kind: 'totals', rows: [row] }] : [];
    }

    // An entry's lines `w` wide: as many pieces to a line as fit, broken at
    // the " · " between them - inside a piece only where no line holds it, at
    // its words - every line but the first set in (STRIP.indent). A line's
    // pieces carry their x from the entry's left.
    _bStripLines(book, entry, w) {
        const ctxM = book.measureCtx;
        const measure = (t, weight) => { ctxM.font = this._bFont(SZ.cell, weight); return ctxM.measureText(t).width; };
        const gap = measure(' ', 400);
        const lines = [];
        for (const para of entry) {
            let line = null, x = 0;
            const open = () => { x = lines.length ? STRIP.indent : 0; line = []; lines.push(line); };
            open();
            para.forEach((p, i) => {
                const weight = p.weight || 400;
                const text = p.text + (i < para.length - 1 ? ' ·' : '');
                const put = (t) => {
                    const pw = measure(t, weight);
                    line.push({ text: t, weight, x, w: pw });
                    x += pw + gap;
                };
                if (line.length && x + measure(text, weight) > w) open();
                if (x + measure(text, weight) <= w) { put(text); return; }
                this._bCellLines(book, text, SZ.cell, weight, w - STRIP.indent, Infinity, true).forEach((t, k) => {
                    if (k) open();
                    put(t);
                });
            });
        }
        return lines;
    }

    // How wide an entry's lines stand.
    _bStripLinesW(lines) {
        return Math.max(0, ...lines.map(l => (l.length ? l[l.length - 1].x + l[l.length - 1].w : 0)));
    }

    // A block's rows as it prints them - two halves where it has both a main
    // entry and a second, else one - and how wide its widest entry stands on
    // one line.
    _bStripCells(book, b) {
        const halves = b.rows.some(r => r[0]) && b.rows.some(r => r[1]) ? 2 : 1;
        const cells = b.rows.map(r => (halves === 2 ? [r[0], r[1]] : [r[0] || r[1]]));
        const natural = Math.max(...cells.flat().filter(Boolean).map(e => this._bStripLinesW(this._bStripLines(book, e, Infinity))));
        return { halves, cells, natural: Math.ceil(natural) + 1 };
    }

    // The blocks laid out `w` wide, one under the other: a block's rows in
    // as many columns as stand it on the fewest lines, each column as wide
    // as its entries want and no wider, two entries of a row side by side in it
    // with a rule between - the fiber in columns of its own (_bFiberLay). `k`:
    // the type scale it prints at. { k, w, h, broken, blocks: [{ kind, x, y,
    // w, h, entries: [{ x, y, lines }], rules: [{ x, y, w, h }] }] }, from 0,
    // 0, the blocks before the scale.
    _bStripLay(book, blocks, width, k = 1) {
        const w = width / k;
        const out = [];
        let y = 0;
        for (const b of blocks) {
            if (out.length) y += STRIP.row;
            if (b.kind === 'plan') {
                // (the wall from above, _bWallPlan)
                out.push({ kind: b.kind, x: 0, y, w: Math.min(w, WALL_PLAN.w), h: b.plan.h, entries: [], rules: [], draw: b.plan.draw });
                y += b.plan.h;
                continue;
            }
            if (b.kind === 'fiber') {
                const f = this._bFiberLay(book, b, w), down = (list) => list.map(q => ({ ...q, y: q.y + y }));
                out.push({ kind: b.kind, x: 0, y, ...f, entries: down(f.entries), rules: down(f.rules) });
                y += f.h;
                continue;
            }
            const { halves, cells, natural } = this._bStripCells(book, b);
            let best = null;
            for (let k = 1; k <= cells.length; k++) {
                const room = ((w - (k - 1) * STRIP.col) / k - (halves - 1) * STRIP.pair) / halves;
                if (k > 1 && room < Math.min(natural, STRIP.least)) break;
                const half = Math.floor(Math.min(room, natural));
                const laid = cells.map(r => r.map(e => (e ? this._bStripLines(book, e, half) : null)));
                const rows = [];
                let h = 0;
                for (let i = 0; i < laid.length; i += k) {
                    if (i) h += STRIP.row;
                    const row = laid.slice(i, i + k);
                    const rh = Math.max(...row.flat().filter(Boolean).map(l => l.length)) * LIST_H;
                    rows.push({ row, y: h, h: rh });
                    h += rh;
                }
                // (an entry whole on its line over a hair of height)
                if (!best || h < best.h - STRIP.row) best = { k, half, rows, h };
            }
            const pairW = best.half * halves + (halves - 1) * STRIP.pair;
            const block = { kind: b.kind, x: 0, y, w: best.k * pairW + (best.k - 1) * STRIP.col, h: best.h, entries: [], rules: [] };
            for (const r of best.rows) {
                r.row.forEach((pair, i) => {
                    const x = i * (pairW + STRIP.col);
                    pair.forEach((lines, j) => {
                        if (lines) block.entries.push({ x: x + j * (best.half + STRIP.pair), y: y + r.y, lines });
                    });
                    if (pair[0] && pair[1]) block.rules.push({ x: x + best.half + STRIP.pair / 2 - 1, y: y + r.y, w: 2, h: r.h });
                });
            }
            out.push(block);
            y += best.h;
        }
        return { k, w: Math.ceil(k * Math.max(...out.map(b => b.w))), h: Math.ceil(k * y), broken: out.some(b => b.broken), blocks: out };
    }

    // The widths the blocks are tried at beside a drawing, widest first: one
    // column of them as they want to stand, and two narrower - the fiber a box
    // and its backup side by side, a box a line, and its lines broken in two
    // and in three.
    _bStripWidths(book, blocks) {
        const fiber = blocks.find(b => b.kind === 'fiber');
        if (fiber) {
            const C = this._bFiberCols(book, fiber);
            return [...(C.halves === 2 ? [2 * C.one + STRIP.pair] : []), C.one,
                    ...[2, 3].filter(n => n <= C.cols.length).map(n => this._bFiberPartsW(this._bFiberBreak(C, 0, n)))].map(Math.ceil);
        }
        const cells = blocks.filter(b => b.kind !== 'plan').map(b => this._bStripCells(book, b));
        const width = (of) => Math.min(STRIP.beside, Math.max(...cells.map(c => c.halves * of(c) + (c.halves - 1) * STRIP.pair)));
        const one = width(c => c.natural), least = width(c => Math.min(c.natural, STRIP.narrow));
        return [...new Set([one, (one + least) / 2, least].map(Math.ceil))];
    }

    // ...and drawn with its top left at x0, y0. Each entry is logged as one
    // text. Returns the blocks' places, [{ kind, x, y, w, h, texts }].
    _bStripDraw(book, strip, x0, y0) {
        const { ctx } = book;
        const { k } = strip;
        ctx.save();
        ctx.translate(x0, y0);
        ctx.scale(k, k);
        const placed = strip.blocks.map(b => {
            const texts = b.entries.map(e => {
                e.lines.forEach((line, n) => line.forEach(p => {
                    const x = e.x + p.x, y = e.y + LIST_H * n + SZ.cell;
                    if (p.swatch) this._bSwatch(ctx, p.swatch, x, y);
                    this._bText(book, p.text, x + (p.swatch ? SWATCH_W : 0), y, { size: SZ.cell, weight: p.weight, log: false });
                }));
                const text = e.lines.flat().map(p => p.text).join(b.kind === 'fiber' ? '  ' : ' ');
                if (book.log && book.page && book.page.painting) {
                    book.log.texts.push(text);
                    if (book.log.textInfo) book.log.textInfo.push({ text, size: SZ.cell * k, weight: 400 });
                }
                return text;
            });
            if (b.draw) b.draw(b.x, b.y, b.w);
            ctx.fillStyle = RULE;
            for (const r of b.rules) ctx.fillRect(r.x, r.y, r.w, r.h);
            return { kind: b.kind, size: SZ.cell * k, x: x0 + k * b.x, y: y0 + k * b.y, w: k * b.w, h: k * b.h, texts,
                     // (the fiber's cells: their columns, where each starts)
                     ...(b.kind === 'fiber' ? { broken: b.broken, entries: b.entries.map(e => ({ x: x0 + k * e.x, y: y0 + k * e.y,
                         lines: e.lines.map(line => line.map(p => ({ col: p.col, text: p.text, x: x0 + k * (e.x + p.x) }))) })) } : {}) };
        });
        ctx.restore();
        return placed;
    }

    // The rulers over a simple sheet's drawing, the map sheets' own: a
    // group's numbered straight through the wall, a screen's from 1, in
    // the room kept for them at the drawing's head and left. True when
    // drawn.
    _bSimpleRulers(book, s, geo, mapArea) {
        if (!geo || !geo.wall || typeof geo.rect !== 'function') return false;
        const g = { ...geo, mapArea };
        if (s.kind === 'group') this._bRulersAcross(book, s.layers, g);
        else this._bRulers(book, s.layers[0], g);
        return true;
    }

    // The band a simple wiring sheet keeps clear beside its wall for the
    // rulers _bRulersDraw stands on its edges: the column ruler's height
    // over its head, and the row ruler's numbers and ticks down its left
    // (the widest number the wall can have, rows or columns, a turned
    // picture swapping them). { top, left } in page units.
    _bRulerBand(book, s) {
        let most = 1;
        for (const l of s.layers || []) {
            for (const p of l.panels || []) {
                if (p && !p.hidden) most = Math.max(most, (Number(p.row) || 0) + 1, (Number(p.col) || 0) + 1);
            }
        }
        // a group's rows number straight through its wall
        if (s.kind === 'group') {
            for (const axis of ['x', 'y']) {
                try { most = Math.max(most, this._bWallBands(s.layers, 'power', axis, true).bands.length); } catch (e) { /* the cabinets' own count stands */ }
            }
        }
        book.measureCtx.font = this._bFont(SZ.ruler, 700);
        const w = book.measureCtx.measureText(String(most)).width;
        return { top: COL_RULER_H + 6, left: Math.ceil(20 + w + 8) };
    }

    // A wall's columns ('x') or rows ('y') as its rulers number them
    // (_bRulersAcross): the renderer's wallBands (canvas.js), the one
    // numbering a group's columns and rows go by, the swap list's too.
    // { bands: [{ c, a, b, tol }], offs: Map(layer -> { dx, dy }),
    // drawn(layer, panel) -> { a, s } }. `turned`: each member's cabinets
    // where its rotation as it hangs draws them (the rulers' places), not
    // where they stand unturned.
    _bWallBands(layers, view, axis, turned = false) {
        const r = window.canvasRenderer;
        if (r && typeof r.wallBands === 'function') return r.wallBands(layers, view, axis, turned);
        // no renderer: the cabinets where they stand, no offset
        return window.CanvasRenderer.prototype.wallBands.call({}, layers, view, axis, turned);
    }

    // The show at a glance: the Show Look, cropped to the SCREENS' bounds
    // (every screen on a visible canvas), fitted into the area at
    // min(fit, 3x) - through the renderer in exportMode, at the maps'
    // density (_bMapScale), so it prints sharp. Returns the rect it used, with
    // `screens`: each screen's page rect.
    //
    // Every screen then wears its own OUTLINE over the bitmap - its
    // bounding rectangle stroked in INK, 3 px, through the recorder's
    // rect op so it reaches the PDF as vector - at the page position the
    // same world -> page mapping the crop used gives it. Walls that sit
    // edge to edge (his SR / SL MAINs and Returns) read as one wall in
    // the bitmap - one gray in the printer palette, the Returns one
    // color - so the outlines tell them apart ("the screens look
    // combined on SR and SL", 2026-09-08); where two touch, the two
    // outlines coincide into one rule, which is separation enough - no
    // screen moves, no gap is added. A turned screen is outlined, and the
    // map framed, by the box it is drawn in: turned with its Show Look
    // rotation, as the show output shows it (_bShowDrawnBox). The
    // screen-name plates the renderer draws stay.
    _bShowMap(book, area) {
        // The overview is ALWAYS the front, whatever the set's View says
        // and whatever the workspace's toggles say.
        return this._bWithPerspective('front', () => this._bPaintShowMap(book, area));
    }

    // The show map's world size, its air included - what _bOverviewMapArea
    // fits into each room - from the front, as the map is drawn.
    _bShowMapExtent() {
        const r = window.canvasRenderer;
        const viewMode = r.viewMode;
        try {
            r.viewMode = 'show-look';
            const b = this._bWithPerspective('front', () => this._bShowMapBounds());
            return { w: b.x2 - b.x1, h: b.y2 - b.y1 };
        } finally {
            r.viewMode = viewMode;
        }
    }

    // A screen as the Show Look draws it, in its canvas's frame: the box
    // its cabinets fill turned with its Show Look rotation (a quarter turn
    // swaps its width and height about its middle, getLayerFootprintBounds)
    // at its Show Look place. {x, y, w, h}. The unturned box framed a
    // screen turned 90 by the wrong outline: its ends cut off the map and
    // its outline run across its neighbors (1.7.0).
    _bShowDrawnBox(layer) {
        const r = window.canvasRenderer;
        const b = r._withTurn('hung', () => r.getLayerFootprintBounds(layer));
        const was = r.viewMode;
        let off;
        try { r.viewMode = 'show-look'; off = r.getLayerRenderOffset(layer); } finally { r.viewMode = was; }
        return { x: b.x + off.dx, y: b.y + off.dy, w: b.width, h: b.height };
    }

    // The screens' bounds in the show's world (every screen on a visible
    // canvas; the visible canvases where no screen shows), with a little
    // air around them, and each screen's own world rect: each screen whole
    // as the Show Look draws it (_bShowDrawnBox), turned the way the show
    // output shows it.
    _bShowMapBounds() {
        const r = window.canvasRenderer;
        const canvases = (this.project && Array.isArray(this.project.canvases)) ? this.project.canvases : [];
        const shown = canvases.filter(c => c && c.visible !== false);
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        const screens = (this.project.layers || []).filter(l => (l.type || 'screen') === 'screen' && l.visible !== false);
        const worldRects = [];      // each screen's bounds in the show's world
        for (const layer of screens) {
            const cid = (layer.show_canvas_id || layer.canvas_id) || null;
            const canvas = canvases.find(c => c && c.id === cid) || null;
            if (canvases.length && (!canvas || canvas.visible === false)) continue;
            const ws = r._canvasWorkspace(canvas);
            const b = this._bShowDrawnBox(layer);
            const wr = { id: layer.id, name: layer.name, x: ws.wx + b.x, y: ws.wy + b.y, w: b.w, h: b.h };
            worldRects.push(wr);
            x1 = Math.min(x1, wr.x); y1 = Math.min(y1, wr.y);
            x2 = Math.max(x2, wr.x + wr.w); y2 = Math.max(y2, wr.y + wr.h);
        }
        if (!Number.isFinite(x1)) {
            if (shown.length) {
                for (const c of shown) {
                    const ws = r._canvasWorkspace(c);
                    x1 = Math.min(x1, ws.wx); y1 = Math.min(y1, ws.wy);
                    x2 = Math.max(x2, ws.wx + (c.show_raster_width || c.raster_width || 0));
                    y2 = Math.max(y2, ws.wy + (c.show_raster_height || c.raster_height || 0));
                }
            } else {
                x1 = 0; y1 = 0; x2 = r.rasterWidth || 1920; y2 = r.rasterHeight || 1080;
            }
        }
        // a little air around the screens
        const air = Math.max(8, 0.02 * Math.max(x2 - x1, y2 - y1));
        x1 -= air; y1 -= air; x2 += air; y2 += air;
        return { x1, y1, x2, y2, worldRects };
    }

    _bPaintShowMap(book, area) {
        const r = window.canvasRenderer;
        const S = this._bMapScale(book);
        const saved = { canvas: r.canvas, ctx: r.ctx, exportMode: r.exportMode, transparent: r.exportTransparentBg,
                        printer: r.printerMode, viewMode: r.viewMode, zoom: r.zoom, panX: r.panX, panY: r.panY,
                        noBadge: r.binderNoBadge, stages: r.renderStages };
        let used = null;
        try {
            r.viewMode = 'show-look';
            const { x1, y1, x2, y2, worldRects } = this._bShowMapBounds();
            const w = Math.max(1, x2 - x1), h = Math.max(1, y2 - y1);
            const zoom = Math.min(area.w / w, area.h / h, MAP_ZOOM_CAP);
            const drawW = Math.max(1, Math.round(w * zoom)), drawH = Math.max(1, Math.round(h * zoom));
            // centered in its room, both ways
            const dx = area.x + (area.w - drawW) / 2, dy = area.y + Math.max(0, (area.h - drawH) / 2);
            // the world -> page mapping the crop uses, applied to each screen
            const round = (v) => Math.round(v * 100) / 100;
            const screenRects = worldRects.map(wr => ({
                id: wr.id, name: wr.name,
                x: round(dx + (wr.x - x1) * zoom), y: round(dy + (wr.y - y1) * zoom),
                w: round(wr.w * zoom), h: round(wr.h * zoom),
            }));
            used = { x: dx, y: dy, w: drawW, h: drawH, zoom, screens: screenRects };
            if (book.log) book.log.map = { x: dx, y: dy, w: drawW, h: drawH, zoom, area: { ...area }, screens: screenRects };
            if (!(book.page && book.page.painting)) return used;
            const off = this._binderMapCanvas || (this._binderMapCanvas = document.createElement('canvas'));
            off.width = Math.max(1, Math.round(drawW * S));
            off.height = Math.max(1, Math.round(drawH * S));
            r.canvas = off;
            r.ctx = off.getContext('2d', { alpha: true });
            r.exportMode = true;
            r.exportTransparentBg = true;
            r.printerMode = book.meta.palette === 'printer';
            r.binderNoBadge = true;
            r.zoom = zoom * S;
            r.panX = -x1 * zoom * S;
            r.panY = -y1 * zoom * S;
            // THE NAME PLATES OVER THE OUTLINES (owner, 2026-12-15: a group's
            // name cut in half by the seam of its two screens): the map
            // without them, then, once every outline is down, the plates
            // alone where the renderer puts them (_bPlatePass)
            const stagesAll = (window.CanvasRenderer && window.CanvasRenderer.RENDER_STAGES) || [];
            if (stagesAll.includes('Screen name')) {
                r.renderStages = new Set(stagesAll.filter(n => n !== 'Screen name' && n !== 'Canvas outline' && n !== 'Background'
                                                               && (!saved.stages || saved.stages.has(n))));
            }
            r.render();
            const plate = stagesAll.includes('Screen name') ? this._bPlatePass(book, off, r.renderStages) : null;
            // (the sheet's overlay line names these, app-binder-overlays.js)
            this._bInkMark(book, 'map ground', 'overview');
            book.ctx.fillStyle = '#f4f4f4';
            book.ctx.fillRect(dx, dy, drawW, drawH);
            // every screen the show has on (the show map leaves the
            // user's own visibility alone), as the renderer just drew them
            this._bLayMapBitmap(book, off, [dx, dy, drawW, drawH], '#f4f4f4',
                () => this._bMapSplitBlocker({ view: 'show-look', clipped: true }));
            this._bInkMark(book, 'map frame', 'overview');
            book.ctx.strokeStyle = RULE;
            book.ctx.lineWidth = 2;
            book.ctx.setLineDash([]);
            book.ctx.strokeRect(dx, dy, drawW, drawH);
            // every screen's own outline, both palettes
            this._bInkMark(book, 'screen outlines', 'overview');
            this._bInkCount(book, 'screen outlines', screenRects.length);
            book.ctx.strokeStyle = INK;
            book.ctx.lineWidth = 3;
            for (const sr of screenRects) book.ctx.strokeRect(sr.x, sr.y, sr.w, sr.h);
            this._bInkMark(book, null);
            if (plate && plate.ink) this._bLayPlates(book, plate.canvas, [dx, dy, drawW, drawH], plate.ink);
        } finally {
            r.canvas = saved.canvas; r.ctx = saved.ctx; r.exportMode = saved.exportMode;
            r.exportTransparentBg = saved.transparent; r.printerMode = saved.printer;
            r.viewMode = saved.viewMode; r.zoom = saved.zoom; r.panX = saved.panX; r.panY = saved.panY;
            r.binderNoBadge = saved.noBadge;
            r.renderStages = saved.stages;
        }
        return used;
    }

    // ---- the pull sheets (3.n) ----------------------------------------------

    // The positions side by side, each headed with its name, as many as fit
    // a sheet; the sheet named by the positions it carries - "PULL · SR -
    // MAIN, SR - Return, …". A position's sections - POWER CABLES, DATA
    // CABLES, HARDWARE, SCREENS - FLOW ACROSS THE SHEET in columns rather
    // than down one narrow column at its left edge (2026-10-18: "we dont
    // have to have all the text vertical in a column like it is. it can
    // space out to the right"): each column as wide as its sections need
    // whole - a label list, a hardware row's details on one line, the
    // Screens table's headings in full - and the sections, kept whole and
    // in order, split into the columns that let the sheet print largest
    // (_bPullSpread). Which positions share a sheet is decided first, each
    // at its narrowest - PULL_COL_W, so a sheet carries the positions it
    // always has (four to a Tabloid) - and the room left over then goes to
    // spreading them. A position taller than a sheet in every arrangement
    // runs down columns of PULL_COL_W and continues on the next sheet,
    // "(cont.)", which stays at 1.
    _bPullSheets(book, positions) {
        const groups = positions.map(({ pos, members }) =>
            ({ kind: 'pull', name: pos.name, blocks: this._bPullBlocks(book, pos, members) }));
        const label = (gs) => this._bContNames(gs);
        const word = _tc('Pull', 'sheet');
        // (a sheet's unit in the show's page order: its first position, _bUnitOf)
        const page = (gs) => ({ kind: 'pull', title: `${word} - ${label(gs)}`, sheetTitle: `${word.toUpperCase()} · ${label(gs)}`,
                                subject: label(gs), unit: `pull:${gs[0].name}` });
        const da = book.geo.da;
        const colH = da.h - GROUP_H;
        const queue = groups.map(g => ({ ...g, cont: false,
                                         blocks: (g.blocks || []).filter(b => b && (b.lines || []).length) }))
            .filter(g => g.blocks.length);
        while (queue.length) {
            const placed = [];          // { group, options }
            let used = 0, continues = false;
            while (queue.length) {
                const g = queue[0];
                const gap = placed.length ? COL_GAP : 0;
                const options = this._bPullArrangements(g.blocks, colH, da.w - used - gap, da.w);
                if (options.length) {
                    placed.push({ group: g, options });
                    used += gap + Math.min(...options.map(o => o.w));
                    queue.shift();
                    continue;
                }
                if (placed.length) break;           // it starts the next sheet
                const cut = this._bPullCut(g.blocks, colH, da.w);
                placed.push({ group: g, options: [cut.option] });
                queue.shift();
                if (cut.rest.length) {
                    queue.unshift({ ...g, blocks: cut.rest, cont: true });
                    continues = true;
                    break;
                }
                used = cut.option.w;
            }
            if (!placed.length) break;
            const lay = continues ? null : this._bPullSpread(book, placed);
            const picks = lay ? lay.picks
                : placed.map(p => p.options.reduce((a, o) => (o.w < a.w ? o : a)));
            const extent = lay ? lay.extent
                : { w: picks.reduce((s, o) => s + o.w, 0) + (picks.length - 1) * COL_GAP,
                    h: GROUP_H + Math.max(...picks.map(o => o.h)) };
            const scale = lay ? lay.scale : 1;
            const heads = placed.map(p => (p.group.cont ? this._bCont(p.group.name) : p.group.name));
            const cols = picks.reduce((n, o) => n + o.cols.length, 0);
            this._bPage(book, { ...page(placed.map(p => p.group)), layout: 'tables', cols, scale, extent,
                                names: heads }, (pg, scaled) => scaled(() => {
                let x = da.x;
                picks.forEach((o, j) => {
                    this._bGroupHead(book, heads[j], x, da.y, o.w);
                    let cx = x;
                    for (const col of o.cols) {
                        for (const it of col.items) it.line.draw(book.ctx, cx, da.y + GROUP_H + it.y, col.w);
                        cx += col.w + COL_GAP;
                    }
                    x += o.w + COL_GAP;
                });
            }));
        }
    }

    // A pull table as a block that can be laid out at any width: its lines
    // at the pull sheet's base column (`lines`), `make(w)` for its lines in
    // a column w wide, and the widths the sheet chooses between: `wTight`,
    // PULL_COL_W (four positions to a Tabloid, as the sheet has always
    // held) or wider where the table cannot hold every heading and cell at
    // its one size there, wrapped as far as it goes (QA beta.5,
    // 2026-11-03: the Screens table's PANELS, CIRCUITS and PORTS were set
    // at 14 px under the others' 21) - `wMin`, the narrowest that wraps
    // nothing but its lists (every heading and cell in full), and `wNat`,
    // its natural width, every list on one line too - each kept between
    // PULL_COL_W and PULL_COL_MAX (a longer list wraps as it did).
    _bPullBlock(book, spec) {
        const padX = 12;
        const s = { ...spec, whole: true };
        const cache = new Map();
        const make = (w) => {
            if (!cache.has(w)) cache.set(w, this._bTableLines(book, { ...s, width: w }));
            return cache.get(w);
        };
        const sum = (a) => a.reduce((x, y) => x + y, 0);
        const clamp = (v) => Math.min(PULL_COL_MAX, Math.max(PULL_COL_W, Math.ceil(v)));
        // every heading in full - LENGTH's too (_bColWidths)
        const wTight = clamp(sum(this._bColNeeds(book, s.cols, s.rows, padX, false, true)));
        const wMin = Math.max(wTight, clamp(sum(this._bColNeeds(book, s.cols, s.rows, padX))));
        const wNat = Math.max(wMin, clamp(sum(this._bColNeeds(book, s.cols, s.rows, padX, true))));
        return { lines: make(wTight), make, wTight, wMin, wNat };
    }

    // Every way a position's blocks, whole and in order, go into columns
    // side by side no taller than colH and no wider in all than availW:
    // each split of the run into consecutive columns, each column at its
    // blocks' natural width (`tier` 2), at their narrowest with every
    // heading in full (1) and at PULL_COL_W (0). A block that cannot
    // be re-laid (a continuation's remainder) keeps the width it was laid
    // out at.
    //   [{ w, h, tier, cols: [{ w, h, items: [{ line, y }] }] }]
    _bPullArrangements(blocks, colH, availW, maxW) {
        const n = blocks.length;
        if (!n) return [];
        const widthOf = (b, key) => (b.make ? b[key] : (b.fixedW || PULL_COL_W));
        const linesAt = (b, w) => (b.make ? b.make(w) : b.lines);
        const out = [];
        const seen = new Set();
        const splits = n <= 10 ? 1 << (n - 1) : 1;
        for (let m = 0; m < splits; m++) {
            const runs = [];
            let cur = [];
            blocks.forEach((b, i) => {
                cur.push(b);
                if (i < n - 1 && ((m >> i) & 1)) { runs.push(cur); cur = []; }
            });
            runs.push(cur);
            for (const [tier, key] of [[2, 'wNat'], [1, 'wMin'], [0, 'wTight']]) {
                const widths = runs.map(run => Math.min(maxW, Math.max(...run.map(b => widthOf(b, key)))));
                const w = widths.reduce((s, x) => s + x, 0) + (runs.length - 1) * COL_GAP;
                const id = `${m}:${widths.join(',')}`;
                if (w > availW || seen.has(id)) continue;
                seen.add(id);
                const cols = runs.map((run, c) => {
                    const col = { w: widths[c], h: 0, items: [] };
                    let y = 0;
                    run.forEach((b, k) => {
                        if (k) y += BLOCK_GAP;
                        for (const line of linesAt(b, widths[c])) { col.items.push({ line, y }); y += line.h; }
                    });
                    col.h = y;
                    return col;
                });
                if (cols.some(c => c.h > colH)) continue;
                out.push({ w, h: Math.max(...cols.map(c => c.h)), cols, tier });
            }
        }
        return out;
    }

    // A position no arrangement holds: its blocks down columns of
    // PULL_COL_W, split where a column ends, as many columns as the sheet
    // has; what is left comes back as `rest` for the next sheet, laid out
    // at that width.
    _bPullCut(blocks, colH, availW) {
        const colW = Math.min(availW, Math.max(...blocks.map(b => (b.make ? b.wTight : (b.fixedW || PULL_COL_W)))));
        const across = Math.max(1, Math.floor((availW + COL_GAP) / (colW + COL_GAP)));
        const pack = this._bPack(blocks.map(b => (b.make ? { lines: b.make(colW) } : b)), colH, across);
        const cols = pack.cols.map(c => ({ w: colW, h: c.h, items: c.items }));
        return { option: { w: cols.length * colW + (cols.length - 1) * COL_GAP,
                           h: Math.max(0, ...cols.map(c => c.h)), cols },
                 rest: pack.rest.map(r => ({ ...r, fixedW: colW })) };
    }

    // The sheet's arrangement: for each height the columns might reach, every
    // position at its narrowest arrangement that stays under it; of those,
    // the one that prints largest (_bFillScale), and among any within 2 %
    // of that, the one that spreads widest across the sheet. Arrangements
    // whose columns are all at their natural width - no label list or
    // hardware detail wrapped - win wherever they print at least
    // PULL_WHOLE_KEEP of the largest any arrangement could; else ones with
    // every heading in full wherever the sheet holds them; else the
    // narrow columns.
    //   { picks: [arrangement per position], scale, extent }
    _bPullSpread(book, placed) {
        const da = book.geo.da;
        const choose = (tier) => {
            const opts = placed.map(p => p.options.filter(o => o.tier >= tier));
            if (opts.some(os => !os.length)) return null;
            const heights = [...new Set(opts.flat().map(o => o.h))].sort((a, b) => a - b);
            const cands = [];
            for (const top of heights) {
                const picks = [];
                for (const os of opts) {
                    let o = null;
                    for (const x of os) {
                        if (x.h <= top && (!o || x.w < o.w || (x.w === o.w && x.h < o.h))) o = x;
                    }
                    if (!o) break;
                    picks.push(o);
                }
                if (picks.length !== placed.length) continue;
                const w = picks.reduce((s, o) => s + o.w, 0) + (picks.length - 1) * COL_GAP;
                if (w > da.w) continue;
                const extent = { w, h: GROUP_H + Math.max(...picks.map(o => o.h)) };
                cands.push({ picks, extent, scale: this._bFillScale(book, extent) });
            }
            if (!cands.length) return null;
            const best = Math.max(...cands.map(c => c.scale));
            const span = (c) => c.extent.w * c.scale;
            return cands.filter(c => c.scale >= best / 1.02)
                .reduce((a, c) => (span(c) > span(a) + 0.5
                    || (Math.abs(span(c) - span(a)) <= 0.5 && c.scale > a.scale) ? c : a));
        };
        const any = choose(0);
        const whole = choose(2);
        if (whole && any && whole.scale >= any.scale * PULL_WHOLE_KEEP) return whole;
        return choose(1) || any;
    }

    _bPullBlocks(book, pos, members) {
        const list = book.list;
        const tick = { title: '', w: 0.28, tick: true };
        const cableCols = this._bPullCableCols();
        const cableRows = (side) => (pos.rows || []).filter(r => (r.side || 'power') === side)
            .map(r => ({ cells: ['', ...this._bPullCableCells(r), this._bQty(r.qty), r.label || ''] }));
        const blocks = [];
        const power = cableRows('power');
        blocks.push(this._bPullBlock(book, { title: _t('Power cables'), cols: cableCols,
            rows: power.length ? power : [{ cells: ['', _t('none'), '', '', ''] }] }));
        const data = cableRows('data');
        blocks.push(this._bPullBlock(book, { title: _t('Data cables'), cols: cableCols,
            rows: data.length ? data : [{ cells: ['', _t('none'), '', '', ''] }] }));
        // Header and footer bars (Header/Footer tab): their own tables, and only where this
        // position has any - a show with no rigging prints exactly what it did.
        const rigging = (pos.rows || []).filter(r => r.side === 'rigging');
        for (const [title, word] of [[_t('Header bars'), 'Header'], [_t('Footer bars'), 'Footer']]) {
            const rows = rigging.filter(r => String(r.type || '').startsWith(word))
                .map(r => ({ cells: ['', this._bType(r.type), r.length || '', this._bQty(r.qty), r.label || ''] }));
            if (rows.length) blocks.push(this._bPullBlock(book, { title, cols: cableCols, rows }));
        }
        // Hardware: the socas, the distros, the cards these screens hang on.
        const hw = [];
        const seenBox = new Set(), seenDistro = new Set(), seenCard = new Set();
        for (const layer of members) {
            const scr = list.byScreen[layer.id];
            for (const box of (scr && scr.boxes) || []) {
                if (seenBox.has(box.key)) continue;
                seenBox.add(box.key);
                hw.push({ cells: ['', box.name, [(box.kind === 'direct' && box.cable) || box.type || _t('no distro'),
                    box.homeRun ? this.pullLengthText(box.homeRun, this.pullHomeRunKind(box)) : _t('no length')].join(' · ')] });
                if (box.distroId && !seenDistro.has(box.distroId)) {
                    seenDistro.add(box.distroId);
                    const d = (this.getDistros ? this.getDistros() : []).find(x => x.id === box.distroId);
                    if (d) hw.push({ cells: ['', this.distroLabel(d), `${_t('distro')} · ${this._bDistroRatingText(d)}`] });
                }
            }
            const asg = ((this._assignment && this._assignment.screens) || [])
                .find(s => String(s.layerId) === String(layer.id));
            // The cards the screen's ports land on, each followed by the
            // card its returns land on: a 1:1 backup card is a card in the
            // rack to pull like any other (cardIds holds the primaries).
            const cardIds = [];
            for (const cid of (asg && asg.cardIds) || []) {
                cardIds.push(cid);
                for (const p of (asg && asg.ports) || []) {
                    if (!p || p.cardId !== cid) continue;
                    const home = this._bPortHome(cid, p.port);
                    const back = home && home.port && home.port.backedBy;
                    if (back && back.cardId && !cardIds.includes(back.cardId)) cardIds.push(back.cardId);
                }
            }
            for (const cid of cardIds) {
                if (seenCard.has(cid)) continue;
                seenCard.add(cid);
                const home = this._bPortHome(cid, 0);
                if (!home) continue;
                // A card on a card-based processor is gear: its model is
                // its DETAIL ("H9 Card 1 | H_16xRJ45+2xfiber").
                const detail = this.procIsCardBased(home.proc) || home.named ? home.card.deviceName : '';
                hw.push({ cells: ['', home.unitTitle, detail || ''] });
            }
        }
        // in the order the pull sheet's other tables run, by their first
        // column read naturally (_pullSortRows: "SR2" before "SR10") - they
        // came screen by screen, so a second screen's multi printed after
        // the first screen's cards (QA 1.7.0: SR1-SR4, SR, the cards, SR5)
        const natural = typeof this._pullNaturalCompare === 'function'
            ? (a, b) => this._pullNaturalCompare(a, b)
            : (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
        hw.sort((a, b) => natural(a.cells[1], b.cells[1]));
        blocks.push(this._bPullBlock(book, {
            title: _t('Hardware'),
            cols: [tick, { title: _t('item'), w: 1.2 }, { title: _t('detail'), w: 2, list: true }],
            rows: hw.length ? hw : [{ cells: ['', _t('none'), ''] }],
        }));
        // Panels (owner, 2026-10-22): the position's panel rows as the pull
        // sheet has them - one per type, the screens in the label - beside
        // the hardware. Every one is EA, so no length column. A position
        // with no screen of its own has none and no block.
        const panelRows = (pos.rows || []).filter(r => r.side === 'panel')
            .map(r => ({ cells: ['', this._bType(r.type), this._bQty(r.qty), r.label || ''] }));
        if (panelRows.length) {
            blocks.push(this._bPullBlock(book, {
                title: _t('Panels'),
                cols: [tick, { title: _t('panel'), w: 1.5, lend: true, list: 2, words: true, asksWhole: true },
                       { title: _t('qty'), w: 0.5, align: 'right', lend: true },
                       { title: _t('label'), w: 1.4, list: true }],
                rows: panelRows,
            }));
        }
        // Screens with their gang counts - named as the set prints them,
        // each SIDE by its own tab (owner, 2026-10-01: "Depends on if it is
        // power or data and on if grouped or screen group"). A group routed
        // as one and printed as the group on a side has ONE line carrying
        // that side's figures - the circuits and shared circuits for Power,
        // the ports for Data - every member's summed; printed by screens,
        // a line per member carrying them, each counting what its own sheet
        // lists (a crossing circuit or port on each member it touches). So
        // Power on Group with Data on Screens is one power line for the
        // group and a data line per member; Group on both, one line. The
        // group's line leaves SIZE and PANELS to the member lines where
        // there are any, so no cabinet is counted twice.
        // A side not routed as one reads each member's own.
        // 4fers and wider (a circuit split into its own columns) ride in
        // `wider`, keyed by their ways (app-pull-list.js).
        const gangText = (g) => [g.twofer ? `${g.twofer}× 2fer` : '', g.threefer ? `${g.threefer}× 3fer` : '',
            ...Object.keys(g.wider || {}).map(Number).sort((a, b) => a - b)
                .map(w => (g.wider[w] ? `${g.wider[w]}× ${w}fer` : ''))]
            .filter(Boolean).join(', ');
        const addWider = (into, from) => Object.keys((from && from.wider) || {}).forEach(w => {
            into.wider = into.wider || {};
            into.wider[w] = (into.wider[w] || 0) + from.wider[w];
        });
        const own = (layer) => {
            const scr = list.byScreen[layer.id] || { boxes: [], ports: [], gangs: {} };
            return { circuits: (scr.boxes || []).reduce((a, b) => a + (b.circuits || []).length, 0),
                     ports: (scr.ports || []).length, gangs: scr.gangs || {},
                     panels: (layer.panels || []).filter(p => p && !p.blank && !p.hidden).length };
        };
        // A member's figures on a side printed by screens: what its sheet lists.
        const listed = (gp, layer) => {
            const s = this._bMemberSubject(gp, layer);
            const units = this._bSubjectBoxes(book, s);
            const gangs = { twofer: 0, threefer: 0 };
            for (const u of units) {
                const byNum = new Map(((typeof this.screenCircuits === 'function') ? this.screenCircuits(u.carrier) : [])
                    .map(c => [c.num, c]));
                for (const c of u.box.circuits || []) {
                    const ways = ((byNum.get(c.num) || {}).runIds || []).length;
                    if (ways === 2) gangs.twofer++;
                    else if (ways === 3) gangs.threefer++;
                    else if (ways > 3) addWider(gangs, { wider: { [ways]: 1 } });
                    // a breakout box's own 2fer counts too (app-box-power.js)
                    if (typeof this.boxPowerExtraTwofers === 'function') {
                        gangs.twofer += this.boxPowerExtraTwofers(u.carrier, c.num).length;
                    }
                }
            }
            return { circuits: units.reduce((a, u) => a + (u.box.circuits || []).length, 0),
                     ports: this._bSubjectRuns(s).length, gangs };
        };
        const screens = [];
        const rowed = new Set();
        for (const layer of members) {
            const gp = this._bGroupPlanOf(book, layer);
            if (!gp) {
                const f = own(layer);
                screens.push({ cells: ['', layer.name, `${layer.columns} × ${layer.rows}`, String(f.panels),
                                       String(f.circuits), String(f.ports), gangText(f.gangs)] });
                continue;
            }
            if (rowed.has(gp.id)) continue;
            rowed.add(gp.id);
            const here = gp.members.filter(m => members.includes(m));
            const fs = gp.members.map(own);
            const sum = (k) => fs.reduce((a, f) => a + f[k], 0);
            const groupGangs = { twofer: fs.reduce((a, f) => a + (f.gangs.twofer || 0), 0),
                                 threefer: fs.reduce((a, f) => a + (f.gangs.threefer || 0), 0) };
            fs.forEach(f => addWider(groupGangs, f.gangs));
            const pGroup = gp.mode.power === 'group', dGroup = gp.mode.data === 'group';
            const size = gp.members.map(m => `${m.columns} × ${m.rows}`).join(' + ');
            if (pGroup && dGroup) {
                screens.push({ cells: ['', gp.name, size, String(sum('panels')), String(sum('circuits')),
                                       String(sum('ports')), gangText(groupGangs)] });
                continue;
            }
            if (pGroup || dGroup) {
                screens.push({ cells: ['', gp.name, '', '',
                                       pGroup ? String(sum('circuits')) : '',
                                       dGroup ? String(sum('ports')) : '',
                                       pGroup ? gangText(groupGangs) : ''] });
            }
            for (const m of here) {
                const o = own(m);
                const mine = (gp.mode.power === 'screens' || gp.mode.data === 'screens') ? listed(gp, m) : null;
                const circuits = pGroup ? '' : String(gp.mode.power === 'screens' ? mine.circuits : o.circuits);
                const ports = dGroup ? '' : String(gp.mode.data === 'screens' ? mine.ports : o.ports);
                const gangs = pGroup ? '' : gangText(gp.mode.power === 'screens' ? mine.gangs : o.gangs);
                screens.push({ cells: ['', m.name, `${m.columns} × ${m.rows}`, String(o.panels),
                                       circuits, ports, gangs] });
            }
        }
        blocks.push(this._bPullBlock(book, {
            title: _t('Screens'),
            cols: [tick, { title: _t('screen'), w: 1.3 }, { title: _t('size'), w: 0.7 },
                   { title: _t('panels'), w: 0.6, align: 'right' }, { title: _t('circuits'), w: 0.6, align: 'right' },
                   { title: _t('ports'), w: 0.5, align: 'right' }, { title: _t('shared'), w: 0.9 }],
            rows: screens,
            // Seven columns: the sheet gives the table the width its
            // headings and cells need whole (_bPullBlock - "CIRCU…" in the
            // old narrow column, 2026-10-18), and never less than holds
            // every heading at its size (its `wTight`); a cell wraps
            // rather than shrinking.
        }));
        return blocks;
    }

    // ---- hardware sheets (4.n) ----------------------------------------------

    // The distros side by side on their sheets, then the processors the
    // same way with the show's pull list beside them where there is room
    // (on the right), else on its own; each subject a titled column, the
    // sheet named by what it carries - "DISTROS · SR, SL", "PROCESSORS ·
    // H9 · PULL LIST", "PULL LIST · ALL POSITIONS".
    _bHardwareSheets(book, groups) {
        const list = (gs, kind) => this._bContNames(gs.filter(g => g.kind === kind));
        const count = (gs, kind) => gs.filter(g => g.kind === kind).length;
        const titles = (word, names) => ({ title: `${word} - ${names}`, sheetTitle: `${word.toUpperCase()} · ${names}` });
        const spec = {
            page: (gs) => {
                const distros = list(gs, 'distro'), procs = list(gs, 'processor');
                const services = list(gs, 'service');
                const totals = gs.some(g => g.kind === 'totals');
                if (services) {
                    return { kind: 'service', ...titles(_tn('Service', 'Services', count(gs, 'service')), services), subject: services };
                }
                if (distros) {
                    return { kind: 'distro', ...titles(_tn('Distro', 'Distros', count(gs, 'distro')), distros), subject: distros };
                }
                if (procs) {
                    const page = titles(_tn('Processor', 'Processors', count(gs, 'processor')), procs);
                    const also = totals ? ` · ${_t('Pull list')}` : '';
                    return { kind: 'processor', title: page.title + also, sheetTitle: page.sheetTitle + also.toUpperCase(),
                             subject: procs };
                }
                return { kind: 'totals', title: `${_t('Pull list')} - ${_t('all positions')}`,
                         sheetTitle: `${_t('Pull list')} · ${_t('all positions')}`.toUpperCase(),
                         subject: _t('All positions') };
            },
        };
        // (a sheet's unit in the show's page order: its first subject, _bUnitOf)
        const titled = spec.page;
        spec.page = (gs) => ({ ...titled(gs), unit: `${gs[0].kind}:${gs[0].id != null ? gs[0].id : gs[0].name}` });
        this._bColumnSheets(book, spec, groups.filter(g => g.kind === 'service'));
        this._bColumnSheets(book, spec, groups.filter(g => g.kind === 'distro'));
        this._bColumnSheets(book, spec, groups.filter(g => g.kind !== 'distro' && g.kind !== 'service'));
    }

    // A SERVICE's column (2026-10-20, app-services.js): its distros with
    // their ratings and their leg loads, the leg totals as the service's
    // last row, then the service's own block - its size, the ratings added
    // up against it, its load against its limit (OVER named per leg) and
    // its imbalance. House power is not pulled, so no pull list. Null for
    // a service none of whose distros prints.
    _bServiceGroup(book, s) {
        let load = this.getServiceLoads().find(x => x.id === s.id);
        if (!load) return null;
        const names = load.legs ? (load.legs.names || []) : [];
        const amps = (L) => names.length
            ? names.map(k => this._bNum(L && L.legs ? L.legs[k].amps : 0, 1))
            : [this._bNum(L ? L.amps : 0, 1)];
        // a distro fed thru another counts here (thru loads, 2026-10-21)
        // and says which one it is fed thru. A distro with nothing at all
        // is off this sheet too (owner, 2026-10-23): no row, its rating
        // not in the total, not in the count - it carries no load, so the
        // legs are unchanged.
        const printed = load.distros.filter(r => this._bDistroPrints(r.distro));
        // A SERVICE WITH NO DISTRO THAT PRINTS is off the binder (owner,
        // 2026-10-23: "empty services shouldn't print really"): no Service
        // sheet, so no number, no CONTENTS line - the 4.n sheets after it
        // close up.
        if (!printed.length) return null;
        if (printed.length !== load.distros.length) {
            // the ratings ON the service: a distro thru another is not (_serviceLoad)
            const ratingSum = printed.filter(r => !r.thru)
                .reduce((t, r) => t + (Number(r.distro.ratingA) || 0), 0);
            load = { ...load, distros: printed, ratingSum,
                     ratingsOver: load.ratingA > 0 && ratingSum > load.ratingA + 1e-9 };
        }
        const rows = load.distros.map(({ distro: d, load: L, thru }) => ({
            cells: [thru ? `${this.distroLabel(d)} · ${_t('thru {name}', { name: this.distroLabel(thru) })}` : this.distroLabel(d),
                    `${this._bNum(d.ratingA, 0)} A`, ...amps(L)],
        }));
        if (rows.length) {
            rows.push({ cells: [_t('total'), `${this._bNum(load.ratingSum, 0)} A`,
                                ...(names.length ? names.map(k => this._bNum(load.legs[k].amps, 1))
                                    : [this._bNum(load.amps, 1)])] });
        }
        const legCols = names.length
            ? names.map(k => ({ title: this.distroLegLabel(s, k), w: 0.6, align: 'right' }))
            : [{ title: _t('amps'), w: 0.7, align: 'right' }];
        const blocks = [];
        blocks.push({ lines: this._bTableLines(book, {
            title: _tn('{n} distro', '{n} distros', load.distros.length),
            cols: [{ title: _t('distro'), w: 1.1, list: 2 }, { title: _t('rating'), w: 0.7, align: 'right' }, ...legCols],
            rows: rows.length ? rows : [{ cells: [_t('none'), '', ...legCols.map(() => '')] }],
        }) });
        const rule = this.distroMainLimit(s);
        const pairs = [[_t('Rating'), `${this.serviceSizeText(s)}${rule.main100 ? ` · ${_t('100% rated')}` : ''}`]];
        // a plain fact: ratings past the service are no problem while the
        // load is under its limit (owner, 2026-11-03)
        pairs.push([_t('Distros'), _t('ratings {sum} A on {rating} A',
                                      { sum: this._bNum(load.ratingSum, 0), rating: this._bNum(load.ratingA, 0) })]);
        if (load.distros.length) {
            pairs.push([_tc('Load', 'power'), this._bDistroLoadText(s, load)]);
            if (load.legs) pairs.push([_t('Imbalance'), `${this._bNum(load.imbalancePct, 1)}%`]);
        }
        blocks.push({ lines: this._bKvLines(book, _t('Service'), pairs) });
        return { kind: 'service', id: s.id, name: s.name || s.id, blocks };
    }

    // A distro's column: its units, SERVICE, its pull list; null where it
    // has nothing.
    _bDistroGroup(book, d) {
        const load = (typeof this.getDistroLoads === 'function')
            ? this.getDistroLoads().find(x => x.id === d.id) : null;
        const numbers = (typeof this._distroMultiNumbers === 'function') ? this._distroMultiNumbers(d.id) : new Map();
        const boxes = [];
        const byType = new Map();       // type name -> how many on this distro
        let allCircuits = 0;
        // each box by its own name, as the pull sheet says it (2026-10-21)
        const labels = typeof this.distroBoxLabels === 'function' ? this.distroBoxLabels() : new Map();
        // A Soca two-fer's legs sit together, leg B right after leg A, the
        // splitter's own line before them (app-soca-twofer.js).
        const twOf = (n) => (typeof this.twoferOf === 'function' ? this.twoferOf(d, n) : null);
        const place = (n) => { const tw = twOf(n); return tw ? tw.output + (tw.leg === 'B' ? 0.5 : 0) : n; };
        const twSaid = new Set();
        const onMulti = new Set();      // the multis with a box on an open circuit
        for (const number of [...numbers.keys()].sort((a, b) => place(a) - place(b))) {
            // A hidden screen is off the binder everywhere (owner,
            // 2026-10-23): its multis are not this distro's boxes, and a
            // box on hidden screens only is not listed - the table, its
            // counts and Circuits read what the pull sheet pulls.
            const members = (numbers.get(number) || []).filter(m => this._bShownScreen(book.layers.get(String(m.layerId))));
            if (!members.length) continue;
            const typed = this.distroBoxType(d, number, members).type;
            if (typed) byType.set(typed.name, (byType.get(typed.name) || 0) + 1);
            let homeRun = null, circuits = 0, amps = 0;
            let lone = null;    // { layer, circuit } of the last circuit seen
            const names = [];
            for (const m of members) {
                const layer = book.layers.get(String(m.layerId));
                if (!layer) continue;
                // a wall printed as its group on Power is named by the
                // group, the way its Power sheet is (2026-10-01)
                const gp = this._bGroupPlanOf(book, layer);
                // (a screen with two multis on this one box - its circuits
                // on both - is named once: "SR - MAIN + SR - MAIN", QA 1.6.0)
                const said = gp && gp.mode.power === 'group' ? gp.name : layer.name;
                if (!names.includes(said)) names.push(said);
                const s = this.getSocaPlan(layer).find(x => x.soca === m.soca);
                if (!s) continue;
                if (!homeRun) homeRun = this.parseCableLength(s.length);
                circuits += (s.legs || []).length;
                // each circuit at the figure it counts at in the distro's
                // Load line beside it: its average where it reads at
                // average (owner, 2026-12-14 and 2026-12-17; paper has no
                // hover, so no max here)
                amps += (s.legs || []).reduce((a, l) => a + (typeof this.circuitReadAmps === 'function'
                    ? this.circuitReadAmps(l.amps, l.ampsAvg, l.readsAvg) : (Number(l.amps) || 0)), 0);
                if ((s.legs || []).length) lone = { layer, circuit: s.legs[0].circuit };
            }
            // A DIRECT output with one circuit on it has ONE cable, distro
            // to screen - the circuit's own when typed, else the home run -
            // read through the helper the map's tag and the pull sheet use,
            // so this table never contradicts them. A crowded output (the
            // flagged error state) keeps the output's home run.
            const fbox = typeof this.faceBox === 'function' ? this.faceBox(d, number) : null;
            // Its TYPE is that cable too (2026-10-21): "Edison → TRUE1".
            let typeText = typed ? typed.name : '';
            if (fbox && fbox.kind === 'direct' && circuits === 1 && lone) {
                const one = this.directCircuitCable(lone.layer, lone.circuit);
                homeRun = one ? one.ft : null;
                typeText = one ? one.name : this.directCableType(fbox.conn.cable, lone.layer);
            }
            // the breakout boxes on its open circuits, a circuit each, in
            // the multi's own figures (owner, 2026-12-15); their rows below
            // say which
            const fed = typeof this.boxPowerOnOutput === 'function' ? this.boxPowerOnOutput(d, number) : [];
            circuits += fed.length;
            amps += fed.reduce((t, f) => t + f.amps, 0);
            if (fed.length) onMulti.add(Number(number));
            allCircuits += circuits;
            const tw = twOf(number);
            if (tw && !twSaid.has(tw.output)) {
                twSaid.add(tw.output);
                const ft = this.twoferHomeRunFt(d, tw.output);
                boxes.push({ cells: [this.twoferName(d, tw.output), _t('Soca two-fer'),
                                     ft ? this.pullLengthText(ft, 'multi') : _t('no length'), '', '', ''] });
            }
            boxes.push({ cells: [labels.get(`${d.id}|${number}`) || `${this.distroLabel(d)} ${number}`, typeText,
                                 homeRun ? this.pullLengthText(homeRun,
                                     this.pullHomeRunKind(fbox || (typed ? { typeId: typed.id } : null))) : _t('no length'),
                                 names.join(' + '), String(circuits), this._bNum(amps, 1)] });
        }
        // A breakout box fed straight off an output (app-box-power.js): its
        // own row, the box named in full where a screen would be. On a multi
        // listed above, whose row counts it already, its amps stand with its
        // name and the two figure columns stay blank. Each box chained after
        // it is a row under that one with its own link's cable.
        let fedBoxes = 0;
        // A box plugged straight in has no cable, so neither cell.
        const nameOf = (cable) => (cable && !cable.direct ? cable.name : '');
        const lengthOf = (cable) => (cable && cable.ft != null ? this.pullLengthText(cable.ft, 'circuit')
            : (cable && cable.bad ? _t('length unreadable') : (cable && cable.direct ? '' : _t('no length'))));
        if (typeof this.boxPowerOnDistros === 'function') {
            for (const p of this.boxPowerOnDistros().filter(x => String(x.d.id) === String(d.id))
                .sort((a, b) => Number(a.at.number) - Number(b.at.number) || Number(a.at.tail) - Number(b.at.tail))) {
                // its output (and circuit), as the box's own words say it
                const name = this.boxPowerWhereText(p.head);
                const cable = this.boxPowerCable(p.head.box.id);
                const watts = this._boxPowerChainWatts(p.chain, p.volts);
                const counted = onMulti.has(Number(p.at.number));
                const a = this._bNum(p.volts > 0 ? watts / p.volts : 0, 1);
                boxes.push({ cells: [name, nameOf(cable), lengthOf(cable),
                                     _t('breakout box {name}', { name: p.chain.map(e => this.boxPowerTitle(e.box)).join(' + ') })
                                         + (counted ? ` · ${a} A` : ''),
                                     counted ? '' : '1', counted ? '' : a] });
                for (const row of this._boxPowerRowsOf(p, '').slice(1)) {
                    const link = this.boxPowerCable(row.entry.box.id);
                    boxes.push({ cells: [this.boxPowerTitle(row.entry.box), nameOf(link), lengthOf(link),
                                         row.where, '', ''] });
                }
                if (!counted) allCircuits += 1;
                fedBoxes += p.chain.length;
            }
        }
        // The table is named by what it lists - "4 Multi 208 · 1 L21-30" -
        // the units by their types, no generic noun (2026-09-07, "no need
        // to call it a breakout").
        const counts = [...[...byType.entries()].map(([name, n]) => `${n} ${name}`),
                        ...(fedBoxes ? [_tn('{n} breakout box', '{n} breakout boxes', fedBoxes)] : [])].join(' · ')
            || _t('nothing on this distro');
        // A distro with nothing at all is off the binder, the way it is off
        // the pull sheet (owner, 2026-10-22): nothing plugged into it, no
        // distro fed thru it, no feeder set (_bDistroPrints).
        if (!boxes.length && !this._bDistroPrints(d)) return null;
        if (!boxes.length && !load) return null;
        return { kind: 'distro', id: d.id, name: this.distroLabel(d), blocks: this._bDistroBlocks(book, d, load, boxes, counts, allCircuits) };
    }

    // A screen the binder prints: a visible screen layer (_pullScreens).
    _bShownScreen(layer) {
        return !!layer && (layer.type || 'screen') === 'screen' && layer.visible !== false;
    }

    // DOES THIS DISTRO PRINT? The pull sheet's test (buildPullList), one
    // for every sheet that names distros - its own sheet, the Service
    // sheet's rows and ratings, the Overview's count: a screen that prints
    // is plugged into it or into a distro powered thru it. A distro feeding
    // no screens - none at all or hidden ones only - is off the binder, its
    // Power in set or not (owner, 2026-11-17: "processor with no screens
    // doesnt print and same with a distro"; _pullDistroOffPaper).
    _bDistroPrints(d) {
        return !!d && !this._pullDistroOffPaper(d);
    }

    _bDistroBlocks(book, d, load, boxes, counts, allCircuits) {
        const blocks = [];
        blocks.push({ lines: this._bTableLines(book, {
            title: counts,
            // TYPE and HOME RUN hold "Multi 208" and "no length" whole
            // where there is room, else wrap at their words. NAME prints a box's
            // name whole ("DISTRO 1-1", "SR DISTRO B" - owner, 2026-10-21):
            // its width taken from SCREENS, and a name longer than that
            // wraps at its spaces rather than being cut.
            cols: [{ title: _t('name'), w: 1.3, list: 2, words: true, asksWhole: true }, { title: _tc('type', 'kind'), w: 1.05 },
                   { title: _t('home run'), w: 0.95 },
                   { title: _t('screens'), w: 1.1 }, { title: _t('circuits'), w: 0.8, align: 'right' },
                   { title: _t('amps'), w: 0.7, align: 'right' }],
            rows: boxes.length ? boxes : [{ cells: [_t('none'), '', '', '', '', ''] }],
        }) });
        const pairs = [[_t('Rating'), this._bDistroRatingText(d)]];
        // The service it is fed from (2026-10-20, app-services.js).
        // Its feeder once one is set (2026-10-21): where from - the service
        // or the distro it is fed thru from - and the cable, "400 A cam set
        // 100'".
        const svc = typeof this.distroService === 'function' ? this.distroService(d) : null;
        const feeder = typeof this.distroFeeder === 'function' ? this.distroFeeder(d) : null;
        if (feeder && feeder.stored) {
            const from = this.feederSourceText(d);
            // a power in with no input type is "Power in 50'": its row
            // says Power in once - "Power in: 50'", "Power in: L21-30 50'"
            // (owner, 2026-10-22; "feeder" became "feed" 2026-11-01 and
            // "Power in" 2026-11-02, with "Fed from" now "Powered from")
            let text = this.feederText(d, !from);
            if (!from) {
                const bare = this.feederTypeOf(d).bare;
                const ft = feeder.ft ? this.cableStockText(feeder.ft, 'feeder') : _t('no length');
                text = !bare ? ft : feeder.ft ? `${bare} ${ft}` : `${bare}, ${ft}`;
            }
            pairs.push([from ? _t('Powered from') : _t('Power in'), [from, text].filter(Boolean).join(' · ')]);
        } else if (svc) pairs.push([_t('Powered from'), this.serviceLabel(svc)]);
        // The face (1.5): one line per output row, a paired row printed
        // ONCE with both connectors named.
        for (const line of this._bDistroFaceLines(d)) pairs.push([_t('Outputs'), line]);
        if (load) {
            pairs.push([_tc('Load', 'power'), this._bDistroLoadText(d, load)]);
            if (load.legs) pairs.push([_t('Imbalance'), `${this._bNum(load.imbalancePct, 1)}%`]);
            // The power in's neutral with the LED supplies' harmonics
            // (2026-11-11, app-neutral.js), where it carries any.
            if (load.neutral) {
                pairs.push([_t('Neutral'), this.distroNeutralText(d, load.neutral, x => this._bNum(x, 1))]);
            }
            // What its power in carries with the distros fed thru it (owner,
            // 2026-11-11): the tray's words, OVER where it is past the limit.
            // Only the distros thru it that print are named: one feeding no
            // screens is off the binder (owner, 2026-11-17) and draws nothing.
            const all = typeof this.getDistros === 'function' ? this.getDistros() : [];
            const thruOn = load.thru ? (load.thru.distros || [])
                .filter(x => this._bDistroPrints(all.find(y => String(y.id) === String(x.id)))) : [];
            if (thruOn.length && typeof this.distroThruText === 'function') {
                const shown = { ...load, thru: { ...load.thru, distros: thruOn, names: thruOn.map(x => x.name) } };
                pairs.push([_t('Thru load'), [this.distroThruText(shown), load.thru.over ? _t('OVER') : '',
                    load.thru.over && load.overloadAccepted ? _t('overload accepted') : ''].filter(Boolean).join(' · ')]);
            }
        }
        // A breaker larger than what its circuits feed (owner, 2026-11-11).
        if (typeof this.breakerOverChecks === 'function') {
            const mine = this.breakerOverChecks().filter(g => g.distro && g.distro.id === d.id);
            for (const text of this.breakerOverLines(mine)) pairs.push([_t('Breaker over'), text]);
        }
        // A Soca two-fer's pair past the breaker they share (2026-11-12).
        if (typeof this.twoferOverChecks === 'function') {
            for (const r of this.twoferOverChecks(d)) pairs.push([_t('Two-fer over'), r.text]);
        }
        // A multi left on a one-circuit output (a show already in that
        // state, 2026-10-18): the output's load against what it carries.
        if (typeof this._faceCrowding === 'function') {
            // A hidden screen keeps its output (the owner's ruling, round
            // 6), so a visible screen pinned onto it is crowded here as on
            // the tray and the pull sheet; the load is what the visible
            // screens draw (_faceCrowding).
            for (const all of this._faceCrowding(d)) {
                // a hidden screen's circuits are not there on paper (owner,
                // 2026-11-17): crowded only by the screens that print
                const circuits = all.members.filter(m => !m.hidden).reduce((t, m) => t + (m.legs || 0), 0);
                if (!(circuits > all.box.size)) continue;
                const cr = { ...all, circuits };
                const cap = this._crowdCapacityText(d, cr);
                pairs.push([cap ? _t('Over capacity') : _t('Crowded'),
                    [cap || _tn('{output} carries {n} circuit', '{output} carries {n} circuits', circuits,
                                { output: `${cr.where} ${cr.box.conn.short}` }),
                     _t('a multi on a one-circuit output, move it to a multi output')].join(' · ')]);
            }
        }
        // A multi box holding more circuits than its fan (round 7): two
        // multis pinned onto one box, a hidden screen's among them - the
        // tray, the checks and the pull sheet say it too (_boxOverflows).
        if (typeof this._boxOverflows === 'function') {
            for (const ov of this._boxOverflows(d)) {
                // (the circuits of the screens that print)
                const circuits = ov.members.filter(m => !m.hidden).reduce((t, m) => t + (m.legs || 0), 0);
                if (!(circuits > ov.size)) continue;
                const size = Number(ov.size);
                pairs.push([_t('Crowded'),
                    [_tn('{output} carries {n} circuit', '{output} carries {n} circuits', circuits, { output: `${ov.label} ${ov.type.name}` }),
                     size === 1 ? _t('more than the one it holds, move a multi to another output')
                         : size === 3 ? _t('more than the three it holds, move a multi to another output')
                             : size === 6 ? _t('more than the six it holds, move a multi to another output')
                                 : _t('more than the {n} it holds, move a multi to another output', { n: ov.size })].join(' · ')]);
            }
        }
        pairs.push([_t('Circuits'), boxes.length ? _t('{n} on {outputs}', { n: allCircuits, outputs: counts }) : _t('none')]);
        // "DISTRO", not "SERVICE" (owner, 2026-10-21): a SERVICE is the
        // house power now, with a sheet of its own.
        blocks.push({ lines: this._bKvLines(book, _t('Distro'), pairs) });
        const hw = (book.list.hardware || []).find(h => h.kind === 'distro' && h.id === d.id);
        blocks.push({ lines: this._bPullLines(book, _t('Pull list'), (hw && hw.rows) || []) });
        return blocks;
    }

    // THE SERVICE'S LOAD ON ONE LINE (owner, 2026-10-18): every leg's amps,
    // then on a three-phase service the total three-phase amps, the power,
    // the limit it is read against and whether it is past it -
    //   "X 87.1 · Y 81.4 · Z 81.4 A · 3φ 83.4 A · 30.0 kW · limit 80 A
    //    (80% of 100 A) · OVER on X"
    // The legs are the roll-up's own phasor figures (getDistroLoads), named
    // as the distro names them (L1/L2/L3 on an EU system); 120/240 split
    // phase prints its two legs and no three-phase figure, a single hot its
    // one figure. The three-phase total is P / (V x 1.73) at the system's
    // line-to-line voltage - 208 on 120/208, 400 on 230/400 - the formula
    // rule. The limit is 80% of the rating on a US system unless its main
    // is 100% rated, said where it is not simply the rating; OVER names
    // the leg (or legs) past it, and an accepted overload is noted beside
    // the OVER it does not hide. No percentage: the limit already says how
    // the busiest leg stands, and the rating has its own line.
    _bDistroLoadText(d, load) {
        const parts = [];
        const names = load.legs ? (load.legs.names || ['X', 'Y', 'Z']) : [];
        if (names.length) {
            parts.push(names.map(k => `${this.distroLegLabel(d, k)} ${this._bNum(load.legs[k].amps, 1)}`)
                .join(' · ') + ' A');
        } else {
            parts.push(`${this._bNum(load.amps, 1)} A`);
        }
        if (names.length === 3) {
            const sys = typeof this.distroSystem === 'function' ? this.distroSystem(d) : null;
            const vll = (sys && sys.vll) || Number(d.voltage) || 0;
            // line-to-neutral circuits at what each leg carries (owner,
            // 2026-12-03, "Match the legs": getDistroLoads amps3)
            const a3 = load.amps3 != null ? load.amps3 : (vll > 0 ? load.watts / (vll * 1.73) : 0);
            if (vll > 0) parts.push(`3φ ${this._bNum(a3, 1)} A`);
        }
        parts.push(`${this._bNum(load.watts / 1000, 1)} kW`);
        const rule = this.distroMainLimit(d);
        if (rule.pct < 1) parts.push(_t('limit {amps} A ({of})', { amps: +load.limitA.toFixed(1), of: this.distroMainLimitNote(rule) }));
        else if (rule.main100) parts.push(_t('100% rated main'));
        if (load.over) {
            const past = names.filter(k => load.legs[k].over).map(k => this.distroLegLabel(d, k));
            parts.push(past.length ? _t('OVER on {legs}', { legs: past.join(', ') }) : _t('OVER'));
            if (load.overloadAccepted) parts.push(_t('overload accepted'));
        }
        return parts.join(' · ');
    }

    // A distro's rating as the papers print it, every distro alike - an
    // old-style one (no face) included (owner, 2026-10-21): its service
    // size first, then its system, its input and its breakers (owner,
    // 2026-10-20: "it should read the service size first") - "200 A
    // service · 120/208V 3φ · 100% rated breakers". A cam input is named
    // only where it differs from the service, by its amps - "600 A
    // service · 120/208V 3φ · 400 A input"; an L21-30, CEE or Powerlock
    // input always by its name.
    _bDistroRatingText(d) {
        if (!d) return '';
        const input = this.distroInputs().find(i => i.id === d.input);
        const cam = !!(input && /^cam\d+$/.test(input.id));
        const inputText = !input ? null
            : !cam ? input.name
                : Number(input.ratingA) !== Number(d.ratingA) ? _t('{amps} A input', { amps: input.ratingA }) : null;
        return [_t('{amps} A service', { amps: d.ratingA }), this.distroSystemName(d), inputText,
                d.breakers100 && this.distroRegion(d) === 'us' ? _t('100% rated breakers') : null]
            .filter(Boolean).join(' · ');
    }

    // The face's rows, one line each: "4 × Socapex 208V · 24 circuits ·
    // 20 A"; a paired row folds into its partner's line, both connectors
    // named: "2 × Socapex 230V / 2 × Harting 16E 230V (paired) · 12
    // circuits · 16 A".
    _bDistroFaceLines(d) {
        const face = this.distroFace(d);
        if (!face) return [];
        const out = [];
        const name = (x) => {
            const i = face.rowInfo.get(x.id);
            const et = x.connector === 'edison' && typeof this.edisonRowType === 'function'
                ? ` ${this.edisonRowType(x).name}` : '';
            return `${x.count} × ${this.faceBoxType(d, i.boxes[0]).name}${et}`;
        };
        for (const r of face.rows) {
            if (r.pairedWith) continue;
            const info = face.rowInfo.get(r.id);
            const partners = face.rows.filter(x => x.pairedWith === r.id);
            const outputs = [r, ...partners].map(name).join(' / ');
            const lead = partners.length ? _t('{outputs} (paired)', { outputs }) : outputs;
            const circuits = info.conn.kind === 'direct' ? _tn('{n} direct circuit', '{n} direct circuits', info.circuits)
                : _tn('{n} circuit', '{n} circuits', info.circuits);
            out.push(`${lead} · ${circuits} · ${r.breakerA} A`);
        }
        return out;
    }

    // A pull row's CABLE and LENGTH cells on a binder table that has no
    // Notes column (the pull pages, the distro and processor Pull lists):
    // a row nobody gave a length says "no length" (its Notes say it -
    // after a " · " too, "5-wire · no length"), "—" only where the cell
    // is truly empty; and a feeder's "5-wire" rides with its type, "400 A
    // cam set · 5-wire" (owner, 2026-10-21).
    _bPullCableCells(r) {
        const notes = String((r && r.notes) || '');
        const wires = _t('5-wire');
        const carried = notes.split(/ · |; /).map(t => t.trim()).filter(t => t === wires || t === '5-wire');
        const type = [this._bType(r.type), ...carried].join(' · ');
        const length = r.length || (this.pullSaysNoLength(notes) ? _t('no length') : '');
        return [type, length];
    }

    // The pull tables' CABLE column wraps at its spaces before it is cut
    // ("powerCON Power Jump", "Edison → powerCON cable", "400 A cam set ·
    // 5-wire" - owner, 2026-10-21); on the pull pages, sized to their
    // content, it has the room to print each on one line wherever the
    // sheet holds it. A pull list holds every piece of gear (the cables, the
    // distros, the boxes, the cards), so its first column reads GEAR (owner,
    // 2026-11-02); a block of only cables keeps CABLE.
    _bPullCableCols(head = _t('cable')) {
        const tick = { title: '', w: 0.28, tick: true };
        return [tick, { title: head, w: 1.5, lend: true, list: 2, words: true, asksWhole: true },
                // LENGTH holds "no length" whole where the table has the
                // room, else on two lines - never "no len…"
                { title: _t('length'), w: 0.6, borrow: 'len', list: 2, words: true, asksWhole: true },
                { title: _t('qty'), w: 0.5, align: 'right', lend: true },
                { title: _t('label'), w: 1.4, list: true }];
    }

    _bPullLines(book, title, rows) {
        return this._bTableLines(book, {
            title,
            cols: this._bPullCableCols(_t('gear')),
            rows: rows.length ? rows.map(r => ({ cells: ['', ...this._bPullCableCells(r), this._bQty(r.qty), r.label || ''] }))
                : [{ cells: ['', _t('none'), '', '', ''] }],
        });
    }

    // A processor's column: CARDS, BREAKOUT BOXES, REDUNDANCY, SNAKES &
    // HOME RUNS, its pull list; null where it holds no card.
    _bProcessorGroup(book, proc) {
        if (this._bProcOffPaper(proc)) return null;
        const cards = (proc.slots || []).filter(s => s && s.card).map(s => ({ slot: s.index, card: s.card }));
        if (!cards.length) return null;
        const procTitle = this._bProcessorTitle(proc);
        return { kind: 'processor', id: proc.id, name: procTitle, blocks: this._bProcessorBlocks(book, proc, cards, procTitle) };
    }

    // A PROCESSOR WITH NO SCREEN THAT PRINTS is off the binder (owner,
    // 2026-11-17: "processor with no screens doesnt print"; hidden screens
    // are not there on paper) - its sheet, its backup unit's, its Fiber
    // page drawing, its Network row and the Overview's count alike.
    _bProcOffPaper(proc) {
        return typeof this._pullProcOffPaper === 'function' && this._pullProcOffPaper(proc);
    }

    // A breakout box that prints: any box of a processor that prints, but
    // one only hidden screens use ("if something is attached to only
    // hidden screens dont print it").
    _bBoxPrints(box, card, proc = null) {
        if (proc && this._bProcOffPaper(proc)) return false;
        return !(typeof this._pullHiddenOnlyBox === 'function' && this._pullHiddenOnlyBox(box, card));
    }

    // The screens on a card socket that print (_pullShownOccupants).
    _bShownOccupants(cardId, socket) {
        return typeof this._pullShownOccupants === 'function'
            ? this._pullShownOccupants(cardId, socket) : this._portOccupants(cardId, socket);
    }

    // A snake whose sockets carry screens, every one of them hidden.
    _bSnakeHiddenOnly(snake) {
        let used = false;
        for (const m of (snake && snake.members) || []) {
            const owner = typeof this._dataCableOwner === 'function' ? this._dataCableOwner(m.kind, m.id) : null;
            if (!owner || !this._portOccupants(owner.cardId, m.socket).length) continue;
            used = true;
            if (this._bShownOccupants(owner.cardId, m.socket).length) return false;
        }
        return used;
    }

    // The unit's own name, as its column and the Fiber page head it: a
    // processor nobody named whose FIXED card is its own face goes by the
    // card's name ("WALL A"), not by its model twice over. A processor
    // with slots keeps its own name - a card in it is a part, not the unit.
    _bProcessorTitle(proc) {
        const cards = (proc.slots || []).filter(s => s && s.card);
        const unit = cards.length === 1 && cards[0].card.fixed
            && typeof this.dataUnitTitle === 'function'
            ? this.dataUnitTitle(proc, cards[0].card) : null;
        return proc.name || (unit && unit.title) || proc.deviceName || proc.id;
    }

    // A processor's BACKUP UNIT as its own column (owner, 2026-09-25): "WALL
    // SR BU · backup of WALL SR Main", its cards - the main's again, slot
    // for slot, each backing up the main's - the switches it keeps of its
    // own (a HELIOS's RS12s, any box with no documented backup input),
    // and its redundancy, which is the main's. null without one.
    _bBackupUnitGroup(book, proc, mainTitle) {
        const unit = proc.backupUnit;
        if (!unit) return null;
        const cards = (proc.slots || []).filter(s => s && s.card);
        const blocks = [];
        // a box-fed card counts its boxes' sockets (_bCardPortCount)
        const count = (card) => (card.ceilingKnown || card.boxFed ? String(this._bCardPortCount(card)) : '?');
        // CARDS on a card-based processor, as it always read; a one-box
        // unit's is PROCESSOR - no slot - and an SQ200's OUTPUTS, each
        // by the name its face prints (_bUnitsTable's reading)
        const carded = this.procIsCardBased(proc);
        const oneBox = !carded && cards.every(s => this.cardIsUnitFace(proc, s.card));
        const lead = carded ? [{ title: _t('slot'), w: 0.5, align: 'right' }]
            : oneBox ? [] : [{ title: _t('output'), w: 0.6 }];
        const leadCell = (s) => (carded ? [String((s.index || 0) + 1)]
            : oneBox ? [] : [s.name || String((s.index || 0) + 1)]);
        blocks.push({ lines: this._bTableLines(book, {
            title: carded ? _t('Cards') : oneBox ? _t('Processor') : _t('Outputs'),
            cols: [...lead, { title: _t('device'), w: 1.6 },
                   { title: _t('ports'), w: 0.6, align: 'right' }, { title: _t('backs up'), w: 1.3 }],
            // each card backs up the main's card in its slot, by its name
            // or "Card 2" on a card-based processor (cardShortName)
            rows: cards.map(s => ({ cells: [...leadCell(s), s.card.deviceName, count(s.card),
                                            this.cardShortName(proc, s.card)
                                            || this.cardTypedName(proc, s.card) || mainTitle] })),
        }) });
        if ((unit.boxes || []).length) {
            blocks.push({ lines: this._bTableLines(book, {
                title: _t('Breakout boxes'),
                cols: [{ title: _t('breakout box'), w: 1.3 }, { title: _t('trunk'), w: 0.7 },
                       { title: _t('ports'), w: 0.65, align: 'right' }, { title: _t('mirrors'), w: 1.2 }],
                rows: unit.boxes.map(b => ({ cells: [b.deviceName, this.outputTitle(b.trunkTitle),
                                                     String(b.portCount || ''), b.displayTitle || b.deviceName] })),
            }) });
        }
        // its own IP (app-network.js), once any unit in the show has one
        const net = this._bProcNetworkTable(book, proc, ['bu']);
        if (net) blocks.push({ lines: net });
        // the backup inputs it feeds are in the main's Fiber connections,
        // beside the main's own (a backup is listed with its main)
        blocks.push({ lines: this._bKvLines(book, _t('Redundancy'), [
            [_t('Device'), proc.deviceName || proc.deviceId || ''],
            [_t('Redundancy'), _t("{redundancy} (the main's)", { redundancy: this._bRedundancyText(proc, false) })],
            [_t('Backs up'), mainTitle],
        ]) });
        return { kind: 'processor', id: `${proc.id}~backup`, name: `${unit.name} · ${_t('backup of {name}', { name: mainTitle })}`, blocks };
    }

    // THE PROCESSOR PAGE'S FIRST TABLE (owner, 2026-10-17: "CARD" becomes
    // "PROCESSOR" for every processor that is not card based). A card-based
    // processor (the H series, the MX2000, the MX6000 - procIsCardBased)
    // keeps CARDS exactly as it was: SLOT, CARD, DEVICE, PORTS, BACKUP. A
    // one-box unit (an SX40, an S8, a HELIOS, an MX40 Pro) has no slot and
    // no card: PROCESSOR, its DEVICE, PORTS and BACKUP on one row. A unit
    // whose named outputs each hold a unit of its own (an SQ200: OUT 1 and
    // OUT 2, a QD-S on each) reads OUTPUTS - OUTPUT as its face prints it,
    // the unit by the catalog's word ("QD 1"), DEVICE, PORTS, BACKUP.
    _bUnitsTable(proc, cards, backupOf, taken) {
        if (this.procIsCardBased(proc)) {
            return {
                title: _t('Cards'),
                cols: [{ title: _t('slot'), w: 0.5, align: 'right' }, { title: _t('card'), w: 1 }, { title: _t('device'), w: 1.6 },
                       { title: _t('ports'), w: 0.8, align: 'right' }, { title: _t('backup'), w: 1, list: true }],
                rows: cards.map(({ slot, card }) => ({ cells: [String((slot || 0) + 1), this.cardShortName(proc, card) || '',
                                                              card.deviceName, taken(card), backupOf(card)] })),
            };
        }
        if (cards.every(({ card }) => this.cardIsUnitFace(proc, card))) {
            return {
                title: _t('Processor'),
                cols: [{ title: _t('device'), w: 1.6 }, { title: _t('ports'), w: 0.8, align: 'right' },
                       { title: _t('backup'), w: 1, list: true }],
                rows: cards.map(({ card }) => ({ cells: [card.deviceName || proc.deviceName, taken(card), backupOf(card)] })),
            };
        }
        const slotName = (i) => {
            const s = (proc.slots || []).find(x => x && x.index === i);
            return (s && s.name) || String((i || 0) + 1);
        };
        return {
            title: _t('Outputs'),
            cols: [{ title: _t('output'), w: 0.6 }, { title: this._bUnitWord(proc, cards[0].card), w: 0.9 },
                   { title: _t('device'), w: 1.1 }, { title: _t('ports'), w: 0.8, align: 'right' }, { title: _t('backup'), w: 1, list: true }],
            rows: cards.map(({ slot, card }) => ({ cells: [slotName(slot),
                                                          this.cardTypedName(proc, card) || card.unitTitle || '',
                                                          card.deviceName, taken(card), backupOf(card)] })),
        };
    }

    // The Breakout boxes table's CARD / PROCESSOR cell: on a card-based
    // processor the card by name, as it always read; on a one-box unit the
    // processor's name - its model where nobody named it - never "slot 1";
    // on an SQ200 the QD-S it hangs on, "QD 1".
    _bBoxUnitCell(proc, card, nameOf) {
        if (this.procIsCardBased(proc)) return this.cardShortName(proc, card) || nameOf(card.id);
        if (this.cardIsUnitFace(proc, card)) return this.dataUnitTitle(proc, card).title;
        return this.cardTypedName(proc, card) || card.unitTitle || nameOf(card.id);
    }

    _bProcessorBlocks(book, proc, cards, procTitle) {
        // Sockets taken on the card - primaries AND the returns landing on
        // it - the same count the tray's card header reads (socketsTaken,
        // owner 2026-09-24: "11 primary and 11 redundant ... it's 22/40").
        // A socket only hidden screens are on is not counted: nothing of
        // a hidden screen prints (owner, 2026-11-17).
        const used = (cardId) => {
            const count = this.socketsTaken(cardId);
            const taken = count ? count.taken : 0;
            const occ = ((this._assignment && this._assignment.occupancy) || {})[cardId] || {};
            const hidden = Object.keys(occ).filter(k => (occ[k] || []).length
                && !this._bShownOccupants(cardId, k).length).length;
            return Math.max(0, taken - hidden);
        };
        // A card by name: its own where it is in this processor, else the
        // unit it belongs to (a 1:1 partner in ANOTHER processor - "WALL B",
        // never the raw id the sheet used to print).
        const nameOf = (cardId) => {
            const hit = cards.find(c => c.card.id === cardId);
            if (hit) return this.cardShortName(proc, hit.card) || this.cardTypedName(proc, hit.card)
                || _t('slot {n}', { n: (hit.slot || 0) + 1 });
            if (!cardId) return '';
            return this.dataUnitTitleForCard(cardId).title || cardId;
        };
        // Read per card, never per processor: under Mixed one chassis holds
        // a 1:1 pair and a card in a port shape side by side. A stored
        // partner is read only while the card is at 1:1 - the server keeps
        // a partner pick inert under a port shape, and a card switched to
        // a split must not still print its old partner - and a card that
        // is another's 1:1 backup says whose.
        // In the app's own words, never the stored id ("1to1", "halves"):
        // the card's ⚙ line "1:1, backed up by Card 2" and "backs up Card
        // 1", the tray pill's "1:1, no partner", the processor ⚙'s chips
        // "Sequential", "OPT Split", "Manual", and a pairing the device
        // fixes as its card row in the tray reads it ("Loop A to B").
        // A card whose ports a loop box backs up (a box on a copy OPT set
        // to Backup) says which box backs up which first: "CVT4K-S C-D
        // backs up CVT4K-S A-B" - the vendor's wiring, in force whatever
        // the bar says - then any shape still at work beside it.
        // A box backing up its own outputs says so: "CVT4K-S A-B backs up
        // its own outputs 1-8 on 9-16" (boxSelfBackupText), never itself
        // by name.
        const loopsOf = (card) => (typeof this._cardLoopBackups === 'function'
            ? this._cardLoopBackups(card) : [])
            .map(l => _t('{box} backs up {mains}', { box: this._bBoxTitle(l.box),
                mains: l.mains.map(m => (m === l.box ? this.boxSelfBackupText(l.box)
                    : m ? this._bBoxTitle(m) : _t('own ports'))).join(', ') }))
            .join('; ');
        const shapeOf = (card) => {
            const rshape = card.redundancyShape;
            const shape = rshape && rshape.mode;
            if (card.backupFor && card.backupFor.cardId) {
                return _t('backs up {name}', { name: nameOf(card.backupFor.cardId) });
            }
            if (!shape || shape === 'off') return '';
            // (the column says "backup" already)
            if (rshape.forced && typeof this._dockLoopText === 'function') {
                // ("Backup: A to B", under a head that says Backup)
                return this._dockLoopPairs(proc) || this._dockLoopText(proc);
            }
            if (shape === '1to1') {
                return card.backupCardId ? _t('1:1, backed up by {name}', { name: nameOf(card.backupCardId) }) : _t('1:1, no partner');
            }
            return this._redundancyShapeLabel(card, shape) || '';
        };
        // ...and only a shape at work: none, or a 1:1 still waiting on its
        // partner, says nothing beside the loop
        const idle = (card) => {
            const rs = card.redundancyShape;
            return !card.backupFor && (!rs || !rs.mode || rs.mode === 'off'
                || (!rs.forced && rs.mode === '1to1' && !card.backupCardId));
        };
        const backupOf = (card) => {
            const loops = loopsOf(card);
            if (!loops) return shapeOf(card);
            return idle(card) ? loops : `${loops}; ${shapeOf(card)}`;
        };
        const taken = (card) => `${used(card.id)} / ${this._bCardPortCount(card) != null ? this._bCardPortCount(card) : '?'}`;
        const blocks = [];
        blocks.push({ lines: this._bTableLines(book, this._bUnitsTable(proc, cards, backupOf, taken)) });
        // NETWORK: the unit's IP, subnet, gateway and note, and its backup
        // unit's, once any unit in the show has an IP (app-network.js)
        const net = this._bProcNetworkTable(book, proc, ['main', 'bu']);
        if (net) blocks.push({ lines: net });
        // The breakout boxes hanging off the cards, each with the trunk it
        // takes, the sockets it delivers and its fiber trunk (2026-09-07).
        // A LOOP's two boxes (an SX40's XD A and B) sit together, the far
        // one marked "backup of" the near one (owner, 2026-09-25: "loops are
        // seperate boxes yes but really they are paired"); each keeps its
        // own fiber.
        const boxRows = [];
        for (const { card } of cards) {
            const list = card.cvts || [];
            const fars = new Set(list.filter(b => b.backupOf && list.some(n => n.id === b.backupOf))
                .map(b => b.id));
            // A backup bound port by port (a CVT4K-S on OPT 5-6 behind two
            // CVT10s) sits after the last primary it backs up, and says
            // which ports of each it carries: "backup of CVT10 A 1-10,
            // CVT10 B 1-6 as 11-16" (boxLoopText).
            const mixed = list.filter(b => !fars.has(b.id) && b.copyRole === 'backup'
                && this.boxLoopMixed(b));
            const lastMain = (f) => {
                const ids = new Set(f.backsUpPorts.map(m => m.boxId));
                return [...list].reverse().find(b => ids.has(b.id));
            };
            const ordered = [];
            list.forEach(b => {
                if (fars.has(b.id) || mixed.includes(b)) return;
                ordered.push(b);
                list.filter(f => fars.has(f.id) && f.backupOf === b.id).forEach(f => ordered.push(f));
                mixed.filter(f => lastMain(f) === b).forEach(f => ordered.push(f));
            });
            mixed.filter(f => !ordered.includes(f)).forEach(f => ordered.push(f));
            for (const box of ordered) {
                // a box only hidden screens use is off the sheet
                if (!this._bBoxPrints(box, card)) continue;
                const near = fars.has(box.id) ? list.find(n => n.id === box.backupOf) : null;
                // ...and a box straddling a main OPT and its copy says its own
                const loop = !fars.has(box.id) && this.boxLoopMixed(box)
                    ? this.boxLoopText(box, list, b => this._bBoxTitle(b)) : '';
                const title = this._bBoxTitle(box) + (near ? ` · ${_t('backup of {name}', { name: this._bBoxTitle(near) })}` : '')
                    + (loop ? ` · ${loop}` : '');
                const fiber = this._bBoxFiberParts(box);
                const groups = this._bBoxFiberGroups(box);
                boxRows.push({ cells: [title, this._bBoxUnitCell(proc, card, nameOf), this.outputTitle(box.trunkTitle),
                                       this._bBoxFiberText(box)],
                               ...(fiber ? { parts: { 3: fiber } } : {}),
                               ...(groups ? { inputs: { 3: groups } } : {}) });
            }
        }
        if (boxRows.length) {
            // NO PORTS COLUMN (owner, 2026-10-17: "in this example we've
            // put X1 twice and I don't know that's needed"): the FIBER
            // groups name every input the box takes, and the box's count
            // is on its data sheet's band. The CARD / PROCESSOR column is
            // wide enough that its heading prints at the others' size.
            // Measured in the column the sheet gives it, as Fiber
            // connections is (_bSheetWideBlock): measured in COL_W, its
            // CARD shrank to 14 px and a strand was cut to "2 …" (QA
            // beta.5, 2026-11-03).
            const unitWord = this._bUnitWord(proc, cards[0].card);
            // (it never widens the sheet: its FIBER groups wrap their
            // labels before a column of the processor's page is lost)
            blocks.push(this._bSheetWideBlock(book, {
                title: _t('Breakout boxes'),
                // FIBER wraps at its " · " - a box with a backup link reads
                // "TAC A 9-10" over "X2 TAC B 1-2" - rather than being
                // shrunk or cut; a loop's far box wraps "loop of" the same way.
                // A box on fiber cables lists each input and its strands a
                // line each, swatched (_bBoxFiberParts), and FIBER takes the
                // larger share a strand's swatch and name need.
                // A box's name and its loop ("CVT4K-S E-F · loop of CVT10 A 1-8,
                // CVT10 B 1-8 on sockets 9-16") is one name, never a list: it
                // wraps at its words and never folds to "+2 more" (QA round 3).
                cols: [{ title: _t('breakout box'), w: 1.3, list: 2, words: true },
                       { title: unitWord, w: unitWord === _t('processor') ? 0.95 : 0.7 },
                       { title: _t('trunk'), w: 0.7 },
                       { title: _t('fiber'), w: boxRows.some(r => r.inputs || (r.parts && r.parts[3])) ? 2.4 : 1.7,
                         list: 2, parts: true, inputs: true }],
                rows: boxRows,
            }, false));
        }
        // FIBER CONNECTIONS: output by output, the cable and its strands at
        // either end (the TAC pair flipped at the box) - the rack built from
        // the page.
        const conn = this._bFiberConnectionsBlock(book, proc, procTitle || proc.name || proc.deviceName || proc.id);
        if (conn) blocks.push(conn);
        // A STRAND MAP for each fiber cable whose first link this processor
        // feeds - every strand, its box and link, "spare" where none.
        for (const map of this._bStrandMaps(proc)) blocks.push({ lines: this._bTableLines(book, map) });
        // A show past this processor's canvas is flagged on its page in the
        // tray's words (port_assignment.canvas_spans) - never changed.
        // A span that takes in a hidden screen is not printed: its line
        // would name that screen (owner, 2026-11-17).
        const spanAll = ((this._assignment && this._assignment.canvas) || {})[proc.id];
        const layersNow = (this.project && this.project.layers) || [];
        const shownNames = new Set(layersNow.filter(l => this._bShownScreen(l)).map(l => l.name));
        const hiddenNames = new Set(layersNow.filter(l => l && (l.type || 'screen') === 'screen'
            && l.visible === false && !shownNames.has(l.name)).map(l => l.name));
        const span = spanAll && (spanAll.screens || []).some(n => hiddenNames.has(Array.isArray(n) ? n[0] : n))
            ? null : spanAll;
        blocks.push({ lines: this._bKvLines(book, _t('Redundancy'), [
            [_t('Device'), proc.deviceName || proc.deviceId || ''],
            [_t('Redundancy'), this._bRedundancyText(proc)],
            ...(span && !span.fits && span.message ? [[_t('Canvas'), _tError(span, '', 'message')]] : []),
        ]) });
        // Snakes and home runs on every card and breakout box of this
        // processor. A snake is the SHOW's since 2026-09-09 ("Any sockets,
        // any device"), so it is listed ON EACH DEVICE IT TOUCHES - the
        // channels it claims are the whole loom's, and the sockets it holds
        // somewhere else are named in the same cell ("· also on CVT4K-S SR
        // B") so the count and the sockets under it always add up.
        const runs = [];
        for (const { card } of cards) {
            const owners = [{ kind: 'card', id: card.id, cardId: card.id,
                              title: this.cardShortName(proc, card) || this.cardTypedName(proc, card)
                                  || this.dataUnitTitle(proc, card).title,
                              rec: card }]
                .concat((card.cvts || []).map(c => ({
                    kind: 'cvt', id: c.id, cardId: card.id, title: this._bBoxTitle(c), rec: c })));
            for (const o of owners) {
                // Each socket by the number beside it on THIS device - a
                // box's own 1..N, never the card-wide key (dataSocketLocal).
                const local = (socket) => this.dataSocketLocal(o, socket);
                // The sockets whose run this device carries: the ones it
                // delivers, and on a loop box the backups of the ports it
                // backs up (backedBy's cvtId). A length typed on a socket
                // some other device delivers now is no run of this one.
                const mine = (socket) => {
                    const own = this._dataPortOwner(card.id, socket);
                    if (own && own.kind === o.kind && own.id === o.id) return true;
                    const port = (card.ports || []).find(p => p.number === parseInt(socket, 10));
                    const bb = port && port.backedBy;
                    return !!(o.kind === 'cvt' && bb && bb.loop && bb.cvtId === o.id);
                };
                for (const s of this.getShowSnakes()) {
                    const here = this.snakeMembersOn(s, o);
                    if (!here.length) continue;
                    // a snake only hidden screens ride is not printed
                    if (this._bSnakeHiddenOnly(s)) continue;
                    const connId = this.dataPortConnectorId({ rec: o.rec }, s.connector);
                    const away = this.snakeElsewhere(s, o)
                        .map(a => ` · ${_t('also on {names}', { names: this.dataOwnerTitle(a.owner) })}`)
                        .join('');
                    // TYPE says what the run is - snake, ext, cable - so
                    // the snake's size rides its name, "SR A · 4
                    // channel", and the word snake is not said again
                    // beside the TYPE that already says it (2026-09-12:
                    // "call it 4 channel snake", and never snake twice).
                    runs.push({ cells: [`${s.name || _t('snake')} · ${this.snakeSizeText('snake', (s.members || []).length)}`,
                                        _t('snake'),
                                        s.ft ? this.pullLengthText(s.ft, 'data') : _t('no length'),
                                        `${o.title} ${this._fmtTails(here.map(local))}`
                                        + ` · ${this.dataCableWord(connId)}`
                                        + away] });
                }
                // A socket's own entry: its home run where it is loose
                // ('cable'), its EXTENSION off the snake it rides where it
                // is snaked ('ext', the snake's name in the last column).
                // A port cable runs to the screen on its socket, so one on a
                // socket nothing is on - a primary pin or the return it
                // carries - belongs to no feed and prints nowhere (owner,
                // 2026-10-17); an older file may still hold one.
                // One with no home run typed has no row, as on the pull
                // sheet (owner, 2026-12-15: "Blank always means nothing
                // gets added").
                const occ = this._assignment && this._assignment.occupancy;
                for (const [socket, c] of Object.entries(o.rec.portCables || {}).filter(([k]) => mine(k))) {
                    const ft = this.parseCableLength(c && c.ft);
                    if (!(Number.isFinite(ft) && ft > 0)) continue;
                    // (a socket only hidden screens are on prints nothing:
                    // its length stays in the app, owner 2026-11-17)
                    if (occ && !this._bShownOccupants(card.id, socket).length) continue;
                    const connId = this.dataPortConnectorId({ rec: o.rec }, c && c.connector);
                    const snake = this.dataPortSnake(o, socket);
                    if (snake) {
                        runs.push({ cells: [`${o.title} ${local(socket)}`, _tc('ext', 'extension'), this.pullLengthText(ft, 'data'),
                                            snake.name || _t('snake')] });
                        continue;
                    }
                    runs.push({ cells: [`${o.title} ${local(socket)}`, _t('cable'), this.pullLengthText(ft, 'data'),
                                        this.dataCableWord(connId)] });
                }
                // A box backing up its OWN outputs: each backup output is
                // a cable of its own (owner, 2026-11-03), by its own
                // socket, its length under its 'r' key (backupCableKey).
                if (o.kind === 'cvt') {
                    for (const m of o.rec.backsUpPorts || []) {
                        if (m.boxId !== o.id) continue;
                        if (!occ || !this._bShownOccupants(card.id, m.number).length) continue;
                        const c = (o.rec.portCables || {})[`r${m.number}`] || null;
                        const ft = this.parseCableLength(c && c.ft);
                        if (!(Number.isFinite(ft) && ft > 0)) continue;
                        const connId = this.dataPortConnectorId({ rec: o.rec }, c && c.connector);
                        runs.push({ cells: [`${o.title} ${m.socket}`, _t('cable'), this.pullLengthText(ft, 'data'),
                                            this.dataCableWord(connId)] });
                    }
                }
            }
        }
        blocks.push({ lines: this._bTableLines(book, {
            title: _t('Snakes & home runs'),
            // RUN wraps at its " · " rather than cutting a long snake
            // name off its channels.
            cols: [{ title: _tc('run', 'cable'), w: 1, list: 2 }, { title: _tc('type', 'kind'), w: 0.6 }, { title: _t('home run'), w: 0.8 },
                   { title: _t('ports'), w: 1.6, list: true }],
            rows: runs.length ? runs : [{ cells: [_t('none'), '', '', ''] }],
        }) });
        const hw = (book.list.hardware || []).find(h => h.kind === 'processor' && h.id === proc.id);
        blocks.push({ lines: this._bPullLines(book, _t('Pull list'), (hw && hw.rows) || []) });
        return blocks;
    }

    // The strand maps a processor's page carries (2026-09-25): one table per
    // fiber cable (TAC, MTP, opticalCON) whose FIRST link - tray order, a
    // box's primaries then its backup inputs - comes off this processor.
    // A cable that also feeds boxes on other processors is mapped here only,
    // a line under its header saying "Also on" them. Columns: the strand (its
    // swatch and name) and the link - the box and its port, "USR B · X1";
    // an unused strand reads "spare".
    _bStrandMaps(proc) {
        if (typeof this.getFiberCables !== 'function') return [];
        const firsts = new Map();      // cableId -> processor id of its first link
        const procsOf = new Map();     // cableId -> [processor titles]
        const uses = new Map();        // cableId -> Map(strand -> { box, key })
        for (const { box, proc: p, card } of this._fiberAllBoxes()) {
            // a box off paper is not there: a cable on such boxes alone is
            // off, and on one shared with a box that prints its strands
            // read spare, as strands nothing uses (owner, 2026-11-17)
            if (!this._bBoxPrints(box, card, p)) continue;
            for (const key of box.fiberLinkKeys || []) {
                const link = (box.fiberLinks || {})[key];
                if (!link || !link.cable || !this.getFiberCable(link.cable)) continue;
                const m = uses.get(link.cable) || new Map();
                (link.strands || []).forEach(s => { if (!m.has(s)) m.set(s, { box, key, card }); });
                uses.set(link.cable, m);
                if (!firsts.has(link.cable)) firsts.set(link.cable, p.id);
                const names = procsOf.get(link.cable) || [];
                const title = p.name || p.deviceName || p.id;
                if (!names.includes(title)) names.push(title);
                procsOf.set(link.cable, names);
            }
        }
        const here = proc.name || proc.deviceName || proc.id;
        const out = [];
        for (const cable of this.getFiberCables()) {
            if (firsts.get(cable.id) !== proc.id) continue;
            const also = (procsOf.get(cable.id) || []).filter(t => t !== here);
            const title = this._bStrandMapTitle(cable);
            const m = uses.get(cable.id) || new Map();
            const rows = [];
            // a link with an extension at the box end notes it after the
            // port: "XD A · X1 · ext Fan-out 10'" (the Fiber connections
            // table has its two ends)
            const linkText = (who) => {
                const at = `${this._bBoxTitle(who.box)} · ${this.fiberLinkTitle(who.key, who.box)}`;
                const ext = this._bFiberExtensionParts({ link: (who.box.fiberLinks || {})[who.key], cable });
                return ext.length ? `${at} · ${ext[0].text}` : at;
            };
            // AN MTP'S FAR END (owner, 2026-11-18): the leg each strand
            // really arrives on at the breakout box, by the cable's
            // polarity, beside the strand - "1 Blue | 13 Blue/Black" on an
            // MTP-24 Type A. A count and polarity with no documented map
            // print no leg: the line under the title says to read them off
            // the cable's own map.
            const isMtp = cable.kind === 'mtp';
            const mapped = isMtp && this.fiberFarStrand(1, cable) !== null;
            // a Cat snake's channel is its bare number here, under the
            // column headed channel ("Ch 3" elsewhere)
            const snake = cable.kind === 'cat-snake';
            for (const n of this.fiberStrandPositions(cable)) {
                const who = m.get(n);
                const piece = snake ? { text: String(n), swatch: null } : this._bStrandPiece(n, cable);
                // (a strand marked bad is never a spare one)
                const bad = !snake && (cable.badStrands || []).includes(n);
                const cells = [piece.text,
                               who ? linkText(who) + (bad ? ` · ${_t('bad strand')}` : '') : bad ? _t('bad, do not use') : _t('spare'),
                               who ? this._bLinkPortsText(who.box, who.card, who.key) : ''];
                if (!mapped) {
                    rows.push({ swatch: piece.swatch, cells });
                    continue;
                }
                const leg = this._bStrandPiece(this.fiberFarStrand(n, cable), cable);
                cells.splice(1, 0, leg.text);
                rows.push({ swatch: piece.swatch, cells, parts: { 1: [{ text: leg.text, swatch: leg.swatch }] } });
            }
            const note = [also.length ? _t('Also on {names}', { names: also.join(', ') }) : '',
                          isMtp && !mapped ? _t('At the breakout box: {note}', { note: _t(MTP_SEE_MAP) }) : '']
                .filter(Boolean).join(' · ');
            // a Cat snake's map is by CHANNEL (owner, 2026-11-18)
            const unit = snake ? _t('channel') : _t('strand');
            const cols = mapped
                ? [{ title: unit, w: 1.1, swatch: true }, { title: _t('at the breakout'), w: 1.1, parts: true },
                   { title: _t('link'), w: 2 }, { title: _t('box ports'), w: 0.8 }]
                : [{ title: unit, w: 1.1, swatch: true }, { title: _t('link'), w: 2 },
                   { title: _t('box ports'), w: 0.8 }];
            out.push({ title, note, cols, rows });
        }
        return out;
    }

    // A strand map's title, on a processor's page and on the Cat snake page
    // alike: "Strand map · TAC A · TAC 24 · LC duplex · 500'", "no length"
    // where the cable has none; an MTP's polarity with its kind, since its
    // far-end legs follow it: "Strand map · MTP A · MTP 24 Type A · 300'".
    _bStrandMapTitle(cable) {
        const ft = this.parseCableLength(cable.ft);
        // a Cat snake's is its CHANNEL map, its kind and size after its name
        // and its 10G warning last: "Channel map · Cat5e snake A · 4
        // channel · 120' · Cat5e runs 98.4 ft max at 10G"
        const snake = cable.kind === 'cat-snake';
        const name = cable.name || this.fiberKindWord(cable.kind);
        return [`${snake ? _t('Channel map') : _t('Strand map')} · ${name}`,
                snake ? this.catSnakeKindText(cable, name) : this.fiberCableTypeText(cable),
                Number.isFinite(ft) && ft > 0 ? this.pullLengthText(ft, this.fiberStockKind(cable)) : _t('no length'),
                snake ? this.fiberCableOverText(cable) : '']
            .filter(Boolean).join(' · ');
    }

    // A link's EXTENSION at the box end as the binder says it, a line
    // each: its kind and length ("ext Fan-out 10'", "ext Duplex patch ·
    // no length"), its two ends ("MTP / MPO to LC duplex") where either is
    // named, then the mode of its fiber where its boxes state one. [] for a
    // link with none.
    _bFiberExtensionParts(l) {
        const ext = typeof this.fiberLinkExtension === 'function' ? this.fiberLinkExtension(l) : null;
        if (!ext) return [];
        const ft = this.parseCableLength(ext.ft);
        // (`said`: without its "ext", under a head that says so)
        const said = `${this.fiberExtensionWord(ext)} `
            + (Number.isFinite(ft) && ft > 0 ? this.pullLengthText(ft) : `· ${_t('no length')}`);
        const path = this.fiberExtensionPathText(ext, l.cable);
        // (an MTP's end with no patch cable length: the breakout alone)
        const bare = ext.mtp && !this.fiberPatchHasLength(ext);
        const out = bare ? [{ text: path, said: path, brk: true }]
            : [{ text: `${_tc('ext', 'extension')} ${said}`, said, brk: true }];
        if (path && !bare) out.push({ text: path, brk: true });
        const mode = this.fiberModeWord(this.fiberCableMode(l.cable));
        if (mode) out.push({ text: mode, brk: true, mode: true });
        return out;
    }

    // A run's MTP end AT THE PROCESSOR (owner, 2026-12-24): its patch
    // cable and the breakout it comes off, a line each, the way the box
    // end's extension reads ("Patch cable 10'", "MTP breakout to LC
    // duplex"), or the breakout alone where no length is typed: there is no
    // patch cable then (owner, 2026-12-31). [] for a run that does not start
    // on an MTP.
    _bMtpProcessorParts(l) {
        const patch = l && !l.copper && typeof this.fiberLinkProcessorPatch === 'function' ? this.fiberLinkProcessorPatch(l) : null;
        if (!patch) return [];
        const breakout = { text: this.fiberExtensionPathText(patch, patch.cable), brk: true };
        if (!this.fiberPatchHasLength(patch)) return [breakout];
        return [{ text: `${_t('Patch cable')} ${this.pullLengthText(this.parseCableLength(patch.ft))}`, brk: true }, breakout];
    }

    // A link's strands in the order they plug in AT THE BOX
    // (fiberStrandsAtBox): a TAC's duplex pair flips between its ends (the
    // box's own Fiber section reads Orange · Blue); an MTP reads the legs
    // it really delivers at its far end, by its polarity, with the same
    // flip on top unless the trunk already crossed the pair (owner,
    // 2026-11-18; mtp-polarity.js), or null where its map is not
    // documented; an opticalCON crosses inside the cable, so its box end
    // reads the stored order. The numbers, deduplicated; FIBER
    // CONNECTIONS' AT THE BREAKOUT and the wiring sheet's box both read it.
    _bStrandsAtBox(link, cable) {
        const set = [...new Set(((link && link.strands) || []).map(Number))].filter(Number.isFinite);
        return typeof this.fiberStrandsAtBox === 'function' ? this.fiberStrandsAtBox(set, cable)
            : (cable && cable.kind === 'tac' ? set.reverse() : set);
    }

    // The same as the binder prints it, each leg named and swatched
    // (_bStrandPiece, by the leg's own number at that end); an MTP with no
    // documented map for its count and polarity reads "see cable map",
    // muted, with no number made up.
    _bStrandPiecesAtBox(link, cable) {
        const legs = this._bStrandsAtBox(link, cable);
        if (legs) return legs.map(n => this._bStrandPiece(n, cable));
        return [{ text: _t(MTP_SEE_MAP), swatch: null, muted: true }];
    }

    // THE BOX'S OWN OUTPUT PORTS A LINK CARRIES (owner, 2026-10-17: the
    // strand map says which data ports each strand feeds), as the box's
    // face numbers them: every one of them on a box taking one trunk (an
    // XD on its X1 - and on its X2, the backup of the same trunk - the
    // loop's far box on trunk B the same, a CVT4K-S switched to one OPT);
    // on a box taking two, each input the outputs the resolver gave it
    // (socketNumbers beside portNumbers): a CVT4K-S's outputs are locked
    // to its inputs, so on 10-port OPTs OPT1 is 1-8 and OPT2 9-16, never
    // the OPT's 10, and on 4-port OPTs OPT1 is 1-4 and OPT2 9-12. An
    // input is told by the card's block its ports come from (the card's
    // ports per trunk), and a straddling box's backup input is its
    // backSockets after its own. '' for a card's own link (a
    // QD-S's IN 1 carries its outputs, not data ports) or where the card
    // states no ports per trunk to split by.
    _bLinkPortsText(box, card, key) {
        if (!box || box.linkHost || !box.portCount) return '';
        const n = box.portCount;
        const k = Number(String(key || '').slice(1)) || 1;
        const takes = box.trunksIn || 1;
        let lo = 1, hi = n;
        if (takes > 1) {
            const per = card && card.portsPerTrunk;
            if (!per) return '';
            const numbers = box.portNumbers || [];
            const faces = box.socketNumbers || [];
            const inputs = [];
            let block = null;
            numbers.forEach((num, i) => {
                const b = Math.floor((num - 1) / per);
                if (b !== block) { inputs.push([]); block = b; }
                inputs[inputs.length - 1].push(faces[i] != null ? faces[i] : i + 1);
            });
            const back = box.backNumbers || [];
            const backFaces = box.backSockets || [];
            if (back.length) {
                inputs.push(back.map((_, i) => (backFaces[i] != null ? backFaces[i]
                    : numbers.length + i + 1)));
            }
            const mine = inputs[k - 1];
            if (!mine || !mine.length) return '';
            lo = mine[0];
            hi = mine[mine.length - 1];
        }
        return lo === hi ? String(lo) : `${lo}-${hi}`;
    }

    // FIBER CONNECTIONS (2026-10-06): the rack built from the binder, one row
    // per fiber output of the processor - OUTPUT (the name the card's face
    // prints, card.trunkTitles; an SQ200's slot, "OUT 1", for the QD-S IN
    // link it feeds), CABLE (its kind in brackets the first time this table
    // names it), the strands AT THE PROCESSOR, then the BREAKOUT it plugs
    // into - its input on its box, "X1 on XD A" (Matt, 2026-10-06:
    // "that needs to read X1 on whatever XD"; "call it breakout") - and the
    // strands AT THE BREAKOUT, each end's strands beside the thing they plug
    // into. A link's strands are stored in the order they plug in at the
    // processor - 1 Blue · 2 Orange as the app picks them:
    //   * a TAC's duplex pair FLIPS between its ends, so AT THE BREAKOUT reads
    //     2 Orange · 1 Blue - the order the box's own Fiber section shows
    //     (Matt, 2026-10-06: the XD shows Orange · Blue); a pair rearranged
    //     on the box flips the processor side with it. A BiDi link's one
    //     strand is the same at both;
    //   * an MTP (owner, 2026-11-18) reads the legs it really delivers AT
    //     THE BREAKOUT, by its polarity - MTP-24 Type A's 1 · 2 arrive on
    //     13 and 14, and the pair is flipped there as a TAC's is, 14 · 13;
    //     a Type B or C trunk already crosses the pair, so its legs read as
    //     delivered (mtp-polarity.js). A count and polarity with no
    //     documented map read "see cable map" there, never a made-up leg;
    //   * an opticalCON crosses inside the cable: both ends read the stored
    //     order - it is shared by the strand like a TAC (owner,
    //     2026-10-08), so each link's channels are printed, then "crosses
    //     inside" at the breakout;
    //   * copper reads its run by its name (fiberLinkSummary's words,
    //     "Cat6A 1 150'"), and its kind at either end, no strands;
    //   * a box input with no cable: "no fiber picked";
    //   * an output with no box on a card that feeds boxes: "not used".
    // A box taking two trunks (a CVT4K-S) has a row per link, each on its
    // own output - OPT 1 and OPT 2. A backup processor is listed WITH its
    // main (Matt, 2026-10-06: it backs up the primary and its redundant
    // breakouts): each breakout's rows from the main, then its backup
    // inputs (X2, OPT 2, OPT 3-4, IN 2) from the backup under the SAME
    // output names - the backup mirrors the main output for output - and
    // with a backup every output is named by its processor, "S1 · trunk A"
    // and "S1 BU · trunk A". An output with nothing on it is not used on
    // either, so it is named alone. A box the backup unit twins (an RS12)
    // has no backup input and no backup row. Cards in tray order, each
    // card's outputs in order. [] where the processor feeds no box at all.
    // Rows: { cells: [output, cable, at processor, breakout, at breakout],
    // parts: { 2: [{ text, swatch }], 4: [...] } } - the strands swatched.
    _bFiberConnectionRows(proc, mainTitle) {
        if (!proc || typeof this.fiberBoxLinks !== 'function') return [];
        const main = mainTitle || proc.name || proc.deviceName || '';
        const bu = (proc.backupUnit && proc.backupUnit.name) || '';
        const named = (who, output) => (bu ? `${who} · ${output}` : output);
        const rows = [];
        const typed = new Set();
        let linked = 0;
        const unused = (output) => ({ cells: [output, _t('not used'), '', '', ''] });
        // the stored order: the order at the processor
        const strands = (link) => [...new Set(((link && link.strands) || []).map(Number))]
            .filter(Number.isFinite);
        // a strand to a line, whatever fits (2026-10-17: every row reads
        // the same, never two strands side by side), swatched as
        // _bStrandPiece has it
        const swatched = (list, cable) => list.map((n, j) => ({ ...this._bStrandPiece(n, cable), brk: j > 0 }));
        const joined = (parts) => parts.map(p => p.text).join(' · ');
        // Each linked row also carries what the Fiber pages draw from it
        // (app-binder-fiber.js), so a page can never read a link another
        // way: `link` (fiberBoxLinks' entry) and, on a fiber cable, `fiber`
        // - the strands at either end as the cells have them, whether the
        // cable crosses inside, and the extension's parts.
        const linkRow = (output, l, off = false) => {
            linked++;
            const input = _t('{input} on {box}', { input: l.title, box: this._bBoxTitle(l.box) });
            if (l.copper) {
                const ft = this.parseCableLength(l.copper.ft);
                const over = this.copperOverText(l.copper);
                const run = [this.copperLinkWords(l.copper), Number.isFinite(ft) && ft > 0 ? this.pullLengthText(ft) : '']
                    .filter(Boolean).join(' ') + (over ? ` (${over})` : '');
                // each end plugs in its kind, where a fiber's reads its strands
                const kind = l.copper.copper;
                return { cells: [output, run, kind, input, kind], link: l, fiber: null };
            }
            const cable = l.cable;
            if (!cable) return { cells: [output, _t('no fiber picked'), '', input, ''], link: l, fiber: null };
            const nameOf = (c) => {
                let name = c.name || this.fiberCableTypeText(c);
                // a Cat snake's kind and size after its name, never snake
                // twice: "Cat6A snake A (4 channel)"
                if (c.name && !typed.has(c.id)) {
                    name += ` (${this.fiberCableIsSnake(c) ? this.catSnakeKindText(c, c.name)
                        : this.fiberCableTypeText(c)})`;
                }
                // a cable nobody gave a length is flagged here as everywhere
                const cableFt = this.parseCableLength(c.ft);
                if (!(Number.isFinite(cableFt) && cableFt > 0)) name += ` · ${_t('no length')}`;
                // a Cat snake past its 10G length says so, as a Cat link does
                const over = this.fiberCableOverText(c);
                if (over) name += ` (${over})`;
                typed.add(c.id);
                return name;
            };
            // A RUN OVER BARRELS (the Fiber Plan's barrels): its cables in
            // order, "VW TRUSS (TAC 12 · LC duplex) via barrel at HL Truss
            // to TRUSS C (TAC 4 · LC duplex)", its strands at the processor
            // on its first leg; at the breakout its box leg's, as ever.
            const legs = typeof this._bfLinkLegs === 'function' ? this._bfLinkLegs(l) : [];
            const name = legs.length > 1
                ? legs.map((leg, i) => (i < legs.length - 1
                    ? _t('{cable} via barrel at {place}', { cable: nameOf(leg.cable), place: this._bfPlaceName(leg.at) || _t('its location') })
                    : nameOf(leg.cable))).reduce((from, to) => _t('{from} to {to}', { from, to }))
                : nameOf(cable);
            const set = legs.length > 1 ? legs[0].strands : strands(l.link);
            const atProcessor = off ? [] : swatched(set, legs.length > 1 ? legs[0].cable : cable);
            // only an opticalCON still says it crosses inside: an MTP
            // prints the legs it delivers (_bStrandPiecesAtBox)
            const crosses = cable.kind === 'opticalcon-duo' || cable.kind === 'opticalcon-quad';
            const atBox = crosses ? swatched(strands(l.link), cable)
                : this._bStrandPiecesAtBox(l.link, cable).map((p, j) => ({ ...p, brk: j > 0 }));
            const atInput = crosses ? atBox.concat([{ text: _t('crosses inside'), brk: true }]) : atBox.slice();
            // the link's extension sits between the trunk's end and the
            // box's port (owner, 2026-11-02), so the path says it last, at
            // the breakout: "ext Fan-out 10'" then its two ends
            const ext = this._bFiberExtensionParts(l);
            atInput.push(...ext);
            // ...and a run that starts on an MTP says its breakout and
            // patch cable at the processor the same way, after its strands
            const atOutput = off ? atProcessor : atProcessor.concat(this._bMtpProcessorParts(l));
            return { cells: [output, name, joined(atOutput), input, joined(atInput)],
                     parts: { 2: atOutput, 4: atInput }, link: l,
                     fiber: { atProcessor, atBreakout: atBox, crosses, ext } };
        };
        // output by output (Matt's option 1): the main's output, then the
        // backup's same output onto the same breakout - p1 then b1, p2
        // then b2 on a box taking two
        const both = (box, outputOf, card, output) => {
            // a box only hidden screens use is not there on paper: its
            // output reads as nothing plugged in
            if (!this._bBoxPrints(box, card)) {
                if (output != null) rows.push(unused(output));
                return;
            }
            const links = this.fiberBoxLinks(box);
            const nth = (l) => Number(l.key.slice(1)) || 0;
            const ks = [...new Set(links.map(nth))].sort((x, y) => x - y);
            for (const k of ks) {
                // (`unit`, `output`, `backup`: the processor, its output
                // and whether it is the backup one, apart, for the Fiber pages)
                // An output taken off its run on the Fiber Plan tab is not
                // used, and the run it left reads from its fiber on: no
                // output, no strand at the processor.
                const push = (l, unit, backup) => {
                    const off = !!l.cable && this.fiberOutputOff(l.link);
                    if (off) rows.push(unused(named(unit, outputOf(l))));
                    rows.push({ ...linkRow(off ? '' : named(unit, outputOf(l)), l, off),
                                unit, output: off ? '' : outputOf(l), backup, ...(off ? { off } : {}) });
                };
                links.filter(l => l.key === `p${k}`).forEach(l => push(l, main, false));
                if (bu) links.filter(l => l.key === `b${k}`).forEach(l => push(l, bu, true));
            }
        };
        const slots = (proc.slots || []).filter(Boolean);
        const hosts = slots.some(s => s.card && s.card.linkHost);
        // In a chassis of several cards each card has its own OPT 1: the
        // output is named with its card as the Breakout boxes table names
        // it ("SR · OPT 1", "Card 2 · OPT 1"); a card that is a unit of its
        // own already says it ("QD 1 A").
        const several = slots.filter(s => s.card).length > 1;
        const onCard = (slot, card, output) => {
            if (!output || !several || card.unitTitle) return output;
            const named = this.cardShortName(proc, card)
                || (typeof this.cardTypedName === 'function' ? this.cardTypedName(proc, card) : '');
            return `${named || _t('slot {n}', { n: (slot.index || 0) + 1 })} · ${output}`;
        };
        for (const slot of slots) {
            const card = slot.card;
            const slotName = slot.name || _t('Slot {n}', { n: (slot.index || 0) + 1 });
            if (!card) {
                // an SQ200's OUT with no QD-S on it
                if (hosts) rows.push(unused(slotName));
                continue;
            }
            // an SQ200's OUT onto the QD-S's IN 1, and the backup SQ200's
            // same OUT onto its IN 2
            if (card.linkHost) both(card, () => slotName, card, slotName);
            const boxes = card.cvts || [];
            if (!boxes.length) continue;
            const titles = (card.trunkTitles || []).map(t => this.outputTitle(t));
            const outputOf = (box, l) => onCard(slot, card,
                titles[(box.trunkIndex || 0) + Number(l.key.slice(1)) - 1] || this.outputTitle(box.trunkTitle));
            const onTrunk = boxes.filter(b => this.fiberBoxOnTrunk(b));
            for (let t = 0; t < titles.length; t++) {
                const covering = onTrunk.find(b => b.trunkIndex <= t && t < b.trunkIndex + (b.trunksIn || 1));
                if (!covering) { rows.push(unused(onCard(slot, card, titles[t]))); continue; }
                if (covering.trunkIndex !== t) continue;
                both(covering, l => outputOf(covering, l), card, onCard(slot, card, titles[t]));
            }
            // a box hanging past the card's trunks (an old file), or a card
            // that names none: by the box's own trunk, after the rest
            for (const box of boxes) {
                if (titles.length && onTrunk.includes(box) && box.trunkIndex < titles.length) continue;
                both(box, l => outputOf(box, l), card, null);
            }
        }
        return linked ? rows : [];
    }

    // The Fiber connections table, on the processor's page, its backup
    // processor's rows with it. null where there is nothing.
    _bFiberConnections(proc, title) {
        const rows = this._bFiberConnectionRows(proc, title);
        if (!rows.length) return null;
        const model = proc.deviceName || proc.deviceId || '';
        const bu = (proc.backupUnit && proc.backupUnit.name) || '';
        const who = bu ? _tList([title, bu]) : title;
        const name = [who, model && model !== title ? model : ''].filter(Boolean).join(' · ');
        return {
            title: `${_t('Fiber connections')} · ${name}`,
            titleShrink: true,
            // CABLE wraps between its words, the strands between strands
            // (each swatched), BREAKOUT between its words - nothing is cut.
            // A heading wraps at its words rather than widen the table
            // past the sheet's column: on a narrow sheet "AT THE
            // PROCESSOR" is the widest thing in its column.
            cols: [{ title: _t('output'), w: 0.55, list: 2 },
                   { title: _t('cable'), w: 1.1, list: 4, words: true },
                   { title: _t('at the processor'), w: 1.45, list: 3, parts: true },
                   { title: _t('breakout'), w: 1.15, list: 3, words: 'on' },
                   { title: _t('at the breakout'), w: 1.2, list: 3, parts: true }],
            rows,
        };
    }

    // The table as a block in the widest column that still puts as many
    // across the sheet as COL_W's do (900 on Tabloid, three across) - its
    // five columns of strands and boxes need the room - and wider where its
    // widest output, cable word, strand or box needs more for nothing to be
    // cut, up to the data sheet's DATA_COL_W. The block widens the sheet's
    // columns (minW), the way the Ports table does. null without one.
    _bFiberConnectionsBlock(book, proc, title) {
        const spec = this._bFiberConnections(proc, title);
        return spec ? this._bSheetWideBlock(book, spec) : null;
    }

    // A table as a block measured in the column the sheet will give it -
    // as many across the sheet as COL_W's, wider where its content needs
    // it, up to DATA_COL_W (_bFiberConnectionsBlock) - so what wraps is
    // wrapped where it is painted, and nothing shrinks. A heading asks
    // only for its widest word: it wraps before it widens the sheet's
    // columns. `grow` false: never wider than the sheet's column - what
    // does not fit there wraps.
    _bSheetWideBlock(book, spec, grow = true) {
        let need = 0;
        if (grow && book && book.measureCtx) {
            const cells = this._bColNeeds(book, spec.cols.map(c => ({ ...c, title: '' })), spec.rows, 12);
            const heads = this._bColNeeds(book, spec.cols, [], 12, false, true);
            need = cells.reduce((a, n, i) => a + Math.max(n, heads[i]), 0);
        }
        const da = book && book.geo && book.geo.da;
        const across = da ? Math.max(1, Math.floor((da.w + COL_GAP) / (COL_W + COL_GAP))) : 1;
        const fit = da ? Math.floor((da.w + COL_GAP) / across - COL_GAP) : COL_W;
        const width = Math.min(DATA_COL_W, Math.max(COL_W, fit, Math.ceil(need) + 2));
        const lines = this._bTableLines(book, { ...spec, width });
        return width > COL_W ? { minW: width, lines } : { lines };
    }

    // ---- the show's pull list (4.last) --------------------------------------

    _bTotalsGroup(book) {
        const blocks = [{ lines: this._bPullLines(book, _t('Pull list'), book.list.totals || []) }];
        const notes = (book.list.unmodelled || []).map(t => ({ cells: [t] }));
        if (notes.length) {
            blocks.push({ lines: this._bTableLines(book, { title: _t('Notes'), cols: [{ title: '', w: 1 }], rows: notes }) });
        }
        // (its unit is stored: English, _bUnitOf)
        return { kind: 'totals', id: 'All positions', name: _t('All positions'), blocks };
    }
}

for (const k of Object.getOwnPropertyNames(_Binder.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Binder.prototype, k));
    }
}

// The set's vocabulary the wiring mixin (app-binder-wiring.js) draws with -
// the same inks, type sizes and fill rules - so its sheet reads as the
// rest of the set does.
export const BINDER_STYLE = { INK, RULE, FAINT, MUTED, SZ, FILL_CAP, MAP_ZOOM_CAP, MAP_MIN_FRAC, BUBBLE_H, FONT,
                               BAND_BG, COL_W, COL_GAP, DATA_COL_W, GROUP_H, TH_H, ROW_H, LIST_H, BLOCK_GAP, SWATCH_W };
