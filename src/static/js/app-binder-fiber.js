// app-binder-fiber: the binder's FIBER pages - every fiber link of the show,
// processor to breakout box - and its CAT SNAKE page.
//
// THE FIBER PAGES (owner, 2026-12-16: "they look right", on the mockups of
// both) replace the one compact sheet that held the drawing, the strand
// maps and a pull list together (2026-11-03). They print only where a link
// of the show is on a fiber cable, right after the screens and before the
// pull sheets (series 3, app-binder.js SUBJECT), the drawings first:
//
//   a DRAWING  - one bubble per cable with its name, kind and length, and
//                every link's strand pair fanning into it from both sides:
//                PROCESSOR | OUTPUT | AT THE PROCESSOR | CABLE | AT THE
//                BREAKOUT | FAN-OUT | BREAKOUT BOX. One TAC 24 or two TAC
//                12s to a page, smaller cables together, the type the same
//                size on every one of them (_bfdPages). A link's extension
//                is the dashed line after the dot, its length over it; a
//                backup box reads "backup of XD A" and any other the
//                screens it feeds; a box and its backup share an outline.
//   a STRAND MAP - a row per strand of a cable: its color, the processor
//                and output it plugs into, TX and RX at either end with the
//                arrow the way the light travels, the breakout box, its
//                input and what it feeds. A strand nothing uses reads
//                "spare"; one in the cable's `badStrands` is struck out
//                and reads BAD. Small cables share a page.
//
// A cable that does not fit one page runs onto the next in whole links (or
// 24 strands), each page saying which part it is.
//
// RUNS OVER BARRELS (Layout View, 2026-12-19): every cable a barrel joins
// to another prints on a BARREL SHEET instead, with every run on any of
// them - the drawing with a CABLE column per leg and an AT <LOCATION>
// column between, each barrel a yellow box on its run's row - and on a
// strand map each, after the rest. Signals print on the cables they ride.
// Where the show has a barrel, the PULL LIST · FIBER sheet closes the
// pages: its fiber cables, barrels and fan-outs (fiberPickRows, whose rows
// the show pull sheet takes too).
//
// WHAT IT NO LONGER PRINTS: the fiber cables to pull. Those rows were the
// show pull list's own, which prints them still.
//
// NOTHING IS READ TWICE. Every link, strand and name comes from the rows
// the processor pages print (_bFiberConnectionRows: its cells, and the
// `link` / `fiber` / `unit` / `output` it carries for these pages), so
// they can never disagree with the processor pages.
//
// THE CAT SNAKE PAGE (owner, 2026-11-18) keeps the compact sheet: the
// drawing - a row per link, in one or two columns of processors - the
// CHANNEL MAPS and the snakes to pull. Its layout is the binder's own fill
// (_bFillScale): the drawing and the tables laid out at their base sizes,
// then scaled up as far as the sheet holds them. Every combination of one
// or two drawing columns and one to three table columns is tried, and the
// largest drawing wins. What does not fit at 1 continues on a "(cont.)"
// sheet, the drawing first.
import { LEDRasterApp } from './app-core.js';
import { BINDER_STYLE } from './app-binder.js';
import { fiberLinkLegs, fiberStrandRoles, fiberBarrelJoin, fiberSignalType } from './fiber-strands.js';

const { INK, RULE, FAINT, MUTED, SZ, FILL_CAP, BUBBLE_H, BAND_BG,
        COL_W, COL_GAP, DATA_COL_W, GROUP_H, TH_H, ROW_H, BLOCK_GAP } = BINDER_STYLE;

// ---- the Fiber pages (page px at 200 px/in) ---------------------------------

// The type: a Fiber page is read standing at a rack, so it is well over
// the tables' (SZ.cell 24 is 0.12 in).
const FZ = { title: 38, head: 22, unit: 40, model: 28, small: 22, tab: 28, strand: 28,
             cable: 40, kind: 27, length: 32, ext: 30, box: 36, note: 24, name: 30, chip: 24, bad: 31 };
// A line of type at a size.
const FL = (size) => Math.round(size * 1.18);
// The columns' headings under the page's title, and the gap under them.
const F_HEADS = 50;
const F_HEAD_GAP = 16;
// A link's row: as tall as this where the page has the room, and never
// under what its words need, F_ROW_MIN at least (twelve to a letter sheet).
const F_ROW = 157;
const F_ROW_MIN = 106;
// The gap between two cables, closed up and open.
const F_GAP = [18, 35];
// The rows a page is sized for at their full height (_bfdFrame), and the
// strands two or more cables may have between them to share a page with
// their rows closed up.
const F_PAGE_ROWS = 8;
const F_PAGE_STRANDS = 24;
// How far a name may hold a column open, tried in turn until the sheet
// prints the type at F_FULL of its size or more (_bfdFrames): a long name
// on a narrow sheet wraps before it shrinks the whole page.
const F_SQUEEZE = [1, 0.8, 0.64];
const F_FULL = 0.86;
// A plug (strands in their box): its line closed up and open, its inner
// pad, the swatch and the gap after it.
const F_STRAND_H = [38, 45];
const F_PAD = 16;
const F_SW = 29;
const F_SW_GAP = 14;
// A tab (an output, an input), and the short lead beside it.
const F_TAB_H = 56;
const F_LEAD = 16;
// The pen: outlines, tabs, the wires, the run to a breakout box.
const F_PEN = { block: 4, tab: 2.6, wire: 3.2, ext: 3.4 };
// The run of a wire between a plug and the bubble, at its shortest and as
// long as a wide sheet makes it.
const F_WIRE = [78, 250];
const F_DASH = [12, 8];
// The strand maps: a row's least height and its most, the strands a page is
// sized for, a cable's own line where several share a page and the gap over
// it, the headings, the TX / RX chips and the run between them.
const S_ROW = [45, 55];
const S_PAGE = 24;
const S_SECTION = 56;
const S_SECTION_GAP = 26;
const S_HEADS = 84;
const S_CHIP = { w: 72, both: 98, h: 37 };
const S_ARROW = 72;
// A barrel sheet's barrel: yellow, its outline dashed (gray on the press),
// and a cable's spare strands in a dashed box under the rows, its height
// and the gap under it.
const BARREL = { fill: '#fbefc4', ink: '#b08a12', text: '#6b4f00' };
const SPARE_H = 62;
const SPARE_GAP = 16;
const SPARE_INK = '#8a8a8a';
// The fiber pull list's tables: the most its type grows to on a large sheet.
const PULL_CAP = 1.6;
// A bad strand: red on a color set, ink on a black and white one.
const BAD_INK = '#b8202f';
const BAD_ROW = '#f3d6d6';
const PAIR_ROW = '#f4f4f4';

// ---- the Cat snake page -----------------------------------------------------

// The drawing's type, in page px at 200 px/in (inches, as the binder's SZ):
// a little under the tables' cell, as the mockup drew it.
const DZ = { name: 26, model: 22, small: 19, tab: 21, strand: 21, pill: 20, box: 24, note: 19 };
// A strand's line in a plug; a row is its plug's lines and ROW_PAD, never
// under two lines (a duplex pair).
const LH = 28;
const ROW_PAD = 16;
const MIN_LINES = 2;
// The gap between one processor and the next, and between the two
// drawing columns.
const PROC_GAP = 24;
const DRAW_GAP = 70;
// The tab an output or an input stands in, a plug's inner pad, the swatch,
// the short lead from a tab to its plug.
const TAB_H = 36;
const PAD = 12;
const SW = 20;
const LEAD = 14;
// The cable's pill: its height, its pad, and the run of line it keeps
// clear on either side.
const PILL_H = 36;
const PILL_PAD = 16;
const RUN = 22;
// A box's name over its note: the room the name and the box's pad take,
// and a line of the note.
const BOX_HEAD = 52;
const NOTE_LH = 22;
// The drawing's head (the column headings), and the gap over the bubble.
const HEAD_H = TH_H;
const HEAD_GAP = 10;
const BUBBLE_GAP = 16;
// The blocks' widths, held between these.
const PROC_W = [200, 440];
const BOX_W = [180, 420];
// The least two drawing columns may be scaled to, to stay on one sheet.
const TWO_MIN = 0.8;
// The most the drawing's columns spread to reach across their sheet (_bfPage).
const FIBER_WIDEN = 1.6;
// Warnings ("no length") in the color palette; ink on the press.
const WARN = '#b00000';

class _BinderFiber {

    // Whether the show uses fiber: a link of any box (or a QD-S's own) on
    // a fiber cable - a Cat snake is not one (binderUsesCatSnake). The page
    // prints for nothing else, and the export dialog offers its checkbox only
    // then (or for a Cat snake).
    binderUsesFiber() {
        return this._bfUses(false);
    }

    // Whether a link of any box rides a Cat snake: the CAT SNAKE page's
    // test, as binderUsesFiber is the Fiber pages'.
    binderUsesCatSnake() {
        return this._bfUses(true);
    }

    _bfUses(snake) {
        if (typeof this._fiberAllBoxes !== 'function' || typeof this.fiberBoxLinks !== 'function') return false;
        // (a box off paper is not there: _bBoxPrints)
        return this._fiberAllBoxes().some(({ box, card, proc }) => this._bBoxPrints(box, card, proc)
            && this.fiberBoxLinks(box).some(l => l.cable && this._bfIsSnake(l.cable) === snake));
    }

    _bfIsSnake(cable) {
        return !!cable && typeof this.fiberCableIsSnake === 'function' && this.fiberCableIsSnake(cable);
    }

    // Whether the Fiber pages print: a fiber link on a box that prints, and
    // a processor that draws it. Where it does not, the Cat snake page also
    // lists the links on a Cat cable of their own (owner, 2026-11-19: every
    // data cable on some patch page).
    _bfFiberPrints() {
        return this.binderUsesFiber() && this._bfProcessors(false).length > 0;
    }

    // ---- the facts ----------------------------------------------------------

    // Every processor that feeds a breakout box, in tray order, with its
    // linked rows from the processor page's own table:
    //   [{ proc, title, model, backup, redundancy, rows: [row] }]
    // a row being _bFiberConnectionRows' - cells, parts, `link`, `fiber` -
    // with the box it lands on. An output nothing is plugged into is not a
    // link and is not drawn ("not used" stays the processor page's).
    // THE TWO (owner, 2026-11-18): the Fiber pages draw the links on
    // fiber and on a Cat cable of their own; the CAT SNAKE page (`snake`)
    // the links on a Cat snake, a channel each - a show with both prints
    // both, each link on one of them. `copper` (the Cat snake page where no
    // Fiber page prints): the links on a Cat cable of their own too.
    _bfProcessors(snake = false, copper = false) {
        const out = [];
        for (const proc of this._processorsResolved || []) {
            // one off paper is not drawn (owner, 2026-11-17)
            if (this._bProcOffPaper(proc)) continue;
            const title = this._bProcessorTitle(proc);
            // (an input with nothing picked is the processor page's "no
            // fiber picked"; it is no link to draw)
            const rows = this._bFiberConnectionRows(proc, title).filter(r => r.link && (snake
                ? this._bfIsSnake(r.link.cable) || (copper && !!r.link.copper)
                : (r.link.copper || (r.link.cable && !this._bfIsSnake(r.link.cable)))));
            if (!rows.length) continue;
            const backup = (proc.backupUnit && proc.backupUnit.name) || '';
            out.push({ proc, title, backup, rows,
                       model: proc.deviceName && proc.deviceName !== title ? proc.deviceName : '',
                       redundancy: this._bfRedundancy(proc, backup) });
        }
        return out;
    }

    // The processor's redundancy in the tray's words: a fixed pairing as
    // its row reads it ("Backup: A to B, C to D"), else the processor page's
    // line, without the backup unit it already names; nothing when off.
    _bfRedundancy(proc, backup) {
        const level = typeof this._procRedundancyLevel === 'function' ? this._procRedundancyLevel(proc) : 'off';
        if (level === 'off' && !backup) return '';
        if (level === 'fixed' && typeof this._dockLoopText === 'function') return this._dockLoopText(proc);
        const text = this._bRedundancyText(proc);
        return backup ? text.replace(/ · backed up by .*$/, '') : text;
    }

    // The breakout box's second line: the box a loop's far box loops from
    // ("backup of XD A"), a port-by-port backup's mains, else the screens its
    // ports feed. '' for a card cabled on links of its own (a QD-S).
    // THE SCREENS WHOSE CABINETS ITS PORTS RUN TO (QA beta.5, 2026-11-03:
    // on a grouped wall routed as one, every port is the group's, so the
    // port's screen read the group's first member - "WALL SL" under
    // the boxes feeding WALL SR): each port's run is read cabinet by
    // cabinet, as the data sheets list a member's ports (_bItemLayers), so
    // a port crossing two members names both.
    _bfBoxNote(box) {
        if (!box || box.linkHost) return '';
        const pair = typeof this.fiberLoopPair === 'function' ? this.fiberLoopPair(box) : null;
        if (pair && pair.far === box) return `backup of ${this._bBoxTitle(pair.near)}`;
        const hit = this._fiberAllBoxes().find(b => b.box.id === box.id);
        const card = hit && hit.card;
        if (card && this.boxLoopMixed(box)) return this.boxLoopText(box, card.cvts || [], b => this._bBoxTitle(b));
        if (!card || typeof this._portOccupants !== 'function') return '';
        const layers = (this.project && this.project.layers) || [];
        const runs = new Map();      // layer id -> its port runs, read once
        const runsOf = (layer) => {
            if (!runs.has(layer.id)) {
                runs.set(layer.id, typeof this._pullPortRuns === 'function' ? this._pullPortRuns(layer) : []);
            }
            return runs.get(layer.id);
        };
        const names = [];
        const add = (name) => {
            const n = String(name || '').trim();
            if (n && !names.includes(n)) names.push(n);
        };
        for (const port of box.ports || []) {
            // the screens that print: a hidden one is never named
            for (const o of this._bShownOccupants(card.id, port.number)) {
                const carrier = o && layers.find(l => String(l.id) === String(o.layerId));
                const run = carrier ? runsOf(carrier).find(r => r.num === o.number) : null;
                if (!run) { add(o && o.name); continue; }
                this._bItemLayers(carrier, run.panels, run.layers).forEach(l => add(l.name));
            }
        }
        return names.join(', ');
    }

    // The cable's pill: "TAC A · TAC 24 · 500'" - its name, its kind (and
    // strand count), its length or "no length", and the mode of its fiber
    // where its boxes state one ("TAC A · TAC 24 · 500' · Single mode",
    // its length out of the show's fiber stock); copper its name, its kind
    // where the name does not say it, and its length, "Cat6A 1 · 150'",
    // "Stage left · Cat6A · 150'"; a link with nothing picked says so.
    _bfPill(row) {
        const l = row.link;
        if (l.copper) {
            const ft = this.parseCableLength(l.copper.ft);
            const has = Number.isFinite(ft) && ft > 0;
            const name = this.copperLinkName(l.copper);
            const kind = this.copperNameSaysKind(name, l.copper.copper) ? '' : l.copper.copper;
            return { text: [name, kind, has ? this.pullLengthText(ft) : 'no length'].filter(Boolean).join(' · '),
                     warn: !has || !!this.copperOverText(l.copper) };
        }
        const cable = l.cable;
        if (!cable) return { text: 'no fiber picked', warn: false, none: true };
        // a Cat snake by its kind and size after its name, "Cat6A snake A ·
        // 4 channel" (catSnakeKindText)
        const kind = this.fiberCableIsSnake(cable) ? this.catSnakeKindText(cable, cable.name || '')
            : this.fiberCableIsStranded(cable)
                ? `${this.fiberKindWord(cable.kind)} ${cable.strands}`
                  + (cable.kind === 'mtp' ? ` ${this.fiberMtpPolarityWord(cable)}` : '')
                : this.fiberKindWord(cable.kind);
        const ft = this.parseCableLength(cable.ft);
        const has = Number.isFinite(ft) && ft > 0;
        const parts = [cable.name || '', kind,
                       has ? this.pullLengthText(ft, this.fiberStockKind(cable)) : 'no length',
                       this.fiberModeWord(this.fiberCableMode(cable))]
            .filter((t, i, a) => t && a.indexOf(t) === i);
        // red past a Cat snake's 10G length, as a Cat link's pill is
        return { text: parts.join(' · '), warn: !has || !!this.fiberCableOverText(cable) };
    }

    // A link's extension in full, "Fan-out 30'", "Fan-out · no length" -
    // the processor page's words without their "ext" - and its mode where
    // the boxes state one: "Fan-out 30' · Single mode"; '' with none.
    _bfExtLabel(row) {
        const ext = row.fiber && row.fiber.ext;
        if (!ext || !ext.length) return '';
        const mode = ext.find(p => p.mode);
        return [String(ext[0].text).replace(/^ext /, ''), mode && mode.text].filter(Boolean).join(' · ');
    }

    // A plug's lines: the strands as they plug in there, swatched - an
    // MTP's real legs at the breakout, or "see cable map" (muted) where its
    // map is not documented; an opticalCON adds "crosses inside" at the
    // breakout; copper reads its kind, "Cat6A"; a link with nothing picked
    // has no plug.
    _bfPlug(row, end) {
        const f = row.fiber;
        if (!f) return row.link.copper ? [{ text: row.link.copper.copper, swatch: null, muted: true }] : [];
        const list = (end === 'p' ? f.atProcessor : f.atBreakout)
            .map(p => ({ text: p.text, swatch: p.swatch || null, ...(p.muted ? { muted: true } : {}) }));
        if (end === 'b' && f.crosses) list.push({ text: 'crosses inside', swatch: null, muted: true });
        return list;
    }

    // The links of one processor after another, as the facts have them.
    _bfLinkFacts(procs) {
        return procs.map(p => ({
            title: p.title, model: p.model, backup: p.backup, redundancy: p.redundancy,
            links: p.rows.map(r => ({
                output: r.cells[0], cable: this._bfPill(r).text,
                atProcessor: this._bfPlug(r, 'p').map(x => x.text),
                breakout: r.cells[3],
                atBreakout: this._bfPlug(r, 'b').map(x => x.text),
                extension: this._bfExtLabel(r),
                box: this._bBoxTitle(r.link.box), input: r.link.title,
                cableId: r.link.cable ? r.link.cable.id : null,
                strands: ((r.link.link && r.link.link.strands) || []).map(Number),
            })),
        }));
    }

    // The Fiber pages' facts, as the tests and the sheets read them:
    //   { procs: [{ title, model, backup, redundancy,
    //               links: [{ output, cable, atProcessor, breakout,
    //                         atBreakout, extension, box, input }] }],
    //     cables: [{ id, name, kind, length, used, spare, bad,
    //                strands: [{ n, name, bad, processor, output, signal,
    //                            at, box, input, feeds }] }] }
    // a spare strand's row without its link's words. Every cable a run
    // over a barrel takes is there too, after the rest (its strands' ends
    // as _bfsEnds says them), and `barrels` lists each barrel sheet's
    // groups: [{ cables: [names], stages, runs }].
    binderFiberPage() {
        const procs = this._bfProcessors(false);
        const { cables, groups } = this._bfdRuns(procs);
        return {
            procs: this._bfLinkFacts(procs),
            cables: this._bfsSpecs([...cables, ...groups.flatMap(g => this._bfbCableItems(g))]).map(s => ({
                id: s.cable.id, ...s.words, used: s.used, spare: s.spare, bad: s.bad,
                strands: s.rows.map(({ n, name, bad, link, sends, far, ends }) => ({
                    n, name, bad, ...(far ? { at: far.text } : {}),
                    ...(link ? { processor: ends.unit, output: ends.output, box: ends.boxName, input: ends.input,
                                 feeds: ends.boxNote, signal: this._bfsSendsText(sends) } : {}),
                })),
            })),
            barrels: groups.map(g => ({ cables: g.cables.map(list => list.map(c => this._bfbWords(g, c).name)),
                                        stages: g.n, runs: g.rows.length })),
        };
    }

    // The Cat snake page's facts: its links as the Fiber pages' read, its
    // CHANNEL maps (cells: channel, output, breakout box), the rows of its
    // CAT CABLES table where no Fiber page prints, and the snakes to pull.
    binderCatSnakePage(book) {
        const procs = this._bfProcessors(true, !this._bfFiberPrints());
        const list = book && book.list ? book.list : this.buildPullSheet();
        const cat = this._bfCatCableSpec(procs);
        const rowsOf = (s) => s.rows.map(r => (r.band !== undefined ? { band: r.band } : { cells: r.cells }));
        return {
            catCables: cat ? rowsOf(cat) : [],
            procs: this._bfLinkFacts(procs),
            cables: this._bfChannelSpecs(procs).map(s => ({ id: s.cable.id, title: s.title, spare: s.spare, rows: rowsOf(s) })),
            pull: this._bfPullRows(list).map(r => ({ type: r.type, length: r.length, qty: r.qty, label: r.label || '' })),
        };
    }

    // ---- the Fiber pages: what they draw ------------------------------------

    // Words onto as many lines as they take in `width`, none ever cut: at
    // the spaces, and a word wider than the line inside itself.
    _bfdLines(book, text, size, weight, width) {
        const out = [];
        for (const line of this._bWrap(book, text, size, weight, width, Infinity)) {
            let cur = '';
            for (const ch of line) {
                if (cur && this._bfW(book, cur + ch, size, weight) > width) { out.push(cur); cur = ch.trim(); } else cur += ch;
            }
            out.push(cur);
        }
        return out;
    }

    // Words onto lines at their " · " and their commas first (the mark
    // stays on the line it ends), then as _bfdLines has them: "Backup: A to
    // B," over "C to D".
    _bfdPieces(book, text, size, weight, width) {
        const out = [];
        let cur = '';
        for (const piece of String(text).split(/(?<= ·|,) /)) {
            const next = cur ? `${cur} ${piece}` : piece;
            if (cur && this._bfW(book, next, size, weight) > width) { out.push(cur); cur = piece; } else cur = next;
        }
        if (cur) out.push(cur);
        return out.flatMap(t => this._bfdLines(book, t, size, weight, width));
    }

    // The narrowest width between `min` and `max` that sets every one of
    // `texts` on at most `lines` lines without breaking a word.
    _bfdFitWidth(book, texts, size, weight, min, max, lines) {
        const list = [...new Set(texts.filter(Boolean))];
        for (let w = min; w < max; w += 12) {
            if (list.every(t => this._bWrap(book, t, size, weight, w, Infinity).length <= lines
                    && t.split(/\s+/).every(x => this._bfW(book, x, size, weight) <= w))) return w;
        }
        return max;
    }

    // What words may hold a column open to: `k` of `max` (F_SQUEEZE), but
    // the longest word whole wherever `max` holds it.
    _bfdShare(book, texts, size, weight, max, k) {
        let word = 0;
        if (k < 1) for (const t of new Set(texts)) for (const w of String(t || '').split(/\s+/)) word = Math.max(word, this._bfW(book, w, size, weight));
        return Math.max(max * k, Math.min(max, word + 1));
    }

    // A processor's small lines under its model: its backup pairing ("Backup:
    // A to B, C to D", or the shape in words, "Backup: per port") and the
    // backup processor it has; a backup processor's own say whose it is.
    _bfdUnitNotes(p, backup) {
        if (backup) return [`backup of ${p.title}`];
        const red = p.redundancy === 'Off' ? '' : p.redundancy;
        const out = [];
        if (red) out.push(/^(Back|Redundancy)/.test(red) ? red : `Backup: ${red[0].toLowerCase()}${red.slice(1)}`);
        if (p.backup) out.push(`backed up by ${p.backup}`);
        return out;
    }

    // A cable's kind and its length as its bubble and its strand map say
    // them: { name, kind: 'TAC 24 · LC duplex', length: "1000'" } - the mode
    // with the kind where its boxes state one, "no length" (`warn`) where it
    // has none, and for a Cat cable of its own its kind only where its name
    // does not say it.
    _bfdCableWords(link) {
        const copper = link.copper;
        const c = copper || link.cable;
        const ft = this.parseCableLength(c.ft);
        const has = Number.isFinite(ft) && ft > 0;
        const name = copper ? this.copperLinkName(copper) : (c.name || this.fiberKindWord(c.kind));
        const kind = copper ? (this.copperNameSaysKind(name, copper.copper) ? '' : copper.copper) : this.fiberCableTypeText(c);
        return { name, kind: kind === name ? '' : kind,
                 length: has ? this.pullLengthText(ft, copper ? undefined : this.fiberStockKind(c)) : 'no length',
                 warn: !has || !!(copper && this.copperOverText(copper)) };
    }

    // The strands in a plug as the drawing sets them (_bfPlug), or a Cat
    // cable's kind. A strand marked bad on its cable says so wherever it
    // stands in the plug: a TAC's pair is turned round at the breakout, an
    // MTP's strand is on the leg it lands on.
    _bfdPlug(r, end) {
        const list = this._bfPlug(r, end);
        if (r.link.copper) return [{ text: r.link.copper.copper, swatch: null }];
        // (a run over a barrel plugs in at the processor on its first leg)
        const legs = end === 'p' && r.link.link && Array.isArray(r.link.link.via) && r.link.link.via.length
            ? this._bfLinkLegs(r.link) : null;
        const bad = new Set(((legs ? legs[0].cable : r.link.cable) || {}).badStrands || []);
        if (!bad.size || !r.fiber) return list;
        const mine = legs ? legs[0].strands : [...new Set(((r.link.link && r.link.link.strands) || []).map(Number))];
        const straight = end === 'p' || r.fiber.crosses;
        const at = straight ? mine : this._bStrandsAtBox(r.link.link, r.link.cable);
        if (!at) return list;
        const from = (leg) => (straight ? leg : mine.find(n => this.fiberFarStrand(n, r.link.cable) === leg));
        return list.map((x, i) => (i < at.length && bad.has(from(at[i])) ? { ...x, bad: true } : x));
    }

    // One link as a drawn row.
    _bfdRow(p, r) {
        const output = String(r.output || '');
        const ext = this.fiberLinkExtension(r.link);
        const ft = ext ? this.parseCableLength(ext.ft) : null;
        const has = Number.isFinite(ft) && ft > 0;
        return {
            r, box: r.link.box,
            unit: { key: `${p.proc.id}:${r.backup ? 'b' : 'p'}`, name: r.unit, model: p.model, notes: this._bfdUnitNotes(p, r.backup) },
            output: `${output.slice(0, 1).toUpperCase()}${output.slice(1)}`,
            near: this._bfdPlug(r, 'p'), far: this._bfdPlug(r, 'b'),
            ext: ext ? { text: has ? this.pullLengthText(ft) : 'no length', warn: !has,
                         kind: ext.kind === 'fanout' ? '' : this.fiberExtensionKindWord(ext.kind) } : null,
            input: r.link.title, boxName: this._bBoxTitle(r.link.box), boxNote: this._bfBoxNote(r.link.box),
            legs: r.link.copper ? [] : this._bfLinkLegs(r.link), proc: p.proc,
        };
    }

    // THE CABLES the pages draw, in the order the tray first reaches each,
    // each with its links: a processor's together, then its backup
    // processor's, so each stands in one block. The links on a Cat cable of
    // their own come after every fiber, each its own bubble:
    //   [{ cable, words, strands, rows }]
    // The signals that ride one cable alone are drawn on it after its links.
    // Every cable a run over a barrel takes is drawn on its barrel sheet
    // instead (_bfdRuns), with every run on it.
    _bfdCables(procs) {
        return this._bfdRuns(procs).cables;
    }

    // The drawings' runs, split: { cables (as _bfdCables has them), groups:
    // [{ rows, stages, cables }] } - a group every cable joined to another
    // by a barrel, with every run that takes any of them (_bfdGroups).
    _bfdRuns(procs) {
        const all = [];
        procs.forEach((p, i) => p.rows.forEach(r => {
            all.push({ ...this._bfdRow(p, r), at: i * 2 + (r.backup ? 1 : 0) });
        }));
        this._bfSignals().forEach(({ signal, legs }, k) => all.push(this._bfdSignalRow(signal, legs, k)));
        const { plain, groups } = this._bfdGroups(all);
        const fiber = new Map();
        const copper = [];
        for (const row of plain) {
            const r = row.r;
            const words = this._bfdCableWords(r.link);
            if (r.link.copper) { copper.push({ cable: null, words, strands: 2, rows: [row] }); continue; }
            const cable = r.link.cable;
            if (!fiber.has(cable.id)) {
                fiber.set(cable.id, { cable, words, strands: this.fiberStrandPositions(cable).length, rows: [] });
            }
            fiber.get(cable.id).rows.push(row);
        }
        for (const g of fiber.values()) g.rows.sort((a, b) => a.at - b.at);
        return { cables: [...fiber.values(), ...copper.sort((a, b) => a.rows[0].at - b.rows[0].at)], groups };
    }

    // ---- the drawings' geometry ---------------------------------------------

    // The columns, wide enough for everything the show's links say and the
    // same on every page: a name wraps at its words before its column grows
    // past its share. `w` is each at its least, `more` what it takes past
    // that where the sheet has the room, `total` all of them at their least
    // with the wires at their shortest. `k`: what its names may hold a
    // column open to, of the most (F_SQUEEZE).
    // `stages` (a barrel sheet, _bfbColumns): { n, heads, barrels } - n
    // cables in a row, with an AT column between each two for the
    // barrels, as wide as its heading and its widest barrel.
    _bfdColumns(book, cables, k = 1, stages = null) {
        const rows = cables.flatMap(c => c.rows);
        const W = (t, size, weight = 700) => this._bfW(book, t, size, weight);
        const head = (t) => W(this._bCaps(t), FZ.head) + 18;
        const most = (list, f) => list.reduce((m, x) => Math.max(m, f(x)), 0);
        const pieces = (t) => String(t).split(/(?<= ·) /);
        const fit = (texts, size, min, max) =>
            this._bfdFitWidth(book, texts, size, 700, min - F_PAD * 2,
                              this._bfdShare(book, texts, size, 700, Math.max(min, max) - F_PAD * 2, k), 2) + F_PAD * 2;
        const exts = rows.map(r => r.ext).filter(Boolean);
        const kindW = (t) => { const w = W(t, FZ.kind); return w <= 320 ? w : most(pieces(t), x => W(x, FZ.kind)); };
        const plug = (list) => most(list, x => (list.some(y => y.swatch) ? F_SW + F_SW_GAP : 0)
            + W(x.bad ? `${x.text} BAD` : x.text, x.muted ? FZ.small : FZ.strand)) + F_PAD * 2 + 2;
        const w = {
            unit: Math.max(fit(rows.map(r => r.unit.name), FZ.unit, 206, 372),
                           fit(rows.map(r => r.unit.model), FZ.model, 200, 372),
                           Math.min(254, most(rows, r => most(r.unit.notes, t => most(t.split(/(?<=,) /), x => W(x, FZ.small, 400)))) + F_PAD * 2 + 2)),
            out: Math.max(head('output'), Math.min(270 * k, most(rows, r => most(pieces(r.output), t => W(t, FZ.tab))) + F_PAD * 2)),
            plug: Math.max(head('at the processor'), Math.min(470 * k, most(rows, r => Math.max(plug(r.near), plug(r.far))))),
            cable: Math.max(fit(cables.map(c => c.words.name), FZ.cable, 240, 440),
                            Math.min(440, most(cables, c => kindW(c.words.kind)) + F_PAD * 2 + 8)),
            ext: exts.length ? Math.max(head(this._bfdExtHead(rows)), most(exts, e => Math.max(W(e.text, FZ.ext), W(e.kind, FZ.small, 400))) + 40) : 60,
            input: Math.max(72, Math.min(200, most(rows, r => W(r.input, FZ.tab)) + F_PAD * 1.5)),
            // (a line of its note too, "backup of XD A")
            box: Math.max(head('breakout box'), fit(rows.map(r => r.boxName), FZ.box, 250, 470),
                          Math.min(320, most(rows, r => W(r.boxNote, FZ.note, 400)) + F_PAD * 2 + 4)),
        };
        const more = Object.fromEntries(Object.entries({ unit: 254, cable: 306, ext: 136, box: 310 })
            .map(([k, v]) => [k, exts.length || k !== 'ext' ? Math.max(0, v - w[k]) : 0]));
        const fixed = w.unit + w.out + w.plug * 2 + w.cable + w.ext + w.input + w.box + F_LEAD * 3;
        if (!stages) return { w, more, total: fixed + F_WIRE[0] * 2 };
        w.at = Math.max(...stages.heads.map(head), most(stages.barrels, b => this._bfbBarrelW(book, b)));
        return { w, more, n: stages.n, total: fixed + (w.cable + w.at) * (stages.n - 1) + F_WIRE[0] * 2 * stages.n };
    }

    // What the column between a plug and its breakout box is headed: the
    // extensions on it, by what they all are; nothing with none.
    _bfdExtHead(rows) {
        const exts = rows.map(r => r.ext).filter(Boolean);
        return !exts.length ? '' : exts.some(e => e.kind) ? 'extension' : 'fan-out';
    }

    // The columns' places across `width`: what the sheet has past their
    // least goes to their `more` first, then to the wires, then to every
    // column alike: the columns with their widths on this sheet (`w`) and
    // their places (`X`).
    _bfdPlaces(cols, width) {
        const add = (o) => Object.values(o).reduce((a, b) => a + b, 0);
        // (a barrel sheet: its n cables and the AT columns between them,
        // each wire's gap twice over per cable)
        const n = cols.n || 1;
        const spare = Math.max(0, width - cols.total);
        const grow = Math.min(1, spare / Math.max(1, add(cols.more)));
        const past = Math.max(0, spare - add(cols.more));
        const wire = n > 1 ? Math.min(F_WIRE[1], F_WIRE[0] + past / (2 * n)) : Math.min(F_WIRE[1], F_WIRE[0] + past / 2);
        const left = n > 1 ? Math.max(0, past - (wire - F_WIRE[0]) * 2 * n) : Math.max(0, past - (wire - F_WIRE[0]) * 2);
        const own = Object.fromEntries(Object.entries(cols.w).map(([k, v]) => [k, v + (cols.more[k] || 0) * grow]));
        let sum = add(own) + own.plug;
        if (n > 1) sum += (own.cable + own.at) * (n - 1) - own.at;
        const w = Object.fromEntries(Object.entries(own).map(([k, v]) => [k, v * (1 + left / sum)]));
        const X = {};
        let x = 0;
        const put = (k, size, gap) => { X[k] = [x, x + size]; x += size + gap; };
        put('unit', w.unit, F_LEAD);
        put('out', w.out, F_LEAD);
        put('near', w.plug, wire);
        put('cable', w.cable, wire);
        for (let s = 1; s < n; s++) {
            put(`at${s - 1}`, w.at, wire);
            put(`cable${s}`, w.cable, wire);
        }
        put('far', w.plug, 0);
        put('ext', w.ext, 0);
        put('input', w.input, F_LEAD);
        put('box', w.box, 0);
        return { ...cols, w, X };
    }

    // The pages' scale and the room it leaves: the type at the size it was
    // approved at on a letter sheet, larger on a larger one, smaller only
    // where the sheet is too narrow for the columns. `body` is the height
    // the rows are sized for, `heads` what stands over them.
    _bfdFrame(book, total, body, heads) {
        const da = book.geo.da;
        const over = GROUP_H + heads;
        const under = 16 + BUBBLE_H;
        const scale = Math.floor(Math.min(FILL_CAP, da.w / total, da.h / (over + body + under)) * 1000) / 1000;
        return { scale, w: da.w / scale - 0.5, h: da.h / scale - over - under - 0.5 };
    }

    // The columns and the frame they stand in (_bfdFrame), with long names
    // wrapped tighter where that is what it takes to keep the type up:
    // `columns(k)` at each F_SQUEEZE.
    _bfdFrames(book, columns, body, heads) {
        let out = null;
        for (const k of F_SQUEEZE) {
            const cols = columns(k);
            const F = this._bfdFrame(book, cols.total, body, heads);
            if (!out || F.scale > out.F.scale) out = { cols, F };
            if (F.scale >= F_FULL) break;
        }
        return out;
    }

    // ---- the drawings' pages ------------------------------------------------

    // A row's least height: its plugs', its tabs' and its extension's words.
    _bfdRowNeed(book, cols, row) {
        const plug = (list) => this._bfdPlugLines(book, list, cols.w.plug).length * F_STRAND_H[0] + 30;
        const tab = (t, w) => this._bfdTabLines(book, t, w).length * FL(FZ.tab) + 40;
        return Math.max(F_ROW_MIN, plug(row.near), plug(row.far), tab(row.output, cols.w.out), tab(row.input, cols.w.input));
    }

    _bfdTabLines(book, text, w) {
        return this._bfdPieces(book, text, FZ.tab, 700, w - 12);
    }

    // A plug's lines: a strand's name wraps under itself where its column
    // is narrower than it, its swatch on the first.
    _bfdPlugLines(book, list, w) {
        const inset = list.some(x => x.swatch) ? F_SW + F_SW_GAP : 0;
        return list.flatMap(x => {
            const size = x.muted ? FZ.small : FZ.strand;
            const weight = x.muted ? 400 : 700;
            const room = w - F_PAD * 2 - inset - (x.bad ? this._bfW(book, ' BAD', FZ.strand, 700) : 0);
            return this._bfdLines(book, x.text, size, weight, room).map((t, i, a) => ({
                ...x, text: t, size, weight, inset, swatch: i ? null : x.swatch, badWord: !!x.bad && i === a.length - 1 }));
        });
    }

    // A cable's bubble: its lines and the height they take. Where it has one
    // link (`tight`) its kind and its length share a line if they fit.
    _bfdBubble(book, cols, item, tight) {
        const room = cols.w.cable - F_PAD * 2;
        const { name, kind, length, warn } = item.words;
        const lines = this._bfdLines(book, name, FZ.cable, 700, room).map(text => ({ text, size: FZ.cable, weight: 700 }));
        if (item.parts > 1) lines.push({ text: `${item.part} of ${item.parts}`, size: FZ.small, weight: 400, color: MUTED });
        const one = `${kind} · ${length}`;
        if (tight && kind && !warn && this._bfW(book, one, FZ.kind, 700) <= room) lines.push({ text: one, size: FZ.kind, weight: 700 });
        else {
            // (centered lines end without the mark they broke at)
            if (kind) lines.push(...this._bfdPieces(book, kind, FZ.kind, 700, room)
                .map(text => ({ text: text.replace(/ ·$/, ''), size: FZ.kind, weight: 700 })));
            lines.push({ text: length, size: FZ.length, weight: 700, warn });
        }
        return { lines, h: lines.reduce((s, l) => s + FL(l.size), 0) + 30 };
    }

    // THE ROWS OF ONE PAGE: the links of its cables down the sheet, each
    // cable's apart from the next by a gap, with what spans them - the
    // processors' blocks and the breakout boxes' outlines, which run on over
    // a gap where the next cable is the same processor's or lands on the
    // same box - and the heights those need. { rows, units, boxes, bubbles,
    // min, full }: the least the page can be drawn in, and its full height.
    // A barrel sheet's (`group`, its rows the page's part): a bubble per
    // cable in its own column, its `list` the rows it carries, a barrel
    // box on a row wherever one of its legs meets the next, and its
    // cables' spare strands in a band under the rows (_bfbSpares).
    _bfdLay(book, cols, items, group = null) {
        const rows = [];
        const bubbles = [];
        if (group) this._bfbRows(book, cols, group, rows, bubbles);
        else items.forEach((item, g) => {
            const from = rows.length;
            item.rows.forEach((row, i) => rows.push({ row, gap: g && !i ? 1 : 0, need: this._bfdRowNeed(book, cols, row) }));
            bubbles.push({ item, from, to: rows.length - 1, ...this._bfdBubble(book, cols, item, item.rows.length === 1) });
        });
        // a run of rows as tall as `need`, the rows it spans grown alike
        const raise = (from, to, need) => {
            let have = 0;
            for (let i = from; i <= to; i++) have += rows[i].need + (i > from ? rows[i].gap * F_GAP[0] : 0);
            if (have < need) for (let i = from; i <= to; i++) rows[i].need += (need - have) / (to - from + 1);
        };
        const runs = (same) => {
            const out = [];
            rows.forEach((r, i) => {
                const last = out[out.length - 1];
                if (last && same(rows[last.to].row, r.row)) last.to = i; else out.push({ from: i, to: i });
            });
            return out;
        };
        const tall = (lines) => lines.reduce((s, l) => s + FL(l.size) + (l.lead || 0), 0);
        const set = (text, size, weight, room) =>
            this._bfdLines(book, text, size, weight, room).map(t => ({ text: t, size, weight }));
        const unitRoom = cols.w.unit - F_PAD * 2;
        const units = runs((a, b) => a.unit.key === b.unit.key).map(u => {
            const { name, model, notes } = rows[u.from].row.unit;
            const lines = set(name, FZ.unit, 700, unitRoom)
                .concat(model ? set(model, FZ.model, 700, unitRoom) : [],
                        notes.flatMap(t => this._bfdPieces(book, t, FZ.small, 400, unitRoom))
                            .map(text => ({ text, size: FZ.small, weight: 400, color: MUTED })));
            const small = lines.find(l => l.size === FZ.small);
            if (small) small.lead = 8;
            raise(u.from, u.to, tall(lines) + 34);
            return { ...u, lines };
        });
        const boxRoom = cols.w.box - F_PAD * 2;
        const boxes = [];
        for (const b of runs((x, y) => x.box === y.box)) {
            const { box, boxName, boxNote } = rows[b.from].row;
            const lines = set(boxName, FZ.box, 700, boxRoom)
                .concat(boxNote ? this._bfdPieces(book, boxNote, FZ.note, 400, boxRoom)
                    .map(text => ({ text, size: FZ.note, weight: 400, color: MUTED })) : []);
            raise(b.from, b.to, tall(lines) + 34);
            // a box and its backup, one after the other, share an outline
            const pair = typeof this.fiberLoopPair === 'function' ? this.fiberLoopPair(box) : null;
            const prev = boxes[boxes.length - 1];
            const last = prev && prev[prev.length - 1].box;
            const seg = { ...b, lines, box };
            if (pair && prev && prev.length === 1 && last !== box && [pair.near, pair.far].includes(last)) prev.push(seg);
            else boxes.push([seg]);
        }
        bubbles.forEach(b => raise(b.from, b.to, b.h + 18));
        if (group) rows.forEach((r, i) => { if (r.barrels.length) raise(i, i, Math.max(...r.barrels.map(b => b.h)) + 24); });
        const gaps = rows.filter(r => r.gap).length;
        rows.forEach(r => { r.full = Math.max(F_ROW, r.need); });
        const out = { rows, units, boxes, bubbles,
                      min: rows.reduce((s, r) => s + r.need, 0) + gaps * F_GAP[0],
                      full: rows.reduce((s, r) => s + r.full, 0) + gaps * F_GAP[1] };
        if (!group) return out;
        out.spares = this._bfbSpares(book, cols, group, bubbles);
        out.min += out.spares.h;
        out.full += out.spares.h;
        return out;
    }

    // THE PAGES: the cables in order, as many to a page as its height holds
    // with every row at its full height or close to it. Cables of
    // F_PAGE_STRANDS strands or fewer between them - two TAC 12s - may close
    // their rows up to share one, and so may a full TAC 24 on its own. One
    // that still does not fit runs over as many pages as it takes, in even parts cut between
    // breakout boxes, a box and its backup kept together where they can be.
    _bfdPages(book, cols, cables, room) {
        const fits = (rows, c) => this._bfdLay(book, cols, [{ ...c, rows }]).min <= room;
        const linked = (a, b) => {
            if (a.box === b.box) return true;
            const pair = typeof this.fiberLoopPair === 'function' ? this.fiberLoopPair(a.box) : null;
            return !!pair && [pair.near, pair.far].includes(b.box);
        };
        const cut = (c) => {
            if (fits(c.rows, c)) return [c.rows];
            const long = { ...c, part: 1, parts: 2 };
            let most = 1;
            while (most < c.rows.length && fits(c.rows.slice(0, most + 1), long)) most++;
            const share = Math.ceil(c.rows.length / Math.ceil(c.rows.length / most));
            const parts = [];
            for (let at = 0; at < c.rows.length;) {
                let to = Math.min(c.rows.length, at + share);
                while (to - at > 1 && !fits(c.rows.slice(at, to), long)) to--;
                if (to < c.rows.length) {
                    let back = to;
                    while (back - at > 1 && to - back < 3 && linked(c.rows[back - 1], c.rows[back])) back--;
                    if (!linked(c.rows[back - 1], c.rows[back])) to = back;
                }
                parts.push(c.rows.slice(at, to));
                at = to;
            }
            return parts;
        };
        const pages = [];
        for (const c of cables) {
            const parts = cut(c);
            parts.forEach((rows, i) => {
                const item = { ...c, rows, part: i + 1, parts: parts.length, strands: c.strands * rows.length / c.rows.length };
                const page = pages[pages.length - 1];
                if (page) {
                    const lay = this._bfdLay(book, cols, [...page, item]);
                    const strands = [...page, item].reduce((s, x) => s + x.strands, 0);
                    if (lay.min <= room && (lay.full <= room * 1.12 || strands <= F_PAGE_STRANDS)) { page.push(item); return; }
                }
                pages.push([item]);
            });
        }
        return pages;
    }

    // The cables a page is named for: "TAC B, TAC C", "TAC A (1 of 2)", and
    // past what a line holds the first of them and how many more.
    _bfdTitle(names) {
        for (let n = Math.min(8, names.length); n > 1; n--) {
            const more = names.length - n;
            const text = names.slice(0, n).join(', ') + (more ? ` and ${more} more` : '');
            if (text.length <= 48) return text;
        }
        return names[0] + (names.length > 1 ? ` and ${names.length - 1} more` : '');
    }

    // ---- the Fiber pages' sheets --------------------------------------------

    // Every Fiber page: the drawings, a barrel sheet per run over barrels,
    // the strand maps (a cable a barrel joins after the rest), then where
    // the show has a barrel, its PULL LIST of fiber, barrels and breakouts;
    // nothing where the show uses no fiber.
    _bFiberSheets(book) {
        if (!this.binderUsesFiber()) return;
        const procs = this._bfProcessors(false);
        if (!procs.length) return;
        const { cables, groups } = this._bfdRuns(procs);
        if (cables.length) {
            const { cols: least, F } = this._bfdFrames(book, k => this._bfdColumns(book, cables, k),
                                                       F_PAGE_ROWS * F_ROW + F_GAP[1], F_HEADS + F_HEAD_GAP);
            const cols = this._bfdPlaces(least, F.w);
            for (const items of this._bfdPages(book, cols, cables, F.h)) this._bfdSheet(book, cols, F, items);
        }
        for (const group of groups) this._bfbSheets(book, group);
        this._bfsSheets(book, this._bfsSpecs([...cables, ...groups.flatMap(g => this._bfbCableItems(g))]));
        this._bfPullSheet(book);
    }

    // One Fiber page: its title over the sheet's width, `right` at the end
    // of that line, `body(x, y, w)` under it returning its foot, and the view
    // bubble with its note. `height` is what the body takes: one link whose
    // words alone are more than a page (a box feeding fifty screens) is
    // drawn smaller, never off the foot of the sheet.
    _bfdPage(book, frame, { title, sheetTitle = title, right = '', note, names, info, height }, body) {
        const da = book.geo.da;
        const view = ++book.views;
        const tall = GROUP_H + height + 16 + BUBBLE_H;
        const F = { ...frame, scale: Math.min(frame.scale, Math.floor(da.h / tall * 1000) / 1000) };
        this._bPage(book, {
            kind: 'fiber', title, sheetTitle, subject: 'Fiber', layout: 'fiber', cols: 1,
            scale: F.scale, extent: { w: F.w, h: tall }, names, view, fiber: info,
        }, (page, scaled) => scaled(() => {
            const rightW = right ? this._bfW(book, right, FZ.name, 700) + 40 : 0;
            this._bText(book, title, da.x, da.y + 38, { size: FZ.title, weight: 700, upper: true, maxWidth: F.w - rightW, shrink: true });
            if (right) this._bText(book, right, da.x + F.w, da.y + 38, { size: FZ.name, weight: 700, align: 'right' });
            book.ctx.fillStyle = INK;
            book.ctx.fillRect(da.x, da.y + GROUP_H - 10, F.w, 4);
            const foot = body(da.x, da.y + GROUP_H, F.w);
            this._bViewBubble(book, view, title, da.x + 20, foot + 16, note, F.w - 20);
            if (book.log && book.page && book.page.painting) book.log.fiber = { ...info, scale: F.scale };
        }));
    }

    // One drawing.
    _bfdSheet(book, cols, F, items) {
        const lay = this._bfdLay(book, cols, items);
        // the rows between their least height and their full one
        const t = lay.full > lay.min ? Math.max(0, Math.min(1, (F.h - lay.min) / (lay.full - lay.min))) : 1;
        let y = 0;
        for (const r of lay.rows) {
            y += r.gap * (F_GAP[0] + (F_GAP[1] - F_GAP[0]) * t);
            r.y = y;
            r.h = r.need + (r.full - r.need) * t;
            y += r.h;
        }
        const rows = lay.rows.map(r => r.row);
        const extHead = this._bfdExtHead(rows);
        const note = this._bfdNote(rows, extHead);
        const units = lay.units.map(u => rows[u.from].unit.name);
        const info = { page: 'drawing', w: F.w, rowH: Math.round(Math.min(...lay.rows.map(r => r.h))), units,
                       cables: items.map(i => ({ id: i.cable ? i.cable.id : null, name: i.words.name, part: i.part, parts: i.parts,
                                                 links: i.rows.map(r => ({ unit: r.unit.name, output: r.output, box: r.boxName, input: r.input })) })) };
        const title = this._bfdTitle(items.map(i => i.words.name + (i.parts > 1 ? ` (${i.part} of ${i.parts})` : '')));
        this._bfdPage(book, F, {
            title: `Fiber · ${title}`, note: note || null, height: F_HEADS + F_HEAD_GAP + y, info,
            names: units.filter((n, i, a) => a.indexOf(n) === i),
        }, (x0, top) => {
            this._bfdHeads(book, cols.X, extHead, x0, top, F.w);
            this._bfdDraw(book, lay, cols.X, x0, top + F_HEADS + F_HEAD_GAP);
            return top + F_HEADS + F_HEAD_GAP + y;
        });
    }

    // A drawing's caption: the dashed extension, the TAC's flip, a BiDi
    // link (a signal on one strand says its own way on its strand map).
    _bfdNote(rows, extHead) {
        const strands = (r) => ((r.r.link.cable && (r.r.link.link || {}).strands) || []).length;
        return [extHead ? `Dashed: the ${extHead} at the breakout box.` : '',
                rows.some(r => strands(r) > 1 && r.r.link.cable.kind === 'tac') ? 'A TAC pair flips between its ends.' : '',
                rows.some(r => strands(r) === 1 && !r.signal) ? 'A link on one strand is BiDi: it sends and receives on it.' : '']
            .filter(Boolean).join(' ');
    }

    // The columns' headings, and the rule under them: on a barrel sheet
    // (`stages`, the AT columns' headings) a CABLE and an AT column for
    // each leg before the last.
    _bfdHeads(book, X, extHead, x0, top, width, stages = null) {
        const heads = [['processor', X.unit], ['output', X.out], ['at the processor', X.near], ['cable', X.cable],
                       ...(stages || []).flatMap((t, s) => [[t, X[`at${s}`]], ['cable', X[`cable${s + 1}`]]]),
                       ['at the breakout', X.far], [extHead, X.ext], ['breakout box', X.box]];
        for (const [t, [a, b]] of heads) {
            if (t) this._bText(book, t, x0 + (a + b) / 2, top + 32, { size: FZ.head, weight: 700, upper: true, align: 'center' });
        }
        book.ctx.fillStyle = INK;
        book.ctx.fillRect(x0, top + F_HEADS - 3, width, 3);
    }

    // Lines of words, one under another, centered down on `yc`.
    _bfdStack(book, lines, x, yc, align) {
        let y = yc - lines.reduce((s, l) => s + FL(l.size) + (l.lead || 0), 0) / 2;
        for (const l of lines) {
            y += FL(l.size) + (l.lead || 0);
            this._bText(book, l.text, x, y - l.size * 0.23, { size: l.size, weight: l.weight, align,
                color: l.warn && book.meta.palette !== 'printer' ? BAD_INK : l.color || INK });
        }
    }

    _bfdStroke(book, points, width, dash) {
        const ctx = book.ctx;
        ctx.strokeStyle = INK;
        ctx.lineWidth = width;
        ctx.setLineDash(dash || []);
        ctx.beginPath();
        points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
        ctx.setLineDash([]);
    }

    _bfdDraw(book, lay, X, x0, y0) {
        const ctx = book.ctx;
        const at = (k) => [x0 + X[k][0], x0 + X[k][1]];
        const mid = (r) => y0 + r.y + r.h / 2;
        const line = (points, width, dash) => this._bfdStroke(book, points, width, dash);
        const outline = (a, y, b, foot) => {
            ctx.strokeStyle = INK;
            ctx.lineWidth = F_PEN.block;
            ctx.setLineDash([]);
            ctx.strokeRect(a, y, b - a, foot - y);
        };
        const [ua, ub] = at('unit'), [oa, ob] = at('out'), [na, nb] = at('near'), [ca, cb] = at('cable');
        const [fa, fb] = at('far'), [ia, ib] = at('input'), [ba, bb] = at('box');
        // a wire from a plug's middle to the bubble's end, leaving and
        // arriving level
        const wire = (x1, y1, x2, y2) => {
            const n = Math.abs(y1 - y2) < 0.5 ? 1 : 28;
            const m = (x1 + x2) / 2;
            line(Array.from({ length: n + 1 }, (_, i) => {
                const t = i / n, u = 1 - t;
                return [u * u * u * x1 + 3 * u * t * m + t * t * t * x2,
                        (u * u * u + 3 * u * u * t) * y1 + (3 * u * t * t + t * t * t) * y2];
            }), F_PEN.wire);
        };
        for (const b of lay.bubbles) {
            const yc = y0 + (lay.rows[b.from].y + lay.rows[b.to].y + lay.rows[b.to].h) / 2;
            // (a barrel sheet's bubble stands in its own column, its wires
            // from the barrel before it and to the barrel after it)
            const [ba_, bb_] = b.col ? at(b.col) : [ca, cb];
            for (let i = b.from; i <= b.to; i++) {
                if (b.list && !b.list.includes(i)) continue;
                const ends = b.col ? this._bfbWireEnds(lay.rows[i].row, b.stage, X, x0, nb, fa) : null;
                wire(ends ? ends[0] : nb, mid(lay.rows[i]), ba_, yc);
                wire(ends ? ends[1] : fa, mid(lay.rows[i]), bb_, yc);
            }
            b.yc = yc;
            this._bwRound(ctx, ba_, yc - b.h / 2, bb_ - ba_, b.h, 34, '#ffffff', INK, F_PEN.block);
            this._bfdStack(book, b.lines, (ba_ + bb_) / 2, yc, 'center');
        }
        for (const r of lay.rows) {
            const { row } = r;
            const yc = mid(r);
            line([[ub, yc], [oa, yc]], F_PEN.tab);
            line([[ob, yc], [na, yc]], F_PEN.tab);
            line([[ib, yc], [ba, yc]], F_PEN.tab);
            // (a signal's end with no port named is a plain line)
            if (row.signal && !row.output) line([[oa, yc], [ob, yc]], F_PEN.tab);
            else this._bfdTab(book, oa, ob, yc, row.output);
            if (row.signal && !row.input) line([[ia, yc], [ib, yc]], F_PEN.tab);
            else this._bfdTab(book, ia, ib, yc, row.input);
            // a run that ends before the sheet's last cable runs on level
            // to its plug, under the barrels and bubbles of the others
            const end = row.legs && X[`at${row.legs.length - 1}`];
            if (end) line([[x0 + end[0], yc], [fa, yc]], F_PEN.wire);
            for (const b of r.barrels || []) {
                const [xa, xb] = at(`at${b.stage}`);
                this._bfbBarrelDraw(book, xa, xb, yc, b);
            }
            this._bfdPlugDraw(book, na, nb, yc, r.h, row.near);
            this._bfdPlugDraw(book, fa, fb, yc, r.h, row.far);
            line([[fb, yc], [ia, yc]], F_PEN.ext, row.ext ? F_DASH : []);
            if (!row.ext) continue;
            this._bwSolid(ctx, fb + 8, yc, 8, INK);
            const xc = (fb + 8 + ia) / 2;
            this._bText(book, row.ext.text, xc, yc - 13, { size: FZ.ext, weight: 700, align: 'center',
                color: row.ext.warn && book.meta.palette !== 'printer' ? BAD_INK : INK });
            if (row.ext.kind) this._bText(book, row.ext.kind, xc, yc + 13 + FZ.small * 0.72, { size: FZ.small, align: 'center', color: MUTED });
        }
        const span = (s) => [y0 + lay.rows[s.from].y + 6, y0 + lay.rows[s.to].y + lay.rows[s.to].h - 6];
        for (const u of lay.units) {
            const [a, b] = span(u);
            outline(ua, a, ub, b);
            this._bfdStack(book, u.lines, (ua + ub) / 2, (a + b) / 2, 'center');
        }
        for (const segs of lay.boxes) {
            outline(ba, span(segs[0])[0], bb, span(segs[segs.length - 1])[1]);
            segs.forEach((s, k) => {
                const [a, b] = span(s);
                if (k) { ctx.fillStyle = '#b5b5b5'; ctx.fillRect(ba + 16, (span(segs[k - 1])[1] + a) / 2 - 1, bb - ba - 32, 2); }
                this._bfdStack(book, s.lines, ba + F_PAD + 2, (a + b) / 2, 'left');
            });
        }
        if (lay.spares) {
            const last = lay.rows[lay.rows.length - 1];
            this._bfbSparesDraw(book, lay, X, x0, y0 + last.y + last.h);
        }
    }

    // A tab: a gray box on the row's middle, its words centered.
    _bfdTab(book, a, b, yc, text) {
        const ctx = book.ctx;
        const lines = this._bfdTabLines(book, text, b - a);
        const h = Math.max(F_TAB_H, lines.length * FL(FZ.tab) + 18);
        ctx.fillStyle = book.meta.palette === 'printer' ? '#ffffff' : BAND_BG;
        ctx.fillRect(a, yc - h / 2, b - a, h);
        ctx.strokeStyle = INK;
        ctx.lineWidth = F_PEN.tab;
        ctx.setLineDash([]);
        ctx.strokeRect(a, yc - h / 2, b - a, h);
        this._bfdStack(book, lines.map(t => ({ text: t, size: FZ.tab, weight: 700 })), (a + b) / 2, yc, 'center');
    }

    // A strand's swatch: its color, its tracer across the middle.
    _bfdSwatch(book, swatch, x, y, size) {
        const ctx = book.ctx;
        ctx.fillStyle = swatch.base || '#777777';
        ctx.fillRect(x, y, size, size);
        if (swatch.tracer) {
            ctx.fillStyle = swatch.tracer;
            ctx.fillRect(x, y + size * 0.36, size, size * 0.28);
        }
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        ctx.strokeRect(x, y, size, size);
    }

    // A plug: its strands a line each in a rounded box on the row's middle,
    // every swatch in one column. A bad one is struck out and says BAD.
    _bfdPlugDraw(book, a, b, yc, rowH, list) {
        if (!list.length) return;
        const ctx = book.ctx;
        const lines = this._bfdPlugLines(book, list, b - a);
        const lh = Math.max(F_STRAND_H[0], Math.min(F_STRAND_H[1], (rowH - 30) / lines.length));
        const h = Math.max(F_TAB_H, lines.length * lh + 18);
        const red = book.meta.palette === 'printer' ? INK : BAD_INK;
        this._bwRound(ctx, a, yc - h / 2, b - a, h, 11, '#ffffff', INK, F_PEN.tab);
        lines.forEach((l, i) => {
            const ym = yc + lh * (i + 0.5 - lines.length / 2);
            const x = a + F_PAD + l.inset;
            if (l.swatch) this._bfdSwatch(book, l.swatch, a + F_PAD, ym - F_SW / 2, F_SW);
            this._bText(book, l.text, x, ym + l.size * 0.36, { size: l.size, weight: l.weight, color: l.muted ? MUTED : INK });
            if (!l.bad) return;
            const w = this._bfW(book, l.text, l.size, l.weight);
            ctx.fillStyle = red;
            ctx.fillRect(x - 4, ym - 2, w + 8, 4);
            if (l.badWord) this._bText(book, 'BAD', a + F_PAD + l.inset + w + 10, ym + l.size * 0.36, { size: l.size, weight: 700, color: red });
        });
    }

    // ---- the strand maps ----------------------------------------------------

    // A strand map per fiber cable the pages draw (_bfdCables), in their
    // order: { cable, words, used, spare, bad, badUsed, rows: [{ n, name,
    // swatch, bad, link, sends, far }] } -
    // `link` the drawn row of the link on the strand, null on a spare; `sends`
    // whether the processor transmits on it - a link's FIRST strand is TX at
    // the processor and RX at the breakout, its second the way back - or
    // 'both' on a BiDi link's one strand; `far` where an MTP lands it, by its
    // polarity. The strands of a box off paper read spare.
    // A RUN OVER BARRELS (Layout View) is on the map of each cable it takes,
    // by its leg on it, and `ends` say what each end of the strand meets
    // (_bfsEnds): a leg's end at a barrel names the barrel's location and
    // the strand it joins on the other cable. A SIGNAL's strands read as its
    // type runs them (fiberStrandRoles): TX and RX, TX/RX, or A and B.
    _bfsSpecs(cables) {
        return cables.filter(c => c.cable).map(({ cable, words, rows: links }) => {
            const on = new Map();
            links.forEach(link => {
                const k = (link.legs || []).findIndex(l => l.cable.id === cable.id);
                const mine = k >= 0 ? link.legs[k].strands : [...new Set(((link.r.link.link || {}).strands || []).map(Number))];
                const roles = link.signal ? fiberStrandRoles(fiberSignalType(link.signal.type).flow, mine.length) : null;
                mine.forEach((n, i) => {
                    if (!on.has(n)) {
                        on.set(n, { link, sends: roles ? this._bfsSends(roles[i]) : mine.length === 1 ? 'both' : i % 2 === 0,
                                    ends: this._bfsEnds(link, Math.max(0, k), i) });
                    }
                });
            });
            const bad = new Set(cable.badStrands || []);
            const mtp = cable.kind === 'mtp';
            const rows = this.fiberStrandPositions(cable).map(n => {
                const piece = this._bStrandPiece(n, cable);
                const far = mtp ? this.fiberFarStrand(n, cable) : null;
                return { n, swatch: piece.swatch, bad: bad.has(n), link: null, sends: null, ...on.get(n),
                         // (its number has a column of its own)
                         name: piece.text === String(n) ? '' : piece.text.replace(new RegExp(`^${n} `), ''),
                         far: !mtp ? null : far === null ? { text: 'see cable map', swatch: null, muted: true }
                             : this._bStrandPiece(far, cable) };
            });
            const count = (f) => rows.filter(f).length;
            return { cable, words, rows, used: count(r => r.link && !r.bad), spare: count(r => !r.link && !r.bad),
                     bad: count(r => r.bad), badUsed: count(r => r.bad && r.link) };
        });
    }

    // "16 of 24 strands used, 7 spare, 1 bad" - for one cable or several.
    _bfsCount(specs) {
        const sum = (k) => specs.reduce((s, x) => s + x[k], 0);
        return [`${sum('used')} of ${sum('used') + sum('spare') + sum('bad')} strands used`, `${sum('spare')} spare`,
                sum('bad') ? `${sum('bad')} bad${sum('badUsed') ? ` (${sum('badUsed')} still in use)` : ''}` : '']
            .filter(Boolean).join(', ');
    }

    // The map's columns, each as wide as what it holds up to its share
    // (`k` of the most, F_SQUEEZE), where its words wrap.
    _bfsColumns(book, specs, k = 1) {
        const rows = specs.flatMap(s => s.rows);
        const links = rows.filter(r => r.link).map(r => r.ends);
        const most = (list, f) => list.reduce((m, x) => Math.max(m, f(x)), 0);
        const W = (t, size, weight = 700) => this._bfW(book, t, size, weight) + 1;
        const head = (t) => W(this._bCaps(t), FZ.small - 2);
        const badW = W('BAD', FZ.bad) + 18;
        // the widest of `texts`, up to its share
        const hold = (texts, size, max, weight = 700) =>
            Math.min(this._bfdShare(book, texts, size, weight, max, k), most(texts, t => W(t, size, weight)));
        const chip = rows.some(r => r.sends === 'both') ? S_CHIP.both : S_CHIP.w;
        const farW = !rows.some(r => r.far) ? 0
            : Math.min(340 * k, Math.max(head('strand'), most(rows, r => (r.far ? (r.far.swatch ? F_SW + F_SW_GAP : 0)
                + W(r.far.text, r.far.muted ? FZ.note : FZ.strand) : 0))));
        const w = {
            no: Math.max(44, most(rows, r => W(String(r.n), FZ.name))),
            name: Math.max(70, hold(rows.map(r => r.name), FZ.strand, 420)),
            unit: Math.max(head('processor'), rows.some(r => r.bad) ? badW + W('do not use', FZ.note, 400) : 0,
                           hold(links.map(l => l.unit), FZ.name, 430) + (rows.some(r => r.bad && r.link) ? badW : 0)),
            out: Math.max(head('output'), hold(links.map(l => l.output), FZ.strand, 300)),
            box: Math.max(head('breakout box'), hold(links.map(l => l.boxName), FZ.name, 430)),
            input: Math.max(head('input'), hold(links.map(l => l.input), FZ.strand, 180)),
            feeds: Math.max(head('feeds'), hold(links.map(l => l.boxNote), FZ.note, 430, 400)),
        };
        const gap = 40;
        const strand = 14 + w.no + 18 + F_SW + 16 + w.name + 24;
        const total = strand + gap + w.unit + gap + w.out + gap + chip * 2 + S_ARROW + gap
            + (farW ? farW + gap : 0) + w.box + gap + w.input + gap + w.feeds + 14;
        return { w, gap, chip, farW, badW, total };
    }

    // The columns' places across `width`: the room past their own shared
    // between their gaps.
    _bfsPlaces(cols, width) {
        const gap = cols.gap + Math.max(0, width - cols.total) / (cols.farW ? 7 : 6);
        const X = {};
        X.no = 14 + cols.w.no;
        X.sw = X.no + 18;
        X.name = X.sw + F_SW + 16;
        X.rule = X.name + cols.w.name + 24;
        X.unit = X.rule + cols.gap;
        X.out = X.unit + cols.w.unit + gap;
        X.tx = X.out + cols.w.out + gap;
        X.rx = X.tx + cols.chip + S_ARROW;
        X.far = X.rx + cols.chip + gap;
        X.box = X.far + (cols.farW ? cols.farW + gap : 0);
        X.input = X.box + cols.w.box + gap;
        X.feeds = X.input + cols.w.input + gap;
        X.end = width - 14;
        return X;
    }

    // Each row's words on their lines, and the height they take. What a
    // box feeds prints on each of its strands where it is one line; where
    // it takes more, once, down the rows of its link (`span`).
    _bfsWords(book, cols, rows) {
        const L = (t, size, weight, w) => (t ? this._bfdLines(book, t, size, weight, w) : []);
        const out = rows.map(r => {
            const l = r.link ? r.ends : null;
            const cells = {
                name: L(r.name, FZ.strand, 700, cols.w.name),
                far: r.far ? L(r.far.text, r.far.muted ? FZ.note : FZ.strand, r.far.muted ? 400 : 700,
                               cols.farW - (r.far.swatch ? F_SW + F_SW_GAP : 0)) : [],
                unit: l ? L(l.unit, FZ.name, 700, cols.w.unit - (r.bad ? cols.badW : 0)) : [],
                out: l ? L(l.output, FZ.strand, 700, cols.w.out) : [],
                box: l ? L(l.boxName, FZ.name, 700, cols.w.box) : [],
                input: l ? L(l.input, FZ.strand, 700, cols.w.input) : [],
            };
            const most = Math.max(...Object.values(cells).map(c => c.length));
            cells.feeds = l ? L(l.boxNote, FZ.note, 400, cols.w.feeds) : [];
            return { r, cells, span: 1, need: Math.max(S_ROW[0], most * FL(FZ.name) + 10) };
        });
        for (let i = 0; i < out.length;) {
            let j = i;
            while (out[i].r.link && j + 1 < out.length && out[j + 1].r.link === out[i].r.link) j++;
            const lines = out[i].cells.feeds.length;
            if (lines > 1) {
                const short = lines * FL(FZ.note) + 14 - out.slice(i, j + 1).reduce((s, x) => s + x.need, 0);
                for (let k = i; k <= j; k++) {
                    out[k].span = k === i ? j - i + 1 : 0;
                    if (short > 0) out[k].need += short / (j - i + 1);
                }
            }
            i = j + 1;
        }
        return out;
    }

    // The strand maps' pages: a cable to a page, small ones together while
    // every strand of them fits; a cable past a page in parts of 24 strands
    // (fewer where its words need the room), never a pair cut in two.
    _bfsSheets(book, specs) {
        if (!specs.length) return;
        const { cols, F } = this._bfdFrames(book, k => this._bfsColumns(book, specs, k), S_PAGE * S_ROW[1], S_HEADS);
        const height = (list) => list.reduce((s, x) => s + x.need, 0);
        const pages = [];
        for (const spec of specs) {
            // laid out a part at a time: a link's words never run off the
            // part they start on
            const parts = [];
            if (height(this._bfsWords(book, cols, spec.rows)) <= F.h) parts.push(spec.rows);
            else {
                for (let at = 0; at < spec.rows.length;) {
                    let to = Math.min(spec.rows.length, at + S_PAGE);
                    while (to - at > 2 && height(this._bfsWords(book, cols, spec.rows.slice(at, to))) > F.h) to -= (to - at) % 2 || 2;
                    parts.push(spec.rows.slice(at, to));
                    at = to;
                }
            }
            for (const part of parts) {
                const item = { spec, rows: this._bfsWords(book, cols, part),
                               range: parts.length > 1 ? `strands ${part[0].n} to ${part[part.length - 1].n}` : '' };
                const page = pages[pages.length - 1];
                const all = page ? [...page, item] : [];
                if (page && all.reduce((s, x) => s + height(x.rows) + S_SECTION, 0) + (all.length - 1) * S_SECTION_GAP <= F.h) page.push(item);
                else pages.push([item]);
            }
        }
        // (the strand an MTP comes out on has a column only where one is)
        const plain = { ...cols, farW: 0, total: cols.total - (cols.farW ? cols.farW + cols.gap : 0) };
        for (const items of pages) this._bfsSheet(book, items.some(i => i.spec.cable.kind === 'mtp') ? cols : plain, F, items);
    }

    // One strand map page. A cable on its own is named in the page's title,
    // its kind and length at the end of that line; where several share the
    // page each has a line of its own over its strands.
    _bfsSheet(book, cols, F, items) {
        const X = this._bfsPlaces(cols, F.w);
        const many = items.length > 1;
        const heads = many ? items.length * S_SECTION + (items.length - 1) * S_SECTION_GAP : 0;
        const need = items.reduce((s, x) => s + x.rows.reduce((a, r) => a + r.need, 0), 0);
        const count = items.reduce((s, x) => s + x.rows.length, 0);
        // what the sheet has left opens the rows up, to their most
        const add = Math.max(0, Math.min(S_ROW[1] - S_ROW[0], (F.h - heads - need) / count));
        const kindOf = (s) => [s.words.kind, s.words.length].filter(Boolean).join(' · ');
        const nameOf = (i) => i.spec.words.name + (i.range ? ` · ${i.range}` : '');
        const specs = items.map(i => i.spec).filter((s, i, a) => a.indexOf(s) === i);
        const rows = items.flatMap(i => i.rows.map(x => x.r));
        const note = [`${this._bfsCount(specs)}.`, 'The arrow is the way the light travels.',
                      rows.some(r => r.sends === 'both') ? 'TX/RX: one strand carries both ways.' : '',
                      specs.some(s => s.cable.kind.startsWith('opticalcon')) ? 'An opticalCON crosses inside.' : '',
                      rows.some(r => r.far && !r.far.muted) ? 'An MTP strand comes out at the breakout on the one shown there.' : '']
            .filter(Boolean).join(' ');
        const info = { page: 'strands', w: F.w, rowH: Math.round(S_ROW[0] + add),
                       cables: items.map(i => ({ id: i.spec.cable.id, name: i.spec.words.name, strands: i.rows.map(x => x.r.n) })) };
        this._bfdPage(book, F, {
            title: `Fiber strands · ${this._bfdTitle(items.map(nameOf))}`, right: many ? '' : kindOf(specs[0]), note, info,
            height: S_HEADS + heads + need + add * count,
            names: rows.map(r => r.link && r.link.unit.name).filter((n, i, a) => n && a.indexOf(n) === i),
        }, (x0, top, width) => {
            this._bfsHeads(book, cols, X, x0, top, width);
            let y = top + S_HEADS;
            items.forEach((item, i) => {
                if (many) {
                    if (i) y += S_SECTION_GAP;
                    const s = item.spec;
                    const right = `${kindOf(s)} · ${s.used} of ${s.rows.length} used, ${s.spare} spare${s.bad ? `, ${s.bad} bad` : ''}`;
                    const rightW = this._bfW(book, right, FZ.kind, 700);
                    this._bText(book, nameOf(item), x0 + 4, y + 38,
                                { size: FZ.title - 4, weight: 700, maxWidth: width - rightW - 50, shrink: true });
                    this._bText(book, right, x0 + width - 4, y + 38, { size: FZ.kind, weight: 700, align: 'right' });
                    y += S_SECTION;
                }
                y = this._bfsDraw(book, cols, X, x0, y, width, item.rows.map(r => ({ ...r, h: r.need + add })));
            });
            return y;
        });
    }

    // The headings: the strand, then each end's columns under its name.
    _bfsHeads(book, cols, X, x0, top, width) {
        const ctx = book.ctx;
        const big = (t, a, b) => this._bText(book, t, x0 + (a + b) / 2, top + 30, { size: FZ.head, weight: 700, upper: true, align: 'center' });
        big('strand', 0, X.rule);
        big('at the processor', X.unit, X.tx + cols.chip);
        big('at the breakout', X.rx, X.end);
        const small = (t, x, align) => this._bText(book, t, x0 + x, top + 64, { size: FZ.small - 2, weight: 700, upper: true, color: MUTED, align });
        small('processor', X.unit);
        small('output', X.out);
        small('signal', X.tx + cols.chip / 2, 'center');
        small('signal', X.rx + cols.chip / 2, 'center');
        if (cols.farW) small('strand', X.far);
        small('breakout box', X.box);
        small('input', X.input);
        small('feeds', X.feeds);
        ctx.fillStyle = INK;
        ctx.fillRect(x0, top + S_HEADS - 9, width, 3);
        ctx.fillRect(x0 + X.rule - 1, top + 8, 3, S_HEADS - 17);
    }

    // The rows of one cable from `top`; their foot.
    _bfsDraw(book, cols, X, x0, top, width, rows) {
        const ctx = book.ctx;
        const press = book.meta.palette === 'printer';
        const red = press ? INK : BAD_INK;
        const pairOf = (r) => Math.floor((r.n - 1) / 2);
        let y = top;
        // the pairs told apart by a tint and a rule, a bad strand by its own
        for (const x of rows) {
            x.y = y;
            const tint = x.r.bad ? (press ? BAND_BG : BAD_ROW) : !press && pairOf(x.r) % 2 === 0 ? PAIR_ROW : null;
            if (tint) { ctx.fillStyle = tint; ctx.fillRect(x0, y, width, x.h); }
            y += x.h;
        }
        const rule = (at, w) => { ctx.fillStyle = INK; ctx.fillRect(x0, at - w / 2, width, w); };
        rule(top, 3);
        rows.forEach((x, i) => { if (i && pairOf(x.r) !== pairOf(rows[i - 1].r)) rule(x.y, 2); });
        rule(y, 3);
        ctx.fillRect(x0 + X.rule - 1, top, 3, y - top);
        rows.forEach((x, i) => {
            const { r, cells } = x;
            const yc = x.y + x.h / 2;
            const put = (lines, at, size, weight = 700, color = INK, ym = yc) =>
                this._bfdStack(book, lines.map(text => ({ text, size, weight, color })), x0 + at, ym, 'left');
            const word = (text, at, size, weight, color, align) =>
                this._bText(book, text, x0 + at, yc + size * 0.36, { size, weight, color, align });
            word(String(r.n), X.no, FZ.name, 700, INK, 'right');
            if (r.swatch) this._bfdSwatch(book, r.swatch, x0 + X.sw, yc - F_SW / 2, F_SW);
            const nameX = r.swatch ? X.name : X.sw;
            put(cells.name, nameX, FZ.strand);
            if (r.far) {
                if (r.far.swatch) this._bfdSwatch(book, r.far.swatch, x0 + X.far, yc - F_SW / 2, F_SW);
                put(cells.far, X.far + (r.far.swatch ? F_SW + F_SW_GAP : 0), r.far.muted ? FZ.note : FZ.strand,
                    r.far.muted ? 400 : 700, r.far.muted ? MUTED : INK);
            }
            if (r.bad) {
                // struck out, its swatch and its name - its number where it
                // has neither
                const w = Math.max(0, ...cells.name.map(t => this._bfW(book, t, FZ.strand, 700)));
                const a = w || r.swatch ? X.sw : X.no - this._bfW(book, String(r.n), FZ.name, 700);
                const b = w ? nameX + w : r.swatch ? X.sw + F_SW : X.no;
                ctx.fillStyle = red;
                ctx.fillRect(x0 + a - 6, yc - 2, b - a + 14, 4);
                word('BAD', X.unit, FZ.bad, 700, red);
                if (!r.link) word('do not use', X.unit + cols.badW, FZ.note, 400, MUTED);
            }
            if (!r.link) {
                if (!r.bad) word('spare', X.unit, FZ.note + 2, 400, MUTED);
                return;
            }
            put(cells.unit, X.unit + (r.bad ? cols.badW : 0), FZ.name);
            put(cells.out, X.out, FZ.strand);
            this._bfsSignal(book, cols, X, x0, yc, r.sends);
            put(cells.box, X.box, FZ.name);
            put(cells.input, X.input, FZ.strand);
            if (!x.span) return;
            const last = rows[i + x.span - 1];
            put(cells.feeds, X.feeds, FZ.note, 400, '#444444', x.span > 1 ? (x.y + last.y + last.h) / 2 : yc);
        });
        return y;
    }

    // TX and RX at either end of a strand, the sending end dark, and the
    // arrow the way the light travels: both ways on a BiDi link's strand.
    _bfsSignal(book, cols, X, x0, yc, sends) {
        const ctx = book.ctx;
        const chip = (x, text, dark) => {
            this._bwRound(ctx, x0 + x, yc - S_CHIP.h / 2, cols.chip, S_CHIP.h, 7, dark ? INK : '#ffffff', INK, F_PEN.tab);
            // (over the seams its rounded corners are filled in with)
            if (dark) { ctx.fillStyle = INK; ctx.fillRect(x0 + x + 2, yc - S_CHIP.h / 2 + 2, cols.chip - 4, S_CHIP.h - 4); }
            this._bText(book, text, x0 + x + cols.chip / 2, yc + FZ.chip * 0.36,
                        { size: FZ.chip, weight: 700, align: 'center', color: dark ? '#ffffff' : INK });
        };
        if (sends === 'A' || sends === 'B') {
            // straight through (a camera's): the same at both ends, no way
            // the light runs
            chip(X.tx, sends, false);
            chip(X.rx, sends, false);
            this._bfdStroke(book, [[x0 + X.tx + cols.chip + 8, yc], [x0 + X.rx - 8, yc]], F_PEN.wire);
            return;
        }
        const both = sends === 'both';
        chip(X.tx, both ? 'TX/RX' : sends ? 'TX' : 'RX', sends === true);
        chip(X.rx, both ? 'TX/RX' : sends ? 'RX' : 'TX', sends === false);
        const a = x0 + X.tx + cols.chip + 8, b = x0 + X.rx - 8;
        this._bfdStroke(book, [[sends === true ? a : a + 8, yc], [sends === false ? b : b - 8, yc]], F_PEN.wire);
        // a head, in slices from its point back
        const head = (tip, dir) => {
            ctx.fillStyle = INK;
            for (let i = 0; i < 16; i++) ctx.fillRect(dir > 0 ? tip - i - 1.2 : tip + i, yc - (i + 1) * 0.5, 1.2, i + 1);
        };
        if (sends !== false) head(b, 1);
        if (sends !== true) head(a, -1);
    }

    // ---- runs over barrels and signals (Layout View) ------------------------
    //
    // A box's link may reach it over several cables joined by barrels
    // (link.via, processor_catalog's Layout View section), and signals ride
    // the same cables (project.fiberSignals). Every cable a barrel joins to
    // another is drawn on a BARREL SHEET with every run on any of them: the
    // cable drawing with a CABLE column per leg and an AT <LOCATION> column
    // between each two, where a yellow box on the run's row says what the
    // barrel joins, strand to strand ("1 Blue -> 1 Blue": a barrel joins
    // strand k of one leg to strand k of the next, in the link's order). A
    // cable's spare strands are a dashed box under the rows. Runs on a
    // cable no barrel joins keep the drawing as it was; a signal on one
    // such cable is drawn on it, after its links. A signal reads
    // "<name> · <type>" at its own ends: the place, device and port it
    // starts and ends at.

    // A link's legs from the processor, each its cable record, its strands
    // (as the link stores them, once each) and the location of the barrel
    // after it: the via legs, then the box leg. Its box leg alone where it
    // has no via, or where a via leg's cable is not the show's.
    _bfLinkLegs(l) {
        const own = { cable: l.cable, strands: [...new Set(((l.link && l.link.strands) || []).map(Number))], at: null };
        const via = l.link && Array.isArray(l.link.via) ? l.link.via : [];
        if (!l.cable) return [];
        if (!via.length) return [own];
        const legs = via.map(v => ({ cable: this.getFiberCable(v && v.cable),
                                     strands: [...new Set(((v && v.strands) || []).map(Number))], at: (v && v.at) || null }));
        return legs.every(x => x.cable) ? [...legs, own] : [own];
    }

    // The name a place reads by: a location's (a beach), or a screen's
    // (`screen:<layerId>`); '' for none.
    _bfPlaceName(place) {
        if (!place) return '';
        const text = String(place);
        if (text.startsWith('screen:')) {
            const layer = ((this.project && this.project.layers) || []).find(l => String(l.id) === text.slice(7));
            return layer ? String(layer.name || '').trim() : '';
        }
        const beach = typeof this.beachById === 'function' ? this.beachById(text) : null;
        return beach ? String(beach.name || '').trim() : '';
    }

    // The show's signals on fiber, with their legs' cables: [{ signal,
    // legs }]. One with no legs yet, or on a Cat snake, is not drawn.
    _bfSignals() {
        const out = [];
        for (const signal of (this.project && this.project.fiberSignals) || []) {
            if (!signal || typeof signal !== 'object' || !signal.id) continue;
            const legs = fiberLinkLegs(signal).map(l => ({ cable: this.getFiberCable(l.cable),
                                                           strands: [...new Set((l.strands || []).map(Number))], at: l.at || null }));
            if (!legs.length || legs.some(l => !l.cable || this._bfIsSnake(l.cable))) continue;
            out.push({ signal, legs });
        }
        return out;
    }

    // A signal as a drawn row (_bfdRow's shape): "<name> · <type>" where
    // the processor stands, its from device and place under it, its from
    // port as the output; its to device (else place) where the breakout box
    // stands, its to port as the input. Its strands at the far end turn as
    // a link's do (_bStrandPiecesAtBox).
    _bfdSignalRow(signal, legs, k) {
        const type = fiberSignalType(signal.type);
        const name = String(signal.name || '').trim();
        const from = signal.from || {}, to = signal.to || {};
        const fromPlace = this._bfPlaceName(from.place), toPlace = this._bfPlaceName(to.place);
        const device = String(to.device || '').trim();
        const first = legs[0], last = legs[legs.length - 1];
        const box = { id: `sig:${signal.id}` };
        const crosses = last.cable.kind === 'opticalcon-duo' || last.cable.kind === 'opticalcon-quad';
        return {
            r: { link: { cable: last.cable, link: { strands: last.strands }, box, title: String(to.port || '') } },
            signal, box, legs, proc: null,
            unit: { key: `sig:${signal.id}`, name: name ? `${name} · ${type.name}` : type.name,
                    model: [String(from.device || '').trim(), fromPlace].filter(Boolean).join(' · '), notes: [] },
            output: String(from.port || '').trim(),
            near: first.strands.map(n => this._bStrandPiece(n, first.cable)),
            far: crosses ? last.strands.map(n => this._bStrandPiece(n, last.cable))
                : this._bStrandPiecesAtBox({ strands: last.strands }, last.cable),
            ext: null, input: String(to.port || '').trim(),
            boxName: device || toPlace || 'Not placed', boxNote: device ? toPlace : '',
            at: 1e6 + k,
        };
    }

    // The runs split (_bfdRuns): the cables joined by barrels, and every
    // cable joined to those, are one group each with every run on any of
    // them; the rest are plain.
    _bfdGroups(all) {
        const parent = new Map();
        const find = (x) => { while (parent.get(x) !== x) x = parent.get(x); return x; };
        const legsOf = (r) => r.legs || [];
        for (const r of all) for (const l of legsOf(r)) if (!parent.has(l.cable.id)) parent.set(l.cable.id, l.cable.id);
        for (const r of all) {
            for (let i = 1; i < legsOf(r).length; i++) {
                const a = find(r.legs[0].cable.id), b = find(r.legs[i].cable.id);
                if (a !== b) parent.set(b, a);
            }
        }
        const joined = new Set(all.filter(r => legsOf(r).length > 1).map(r => find(r.legs[0].cable.id)));
        const plain = [];
        const byRoot = new Map();
        for (const r of all) {
            const root = legsOf(r).length ? find(r.legs[0].cable.id) : null;
            if (root === null || !joined.has(root)) { plain.push(r); continue; }
            if (!byRoot.has(root)) byRoot.set(root, []);
            byRoot.get(root).push(r);
        }
        return { plain, groups: [...byRoot.values()].map(rows => this._bfbGroup(rows)) };
    }

    // One barrel sheet's runs: { rows, n, cables: [[cable] per leg],
    // heads: ['at hl truss' per barrel column], words: Map(cable id ->
    // _bfdCableWords) }. The rows in the order of their first cable, then
    // the next..., then the tray's, so each cable's runs stand together
    // and its bubble's wires never cross another's.
    _bfbGroup(list) {
        const order = list.slice().sort((a, b) => a.at - b.at);
        const rank = new Map();
        order.forEach(r => r.legs.forEach((l, s) => { const key = `${s}:${l.cable.id}`; if (!rank.has(key)) rank.set(key, rank.size); }));
        const n = Math.max(...list.map(r => r.legs.length));
        const of = (r, s) => (r.legs[s] ? rank.get(`${s}:${r.legs[s].cable.id}`) : -1);
        const rows = order.slice().sort((a, b) => {
            for (let s = 0; s < n; s++) if (of(a, s) !== of(b, s)) return of(a, s) - of(b, s);
            return a.at - b.at;
        });
        const cables = [];
        const words = new Map();
        for (let s = 0; s < n; s++) {
            const at = [];
            for (const r of rows) {
                const leg = r.legs[s];
                if (leg && !at.some(c => c.id === leg.cable.id)) at.push(leg.cable);
                if (leg && !words.has(leg.cable.id)) words.set(leg.cable.id, this._bfdCableWords({ cable: leg.cable }));
            }
            cables.push(at);
        }
        const heads = [];
        for (let s = 0; s < n - 1; s++) {
            const places = [...new Set(rows.filter(r => r.legs.length > s + 1).map(r => r.legs[s].at))];
            const name = places.length === 1 ? this._bfPlaceName(places[0]) : '';
            heads.push(name ? `at ${name}` : 'at the barrel');
        }
        return { rows, n, cables, heads, words };
    }

    _bfbWords(group, cable) {
        return group.words.get(cable.id) || this._bfdCableWords({ cable });
    }

    // A group's cables as the strand maps take them: each once, in the
    // order of its legs, with every run on it.
    _bfbCableItems(group) {
        const seen = new Set();
        const out = [];
        for (const list of group.cables) {
            for (const cable of list) {
                if (seen.has(cable.id)) continue;
                seen.add(cable.id);
                out.push({ cable, words: this._bfbWords(group, cable),
                           rows: group.rows.filter(r => r.legs.some(l => l.cable.id === cable.id)) });
            }
        }
        return out;
    }

    // A row's barrels, one per join of two of its legs: { stage, at, head,
    // per, pairs: [{ a, b }] } - "Barrel to XD A" (a coupler joins two MTP
    // or opticalCON ends; a hybrid two different ones), each strand of the
    // leg before it and the strand it joins on the next.
    _bfbBarrels(row) {
        const out = [];
        for (let s = 0; s < row.legs.length - 1; s++) {
            const a = row.legs[s], b = row.legs[s + 1];
            const join = fiberBarrelJoin(a.cable, b.cable);
            const word = join.per === 'cable' ? 'coupler' : join.hybrid ? 'hybrid barrel' : 'barrel';
            out.push({ stage: s, at: a.at, per: join.per, head: `${word} to ${row.boxName}`,
                       pairs: a.strands.map((n, i) => (b.strands[i] === undefined ? null
                           : { a: this._bStrandPiece(n, a.cable), b: this._bStrandPiece(b.strands[i], b.cable) })).filter(Boolean) });
        }
        return out;
    }

    // A barrel's line: "<swatch> 1 Blue -> <swatch> 1 Blue".
    _bfbPairW(book, p) {
        return F_SW * 2 + F_SW_GAP * 2 + this._bfW(book, `${p.a.text} → `, FZ.note, 700) + this._bfW(book, p.b.text, FZ.note, 700);
    }

    _bfbBarrelW(book, b) {
        return Math.max(this._bfW(book, this._bCaps(b.head), FZ.small, 700),
                        ...b.pairs.map(p => this._bfbPairW(book, p))) + F_PAD * 2 + 4;
    }

    _bfbBarrelH(b) {
        return 16 + FL(FZ.small) + 8 + b.pairs.length * (F_SW + 11) + 8;
    }

    // A barrel sheet's columns: the cable drawing's, with an AT column for
    // each barrel between two legs.
    _bfbColumns(book, group, k) {
        const items = group.cables.flat().map((cable, i) => ({ words: this._bfbWords(group, cable), rows: i ? [] : group.rows }));
        return this._bfdColumns(book, items, k, { n: group.n, heads: group.heads,
                                                  barrels: group.rows.flatMap(r => this._bfbBarrels(r)) });
    }

    // The rows of one part of a barrel sheet (_bfdLay), a gap where its
    // first cable changes, each with its barrels; a bubble per cable in
    // its leg's column, over the rows it carries.
    _bfbRows(book, cols, group, rows, bubbles) {
        group.rows.forEach((row, i) => {
            const gap = i && row.legs[0].cable.id !== group.rows[i - 1].legs[0].cable.id ? 1 : 0;
            const barrels = this._bfbBarrels(row).map(b => ({ ...b, h: this._bfbBarrelH(b) }));
            rows.push({ row, gap, need: this._bfdRowNeed(book, cols, row), barrels });
        });
        for (let s = 0; s < group.n; s++) {
            for (const cable of group.cables[s]) {
                const list = [];
                rows.forEach((r, i) => { const leg = r.row.legs[s]; if (leg && leg.cable.id === cable.id) list.push(i); });
                if (!list.length) continue;
                const item = { cable, words: this._bfbWords(group, cable), rows: list.map(i => rows[i].row), part: 1, parts: 1 };
                bubbles.push({ item, from: list[0], to: list[list.length - 1], list, stage: s, col: s ? `cable${s}` : 'cable',
                               ...this._bfdBubble(book, cols, item, list.length === 1) });
            }
        }
    }

    // Each cable's spare strands, a dashed box under the rows: a first
    // leg's beside the processor's plugs, a last leg's beside the
    // breakout's (a middle leg's has its strand map). { near, far, h }.
    _bfbSpares(book, cols, group, bubbles) {
        const near = [], far = [];
        const seen = new Set();
        for (const b of bubbles) {
            const cable = b.item.cable;
            if (seen.has(cable.id)) continue;
            seen.add(cable.id);
            const used = new Set();
            for (const row of group.all || group.rows) {
                for (const leg of row.legs) if (leg.cable.id === cable.id) leg.strands.forEach(n => used.add(n));
            }
            const bad = new Set(cable.badStrands || []);
            const spare = this.fiberStrandPositions(cable).filter(n => !used.has(n) && !bad.has(n));
            if (!spare.length) continue;
            const sp = { bubble: b, cable, text: `${this._bfRanges(spare)} spare` };
            if (b.stage === 0) near.push(sp);
            else if (b.item.rows.every(row => row.legs.length - 1 === b.stage)) far.push(sp);
        }
        const k = Math.max(near.length, far.length);
        return { near, far, h: k ? SPARE_GAP + k * (SPARE_H + SPARE_GAP) : 0 };
    }

    // Numbers as runs: "1-2, 5, 7-12".
    _bfRanges(list) {
        const runs = [];
        for (const n of [...new Set(list)].sort((a, b) => a - b)) {
            const last = runs[runs.length - 1];
            if (last && last[1] === n - 1) last[1] = n; else runs.push([n, n]);
        }
        return runs.map(([a, b]) => (a === b ? String(a) : `${a}-${b}`)).join(', ');
    }

    // Where a row's wires meet a bubble in leg column `s`: from its plug at
    // the processor or the barrel before, to the barrel after or its plug
    // at the breakout (a run with fewer legs than the sheet's to where its
    // barrel would be, then level on to its plug, _bfdDraw).
    _bfbWireEnds(row, s, X, x0, nb, fa) {
        const right = s < row.legs.length - 1 || X[`at${s}`] ? x0 + X[`at${s}`][0] : fa;
        return [s === 0 ? nb : x0 + X[`at${s - 1}`][1], right];
    }

    // A barrel: a yellow box (shaded on the press), its outline dashed, on
    // the row's middle - what it is and where the run goes, then each
    // strand and the strand it joins, swatched.
    _bfbBarrelDraw(book, a, b, yc, bar) {
        const ctx = book.ctx;
        const press = book.meta.palette === 'printer';
        const top = yc - bar.h / 2;
        ctx.fillStyle = press ? BAND_BG : BARREL.fill;
        ctx.fillRect(a, top, b - a, bar.h);
        ctx.strokeStyle = press ? INK : BARREL.ink;
        ctx.lineWidth = F_PEN.tab;
        ctx.setLineDash(F_DASH);
        ctx.strokeRect(a, top, b - a, bar.h);
        ctx.setLineDash([]);
        const color = press ? INK : BARREL.text;
        this._bText(book, bar.head, (a + b) / 2, top + 16 + FZ.small * 0.8,
                    { size: FZ.small, weight: 700, upper: true, align: 'center', color, maxWidth: b - a - F_PAD * 2, shrink: true });
        let y = top + 16 + FL(FZ.small) + 8;
        for (const p of bar.pairs) {
            const ym = y + F_SW / 2;
            const first = `${p.a.text} → `;
            let x = (a + b) / 2 - this._bfbPairW(book, p) / 2;
            if (p.a.swatch) this._bfdSwatch(book, p.a.swatch, x, ym - F_SW / 2, F_SW);
            x += F_SW + F_SW_GAP;
            this._bText(book, first, x, ym + FZ.note * 0.36, { size: FZ.note, weight: 700, color });
            x += this._bfW(book, first, FZ.note, 700);
            if (p.b.swatch) this._bfdSwatch(book, p.b.swatch, x, ym - F_SW / 2, F_SW);
            x += F_SW + F_SW_GAP;
            this._bText(book, p.b.text, x, ym + FZ.note * 0.36, { size: FZ.note, weight: 700, color });
            y += F_SW + 11;
        }
    }

    // The spare strands' boxes under the rows, from `top`: each dashed and
    // gray, its dashed wire to its cable's bubble.
    _bfbSparesDraw(book, lay, X, x0, top) {
        const ctx = book.ctx;
        const stroke = (points) => {
            ctx.strokeStyle = SPARE_INK;
            ctx.lineWidth = 2.4;
            ctx.setLineDash([10, 7]);
            ctx.beginPath();
            points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            ctx.stroke();
            ctx.setLineDash([]);
        };
        const curve = (x1, y1, x2, y2) => {
            const m = (x1 + x2) / 2;
            return Array.from({ length: 29 }, (_, i) => {
                const t = i / 28, u = 1 - t;
                return [u * u * u * x1 + 3 * u * t * m + t * t * t * x2,
                        (u * u * u + 3 * u * u * t) * y1 + (3 * u * t * t + t * t * t) * y2];
            });
        };
        const put = (list, col) => list.forEach((sp, k) => {
            const a = x0 + X[col][0], b = x0 + X[col][1];
            const y = top + SPARE_GAP + k * (SPARE_H + SPARE_GAP);
            const yc = y + SPARE_H / 2;
            const [ca, cb] = [x0 + X[sp.bubble.col][0], x0 + X[sp.bubble.col][1]];
            stroke(col === 'near' ? curve(b, yc, ca, sp.bubble.yc) : curve(a, yc, cb, sp.bubble.yc));
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(a, y, b - a, SPARE_H);
            stroke([[a, y], [b, y], [b, y + SPARE_H], [a, y + SPARE_H], [a, y]]);
            this._bText(book, sp.text, (a + b) / 2, yc + FZ.note * 0.36,
                        { size: FZ.note, align: 'center', color: MUTED, maxWidth: b - a - F_PAD * 2, shrink: true });
        });
        put(lay.spares.near, 'near');
        put(lay.spares.far, 'far');
    }

    // A group's barrel sheets: its columns and frame as the drawings', the
    // rows in as many parts as the sheet's height takes.
    _bfbSheets(book, group) {
        const { cols: least, F } = this._bfdFrames(book, k => this._bfbColumns(book, group, k),
                                                   F_PAGE_ROWS * F_ROW + F_GAP[1], F_HEADS + F_HEAD_GAP);
        const cols = this._bfdPlaces(least, F.w);
        const part = (rows, i = 1, n = 1) => ({ ...group, rows, all: group.rows, part: i, parts: n });
        const parts = [];
        for (let at = 0; at < group.rows.length;) {
            let to = at + 1;
            while (to < group.rows.length && this._bfdLay(book, cols, null, part(group.rows.slice(at, to + 1))).min <= F.h) to++;
            parts.push(group.rows.slice(at, to));
            at = to;
        }
        parts.forEach((rows, i) => this._bfbSheet(book, cols, F, part(rows, i + 1, parts.length)));
    }

    // Where a group's runs start and end, for its title: "Video World to
    // Screen C, Screen H" - each processor's location (else its name) or a
    // signal's from place, and each box's location (else the screens it
    // feeds, else the box) or a signal's to place.
    _bfbTitle(group) {
        const from = [], to = [];
        const add = (list, t) => { const s = String(t || '').trim(); if (s && !list.includes(s)) list.push(s); };
        for (const r of group.rows) {
            if (r.signal) {
                add(from, this._bfPlaceName((r.signal.from || {}).place) || r.unit.name);
                add(to, this._bfPlaceName((r.signal.to || {}).place) || r.boxName);
                continue;
            }
            add(from, this._bfPlaceName(r.proc && r.proc.beachId) || r.unit.name);
            const place = this.pullLocationOf(r.box);
            const screens = place ? [place]
                : r.boxNote && !r.boxNote.startsWith('backup of ') ? r.boxNote.split(', ') : [r.boxName];
            screens.forEach(s => add(to, s));
        }
        return `${this._bfdTitle(from)} to ${this._bfdTitle(to)}`;
    }

    // "Yellow: the barrels at HL Truss join VW-HL TRUSS to HL TRUSS-C and
    // HL TRUSS-H." - each location's on the page.
    _bfbJoinsNote(lay, group, tint) {
        const at = new Map();
        lay.rows.forEach(r => r.barrels.forEach(b => {
            if (!at.has(b.at)) at.set(b.at, { near: [], far: [] });
            const e = at.get(b.at);
            const a = this._bfbWords(group, r.row.legs[b.stage].cable).name;
            const c = this._bfbWords(group, r.row.legs[b.stage + 1].cable).name;
            if (!e.near.includes(a)) e.near.push(a);
            if (!e.far.includes(c)) e.far.push(c);
        }));
        const list = (names) => (names.length < 2 ? names.join('')
            : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
        const parts = [...at].map(([place, e]) => `the barrels at ${this._bfPlaceName(place) || 'their location'} join ${list(e.near)} to ${list(e.far)}`);
        return parts.length ? `${tint}: ${parts.join('; ')}.` : '';
    }

    // One barrel sheet: the cable drawing with its barrels and spares.
    _bfbSheet(book, cols, F, group) {
        const lay = this._bfdLay(book, cols, null, group);
        const t = lay.full > lay.min ? Math.max(0, Math.min(1, (F.h - lay.min) / (lay.full - lay.min))) : 1;
        let y = 0;
        for (const r of lay.rows) {
            y += r.gap * (F_GAP[0] + (F_GAP[1] - F_GAP[0]) * t);
            r.y = y;
            r.h = r.need + (r.full - r.need) * t;
            y += r.h;
        }
        y += lay.spares.h;
        const rows = lay.rows.map(r => r.row);
        const extHead = this._bfdExtHead(rows);
        const tint = book.meta.palette === 'printer' ? 'Shaded' : 'Yellow';
        const note = [this._bfbJoinsNote(lay, group, tint), this._bfdNote(rows, extHead)].filter(Boolean).join(' ');
        const units = lay.units.map(u => rows[u.from].unit.name);
        const name = (cable) => this._bfbWords(group, cable).name;
        const info = {
            page: 'barrels', w: F.w, rowH: Math.round(Math.min(...lay.rows.map(r => r.h))), units,
            stages: group.n, heads: group.heads, part: group.part, parts: group.parts,
            cables: lay.bubbles.map(b => ({ id: b.item.cable.id, name: b.item.words.name, stage: b.stage, runs: b.list.length })),
            barrels: lay.rows.flatMap((r, i) => r.barrels.map(b => ({
                row: i, stage: b.stage, at: this._bfPlaceName(b.at), head: b.head, per: b.per,
                pairs: b.pairs.map(p => [p.a.text, p.b.text]) }))),
            spares: [...lay.spares.near.map(s => ({ cable: name(s.cable), text: s.text, side: 'processor' })),
                     ...lay.spares.far.map(s => ({ cable: name(s.cable), text: s.text, side: 'breakout' }))],
            links: rows.map(r => ({ unit: r.unit.name, output: r.output, box: r.boxName, input: r.input,
                                    signal: !!r.signal, cables: r.legs.map(l => name(l.cable)) })),
        };
        const title = this._bfbTitle(group) + (group.parts > 1 ? ` (${group.part} of ${group.parts})` : '');
        this._bfdPage(book, F, {
            title: `Fiber · ${title}`, note: note || null, height: F_HEADS + F_HEAD_GAP + y, info,
            names: units.filter((n, i, a) => a.indexOf(n) === i),
        }, (x0, top) => {
            this._bfdHeads(book, cols.X, extHead, x0, top, F.w, group.heads);
            this._bfdDraw(book, lay, cols.X, x0, top + F_HEADS + F_HEAD_GAP);
            return top + F_HEADS + F_HEAD_GAP + y;
        });
    }

    // What each end of a run's strand on leg `k` meets, as its strand map
    // prints it: { unit, output, boxName, input, boxNote }. The processor
    // and output at the first leg's processor end, the breakout box, its
    // input and what it feeds at the last leg's breakout end; an end at a
    // barrel names its location and the strand it joins on the other
    // cable, and what the run goes on to.
    _bfsEnds(link, k, i) {
        const ends = { unit: link.unit.name, output: link.output, boxName: link.boxName, input: link.input, boxNote: link.boxNote };
        const legs = link.legs || [];
        const strand = (leg) => [leg.cable.name || this.fiberKindWord(leg.cable.kind),
                                 leg.strands[i] === undefined ? '' : this._bStrandPiece(leg.strands[i], leg.cable).text]
            .filter(Boolean).join(' ');
        if (k > 0 && legs[k - 1]) {
            ends.unit = `Barrel at ${this._bfPlaceName(legs[k - 1].at) || 'its location'}`;
            ends.output = strand(legs[k - 1]);
        }
        if (k < legs.length - 1) {
            ends.boxName = `Barrel at ${this._bfPlaceName(legs[k].at) || 'its location'}`;
            ends.input = strand(legs[k + 1]);
            ends.boxNote = [`to ${link.boxName}`, link.boxNote].filter(Boolean).join(' · ');
        }
        return ends;
    }

    // A signal's strand at its near end as the map draws it: true it
    // sends (TX), false it receives (RX), 'both' (TX/RX), or 'A' / 'B'
    // straight through.
    _bfsSends(role) {
        const near = role && role.near;
        return near === 'TX' ? true : near === 'RX' ? false : near === 'TX/RX' ? 'both' : near || null;
    }

    _bfsSendsText(sends) {
        return sends === 'both' ? 'TX/RX' : sends === true ? 'TX' : sends === false ? 'RX' : sends;
    }

    // ---- the pick list: fiber, barrels, breakouts ---------------------------

    // Every run of the show on fiber, as the pick list reads it: each link
    // of a box that prints (its legs from its processor) and each signal:
    // [{ legs, start, end, l?, box?, signal? }] - `start` where its first
    // leg starts (the processor's location, else its name; a signal's from
    // place), `end` where its last ends (the box's location, else the
    // screens it feeds, else the box; a signal's to place).
    _bfShowRuns() {
        const out = [];
        if (typeof this._fiberAllBoxes !== 'function' || typeof this.fiberBoxLinks !== 'function') return out;
        for (const { box, card, proc } of this._fiberAllBoxes()) {
            if (!this._bBoxPrints(box, card, proc)) continue;
            for (const l of this.fiberBoxLinks(box)) {
                if (!l.cable || this._bfIsSnake(l.cable)) continue;
                // (`end` read only where it is printed: a box's screens are
                // its ports' runs, read cabinet by cabinet)
                const end = () => {
                    const note = box.linkHost ? '' : this._bfBoxNote(box);
                    return this.pullLocationOf(box) || (note.startsWith('backup of ') ? '' : note) || this._bBoxTitle(box);
                };
                out.push({ legs: this._bfLinkLegs(l), l, box, end,
                           start: this._bfPlaceName(proc && proc.beachId) || (proc && (proc.name || proc.deviceName)) || '' });
            }
        }
        for (const { signal, legs } of this._bfSignals()) {
            const from = signal.from || {}, to = signal.to || {};
            out.push({ legs, signal, start: this._bfPlaceName(from.place) || String(from.device || ''),
                       end: () => this._bfPlaceName(to.place) || String(to.device || '') });
        }
        return out;
    }

    // THE PICK LIST'S ROWS (Layout View's "Goes on the pick list", the
    // binder's PULL LIST · FIBER sheet and the show pull sheet's barrels
    // and earlier legs all read these): every row of the show, or those of
    // one cable (`cableId`: that cable, the barrels joining it, the
    // fan-outs at its end).
    //   { cables: [{ cableId, qty, type, label, from, to, length,
    //                pull: { length, pieces, notes, at } }],
    //     barrels: [{ qty, type, at, where, joins, label }],
    //     breakouts: [{ qty, type, where, for }],
    //     counts: { cables, barrels, breakouts } }
    // A cable's type is its kind, its ends and its mode ("TAC 24 · LC
    // duplex · Single mode"); a barrel's its ends' and its mode ("LC duplex
    // barrel · Single mode"), counted as fiber_barrels counts them - one a
    // duplex pair, one a strand on single plugs, one MTP or opticalCON
    // coupler for every run between the same two cables.
    // `pull` (the show pull sheet's read): the cables' and barrels' rows
    // only, without the words it does not print (FROM, TO, the fan-outs).
    fiberPickRows(cableId = null, { pull = false } = {}) {
        const runs = this._bfShowRuns();
        const name = (cable) => cable.name || this.fiberKindWord(cable.kind);
        const startOf = (run, i) => (i ? this._bfPlaceName(run.legs[i - 1].at) : run.start);
        const endOf = (run, i) => (i < run.legs.length - 1 ? this._bfPlaceName(run.legs[i].at) : pull ? '' : run.end());
        const byCable = new Map();
        for (const run of runs) {
            run.legs.forEach((leg, i) => {
                if (cableId && leg.cable.id !== cableId) return;
                if (!byCable.has(leg.cable.id)) byCable.set(leg.cable.id, { cable: leg.cable, from: [], to: [], at: null });
                const c = byCable.get(leg.cable.id);
                const a = startOf(run, i), b = endOf(run, i);
                if (a && !c.from.includes(a)) c.from.push(a);
                if (b && !c.to.includes(b)) c.to.push(b);
                // (pulled where its far end is: a barrel's location, a box's)
                if (c.at === null) {
                    c.at = i < run.legs.length - 1 ? b : run.box ? this.pullLocationOf(run.box) : run.end();
                }
            });
        }
        const order = this.getFiberCables().map(c => c.id);
        const cables = [...byCable.values()].sort((a, b) => order.indexOf(a.cable.id) - order.indexOf(b.cable.id)).map(c => {
            const ft = this.parseCableLength(c.cable.ft);
            const has = Number.isFinite(ft) && ft > 0;
            const len = typeof this._pullFiberCableLength === 'function' ? this._pullFiberCableLength(c.cable, ft) : { text: '' };
            return { cableId: c.cable.id, qty: 1, type: this.fiberCableTypeText(c.cable), label: c.cable.name || '',
                     from: c.from.join(', '), to: c.to.join(', '),
                     length: has ? this.pullLengthText(ft, this.fiberStockKind(c.cable)) : 'no length',
                     pull: { length: len.text, pieces: len.pieces || null,
                             notes: has ? this.fiberCableOverText(c.cable) : 'no length', at: c.at || null } };
        });
        const groups = new Map();
        const whole = new Set();
        for (const run of runs) {
            for (let i = 0; i < run.legs.length - 1; i++) {
                const a = run.legs[i], b = run.legs[i + 1];
                if (cableId && a.cable.id !== cableId && b.cable.id !== cableId) continue;
                const join = fiberBarrelJoin(a.cable, b.cable);
                let qty = join.per === 'pair' ? Math.ceil(a.strands.length / 2) : a.strands.length;
                if (join.per === 'cable') {
                    const key = `${a.at}|${a.cable.id}|${b.cable.id}`;
                    qty = whole.has(key) ? 0 : 1;
                    whole.add(key);
                }
                const type = [`${join.type || 'Fiber'} ${join.per === 'cable' ? 'coupler' : 'barrel'}`,
                              this.fiberModeWord(this.fiberCableMode(a.cable))].filter(Boolean).join(' · ');
                const key = `${a.at}|${type}`;
                if (!groups.has(key)) groups.set(key, { at: a.at, where: this._bfPlaceName(a.at), type, qty: 0, near: new Map() });
                const g = groups.get(key);
                g.qty += qty;
                if (!g.near.has(a.cable.id)) g.near.set(a.cable.id, { cable: a.cable, strands: [], far: new Map() });
                const n = g.near.get(a.cable.id);
                n.strands.push(...a.strands);
                if (!n.far.has(b.cable.id)) n.far.set(b.cable.id, { cable: b.cable, strands: [] });
                n.far.get(b.cable.id).strands.push(...b.strands);
            }
        }
        const beachOrder = (typeof this.getBeaches === 'function' ? this.getBeaches() : []).map(b => b.id);
        const barrels = [...groups.values()].sort((a, b) => beachOrder.indexOf(a.at) - beachOrder.indexOf(b.at)).map(g => {
            const near = [...g.near.values()];
            return { qty: g.qty, type: g.type, at: g.at, where: g.where,
                     joins: near.map(n => `${name(n.cable)} #${this._bfRanges(n.strands)} to `
                         + [...n.far.values()].map(f => `${name(f.cable)} #${this._bfRanges(f.strands)}`).join(', ')).join('; '),
                     label: near.map(n => `${name(n.cable)} to ${[...n.far.values()].map(f => name(f.cable)).join(', ')}`).join('; ') };
        });
        const exts = new Map();
        for (const run of pull ? [] : runs) {
            if (!run.l || !this.fiberLinkExtension(run.l) || (cableId && run.l.cable.id !== cableId)) continue;
            const [type, length] = this._pullFiberExtensionCells(run.l);
            const text = [type, length].filter(Boolean).join(' · ');
            if (!exts.has(text)) exts.set(text, { type: text, qty: 0, by: new Map() });
            const e = exts.get(text);
            e.qty++;
            const note = this._bfBoxNote(run.box);
            const where = this.pullLocationOf(run.box) || (note.startsWith('backup of ') ? '' : note);
            if (!e.by.has(where)) e.by.set(where, []);
            const box = this._bBoxTitle(run.box);
            if (!e.by.get(where).includes(box)) e.by.get(where).push(box);
        }
        const breakouts = [...exts.values()].map(e => ({
            qty: e.qty, type: e.type, where: [...e.by.keys()].filter(Boolean).join(', '),
            for: e.by.size > 1 ? [...e.by].map(([w, boxes]) => `${boxes.join(', ')}${w ? ` (${w})` : ''}`).join(' · ')
                : [...e.by.values()][0].join(', '),
        }));
        const sum = (list) => list.reduce((s, r) => s + r.qty, 0);
        return { cables, barrels, breakouts, counts: { cables: sum(cables), barrels: sum(barrels), breakouts: sum(breakouts) } };
    }

    // THE PULL LIST · FIBER SHEET (Layout View, after the strand maps): the
    // pick list's three tables - FIBER CABLES, BARRELS, BREAKOUTS AND
    // FAN-OUTS - where the show has a barrel; the type as large as the
    // sheet holds it (up to PULL_CAP), running on to "(cont.)" sheets, each
    // table's heading again, where it does not fit at 1.
    _bfPullSheet(book) {
        const pick = this.fiberPickRows();
        if (!pick.barrels.length) return;
        const c = pick.counts;
        const col = (title, w) => ({ title, w });
        const specs = [
            { title: `Fiber cables · ${c.cables}`,
              cols: [col('qty', 0.3), col('type', 1.5), col('label', 0.9), col('from', 0.9), col('to', 1.2), col('length', 0.5)],
              rows: pick.cables.map(r => ({ cells: [String(r.qty), r.type, r.label, r.from, r.to, r.length] })) },
            { title: `Barrels · ${c.barrels}`,
              cols: [col('qty', 0.3), col('type', 1.3), col('where', 0.8), col('joins', 2.2)],
              rows: pick.barrels.map(r => ({ cells: [String(r.qty), r.type, r.where, r.joins] })) },
            { title: `Breakouts and fan-outs · ${c.breakouts}`,
              cols: [col('qty', 0.3), col('type', 1.3), col('where', 1.2), col('for', 1.8)],
              rows: pick.breakouts.length ? pick.breakouts.map(r => ({ cells: [String(r.qty), r.type, r.where, r.for] }))
                  : [{ cells: ['', 'none', '', ''] }] },
        ];
        const da = book.geo.da;
        const under = 16 + BUBBLE_H;
        const blocksAt = (w) => specs.map(s => this._bTableLines(book, { ...s, width: w }));
        const tall = (blocks) => blocks.reduce((h, L, i) => h + (i ? BLOCK_GAP * 2 : 0) + L.reduce((a, l) => a + l.h, 0), 0);
        let pages = null, scale = 1;
        for (let s = Math.min(FILL_CAP, PULL_CAP); s >= 1; s = Math.round((s - 0.05) * 100) / 100) {
            const blocks = blocksAt(da.w / s);
            if ((GROUP_H + 10 + tall(blocks) + under) * s <= da.h) { pages = [blocks]; scale = s; break; }
        }
        if (!pages) {
            // a line at a time, each table's heading again on the next sheet
            const room = da.h - GROUP_H - 10 - under;
            pages = [[]];
            let h = 0;
            for (const L of blocksAt(da.w)) {
                const heads = L.filter(l => l.head);
                let cur = [];
                pages[pages.length - 1].push(cur);
                h += pages[pages.length - 1].length > 1 ? BLOCK_GAP * 2 : 0;
                for (const line of L) {
                    const page = pages[pages.length - 1];
                    if (h + line.h > room && (cur.some(l => !l.head) || page.length > 1)) {
                        // (a table whose heading alone would stand at the
                        // foot moves on whole)
                        if (!cur.some(l => !l.head)) page.pop();
                        else cur = heads.slice();
                        pages.push([cur]);
                        h = cur.reduce((a, l) => a + l.h, 0);
                    }
                    cur.push(line);
                    h += line.h;
                }
            }
        }
        pages.forEach((blocks, i) => {
            const cont = i ? ' (cont.)' : '';
            this._bfdPage(book, { scale, w: da.w / scale - 0.5 }, {
                title: `Pull list · Fiber, barrels, breakouts${cont}`, sheetTitle: `Pull list · Fiber${cont}`,
                note: 'The same lines are on the show pull sheet, each where it is pulled.',
                height: 10 + tall(blocks), names: [],
                info: { page: 'pull', part: i + 1, parts: pages.length, counts: c,
                        cables: pick.cables.map(r => ({ qty: r.qty, type: r.type, label: r.label, from: r.from, to: r.to, length: r.length })),
                        barrels: pick.barrels.map(r => ({ qty: r.qty, type: r.type, where: r.where, joins: r.joins })),
                        breakouts: pick.breakouts },
            }, (x0, top, w) => {
                let y = top + 10;
                blocks.forEach((L, k) => {
                    if (k) y += BLOCK_GAP * 2;
                    for (const line of L) { line.draw(book.ctx, x0, y, w); y += line.h; }
                });
                return y;
            });
        });
    }

    // ---- the Cat snake page's tables ----------------------------------------

    // A Cat snake's CHANNEL map per snake some link takes, in the order the
    // drawing first reaches each (tray order; the show's own order between
    // snakes first reached on one link): a band per processor ("S1 · SX40"),
    // then each of its links on the snake - its channel, the output, the
    // breakout box input - the channel being the same at both ends; its
    // spares as one line, "Ch 5 · spare (1)".
    _bfChannelSpecs(procs) {
        const out = [];
        for (const cable of this.getFiberCables()) {
            const rows = [];
            for (const p of procs) {
                const mine = p.rows.filter(r => r.fiber && r.link.cable && r.link.cable.id === cable.id);
                if (!mine.length) continue;
                rows.push({ band: [p.title, p.model].filter(Boolean).join(' · ') });
                for (const r of mine) {
                    rows.push({ cells: [((r.link.link && r.link.link.strands) || []).join(', '), r.cells[0], r.cells[3]] });
                }
            }
            if (!rows.length) continue;
            // the channels of the boxes that print: a box off paper leaves
            // its channels spare (owner, 2026-11-17)
            const used = new Set();
            for (const { box, card, proc } of this._fiberAllBoxes()) {
                if (!this._bBoxPrints(box, card, proc)) continue;
                for (const link of Object.values(box.fiberLinks || {})) {
                    if (link && link.cable === cable.id) (link.strands || []).forEach(n => used.add(n));
                }
            }
            const spare = this.fiberStrandPositions(cable).filter(n => !used.has(n));
            out.push({ cable, title: this._bStrandMapTitle(cable), rows, spare: this._bfSpareText(spare, cable) });
        }
        const order = procs.flatMap(p => p.rows).map(r => r.link.cable && r.link.cable.id);
        const at = (spec) => order.indexOf(spec.cable.id);
        return out.map((spec, i) => ({ spec, i })).sort((a, b) => (at(a.spec) - at(b.spec)) || (a.i - b.i))
            .map(x => x.spec);
    }

    // THE CAT CABLES table (owner, 2026-11-19), on the Cat snake page where
    // no Fiber page prints: each link on a Cat cable of its own, under a
    // band per processor - OUTPUT | CABLE | BREAKOUT BOX, the cable in the
    // processor page's words ("Cat6A 1 150'"). A spec the channel maps'
    // three columns lay out (`cat`); null with none.
    _bfCatCableSpec(procs) {
        const rows = [];
        for (const p of procs) {
            const mine = p.rows.filter(r => r.link.copper);
            if (!mine.length) continue;
            rows.push({ band: [p.title, p.model].filter(Boolean).join(' · ') });
            for (const r of mine) rows.push({ cells: [r.cells[0], r.cells[1], r.cells[3]] });
        }
        return rows.length ? { cat: true, title: 'Cat cables', rows, spare: '' } : null;
    }

    // The spare channels as runs by name: "Ch 3 to Ch 5 · spare (3)"; ''
    // where none.
    _bfSpareText(spare, cable) {
        if (!spare.length) return '';
        const runs = [];
        for (const n of spare) {
            const last = runs[runs.length - 1];
            if (last && last[1] === n - 1) last[1] = n;
            else runs.push([n, n]);
        }
        const name = (n) => this.fiberStrandName(n, cable);
        return runs.map(([a, b]) => (a === b ? name(a) : `${name(a)} to ${name(b)}`)).join(', ')
            + ` · spare (${spare.length})`;
    }

    // The show pull list's Cat snake rows: each snake a link takes, by the
    // type the pull list gives it - its rows as they stand, merged, counted
    // and edited as the pull sheet has them.
    _bfPullRows(list) {
        const types = new Set();
        for (const { box } of this._fiberAllBoxes()) {
            for (const l of this.fiberBoxLinks(box)) if (this._bfIsSnake(l.cable)) types.add(this.fiberCableTypeText(l.cable));
        }
        return ((list && list.totals) || []).filter(r => r && types.has(r.type));
    }

    // The tables as blocks, measured at `width`: the channel maps, then the
    // snakes to pull, each column's share its content's whole width.
    _bfTableBlocks(book, specs, pull, width) {
        const need = (s, i, dflt) => (s.need && s.need[i] > 0 ? s.need[i] : dflt);
        const blocks = specs.map(s => {
            const lines = this._bTableLines(book, { title: s.title, width, rows: s.rows, cols: this._bfChannelCols(s, need) });
            if (s.spare) lines.push(...this._bfNoteLines(book, s.spare, width));
            return { lines };
        });
        const cols = this._bPullCableCols('gear').slice(1);
        blocks.push({ lines: this._bTableLines(book, {
            title: 'Cat snakes · pull list', width, cols, whole: true,
            rows: pull.length ? pull.map(r => ({ cells: [...this._bPullCableCells(r), this._bQty(r.qty), r.label || ''] }))
                : [{ cells: ['none', '', '', ''] }],
        }) });
        return blocks;
    }

    // A channel map's columns: CHANNEL | OUTPUT | BREAKOUT BOX (owner,
    // 2026-11-18: "channel, processor output, breakout box input"), each
    // its content's share (_bfTableNatural) where measured.
    // The CAT CABLES table's (`s.cat`): OUTPUT | CABLE | BREAKOUT BOX.
    _bfChannelCols(s, need) {
        if (s.cat) {
            return [{ title: 'output', w: need(s, 0, 0.8), list: 2 },
                    { title: 'cable', w: need(s, 1, 1.2), list: 2, words: true },
                    { title: 'breakout box', w: need(s, 2, 1.2), list: 2, words: 'on' }];
        }
        return [{ title: 'channel', w: need(s, 0, 0.6) },
                { title: 'output', w: need(s, 1, 0.8), list: 2 },
                { title: 'breakout box', w: need(s, 2, 1.2), list: 2, words: 'on' }];
    }

    // A muted line under a table (its spares), wrapped at its words.
    _bfNoteLines(book, text, width) {
        const lines = this._bWrap(book, text, SZ.cell, 400, width - 24, 4);
        return lines.map((t, i) => ({ h: i ? ROW_H - 8 : ROW_H, draw: (ctx, x, y) => {
            this._bText(book, t, x + 12, y + (i ? 19 : 27), { size: SZ.cell, color: MUTED });
            if (i === lines.length - 1) { ctx.fillStyle = FAINT; ctx.fillRect(x, y + (i ? ROW_H - 8 : ROW_H) - 2, width, 2); }
        } }));
    }

    // The tables' natural width: every row on one line, and the pull list's
    // rows whole. The sheet gives them that where it has the room, else
    // what it has (they wrap), never under COL_W.
    _bfTableNatural(book, specs, pull) {
        const ctx = book.measureCtx;
        const padX = 12;
        const width = (t, size, weight) => { ctx.font = this._bFont(size, weight); return ctx.measureText(t).width + padX * 2; };
        let need = 0;
        for (const s of specs) {
            const cell = this._bfChannelCols(s, (_s, _i, d) => d).map(c => width(this._bCaps(c.title), SZ.th, 700));
            for (const r of s.rows) {
                if (r.band !== undefined) continue;
                r.cells.forEach((t, i) => { cell[i] = Math.max(cell[i], width(String(t || ''), SZ.cell, 400)); });
            }
            s.need = cell;
            need = Math.max(need, cell.reduce((a, b) => a + b, 0));
        }
        const pullCols = this._bPullCableCols('gear').slice(1);
        const rows = pull.map(r => ({ cells: [...this._bPullCableCells(r), this._bQty(r.qty), r.label || ''] }));
        need = Math.max(need, this._bColNeeds(book, pullCols, rows, padX, true).reduce((a, b) => a + b, 0));
        return Math.max(COL_W, Math.ceil(need) + 2);
    }

    // ---- the Cat snake page's drawing: its geometry -------------------------

    _bfW(book, text, size, weight = 400) {
        const ctx = book.measureCtx;
        ctx.font = this._bFont(size, weight);
        return ctx.measureText(String(text == null ? '' : text)).width;
    }

    // The drawing's columns, measured from everything they must hold - each
    // at least as wide as its heading - and every processor as a GROUP of
    // rows: { x: {...}, w, groups: [{ p, rows, h, lines }] }.
    _bfGeometry(book, procs) {
        const head = (t) => this._bfW(book, this._bCaps(t), SZ.th, 700) + 16;
        const max = (list, f) => list.reduce((m, x) => Math.max(m, f(x)), 0);
        const rows = procs.flatMap(p => p.rows);
        // the processor block: its name (with its backup), model, redundancy
        const procNat = max(procs, p => Math.max(this._bfW(book, p.title, DZ.name, 700),
                                                 p.backup ? this._bfW(book, `and ${p.backup}`, DZ.name, 700) : 0,
                                                 this._bfW(book, p.model, DZ.model),
                                                 this._bfW(book, p.redundancy, DZ.small)));
        const PW = Math.max(head('processor'), Math.min(PROC_W[1], Math.max(PROC_W[0], procNat + PAD * 2)));
        const TW = Math.max(head('output'), max(rows, r => this._bfW(book, r.cells[0], DZ.tab)) + PAD * 2, 80);
        const plugW = (r, end) => {
            const ps = this._bfPlug(r, end);
            const sw = ps.some(x => x.swatch) ? SW + 8 : 0;
            return ps.length ? max(ps, x => (x.swatch || !x.muted ? sw : 0)
                + this._bfW(book, x.text, x.muted ? DZ.small : DZ.strand)) + PAD * 2 : 0;
        };
        const GW = Math.max(head('at the processor'), head('at the breakout'),
                            max(rows, r => Math.max(plugW(r, 'p'), plugW(r, 'b'))));
        const pillW = max(rows, r => this._bfW(book, this._bfPill(r).text, DZ.pill, 700)) + PILL_PAD * 2;
        const CW = Math.max(head('cable'), pillW + RUN * 2);
        const XW = Math.max(60, max(rows, r => this._bfW(book, r.link.title, DZ.tab)) + PAD * 2);
        // (a box is as wide as its name, its note a little past it at
        // most - a long list of screens wraps, never widens the drawing)
        const boxNat = max(rows, r => {
            const t = this._bfW(book, this._bBoxTitle(r.link.box), DZ.box, 700);
            return Math.max(t, Math.min(this._bfW(book, this._bfBoxNote(r.link.box), DZ.note), Math.max(t, 140) * 1.3));
        });
        const BW = Math.max(head('breakout box') - XW, Math.min(BOX_W[1], Math.max(BOX_W[0], boxNat + PAD * 2)));
        const x = {};
        x.P0 = 0; x.P1 = PW;
        x.T0 = x.P1; x.T1 = x.T0 + TW;
        x.G0 = x.T1 + LEAD; x.G1 = x.G0 + GW;
        x.C0 = x.G1; x.C1 = x.C0 + CW;
        x.Q0 = x.C1; x.Q1 = x.Q0 + GW;
        x.X0 = x.Q1 + LEAD; x.X1 = x.X0 + XW;
        x.B0 = x.X1; x.B1 = x.B0 + BW;
        // a processor's rows, each its plug's lines; a box's rows as tall
        // as its name and every line of its note (QA beta.5, 2026-11-03:
        // "WALL, TOWER 1, …" cut to one line on a page mostly empty);
        // the block as tall as its words need, its rows spread to meet it
        const groups = procs.map(p => {
            const name = this._bWrap(book, p.backup ? `${p.title} and ${p.backup}` : p.title, DZ.name, 700, PW - PAD * 2, 3);
            const red = p.redundancy ? this._bWrap(book, p.redundancy, DZ.small, 400, PW - PAD * 2, 2) : [];
            const words = name.length * 32 + (p.model ? 30 : 0) + red.length * 25 + PAD * 2 + 8;
            const hs = p.rows.map(r => Math.max(MIN_LINES, this._bfPlug(r, 'p').length, this._bfPlug(r, 'b').length) * LH + ROW_PAD);
            this._bfBoxSegments(p.rows).forEach(({ box, from, to }) => {
                const note = this._bfBoxNote(box);
                const need = BOX_HEAD + (note ? this._bfBoxNoteLines(book, note, BW - PAD * 2).length : 0) * NOTE_LH;
                const have = hs.slice(from, to + 1).reduce((a, b) => a + b, 0);
                if (have < need) for (let i = from; i <= to; i++) hs[i] += (need - have) / (to - from + 1);
            });
            const sum = hs.reduce((a, b) => a + b, 0);
            const grow = sum < words ? (words - sum) / hs.length : 0;
            return { p, rows: p.rows, hs: hs.map(h => h + grow), h: Math.max(sum, words), name, red };
        });
        return { x, w: x.B1, groups };
    }

    // A processor's rows by the box they land on, a run of rows each, in
    // order: [{ box, from, to }] - the boxes the drawing outlines.
    _bfBoxSegments(rows) {
        const segs = [];
        rows.forEach((r, i) => {
            const box = r.link.box;
            const last = segs[segs.length - 1];
            if (last && last.box === box) { last.to = i; return; }
            segs.push({ box, from: i, to: i });
        });
        return segs;
    }

    // A box's note on its lines, at its words, every line kept.
    _bfBoxNoteLines(book, note, room) {
        return this._bWrap(book, note, DZ.note, 400, room, Infinity);
    }

    // The groups split into k columns of whole processors, in order, the
    // tallest as short as it can be: [[group]], and the tallest's height.
    _bfColumns(groups, k) {
        const H = (list) => list.reduce((s, g) => s + g.h, 0) + Math.max(0, list.length - 1) * PROC_GAP;
        if (k <= 1 || groups.length < 2) return { cols: [groups], h: H(groups) };
        let best = null;
        for (let cut = 1; cut < groups.length; cut++) {
            const a = groups.slice(0, cut), b = groups.slice(cut);
            const h = Math.max(H(a), H(b));
            if (!best || h < best.h) best = { cols: [a, b], h };
        }
        return best;
    }

    // A processor too tall for a column, cut into pieces of whole rows that
    // fit `colH`; each piece after the first says it continues.
    _bfFitGroups(groups, colH) {
        const out = [];
        for (const g of groups) {
            if (g.h <= colH) { out.push(g); continue; }
            let piece = null;
            g.rows.forEach((r, i) => {
                const h = g.hs[i];
                if (!piece || piece.h + h > colH) {
                    piece = { ...g, rows: [], hs: [], h: 0, cont: !!piece || !!g.cont };
                    out.push(piece);
                }
                piece.rows.push(r);
                piece.hs.push(h);
                piece.h += h;
            });
        }
        return out;
    }

    // ---- the Cat snake page's sheets ----------------------------------------

    // The CAT SNAKE page (owner, 2026-11-18: a show whose XD links ride a
    // Cat snake gets a page titled for it, listing each channel - with no
    // fiber at all, too; a show with both prints the Fiber pages, then
    // this one): nothing where the show uses no snake; otherwise the layout
    // that draws the drawing largest, all on one sheet where it fits at the
    // binder's base size. A drawing too tall for one column splits into two
    // side by side, and those two may stand a little smaller than the base
    // (TWO_MIN) to keep the page on one sheet. Past that it continues.
    _bCatSnakeSheets(book) {
        if (!this.binderUsesCatSnake()) return;
        // (where no Fiber page prints, this page takes the links on a Cat
        // cable of their own too, under CAT CABLES)
        const copper = !this._bfFiberPrints();
        const procs = this._bfProcessors(true, copper);
        if (!procs.length) return;
        const da = book.geo.da;
        const geo = this._bfGeometry(book, procs);
        const cat = copper ? this._bfCatCableSpec(procs) : null;
        const specs = [...this._bfChannelSpecs(procs), ...(cat ? [cat] : [])];
        const pull = this._bfPullRows(book.list);
        const natural = this._bfTableNatural(book, specs, pull);
        const frame = GROUP_H + HEAD_H + HEAD_GAP;
        const under = BUBBLE_GAP + BUBBLE_H;
        // every layout, the tables BESIDE the drawing (as wide as their
        // rows ask where the sheet has the room, else as wide as it has -
        // they wrap) or UNDER it, across the sheet, for a drawing short
        // and wide; the largest kept - two drawing columns only where one
        // does not hold the drawing at 1
        const tries = [];
        const consider = (k, t, under_, split, drawW, drawH) => {
            const room = under_ ? da.w : da.w - drawW - COL_GAP * 2;
            const TW = Math.floor(Math.min(natural, (room - (t - 1) * COL_GAP) / t));
            if (TW < COL_W) return false;
            const blocks = this._bfTableBlocks(book, specs, pull, TW);
            if (t > blocks.length) return false;
            const tables = this._bSpread(blocks, t);
            const tablesH = tables ? Math.max(...tables.cols.map(c => c.h)) : 0;
            const w = under_ ? Math.max(drawW, t * TW + (t - 1) * COL_GAP) : drawW + COL_GAP * 2 + t * TW + (t - 1) * COL_GAP;
            const h = under_ ? drawH + BUBBLE_GAP + tablesH : Math.max(drawH, GROUP_H + tablesH);
            const s = Math.floor(Math.min(FILL_CAP, da.w / w, da.h / h) * 1000) / 1000;
            tries.push({ k, t, TW, scale: s, split, tables, extent: { w, h }, under: under_ });
            return true;
        };
        for (let k = 1; k <= Math.min(2, geo.groups.length); k++) {
            const split = this._bfColumns(geo.groups, k);
            const drawW = k * geo.w + (k - 1) * DRAW_GAP;
            const drawH = frame + split.h + under;
            for (let t = 1; t <= 3; t++) if (!consider(k, t, false, split, drawW, drawH)) break;
            for (let t = 1; t <= 4; t++) if (!consider(k, t, true, split, drawW, drawH)) break;
        }
        const pick = (list) => list.reduce((best, x) => (!best || x.scale > best.scale * 1.01 ? x : best), null);
        // One column "fits" at the base size - or, where the drawing is
        // wider than the sheet (a letter sheet beside the title block), at
        // the size the sheet's width allows it: no larger scale is open to
        // it on any sheet, so that is its whole size (owner, 2026-11-13:
        // the letter page ran under the title block).
        const full = Math.floor(Math.min(1, da.w / geo.w) * 1000) / 1000;
        const oneFits = tries.some(x => x.k === 1 && x.scale >= full);
        const best = pick(tries.filter(x => x.scale >= (x.k === 1 ? full : 1)))
            || (!oneFits && pick(tries.filter(x => x.k === 2 && x.scale >= TWO_MIN)));
        if (best) {
            this._bfPage(book, { scale: best.scale, extent: best.extent, cols: best.split.cols,
                                 tables: best.tables, tableCols: best.t, TW: best.TW, geo, cont: false, first: true,
                                 under: best.under });
            return;
        }
        // Too much for one sheet: the drawing first - two columns at TWO_MIN
        // or more where one will not hold it - the tables beside it as far
        // as they go, the rest on the next sheet at 1.
        const s2 = Math.floor(Math.min(1, da.w / (2 * geo.w + DRAW_GAP)) * 1000) / 1000;
        const two = geo.groups.length > 1 && s2 >= TWO_MIN;
        const oneColH = da.h / full - frame - under;
        const oneHolds = geo.groups.reduce((h, g, i) => h + g.h + (i ? PROC_GAP : 0), 0) <= oneColH;
        const n = two && !oneHolds ? 2 : 1;
        // never wider than the sheet: one column no larger than the width
        // lets it stand (the two are at s2, already held to it)
        const S = n === 2 ? s2 : full;
        const colH = da.h / S - frame - under;
        // (the tables as wide as the room beside the drawing leaves, where
        // that is a table's width)
        const beside = Math.floor(da.w / S - (n * geo.w + (n - 1) * DRAW_GAP) - COL_GAP * 2);
        const TW = Math.min(natural, beside >= COL_W ? beside : DATA_COL_W);
        let groups = this._bfFitGroups(geo.groups, colH);
        let rest = this._bfTableBlocks(book, specs, pull, TW);
        let first = true;
        while (groups.length || rest.length) {
            const cols = [];
            const scale = groups.length ? S : 1;
            let i = 0;
            for (let c = 0; c < n && i < groups.length; c++) {
                const col = [];
                let h = 0;
                while (i < groups.length && (!col.length || h + PROC_GAP + groups[i].h <= colH)) {
                    h += (col.length ? PROC_GAP : 0) + groups[i].h;
                    col.push(groups[i++]);
                }
                cols.push(col);
            }
            groups = groups.slice(i);
            const drawW = cols.length ? cols.length * geo.w + (cols.length - 1) * DRAW_GAP + COL_GAP * 2 : 0;
            const across = Math.floor((da.w / scale - drawW + COL_GAP) / (TW + COL_GAP));
            let tables = null, below = false;
            if (across >= 1 && rest.length && !groups.length) {
                tables = this._bPack(rest, da.h / scale - GROUP_H, across);
                rest = tables.rest;
            } else if (rest.length && !groups.length && cols.length) {
                // no room beside a drawing as wide as the sheet: the tables
                // go UNDER it, in what the sheet has left, rather than
                // leaving that blank and starting them on the next sheet
                const used = Math.max(...cols.map(c => c.reduce((h, g, j) => h + g.h + (j ? PROC_GAP : 0), 0)));
                const room = da.h / scale - frame - used - under - BUBBLE_GAP;
                const acrossU = Math.floor((da.w / scale + COL_GAP) / (TW + COL_GAP));
                if (acrossU >= 1 && room >= TH_H + ROW_H * 3) {
                    const packed = this._bPack(rest, room, acrossU);
                    if (packed.cols.some(c => c.items.length)) {
                        tables = packed;
                        rest = packed.rest;
                        below = true;
                    }
                }
            }
            this._bfPage(book, { scale, extent: { w: da.w / scale, h: da.h / scale }, cols, tables,
                                 tableCols: tables ? tables.cols.length : 0, TW, geo, cont: !first, first,
                                 under: below });
            first = false;
            if (!cols.length && (!tables || !tables.cols.length)) break;
        }
    }

    // One Cat snake sheet: the head, the drawing's columns, the bubble under
    // the first, the tables to the right - all at the sheet's fill scale.
    _bfPage(book, L) {
        const da = book.geo.da;
        // ACROSS THE SHEET (owner, 2026-12-15: a sheet whose drawing
        // filled the height stood in two thirds of the width): what is left
        // beside the drawing, and beside its tables where they stand there,
        // is the drawing's, every column as much wider, up to FIBER_WIDEN.
        if (L.cols.length) {
            const n = L.cols.length;
            const beside = L.tableCols && !L.under ? COL_GAP * 2 + L.tableCols * L.TW + (L.tableCols - 1) * COL_GAP : 0;
            const f = Math.min(FIBER_WIDEN, (da.w / L.scale - beside - (n - 1) * DRAW_GAP - 0.5) / (n * L.geo.w));
            if (f > 1.001) {
                const x = Object.fromEntries(Object.entries(L.geo.x).map(([k, v]) => [k, v * f]));
                L = { ...L, geo: { ...L.geo, x, w: L.geo.w * f } };
            }
        }
        const cont = L.cont ? ' (cont.)' : '';
        const titles = L.cols.flat().map(g => g.p.title).filter((t, i, a) => a.indexOf(t) === i);
        const view = L.cols.length && L.first ? ++book.views : null;
        const drawW = L.cols.length ? L.cols.length * L.geo.w + (L.cols.length - 1) * DRAW_GAP : 0;
        const tableX = da.x + (drawW && !L.under ? drawW + COL_GAP * 2 : 0);
        const fiber = { drawCols: L.cols.length, procs: L.cols.map(c => c.map(g => g.p.title + (g.cont ? ' (cont.)' : ''))),
                        tableCols: L.tableCols || 0, tableW: L.TW, drawW: L.geo.w, under: !!L.under };
        const name = 'Cat snake';
        this._bPage(book, {
            kind: 'catsnake', title: `${name}${cont}`, sheetTitle: `${name}${cont}`.toUpperCase(),
            subject: name, layout: 'fiber', cols: L.cols.length + (L.tableCols || 0),
            scale: L.scale, extent: L.extent, names: titles, view, fiber,
        }, (page, scaled) => scaled(() => {
            // the head's rule over the drawing and the tables, as wide as
            // they are: the gap beside the drawing only where tables stand
            // in it (a drawing as wide as the sheet with none beside it ran
            // its rule 60 past it, into the title block at letter and A4)
            const tablesW = L.tableCols ? L.tableCols * L.TW + (L.tableCols - 1) * COL_GAP : 0;
            const w = Math.max(drawW, tablesW ? tableX - da.x + tablesW : 0);
            let tableY = da.y + GROUP_H;
            this._bGroupHead(book, `${name}${cont}`, da.x, da.y, w);
            const top = da.y + GROUP_H;
            let low = top;
            L.cols.forEach((col, i) => {
                const x = da.x + i * (L.geo.w + DRAW_GAP);
                low = Math.max(low, this._bfDrawColumn(book, L.geo, col, x, top));
            });
            if (view) {
                this._bViewBubble(book, view, `${name} · processor to breakout box`, da.x + 20, low + BUBBLE_GAP,
                                  'One row per link, each on a channel of its snake: the same channel at both ends.'
                                      + (L.geo.groups.some(g => g.rows.some(r => r.link.copper))
                                          ? ' A Cat cable of its own reads its kind at each end.' : ''),
                                  Math.max(drawW, 900) - 20);
            }
            if (L.under) tableY = low + BUBBLE_GAP + BUBBLE_H + BUBBLE_GAP;
            if (L.tables) {
                L.tables.cols.forEach((col, i) => {
                    const x = tableX + i * (L.TW + COL_GAP);
                    for (const it of col.items) it.line.draw(book.ctx, x, tableY + it.y, L.TW);
                });
            }
            if (book.log && book.page && book.page.painting) {
                book.log.fiber = { ...fiber, scale: L.scale,
                                   drawX: L.cols.map((c, i) => this._bLogXY(book, da.x + i * (L.geo.w + DRAW_GAP), top)[0]),
                                   tableX: L.tables ? this._bLogXY(book, tableX, tableY)[0] : null,
                                   tableY: L.tables ? this._bLogXY(book, tableX, tableY)[1] : null,
                                   under: !!L.under };
            }
        }));
    }

    // ---- the Cat snake page's drawing ---------------------------------------

    // One column of the drawing at (x0, y0): its headings, then each
    // processor's block and its rows. Returns the foot of what it drew.
    _bfDrawColumn(book, geo, groups, x0, y0) {
        const ctx = book.ctx;
        const X = geo.x;
        const heads = [['processor', X.P0, X.P1], ['output', X.T0, X.T1], ['at the processor', X.G0, X.G1],
                       ['cable', X.C0, X.C1], ['at the breakout', X.Q0, X.Q1], ['breakout box', X.X0, X.B1]];
        for (const [t, a, b] of heads) {
            this._bText(book, t, x0 + (a + b) / 2, y0 + 28, { size: SZ.th, weight: 700, upper: true, align: 'center',
                                                            maxWidth: b - a + 12, shrink: true });
        }
        ctx.fillStyle = RULE;
        ctx.fillRect(x0, y0 + HEAD_H - 4, geo.w, 3);
        let y = y0 + HEAD_H + HEAD_GAP;
        groups.forEach((g, gi) => {
            if (gi) y += PROC_GAP;
            this._bfDrawGroup(book, geo, g, x0, y);
            y += g.h;
        });
        return y;
    }

    _bfDrawGroup(book, geo, g, x0, top) {
        const ctx = book.ctx;
        const X = geo.x;
        const ink = (warn) => (warn && book.meta.palette !== 'printer' ? WARN : INK);
        // the processor's block: its name (and its backup), model, redundancy
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.setLineDash([]);
        ctx.strokeRect(x0 + X.P0, top, X.P1 - X.P0, g.h);
        const cx = x0 + (X.P0 + X.P1) / 2;
        const name = g.cont ? [...g.name.slice(0, -1), `${g.name[g.name.length - 1]} (cont.)`] : g.name;
        const blockH = name.length * 32 + (g.p.model ? 30 : 0) + g.red.length * 25;
        let ty = top + (g.h - blockH) / 2 + 24;
        const maxWidth = X.P1 - X.P0 - PAD * 2;
        for (const t of name) { this._bText(book, t, cx, ty, { size: DZ.name, weight: 700, align: 'center', maxWidth, shrink: true }); ty += 32; }
        if (g.p.model) { ty -= 2; this._bText(book, g.p.model, cx, ty, { size: DZ.model, align: 'center', maxWidth, shrink: true }); ty += 30; }
        for (const t of g.red) { this._bText(book, t, cx, ty, { size: DZ.small, color: MUTED, align: 'center', maxWidth, shrink: true }); ty += 25; }
        // the rows
        const ys = [];
        let y = top;
        g.rows.forEach((r, i) => { ys.push({ y, h: g.hs[i], yc: y + g.hs[i] / 2 }); y += g.hs[i]; });
        g.rows.forEach((r, i) => {
            const { y: ry, h, yc } = ys[i];
            const pill = this._bfPill(r);
            const plugP = this._bfPlug(r, 'p');
            const plugB = this._bfPlug(r, 'b');
            // the output and the input, each in its tab
            this._bfTab(book, x0 + X.T0, x0 + X.T1, yc, r.cells[0]);
            this._bfTab(book, x0 + X.X0, x0 + X.X1, yc, r.link.title);
            // the leads from the tabs to the plugs, and the cable between
            ctx.strokeStyle = INK;
            ctx.setLineDash([]);
            const line = (a, b, width) => {
                if (b - a < 1) return;
                ctx.lineWidth = width;
                ctx.beginPath();
                ctx.moveTo(a, yc);
                ctx.lineTo(b, yc);
                ctx.stroke();
            };
            if (!pill.none) {
                line(x0 + X.T1, x0 + X.G0, 3);
                line(x0 + X.Q1, x0 + X.X0, 3);
                const pw = this._bfW(book, pill.text, DZ.pill, 700) + PILL_PAD * 2;
                const pc = x0 + (X.C0 + X.C1) / 2;
                const copper = !!r.link.copper;
                line(x0 + X.G1, pc - pw / 2, copper ? 3 : 4.5);
                line(pc + pw / 2, x0 + X.Q0, copper ? 3 : 4.5);
                this._bwRound(ctx, pc - pw / 2, yc - PILL_H / 2, pw, PILL_H, PILL_H / 2, '#ffffff', INK, 2.5);
                this._bText(book, pill.text, pc, yc + DZ.pill * 0.36, { size: DZ.pill, weight: 700, align: 'center',
                                                                       color: ink(pill.warn) });
                this._bfPlugDraw(book, x0 + X.G0, x0 + X.G1, ry, h, plugP);
                this._bfPlugDraw(book, x0 + X.Q0, x0 + X.Q1, ry, h, plugB);
            } else {
                this._bText(book, pill.text, x0 + (X.G0 + X.Q1) / 2, yc + DZ.pill * 0.36,
                            { size: DZ.pill, color: MUTED, align: 'center' });
            }
        });
        // the breakout boxes: a box over its rows, a loop's two boxes
        // outlined together
        const segs = this._bfBoxSegments(g.rows);
        const outlines = [];
        segs.forEach((s, j) => {
            const prev = segs[j - 1];
            const pair = prev && typeof this.fiberLoopPair === 'function' ? this.fiberLoopPair(s.box) : null;
            if (pair && pair.near === prev.box && pair.far === s.box && outlines.length) {
                outlines[outlines.length - 1].push(s);
            } else outlines.push([s]);
        });
        for (const o of outlines) {
            const a = ys[o[0].from], b = ys[o[o.length - 1].to];
            const bx = x0 + X.B0, bw = X.B1 - X.B0;
            ctx.strokeStyle = INK;
            ctx.lineWidth = 3;
            ctx.setLineDash([]);
            ctx.strokeRect(bx, a.y + 4, bw, b.y + b.h - a.y - 8);
            o.forEach((s, k) => {
                const sa = ys[s.from], sb = ys[s.to];
                if (k) { ctx.fillStyle = FAINT; ctx.fillRect(bx + 12, sa.y - 1, bw - 24, 2); }
                // the name, and under it the note, every line of it (the
                // rows were made tall enough, _bfGeometry)
                const mid = (sa.y + sb.y + sb.h) / 2;
                const room = bw - PAD * 2;
                const note = this._bfBoxNote(s.box);
                const lines = note ? this._bfBoxNoteLines(book, note, room) : [];
                let ty = mid - (26 + lines.length * NOTE_LH) / 2 + 21;
                this._bText(book, this._bBoxTitle(s.box), bx + PAD, ty,
                            { size: DZ.box, weight: 700, maxWidth: room, shrink: true });
                for (const t of lines) {
                    ty += NOTE_LH;
                    this._bText(book, t, bx + PAD, ty + 2, { size: DZ.note, color: MUTED, maxWidth: room, shrink: true });
                }
            });
        }
    }

    // A tab: a gray box on the row's middle, its words centered.
    _bfTab(book, a, b, yc, text) {
        const ctx = book.ctx;
        ctx.fillStyle = book.meta.palette === 'printer' ? '#ffffff' : BAND_BG;
        ctx.fillRect(a, yc - TAB_H / 2, b - a, TAB_H);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        ctx.strokeRect(a, yc - TAB_H / 2, b - a, TAB_H);
        this._bText(book, text, (a + b) / 2, yc + DZ.tab * 0.36, { size: DZ.tab, align: 'center', maxWidth: b - a - 8, shrink: true });
    }

    // A plug: a rounded box over the row, its strands a line each - the
    // swatch, then the name - stood as one block on the plug's middle.
    _bfPlugDraw(book, a, b, ry, h, list) {
        if (!list.length) return;
        const ctx = book.ctx;
        this._bwRound(ctx, a, ry + 5, b - a, h - 10, 8, '#ffffff', RULE, 2);
        const lead = list.some(x => x.swatch) ? SW + 8 : 0;
        const top = ry + (h - list.length * LH) / 2;
        // the block's width is its widest line, and the block sits on the
        // plug's middle; its lines stay left-aligned so the swatches line up
        const indent = x => (x.muted && !x.swatch ? 0 : lead);
        const blockW = Math.min(b - a - PAD * 2, Math.max(...list.map(x =>
            indent(x) + this._bfW(book, x.text, x.muted ? DZ.small : DZ.strand))));
        const tx = (a + b) / 2 - blockW / 2;
        list.forEach((x, i) => {
            const base = top + i * LH + LH / 2 + DZ.strand * 0.36;
            if (x.swatch) {
                const sy = top + i * LH + (LH - SW) / 2;
                ctx.fillStyle = x.swatch.base || '#777777';
                ctx.fillRect(tx, sy, SW, SW);
                if (x.swatch.tracer) {
                    ctx.fillStyle = x.swatch.tracer;
                    ctx.fillRect(tx, sy + SW * 0.36, SW, SW * 0.28);
                }
                ctx.strokeStyle = INK;
                ctx.lineWidth = 1.5;
                ctx.strokeRect(tx, sy, SW, SW);
            }
            this._bText(book, x.text, tx + indent(x), base,
                        { size: x.muted ? DZ.small : DZ.strand, color: x.muted ? MUTED : INK,
                          maxWidth: b - a - PAD * 2 - lead, shrink: true });
        });
    }
}

for (const k of Object.getOwnPropertyNames(_BinderFiber.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_BinderFiber.prototype, k));
    }
}
