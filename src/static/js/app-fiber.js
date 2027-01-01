// app-fiber: the show's fiber cables and a breakout box's links onto them.
//
// "tac is just for stranded fiber" (owner, 2026-09-25). The fiber that
// feeds a box is a CABLE the show owns - project.fiberCables = [{ id, name,
// kind, strands, ft, connector, polarity, labels, subunits, strandNames,
// badStrands }] - and
// each of the box's trunk links takes strands of one:
// box.fiberLinks = { p1: { cable, strands: [1, 2], patched }, b1: {…} }.
//   * a TAC or an MTP (its own kind: "if i choose mtp 12 choose that") has
//     any number of strands and is SHARED - several boxes take different
//     strands of one cable;
//   * an opticalCON DUO (2 fibers) or QUAD (4) is shared the same way
//     (owner, 2026-10-08): a QUAD feeds two XD inputs or four BiDi links,
//     a DUO one XD input or two BiDi links;
//   * an MTP carries a POLARITY, Type A, B or C (owner, 2026-11-18;
//     cable.polarity, none read as Type A): mtp-polarity.js maps where
//     each strand lands at the breakout box's end;
//   * a link takes 2 strands, 1 on a box switched to BiDi;
//   * a strand can be marked BAD (cable.badStrands): never offered, never
//     counted as a spare, and the link on it moves (fiber-strands.js);
//   * a link on an XD may be COPPER instead - { copper: 'Cat6A',
//     ft, name } - with no cable and no strands (owner: "anything that
//     does 10Gbps max length is allowed. Cat 6A and under"), named like
//     a cable, "Cat6A 1" by default (copperLinkName);
//   * a CAT SNAKE (owner, 2026-11-18: "We need to be able to use a Cat
//     snake for XD boxes") is one more cable of the list, kind
//     'cat-snake' - { copper: 'Cat6A', strands: <channels>, ft, name } -
//     shared the way a TAC is, offered only on a box whose catalog entry
//     takes Cat cable (copperLinks, the XD), each link taking ONE channel,
//     "Ch 1" (stored as its one strand); no colors, polarity, swap or
//     extension; past its kind's 10G length it warns as a Cat link does;
//   * a link is named by the box's own port (X1 / X2, OPT 1-4, else Link
//     1..) - the resolved box's linkTitles;
//   * a processor's BACKUP UNIT (an option on the processor) feeds the
//     same boxes on their documented backup inputs: such a box gains the
//     links b1..bK (X2, OPT 2, OPT 3-4), each with its own cable;
//   * a loop's two boxes (an SX40's XD A and B, a NovaStar backupOf pair)
//     are two boxes with their own links, SHOWN together as a pair.
// The server owns every rule (processor_catalog's fiber-cable section) and
// refuses with the reason; this side reads the resolved boxes and the
// show's list, names the strands, and writes one request per gesture.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';
import { MTP_POLARITIES, mtpPolarity, mtpPolarityWord, fiberFarStrand, fiberStrandsAtBox,
         fiberStrandPositions } from './mtp-polarity.js';
import { fiberBadStrands, fiberGoodFree, fiberLinkLegs, fiberLegIndex, fiberBarrelMap, fiberRunOutputOff } from './fiber-strands.js';

// TIA-598-D, in order, with the swatch the app paints for each. The
// server's twin is processor_catalog.FIBER_COLORS.
export const FIBER_COLORS = [
    [_tk('Blue'), '#1F5FA8'], [_tk('Orange'), '#F28020'], [_tk('Green'), '#1A9A48'],
    [_tk('Brown'), '#7A4A2E'], [_tk('Slate'), '#777777'], [_tk('White'), '#F5F5F5'],
    [_tk('Red'), '#B82535'], [_tk('Black'), '#1A1A1A'], [_tk('Yellow'), '#EDD31C'],
    [_tk('Violet'), '#7A3F9E'], [_tk('Rose'), '#E09BA8'], [_tk('Aqua'), '#5EBFC2'],
];

// SINGLE MODE AND MULTIMODE (owner, 2026-11-04: "if the M variants are
// selected then the fiber will be multimode yes"): a box's mode is its
// catalog entry's fiberMode (the resolved box's `fiberMode`), stated only on
// the NovaStar models whose sheets name both versions (CVT10-S / -M, CVT10
// Pro-S / -M, CVT4K-S / -M). A cable's mode is its boxes'. The words are the
// owner's; the server's twin is processor_catalog.FIBER_MODES.
export const FIBER_MODE_WORDS = { single: _tk('Single mode'), multi: _tk('Multimode') };
// inside a sentence
const FIBER_MODE_LOWER = { single: _tk('single mode'), multi: _tk('multimode') };
// The same in short, where the binder's band brackets a cable's kind.
export const FIBER_MODE_SHORT = { single: 'SM', multi: 'MM' };

// What the New TAC / New MTP step offers; any count may be typed.
export const FIBER_STRAND_SUGGESTIONS = [4, 6, 8, 12, 24, 48];
// What the New Cat snake step offers (owner, 2026-11-18: 2, 4, 6 and any
// count typed).
export const CAT_SNAKE_CHANNELS = [2, 4, 6];
// Cat has no strand colors (owner, 2026-12-22: "cat cable doesn't need fiber
// color coding"): a snake's channels and a Cat cable are drawn in this gray,
// and so is a fiber read in numbers (fiberCableIsPlain).
export const PLAIN_COLOR = '#C8C8C8';
// A TAC's ends, offered; free text is taken too. An MTP names none.
export const TAC_CONNECTORS = ['ST', 'LC', 'LC duplex'];

// A FIBER EXTENSION (owner, 2026-11-02: "MTP cant run direct to X1 for
// example it would need an extension beyond that"): the cable between a
// TAC's or an MTP's end and the box's own port, at the box end only, per
// link - link.extension = { kind, trunkEnd?, boxEnd?, ft? } (the server's
// processor_catalog.FIBER_EXTENSION_KINDS has the rules). Its ends are
// offered from the fiber connector list of the 2026-09-25 ruling, and any
// other may be typed; a trunk end left blank reads the trunk's own.
export const FIBER_EXTENSION_KINDS = [['fanout', _tk('Fan-out')], ['patch', _tk('Duplex patch')]];
export const FIBER_EXTENSION_CONNECTORS = ['ST', 'LC', 'LC duplex', 'opticalCON DUO', 'opticalCON QUAD', 'MTP / MPO'];
// MTP BREAKOUTS (owner, 2026-12-24: "MTP by itself cannot patch directly
// into processing. It needs extensions on every end"): where an MTP's end
// meets ports it plugs into one MTP breakout, and a patch cable runs from
// it to each output or input. Read off the runs, never stored as things of
// their own (processor_catalog's MTP BREAKOUTS section has the rules); the
// MTP stores what each end's breakout turns it into (cable.breakouts =
// { processor, box }, LC duplex first), a link its patch cables' lengths:
// link.extension (the box end, the record a TAC's extension uses) and
// link.processorExtension (the processor end).
export const MTP_BREAKOUT_CONNECTORS = ['LC duplex', 'ST', 'opticalCON DUO', 'opticalCON QUAD'];
export const MTP_END_WORDS = { processor: _tk('Processor end'), box: _tk('Box end') };

// Copper on an XD link, each kind with its 10G maximum in feet: Cat6A 60 m
// and Cat5e 30 m are Brompton's, Cat6 100 ft the owner's. The meter
// figures are converted exactly (60 m = 196.85 ft, 30 m = 98.43 ft); they
// used to be floored to the foot, so a 98.4 ft Cat5e run was warned. The
// server's twin is processor_catalog.COPPER_LINK_KINDS, written the same
// way; a test pins that they agree.
const FT_PER_M = 1 / 0.3048;
export const COPPER_LINK_KINDS = [['Cat6A', 60 * FT_PER_M], ['Cat6', 100], ['Cat5e', 30 * FT_PER_M]];
// The same maxima in a meters show (2026-10-16): Brompton's own 60 m and
// 30 m, and the owner's 100 ft exactly (30.48 m).
export const COPPER_LINK_KINDS_M = [['Cat6A', 60], ['Cat6', 30.48], ['Cat5e', 30]];

// One strand as the paper says it - the ONE JS implementation, pinned
// against processor_catalog.fiber_strand_name by a test. Blue..Aqua for
// 1-12; past 12 the colors repeat with a black tracer ("14 Orange/Black";
// the Black strand takes a WHITE one, "20 Black/White"), then a double
// ("26 Orange/Black x2"), a triple, and on. Sub-units read "Orange unit · 2
// Orange"; a cable in numbers reads "14"; a typed rename wins.
export function fiberStrandName(n, cable) {
    const c = cable || {};
    const num = parseInt(n, 10);
    // a Cat snake's channel, by its number (processor_catalog's twin)
    if (c.kind === 'cat-snake') return Number.isFinite(num) ? _t('Ch {n}', { n: num }) : String(n);
    const typed = ((c.strandNames || {})[String(num)] || '');
    if (typeof typed === 'string' && typed.trim()) return typed.trim();
    if (!Number.isFinite(num) || num < 1) return String(n);
    if (c.labels === 'numbers') return String(num);
    const color = FIBER_COLORS[(num - 1) % 12][0];
    if (c.subunits) {
        const unit = FIBER_COLORS[(Math.ceil(num / 12) - 1) % 12][0];
        return _t('{unit} unit · {n} {color}', { unit: _t(unit), n: ((num - 1) % 12) + 1, color: _t(color) });
    }
    const tier = Math.floor((num - 1) / 12);
    if (tier === 0) return `${num} ${_t(color)}`;
    const tracer = color === 'Black' ? 'White' : 'Black';
    return `${num} ${_t(color)}/${_t(tracer)}` + (tier > 1 ? ` x${tier}` : '');
}

// A cable whose strands wear no color: a Cat snake, and a fiber read in
// numbers ("If it is numbers only then don't use colors as they won't have
// colors in real life", owner, 2026-10-17). It gets no swatch anywhere.
export function fiberCableIsPlain(cable) {
    return !!cable && (cable.kind === 'cat-snake' || cable.labels === 'numbers');
}

// The swatch a strand wears: its color, and the tracer stripe past 12 (none
// in sub-units, where the strand's own color is plain). A plain cable's is
// PLAIN_COLOR, for what draws the strand itself, a wire or its dot.
export function fiberStrandSwatch(n, cable) {
    const c = cable || {};
    const num = parseInt(n, 10);
    if (fiberCableIsPlain(c)) return { base: PLAIN_COLOR, tracer: null };
    if (!Number.isFinite(num) || num < 1) return { base: '#777777', tracer: null };
    const [name, base] = FIBER_COLORS[(num - 1) % 12];
    const tier = Math.floor((num - 1) / 12);
    if (c.subunits || tier === 0) return { base, tracer: null };
    return { base, tracer: name === 'Black' ? '#F5F5F5' : '#1A1A1A' };
}

class _Fiber {
    // A processor output's name as the server gives it, "OPT 1" or
    // "trunk A": the second is words, said in the reader's language.
    outputTitle(title) {
        const m = /^trunk (.+)$/.exec(title || '');
        return m ? _t('trunk {letter}', { letter: m[1] }) : title || '';
    }

    getFiberCables() {
        return (this.project && this.project.fiberCables) || [];
    }

    getFiberCable(id) {
        return this.getFiberCables().find(c => c && c.id === id) || null;
    }

    fiberStrandName(n, cable) {
        return fiberStrandName(n, cable);
    }

    fiberStrandSwatch(n, cable) {
        return fiberStrandSwatch(n, cable);
    }

    fiberCableIsPlain(cable) {
        return fiberCableIsPlain(cable);
    }

    // The strand numbers a cable has, in order: 1..count, except an 8
    // fiber MTP's 1-4 and 9-12 (owner, 2026-11-18: Base-8, mtp-polarity.js).
    // Every picker, strand map and spare list walks these.
    fiberStrandPositions(cable) {
        return fiberStrandPositions(cable);
    }

    // The strands marked bad, sorted, [] for none.
    fiberBadStrands(cable) {
        return fiberBadStrands(cable);
    }

    // The cable's spares: good strands no run holds (a box's link, a leg of
    // one across a barrel, a signal). `box` and `key` leave one link's own
    // strands in.
    fiberSpareStrands(cable, box, key) {
        const taken = new Map([...this.fiberStrandHolders(cable.id)]
            .filter(([, who]) => !(box && who.box && who.box.id === box.id && who.key === key)));
        return fiberGoodFree(cable, taken);
    }

    // ---- an MTP's polarity (owner, 2026-11-18; mtp-polarity.js) ----------

    // The polarities an MTP is offered in, Type A first.
    fiberMtpPolarities() {
        return MTP_POLARITIES.slice();
    }

    // An MTP's polarity: its own, Type A where it has none. null for any
    // other kind.
    fiberMtpPolarity(cable) {
        return cable && cable.kind === 'mtp' ? mtpPolarity(cable) : null;
    }

    // "Type A" for an MTP, '' for any other kind.
    fiberMtpPolarityWord(cable) {
        const p = this.fiberMtpPolarity(cable);
        return p ? mtpPolarityWord(p) : '';
    }

    // Where strand `n` arrives at the breakout box's end: an MTP's far-end
    // leg by its polarity, or null where its count and polarity have no
    // documented map (never a guess); any other cable carries it straight.
    fiberFarStrand(n, cable) {
        return fiberFarStrand(n, cable);
    }

    // A link's strands (stored in the processor order) in the order they
    // plug in AT THE BREAKOUT BOX: a TAC's pair flipped (the send/receive
    // swap; the box's own Fiber section reads 2 Orange · 1 Blue); an MTP's
    // far-end legs with that swap on top, never twice (mtpLegsAtBreakout
    // says why), or null where its map is not documented; an opticalCON as
    // stored, crossing inside its plug.
    fiberStrandsAtBox(strands, cable) {
        return fiberStrandsAtBox(strands, cable);
    }

    // Whether a cable takes a strand count of the user's (TAC, MTP) or has
    // the connector's (opticalCON).
    fiberCableIsStranded(cable) {
        return !!cable && (cable.kind === 'tac' || cable.kind === 'mtp');
    }

    fiberKindWord(kind) {
        return { tac: 'TAC', mtp: 'MTP', 'opticalcon-duo': 'opticalCON DUO',
                 'opticalcon-quad': 'opticalCON QUAD', 'cat-snake': _t('Cat snake') }[kind] || _t('Fiber');
    }

    // ---- a fiber's type (owner, 2026-12-24: "I have TAC [6] here but want
    // it to be mtp 24") ------------------------------------------------------
    //
    // The Type list wherever a fiber's length and strands are edited, and
    // the Fiber Plan's right-click Change type: the types the Add fiber
    // window offers (TAC and MTP at its suggested counts, the fiber's own
    // count too, opticalCON DUO and QUAD). The server keeps every patch on
    // its strand numbers, refuses a type without room for them, and names
    // the fiber anew only where the app named it (processor_catalog
    // store_fiber_retype). A Cat snake has no Type: it never becomes a
    // fiber, nor a fiber one.

    // [{ value: 'mtp:24', text: 'MTP 24' }], [] for a Cat snake.
    fiberTypeChoices(cable) {
        if (!cable || this.fiberCableIsSnake(cable)) return [];
        const out = [];
        for (const kind of ['tac', 'mtp']) {
            const counts = new Set(FIBER_STRAND_SUGGESTIONS);
            if (cable.kind === kind && Number(cable.strands) > 0) counts.add(Number(cable.strands));
            [...counts].sort((a, b) => a - b).forEach(n => out.push({ value: `${kind}:${n}`, text: `${this.fiberKindWord(kind)} ${n}` }));
        }
        for (const kind of ['opticalcon-duo', 'opticalcon-quad']) out.push({ value: kind, text: this.fiberKindWord(kind) });
        return out;
    }

    // The fiber's own entry in that list.
    fiberTypeValue(cable) {
        if (!cable) return '';
        return this.fiberCableIsStranded(cable) ? `${cable.kind}:${Number(cable.strands) || 0}` : cable.kind;
    }

    // What picking `value` sends, null where it is the type the fiber has.
    // A fiber made a TAC gets the ends a new one starts with.
    fiberTypeBody(cable, value) {
        if (!cable || !value || value === this.fiberTypeValue(cable)) return null;
        const [kind, n] = String(value).split(':');
        const body = kind === cable.kind ? {} : { kind };
        if (kind === 'tac' || kind === 'mtp') body.strands = Number(n);
        if (kind === 'tac' && cable.kind !== 'tac') body.connector = 'LC duplex';
        return body;
    }

    // Change a fiber's type: one request, one undo step.
    changeFiberType(cable, value, action = 'Change Fiber Type') {
        const body = this.fiberTypeBody(cable, value);
        if (!body) return Promise.resolve();
        sendClientLog('fiber_type_change', { cable: cable.id, name: cable.name, from: this.fiberTypeValue(cable), to: value },
            { area: 'fiber', msg: `Fiber ${cable.name || cable.id} changed from ${this.fiberTypeValue(cable)} to ${value}` });
        return this.setFiberCable(cable.id, body, action);
    }

    // ---- a Cat snake (owner, 2026-11-18) ------------------------------------

    fiberCableIsSnake(cable) {
        return !!cable && cable.kind === 'cat-snake';
    }

    // "Cat6A snake" - a Cat snake by its kind (processor_catalog
    // cat_snake_word).
    catSnakeWord(cable) {
        const kind = cable && cable.copper;
        return kind ? _t('{kind} snake', { kind }) : _t('Cat snake');
    }

    // A Cat snake's kind and size as printed after `beside` (the words the
    // reading already prints before it, its name mostly), its size worded
    // the one way every snake's is (snakeSizeText: "call it 4 channel
    // snake if it is 4 channel", and snake is never written twice):
    //   * beside nothing of a snake: "Cat6A snake · 4 channel";
    //   * after a name saying the snake and its kind, "Cat6A snake A":
    //     "4 channel";
    //   * after one saying snake but not its kind, "Snake 2": "Cat6A · 4
    //     channel", so the kind is never lost.
    catSnakeKindText(cable, beside = '') {
        const n = Number((cable && cable.strands) || 0);
        const size = this.snakeSizeText(beside, n);
        // beside says snake where its size reads as it does after "snake"
        if (size !== this.snakeSizeText('snake', n)) {
            return `${this.catSnakeWord(cable)} · ${this.snakeSizeText('snake', n)}`;
        }
        // the kind as a whole word: "Cat6 snake A" does not say Cat6A
        const kind = String((cable && cable.copper) || '').replace(/[^a-z0-9]/gi, '');
        const said = kind && new RegExp(`(^|[^a-z0-9])${kind}(?![a-z0-9])`, 'i').test(String(beside));
        return said || !kind ? size : `${kind} · ${size}`;
    }

    // The plain warning a Cat snake past its kind's 10G length wears, the
    // words a single Cat link's do ("Cat5e runs 98.4 ft max at 10G"); ''
    // within it, with no length, and for every fiber cable.
    fiberCableOverText(cable) {
        return this.fiberCableIsSnake(cable) ? this.copperOverText(cable) : '';
    }

    // ---- single mode and multimode ------------------------------------------

    // 'Single mode' / 'Multimode' ('single mode' / 'multimode' mid
    // sentence); '' for a mode nobody stated.
    fiberModeWord(mode, lower = false) {
        return _t((lower ? FIBER_MODE_LOWER : FIBER_MODE_WORDS)[mode] || '');
    }

    // A box's mode as the catalog states it: 'single', 'multi' or null.
    boxFiberMode(box) {
        const mode = box && box.fiberMode;
        return FIBER_MODE_WORDS[mode] ? mode : null;
    }

    // The mode of a loop's or a pair's boxes in one line: the one word where
    // they agree, each box's own where they differ ("CVT10-S A Single mode,
    // CVT10-M B Multimode"), '' where none states one.
    fiberModesText(boxes, titleOf) {
        const modes = boxes.map(b => this.boxFiberMode(b));
        if (!modes.some(Boolean)) return '';
        if (modes.every(m => m === modes[0])) return this.fiberModeWord(modes[0]);
        return boxes.map((b, i) => (modes[i] ? `${titleOf(b)} ${this.fiberModeWord(modes[i])}` : ''))
            .filter(Boolean).join(', ');
    }

    // The mode of the fiber a cable carries: its boxes' stated mode, else
    // null. A cable never carries both (the server refuses it), so the
    // first box in tray order with a mode says it - processor_catalog
    // fiber_cable_mode.
    fiberCableMode(cable) {
        const id = cable && cable.id;
        if (!id) return null;
        const index = this.fiberLegIndex();
        for (const { box } of this._fiberAllBoxes()) {
            const mode = this.boxFiberMode(box);
            // (a run over barrels takes the cables of its earlier legs too)
            if (mode && Object.values(box.fiberLinks || {}).some(l => l && (l.cable === id
                    || fiberLinkLegs(l, index).some(v => v && v.cable === id)))) return mode;
        }
        return null;
    }

    // The Fiber Plan's barrels as every run reads its legs through them
    // (fiber-strands.js fiberLegIndex): read off the show as it is now.
    fiberLegIndex() {
        return fiberLegIndex(this.project);
    }

    // A box link's legs in order from the processor: the legs its fiber runs
    // back to through the Fiber Plan's barrels, then the link itself.
    fiberRunLegs(link, index = null) {
        return fiberLinkLegs(link, index || this.fiberLegIndex());
    }

    // Whether a box link's run has no output on it: taken off on the Fiber
    // Plan tab, the rest of the run still patched to its box.
    fiberOutputOff(link, index = null) {
        const at = index || this.fiberLegIndex();
        return fiberRunOutputOff(fiberLinkLegs(link, at), at);
    }

    // The first other box on `cable` whose stated mode is not `box`'s:
    // { box, mode }, else null. A box with no mode clashes with nothing
    // (processor_catalog fiber_cable_mode_clash).
    fiberModeClash(box, cable) {
        const mine = this.boxFiberMode(box);
        const id = cable && cable.id;
        if (!mine || !id) return null;
        for (const { box: other } of this._fiberAllBoxes()) {
            if (other.id === box.id) continue;
            const theirs = this.boxFiberMode(other);
            if (!theirs || theirs === mine) continue;
            if (Object.values(other.fiberLinks || {}).some(l => l && l.cable === id)) {
                return { box: other, mode: theirs };
            }
        }
        return null;
    }

    // The refusal, word for word the server's (processor_catalog
    // fiber_mode_refusal; a test pins the two together).
    fiberModeRefusalText(cableName, title, mode, otherTitle, otherMode) {
        const names = { cable: cableName, other: otherTitle, box: title };
        return mode === 'multi'
            ? _t('{cable} carries single mode fiber to {other}, and {box} is a multimode box. Single mode and multimode never share a fiber cable.', names)
            : _t('{cable} carries multimode fiber to {other}, and {box} is a single mode box. Single mode and multimode never share a fiber cable.', names);
    }

    // Why `box` cannot take a link on `cable` for its mode, '' where it can.
    fiberLinkModeRefusal(box, cable) {
        const clash = this.fiberModeClash(box, cable);
        if (!clash) return '';
        const titleOf = (b) => b.displayTitle || b.name || b.deviceName || _t('a box');
        return this.fiberModeRefusalText(cable.name || _t('That cable'), titleOf(box),
            this.boxFiberMode(box), titleOf(clash.box), clash.mode);
    }

    // The same for a link request's body (setFiberLink): the cable it
    // names - or, for a backup link sent with no cable, its primary's,
    // the cable the server would follow. '' for copper, an extension, a
    // clear, or a cable no box of the other mode is on.
    fiberLinkBodyModeRefusal(box, key, body) {
        const b = body || {};
        if ('copper' in b || ('extension' in b && !('cable' in b))) return '';
        let id = b.cable;
        if (!('cable' in b) && String(key || '').startsWith('b')) {
            id = (((box && box.fiberLinks) || {})[`p${key.slice(1)}`] || {}).cable;
        }
        if (!id || typeof id !== 'string') return '';
        const cable = this.getFiberCable(id);
        return cable ? this.fiberLinkModeRefusal(box, cable) : '';
    }

    // The pull sheet's words, and the binder's: "TAC 12 · ST", "MTP 24
    // Type A", "opticalCON QUAD" - the kind and its strand count, an MTP's
    // polarity (owner, 2026-11-18: a Type A and a Type B of one length are
    // two rows to pull), a TAC's ends - and the mode of its fiber where its
    // boxes state one: "TAC 12 · ST · Single mode" (processor_catalog
    // fiber_cable_type_text).
    fiberCableTypeText(cable) {
        if (!cable) return '';
        // "Cat6A snake · 4 channel" (processor_catalog cat_snake_type_text)
        if (this.fiberCableIsSnake(cable)) return this.catSnakeKindText(cable);
        const word = this.fiberModeWord(this.fiberCableMode(cable));
        const tail = word ? ` · ${word}` : '';
        if (!this.fiberCableIsStranded(cable)) return this.fiberKindWord(cable.kind) + tail;
        const conn = cable.kind === 'tac' ? String(cable.connector || '').trim() : '';
        const polarity = cable.kind === 'mtp' ? ` ${this.fiberMtpPolarityWord(cable)}` : '';
        return `${this.fiberKindWord(cable.kind)} ${cable.strands}${polarity}` + (conn ? ` · ${conn}` : '') + tail;
    }

    // The cable as a picker lists it: "TAC A · 12 · 1000' · ST", "MTP A ·
    // 24 Type A · 300'" (an MTP's polarity with its count, owner
    // 2026-11-18), "QUAD 1 · 50'" - and its mode where its boxes state one,
    // "TAC A · 12 · 1000' · ST · Single mode".
    fiberCableOptionText(cable) {
        if (!cable) return '';
        const parts = [cable.name
            || (this.fiberCableIsSnake(cable) ? this.catSnakeWord(cable) : this.fiberKindWord(cable.kind))];
        if (this.fiberCableIsStranded(cable)) {
            parts.push(String(cable.strands)
                + (cable.kind === 'mtp' ? ` ${this.fiberMtpPolarityWord(cable)}` : ''));
        }
        // a Cat snake: "Cat6A snake A · 4 channel · 150'"
        if (this.fiberCableIsSnake(cable)) parts.push(this.catSnakeKindText(cable, cable.name || `${cable.copper || ''} snake`));
        const ft = this.parseCableLength(cable.ft);
        if (ft !== null) parts.push(this.pullLengthText(ft, this.fiberStockKind(cable)));
        if (cable.kind === 'tac' && String(cable.connector || '').trim()) {
            parts.push(String(cable.connector).trim());
        }
        const word = this.fiberModeWord(this.fiberCableMode(cable));
        if (word) parts.push(word);
        return parts.join(' · ');
    }

    // A cable's kind as the binder's short band brackets it after the
    // cable's name: "TAC 24", "opticalCON QUAD" - and its mode in short
    // where its boxes state one (owner, 2026-11-04: "(TAC 24 SM)" /
    // "(TAC 24 MM)"), joined with a space as the band joins its words; an
    // MTP's polarity by its letter alone after its count, so the band stays
    // small (owner, 2026-11-18): "(MTP 24 A SM)". A Cat snake's is its kind
    // and size after `beside` (the name the band prints first), so "Cat6A
    // snake A (4 channel)" never says snake twice (catSnakeKindText).
    fiberCableShortKind(cable, beside = '') {
        if (!cable) return '';
        if (this.fiberCableIsSnake(cable)) return this.catSnakeKindText(cable, beside);
        const kind = this.fiberCableIsStranded(cable)
            ? `${this.fiberKindWord(cable.kind)} ${cable.strands}`
              + (cable.kind === 'mtp' ? ` ${this.fiberMtpPolarity(cable)}` : '')
            : this.fiberKindWord(cable.kind);
        const mode = this.fiberCableMode(cable);
        return mode ? `${kind} ${FIBER_MODE_SHORT[mode]}` : kind;
    }

    // Which list of the show's cable stock a fiber cable is pulled from:
    // 'fiber', one list for both modes (owner, 2026-11-05), null where its
    // boxes state no mode (it is written as typed, as before).
    fiberStockKind(cable) {
        return this.fiberCableMode(cable) ? 'fiber' : null;
    }

    // ---- extensions at the box end ----------------------------------------

    // The connector a trunk ends in, as an extension's trunk end reads it
    // when none is typed: a TAC's own ends ('' where it names none), an
    // MTP's MTP / MPO, an opticalCON its own.
    fiberCableEndText(cable) {
        if (!cable) return '';
        if (cable.kind === 'tac') return String(cable.connector || '').trim();
        return { mtp: 'MTP / MPO', 'opticalcon-duo': 'opticalCON DUO',
                 'opticalcon-quad': 'opticalCON QUAD' }[cable.kind] || '';
    }

    fiberExtensionKindWord(kind) {
        const hit = FIBER_EXTENSION_KINDS.find(([k]) => k === kind);
        return _t(hit ? hit[1] : _tk('Extension'));
    }

    // A link's extension, or null: one rides a TAC or an MTP only. An
    // MTP's is always there: the patch cable off its MTP breakout at the
    // box, { kind: 'patch', ft?, mtp: 'box' }.
    fiberLinkExtension(l) {
        const ext = l && l.link && l.link.extension;
        if (l && l.cable && l.cable.kind === 'mtp' && l.link) {
            return { kind: 'patch', ...(ext && ext.ft != null ? { ft: ext.ft } : {}), mtp: 'box' };
        }
        return ext && l.cable && this.fiberCableIsStranded(l.cable) ? ext : null;
    }

    // ---- MTP breakouts and their patch cables -------------------------------

    // What one end's MTP breakout turns the MTP into: LC duplex unless
    // another was picked (processor_catalog mtp_breakout_to).
    fiberMtpBreakoutTo(cable, end) {
        const v = cable && cable.breakouts && cable.breakouts[end];
        return MTP_BREAKOUT_CONNECTORS.includes(v) ? v : MTP_BREAKOUT_CONNECTORS[0];
    }

    // "MTP breakout · MTP to LC duplex", and the mode of its fiber where its
    // boxes state one, as a pull row's type.
    fiberMtpBreakoutType(cable, end) {
        return [_t('MTP breakout'), _t('MTP to {connector}', { connector: this.fiberMtpBreakoutTo(cable, end) }),
                this.fiberModeWord(this.fiberCableMode(cable))].filter(Boolean).join(' · ');
    }

    // Every MTP breakout of the show (of one MTP with `cableId`), read off
    // the runs as processor_catalog mtp_breakout_ends reads them, in tray
    // order: [{ key, cable, end, at, connector, links: [l], patches }] -
    // `at` the location (the processor's at the processor end, the box's at
    // the box end, a signal's place at its own end), `links` what plugs in
    // there: each box run a fiberBoxLinks row with its `proc` and `patch`
    // ({ kind, ft?, mtp }), each signal end { signal, side, title, patch }
    // (an MTP never plugs straight into anything, a signal's gear neither).
    // `patches` are the patch cables, [{ items, ft }] (mtpPatchGroups): one
    // per link, two duplex links to one device sharing an opticalCON QUAD.
    fiberMtpEnds(cableId = null) {
        const index = this.fiberLegIndex();
        const groups = new Map();
        const put = (cable, end, at, l) => {
            const key = `${cable.id}|${end}|${at || ''}`;
            if (!groups.has(key)) {
                groups.set(key, { key, cable, end, at: at || null, connector: this.fiberMtpBreakoutTo(cable, end), links: [] });
            }
            groups.get(key).links.push(l);
        };
        const nums = (list) => (list || []).map(Number);
        for (const { box, proc } of this._fiberAllBoxes()) {
            for (const l of this.fiberBoxLinks(box)) {
                if (!l.link || l.copper || !l.link.cable) continue;
                const legs = fiberLinkLegs(l.link, index);
                if (!legs.length) continue;
                const first = this.getFiberCable(legs[0].cable);
                if (first && first.kind === 'mtp' && (!cableId || first.id === cableId) && !fiberRunOutputOff(legs, index)) {
                    put(first, 'processor', proc && proc.beachId, { ...l, proc, patch: this.fiberLinkProcessorPatch(l, index),
                                                                    dev: `proc:${proc && proc.id}`, strands: nums(legs[0].strands) });
                }
                if (l.cable && l.cable.kind === 'mtp' && (!cableId || l.cable.id === cableId)) {
                    put(l.cable, 'box', box.beachId, { ...l, proc, patch: this.fiberLinkExtension(l),
                                                       dev: `box:${box.id}`, strands: nums(l.link.strands) });
                }
            }
        }
        const signals = (this.project && Array.isArray(this.project.fiberSignals)) ? this.project.fiberSignals : [];
        for (const signal of signals) {
            const legs = signal && Array.isArray(signal.legs) ? signal.legs : [];
            if (!legs.length) continue;
            [['from', 'processor', legs[0]], ['to', 'box', legs[legs.length - 1]]].forEach(([side, end, leg]) => {
                const cable = this.getFiberCable(leg.cable);
                if (!cable || cable.kind !== 'mtp' || (cableId && cable.id !== cableId)) return;
                const spot = signal[side] || {};
                const ft = spot.patchFt;
                put(cable, end, spot.place || null, {
                    signal, side, key: null, box: null, proc: null,
                    title: side === 'from' ? _t('{signal} start', { signal: signal.name || _t('Signal') })
                        : _t('{signal} finish', { signal: signal.name || _t('Signal') }),
                    patch: { kind: 'patch', ...(ft != null ? { ft } : {}), mtp: end, cable },
                    dev: `sig:${spot.device || spot.place || signal.id}`, strands: nums(leg.strands) });
            });
        }
        const out = [...groups.values()];
        for (const e of out) e.patches = this.mtpPatchGroups(e.links, e.connector);
        return out;
    }

    // An MTP end's patch cables (processor_catalog mtp_patch_groups): one
    // per link or signal end, except off an opticalCON QUAD breakout, where
    // one QUAD patch cable carries four strands - two duplex links, up to
    // four BiDi ones - to one device, paired in the order of their strands
    // on the MTP. Each [{ items, ft }], `ft` the longest of theirs (one
    // cable shared by two links reaches both).
    mtpPatchGroups(items, connector) {
        const order = [...items].sort((a, b) => Math.min(...(a.strands.length ? a.strands : [0])) - Math.min(...(b.strands.length ? b.strands : [0])));
        const need = (i) => Math.max(1, i.strands.length);
        const out = [];
        for (const item of order) {
            const spot = connector === 'opticalCON QUAD'
                ? out.find(g => g.items[0].dev === item.dev && g.items.reduce((t, i) => t + need(i), 0) + need(item) <= 4) : null;
            if (spot) spot.items.push(item); else out.push({ items: [item] });
        }
        for (const g of out) {
            const fts = g.items.map(i => this.parseCableLength(i.patch && i.patch.ft)).filter(n => Number.isFinite(n) && n > 0);
            g.ft = fts.length ? Math.max(...fts) : null;
        }
        return out;
    }

    // Whether an MTP end's patch cable is one to pull: a length typed. Left
    // blank, the breakout plugs straight into the port (owner, 2026-12-31).
    fiberPatchHasLength(patch) {
        const ft = this.parseCableLength(patch && patch.ft);
        return Number.isFinite(ft) && ft > 0;
    }

    // One patch cable as fiberExtensionText reads it: "Patch cable ·
    // opticalCON QUAD · 10'".
    fiberMtpPatchText(e, g) {
        return this.fiberExtensionText({ kind: 'patch', ...(g.ft != null ? { ft: g.ft } : {}), mtp: e.end, cable: e.cable }, e.cable);
    }

    // The processor end's patch cable of a run that starts on an MTP, as
    // fiberLinkExtension reads the box end's: { kind: 'patch', ft?, mtp:
    // 'processor', cable } - the MTP it comes off - else null.
    fiberLinkProcessorPatch(l, index = null) {
        if (!l || !l.link || l.copper || !l.link.cable) return null;
        const at = index || this.fiberLegIndex();
        const legs = fiberLinkLegs(l.link, at);
        const first = legs.length ? this.getFiberCable(legs[0].cable) : null;
        if (!first || first.kind !== 'mtp' || fiberRunOutputOff(legs, at)) return null;
        const own = l.link.processorExtension;
        return { kind: 'patch', ...(own && own.ft != null ? { ft: own.ft } : {}), mtp: 'processor', cable: first };
    }

    // The word for an extension: "Fan-out", "Duplex patch", or an MTP's
    // "Patch cable".
    fiberExtensionWord(ext) {
        return ext && ext.mtp ? _t('Patch cable') : this.fiberExtensionKindWord(ext && ext.kind);
    }

    // Set one end's breakout connector of an MTP: one request, one step.
    setMtpBreakout(cable, end, value, action = 'Change MTP Breakout') {
        sendClientLog('mtp_breakout_pick', { cable: cable.name || cable.id, end, to: value }, { area: 'fiber' });
        return this.setFiberCable(cable.id, { breakouts: { [end]: value } }, action);
    }

    // Set the length of one run's MTP patch cable at `end` ('' clears it).
    setMtpPatchLength(box, key, end, ft, action = 'Set Patch Cable Length') {
        const body = ft === '' || ft == null ? null : { ft };
        if (end === 'processor') return this.setFiberLink(box, key, { processorExtension: body }, action);
        return this.setFiberExtension(box, key, body ? { ...body, kind: 'patch' } : { ft: '' }, action);
    }

    // Its two ends as they read: the trunk end typed, else the trunk's own.
    fiberExtensionEnds(ext, cable) {
        const typed = String((ext && ext.trunkEnd) || '').trim();
        return { trunk: typed || this.fiberCableEndText(cable),
                 box: String((ext && ext.boxEnd) || '').trim() };
    }

    // "MTP / MPO to LC duplex" - '' where neither end is named. An MTP's
    // patch cable comes off its breakout: "MTP breakout to LC duplex".
    fiberExtensionPathText(ext, cable) {
        if (ext && ext.mtp) return _t('MTP breakout to {connector}', { connector: this.fiberMtpBreakoutTo(ext.cable || cable, ext.mtp) });
        const { trunk, box } = this.fiberExtensionEnds(ext, cable);
        if (trunk && box) return _t('{from} to {to}', { from: trunk, to: box });
        if (trunk) return _t('from {connector}', { connector: trunk });
        return box ? _t('to {connector}', { connector: box }) : '';
    }

    // The pull sheet's type for it: "Fan-out · MTP / MPO to LC duplex", and
    // the mode of the trunk's fiber where its boxes state one, as a trunk's
    // own row says it: "Fan-out · ST to LC duplex · Single mode". Two
    // extensions of one kind, ends, mode and length are one row, counted;
    // a single mode piece and a multimode piece never are.
    fiberExtensionType(ext, cable) {
        if (ext && ext.mtp) {
            // "Patch cable · LC duplex": what its breakout turns the MTP into
            const mtp = ext.cable || cable;
            return [_t('Patch cable'), this.fiberMtpBreakoutTo(mtp, ext.mtp), this.fiberModeWord(this.fiberCableMode(mtp))]
                .filter(Boolean).join(' · ');
        }
        return [this.fiberExtensionKindWord(ext && ext.kind),
                this.fiberExtensionPathText(ext, cable),
                this.fiberModeWord(this.fiberCableMode(cable))]
            .filter(Boolean).join(' · ');
    }

    // The whole of it in one line, the length or "no length" last: "Fan-out ·
    // MTP / MPO to LC duplex · 10'". An MTP's end with no patch cable length
    // is its breakout alone: "MTP breakout to LC duplex".
    fiberExtensionText(ext, cable) {
        if (ext && ext.mtp && !this.fiberPatchHasLength(ext)) return this.fiberExtensionPathText(ext, cable);
        const ft = this.parseCableLength(ext && ext.ft);
        return `${this.fiberExtensionType(ext, cable)} · `
            + (Number.isFinite(ft) && ft > 0 ? this.pullLengthText(ft) : _t('no length'));
    }

    // A link by the box's own port name - "X1", "OPT 3" - off the
    // resolved box's linkTitles; "Link 1" where the box documents none.
    fiberLinkTitle(key, box) {
        const k = String(key || '');
        const named = box && box.linkTitles && box.linkTitles[k];
        // (the server's own "Link 1", where the box documents no name, is said
        // in the page's language)
        if (named && !/^(Link|Backup) \d+$/.test(named)) return named;
        return k.startsWith('b') ? _t('Backup {n}', { n: k.slice(1) }) : _t('Link {n}', { n: k.slice(1) });
    }

    copperLinkMaxFt(kind) {
        const hit = COPPER_LINK_KINDS.find(([k]) => k === kind);
        return hit ? hit[1] : null;
    }

    // A kind's 10G maximum in the show's unit (a copper link's length is
    // typed in it, like every cable's).
    copperLinkMax(kind) {
        if (this.cableUnit() !== 'm') return this.copperLinkMaxFt(kind);
        const hit = COPPER_LINK_KINDS_M.find(([k]) => k === kind);
        return hit ? hit[1] : null;
    }

    // The plain warning a copper link past its kind's 10G length wears,
    // on the row and in the binder: "Cat6 runs 100 ft max at 10G" ("Cat6
    // runs 30.48 m max at 10G" in a meters show). '' within it, or with
    // no length.
    copperOverText(copper) {
        const max = copper ? this.copperLinkMax(copper.copper) : null;
        const ft = this.parseCableLength(copper && copper.ft);
        if (!max || !Number.isFinite(ft) || ft <= max) return '';
        return _t('{cable} runs {length} max at 10G', { cable: copper.copper, length: this.copperLinkMaxWords(max) });
    }

    // A COPPER LINK'S NAME (owner, 2026-11-07: "I cannot label CAT6A"): a
    // copper link carries a name the way a fiber cable does, its default
    // the kind and the first free number among the show's copper links of
    // that kind, "Cat6A 1", "Cat6 1" (the server names every copper link -
    // processor_catalog.copper_default_name - so a read only falls back to
    // the kind on a link that never reached it).
    copperLinkName(copper) {
        const name = String((copper && copper.name) || '').trim();
        return name || String((copper && copper.copper) || '');
    }

    // Whether a copper link's name already says its kind as a word of its
    // own ("Cat6A 1" says Cat6A; "Cat6A 1" does not say Cat6, nor does
    // "Stage left").
    copperNameSaysKind(name, kind) {
        const k = String(kind || '');
        if (!k) return true;
        const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(^|\\s)${esc}(\\s|$)`, 'i').test(String(name || ''));
    }

    // The link as its words say it, where a fiber cable reads "TAC A (TAC
    // 12)": its name, with the kind in brackets only where the name does
    // not already say it - "Cat6A 1", "Stage left (Cat6A)".
    copperLinkWords(copper) {
        const name = this.copperLinkName(copper);
        const kind = copper && copper.copper;
        return this.copperNameSaysKind(name, kind) ? name : `${name} (${kind})`;
    }

    // A 10G maximum as words, never rounded UP past the real limit: feet
    // print to the tenth and meters to the centimeter, floored, so the
    // figure said is always a length that fits ("196.8 ft" for Cat6A's
    // 196.85, "98.4 ft" for Cat5e's 98.43; "100 ft", "30.48 m").
    copperLinkMaxWords(max) {
        const step = this.cableUnitAbbr() === 'm' ? 100 : 10;
        return this.cableLengthWords(Math.floor(max * step + 1e-9) / step);
    }

    // Every resolved box, in tray order: [{ box, proc, card }]. A card
    // cabled to its processor on links of its own - a QD-S's IN 1 / IN 2
    // (card.linkHost) - is one more, ahead of its boxes, with `box` the
    // card itself: its links read, list and pull exactly as a box's do.
    _fiberAllBoxes() {
        const out = [];
        for (const proc of this._processorsResolved || []) {
            for (const slot of (proc && proc.slots) || []) {
                const card = slot && slot.card;
                if (!card) continue;
                if (card.linkHost) out.push({ box: card, proc, card });
                for (const box of card.cvts || []) if (box) out.push({ box, proc, card });
            }
        }
        return out;
    }

    // Whether a box hangs on its card's outputs for the fiber readers (the
    // Fiber Plan tab, the binder's fiber rows): on its trunks, from
    // box.trunkIndex for box.trunksIn of them, unless it hangs past them
    // (boxPastTrunks: a HELIOS's RS12s never do).
    fiberBoxOnTrunk(box) {
        return !!box && Number.isInteger(box.trunkIndex) && !this.boxPastTrunks(box);
    }

    fiberBoxById(id) {
        const hit = this._fiberAllBoxes().find(b => b.box.id === id);
        return hit ? hit.box : null;
    }

    // The box's links in order - its primaries (X1, OPT 1-2 ...), then
    // the backup inputs (X2, OPT 3-4 ...) its processor's backup unit
    // feeds: [{ key, title, backup, link, cable, copper, box }].
    // `copper` is the copper link as stored ({ copper, ft, name }), else null.
    fiberBoxLinks(box) {
        const host = box || null;
        if (!host) return [];
        const links = host.fiberLinks || {};
        return (host.fiberLinkKeys || []).map(key => {
            const link = links[key] || null;
            const copper = link && link.copper ? link : null;
            return { key, title: this.fiberLinkTitle(key, host), backup: key.startsWith('b'),
                     link, copper, box: host,
                     cable: link && !copper ? this.getFiberCable(link.cable) : null };
        });
    }

    // Whether any link of the box (its host's) has a cable or copper - the
    // moment a 1.3 typed note stops printing.
    fiberBoxHasLink(box) {
        return this.fiberBoxLinks(box).some(l => l.cable || l.copper);
    }

    // A loop's two boxes, in trunk order, where `box` is one of them: the
    // near box (an SX40's XD A) and the far one its strings loop back into
    // (XD B, `backupOf` the near box - a NovaStar in-unit backup box the
    // same way). Two boxes with their own links, shown TOGETHER (owner,
    // 2026-09-25: "loops are seperate boxes yes but really they are paired
    // so keeping them together when looped makes sense"). null where the
    // box is in no loop.
    fiberLoopPair(box) {
        if (!box) return null;
        if (box.backupOf) {
            const near = this.fiberBoxById(box.backupOf);
            return near ? { near, far: box } : null;
        }
        const far = this._fiberAllBoxes().map(b => b.box)
            .find(b => b.backupOf === box.id);
        return far ? { near: box, far } : null;
    }

    // A BACKUP BOUND PORT BY PORT (owner, 2026-11-02: "pair port by
    // port"). A box on a copy OPT set to Backup whose OPTs are not its
    // primary's - a CVT4K-S on OPT 5-6 behind two CVT10s, two CVT10s on
    // OPT 5 and 6 behind one CVT4K-S - backs up the same port numbers on
    // whichever primary boxes carry them. The server says which, socket by
    // socket: `backsUpPorts` on the backup box ({ number, socket, boxId,
    // local }), `backedUpBy` on each primary. A port with no box on its
    // primary OPT is the unit's own Ethernet port (boxId null - owner,
    // 2026-11-02: "you could use 16 ports on processor and then opt 3/4
    // for 16 ports of backup/copy"), and the card lists those backups as
    // `ownBackedUpBy`. A one-to-one pair keeps `backupOf` and reads as
    // before; this is true only past it.
    boxLoopMixed(box) {
        return !!(box && !box.backupOf && (box.backsUpPorts || []).length);
    }

    // A backup box's sockets as the tray and its sheet show them. Port by
    // port, each reads the box's own silkscreen number (the standing
    // silkscreen rule wins, owner 2026-11-02: a CVT10 behind ports 11-16
    // shows 1-6), `loopOf` saying which primary box (null: the unit's own
    // port) and that box's own number for the port it backs up. `mainId` keeps the sockets backing
    // one primary box (null: the unit's own ports); left out, all of them.
    // A one-to-one pair keeps its sockets as they are. Any other box: its
    // ports.
    boxLoopPorts(box, mainId) {
        const map = (box && box.backsUpPorts) || [];
        if (!map.length) return (box && box.ports) || [];
        const mixed = this.boxLoopMixed(box);
        const byNumber = new Map((box.ports || []).map(p => [p.number, p]));
        const out = [];
        for (const m of map) {
            if (mainId !== undefined && (m.boxId || null) !== mainId) continue;
            const port = byNumber.get(m.number);
            if (!port) continue;
            out.push(!mixed ? port : { ...port, localNumber: m.socket,
                loopOf: { boxId: m.boxId || null, local: m.local, socket: m.socket } });
        }
        return out;
    }

    // The port-by-port backups behind one primary box (`near` null: the
    // unit's own ports), each with the sockets backing it, in the card's
    // order: [{ box, ports }] - the box's own loop first where it
    // straddles a main OPT and its copy (boxStraddles). A one-to-one
    // partner is not one of them.
    boxLoopSlices(near, cvts) {
        const id = near ? near.id : null;
        const self = near && (near.backsUpPorts || []).some(m => m.boxId === near.id)
            ? [{ box: near, ports: this.boxLoopPorts(near, near.id) }] : [];
        return self.concat((cvts || []).filter(b => b !== near && (b.backsUpPorts || []).length
                && (this.boxLoopMixed(b) || !near)
                && b.backsUpPorts.some(m => (m.boxId || null) === id))
            .map(b => ({ box: b, ports: this.boxLoopPorts(b, id) })));
    }

    // A box STRADDLING a mode's main OPTs and its copy OPTs set to Backup
    // (owner, 2026-11-02: a CVT4K-S on OPT 1-2 of a VX1000 carries ports
    // 1-8 on outputs 1-8 and their backup on 9-16): its sockets after its
    // own ports back up card ports (`backNumbers`).
    boxStraddles(box) {
        return !!(box && (box.backNumbers || []).length);
    }

    // The ports a box itself DELIVERS (its portNumbers), without the ones
    // a straddling box only backs up.
    boxMainPorts(box) {
        const ports = (box && box.ports) || [];
        if (!this.boxStraddles(box)) return ports;
        const mine = new Set(box.portNumbers || []);
        return ports.filter(p => mine.has(p.number));
    }

    // A box's sockets for its cable sheet: its ports, and a straddling
    // box's backup sockets too - each by its silkscreen and the port it
    // backs up. Where it backs up its OWN port the backup output is a
    // cable of its own with its own length (owner, 2026-11-03: "of course
    // it will have its own extension"): its row carries `cableKey`, the
    // 'r<socket>' entry it is kept under (backupCableKey).
    boxSheetPorts(box) {
        if (!this.boxStraddles(box)) return this.boxLoopPorts(box);
        return this.boxMainPorts(box).concat(this.boxLoopPorts(box).map(p => (
            p.loopOf && p.loopOf.boxId === box.id ? { ...p, cableKey: `r${p.number}` } : p)));
    }

    // What a port-by-port backup backs up, per primary box: "backup of CVT10
    // A 1-10, CVT10 B 1-6 on sockets 11-16" - the primary's own numbers,
    // and this box's own sockets for them where they differ. A box backing
    // up its OWN outputs says so in those words (boxSelfBackupText), never
    // its own name as its primary. '' on any other box. `titleOf` names a
    // box the way the reader's sheet does.
    boxLoopText(box, cvts, titleOf) {
        const own = (box && box.backsUpPorts || []).some(m => !m.boxId);
        if (!this.boxLoopMixed(box) && !own) return '';
        const self = this._boxSelfBackup(box);
        const groups = new Map();
        for (const m of this._boxPortsBackedUp(box)) {
            if (!groups.has(m.boxId)) groups.set(m.boxId, { locals: [], numbers: [] });
            groups.get(m.boxId).locals.push(m.local);
            groups.get(m.boxId).numbers.push(m.socket);
        }
        const parts = [...groups].map(([id, g]) => {
            const main = id && (cvts || []).find(b => b.id === id);
            const mine = this.fiberStrandRangeText(g.locals);
            const shown = this.fiberStrandRangeText(g.numbers);
            if (shown !== mine) {
                return main ? _t('{box} {ports} on sockets {sockets}', { box: titleOf(main), ports: mine, sockets: shown })
                    : id ? _t('its primary {ports} on sockets {sockets}', { ports: mine, sockets: shown })
                        : _t('own ports {ports} on sockets {sockets}', { ports: mine, sockets: shown });
            }
            return main ? `${titleOf(main)} ${mine}`
                : id ? _t('its primary {ports}', { ports: mine }) : _t('own ports {ports}', { ports: mine });
        });
        return [parts.length ? _t('backup of {boxes}', { boxes: parts.join(', ') }) : '',
                self ? _t('backs up its own outputs {outputs} on {sockets}', self) : '']
            .filter(Boolean).join('; ');
    }

    // The ports `box` backs up that are not its own outputs: what
    // boxLoopText's "backup of" names, and what says a box is a backup
    // whatever language that line is in (_bfBoxBacksUp).
    _boxPortsBackedUp(box) {
        return ((box && box.backsUpPorts) || []).filter(m => !(m.boxId && (box.backupOf || m.boxId === box.id)));
    }

    // A box backing up its OWN outputs (a CVT4K-S straddling a VX1000's
    // OPT 1 and its copy): "its own outputs 1-8 on 9-16", both ranges by
    // the box's own silkscreen (each backsUpPorts entry's `local`, the
    // output backed up, and `socket`, the output carrying its backup).
    // '' for a box that does not.
    boxSelfBackupText(box) {
        const self = this._boxSelfBackup(box);
        return self ? _t('its own outputs {outputs} on {sockets}', self) : '';
    }

    _boxSelfBackup(box) {
        const mine = ((box && box.backsUpPorts) || []).filter(m => m.boxId && m.boxId === box.id);
        return mine.length ? { outputs: this.fiberStrandRangeText(mine.map(m => m.local)),
                               sockets: this.fiberStrandRangeText(mine.map(m => m.socket)) } : null;
    }

    // Every box looped with `box`, one-to-one or port by port, on its own
    // card: the primaries (`nears`) and their backups (`fars`), each in the
    // card's order. A CVT4K-S on OPT 5-6 behind CVT10s on OPT 1 and 2 is
    // one group of three. null where the box is in no loop.
    fiberLoopGroup(box) {
        if (!box) return null;
        const hit = this._fiberAllBoxes().find(b => b.box.id === box.id);
        const cvts = (hit && hit.card && hit.card.cvts) || [];
        const backs = (b) => [b.backupOf, ...(b.backsUpPorts || []).map(m => m.boxId)]
            .filter(Boolean);
        const seen = new Set([box.id]);
        const queue = [box];
        while (queue.length) {
            const b = queue.shift();
            for (const o of cvts) {
                if (seen.has(o.id)) continue;
                if (backs(b).includes(o.id) || backs(o).includes(b.id)) {
                    seen.add(o.id);
                    queue.push(o);
                }
            }
        }
        if (seen.size < 2) return null;
        const members = cvts.filter(b => seen.has(b.id));
        return { nears: members.filter(b => !backs(b).length),
                 fars: members.filter(b => backs(b).length) };
    }

    // Every strand of one cable some link holds: Map strand -> { box, key }.
    fiberStrandUsers(cableId) {
        const used = new Map();
        for (const { box } of this._fiberAllBoxes()) {
            for (const [key, link] of Object.entries(box.fiberLinks || {})) {
                if (!link || link.cable !== cableId) continue;
                (link.strands || []).forEach(s => { if (!used.has(s)) used.set(s, { box, key }); });
            }
        }
        return used;
    }

    // Every strand of one cable any run holds, whatever leg of it is on the
    // cable: Map strand -> { box, key, leg, legs, strands } for a box's link
    // (its box leg, or a leg before a Fiber Plan barrel), { signal, leg,
    // legs, strands } for a signal, and { barrel, leg: 0, legs: 1, strands }
    // for a barrel's own strands of its fiber that no run is patched through
    // yet. `leg` is the leg's index from the processor (a signal's start),
    // `strands` the leg's own. Box links first in tray order, then the
    // signals, then the barrels, as the server's strand-taken map reads them
    // (processor_catalog fiber_strands_taken).
    fiberStrandHolders(cableId) {
        const used = new Map();
        const hold = (legs, who) => legs.forEach((leg, i) => {
            if (leg.cable !== cableId) return;
            const strands = (leg.strands || []).map(Number);
            strands.forEach(s => { if (!used.has(s)) used.set(s, { ...who, leg: i, legs: legs.length, strands }); });
        });
        const index = this.fiberLegIndex();
        for (const { box } of this._fiberAllBoxes()) {
            for (const [key, link] of Object.entries(box.fiberLinks || {})) hold(fiberLinkLegs(link, index), { box, key });
        }
        const signals = (this.project && Array.isArray(this.project.fiberSignals)) ? this.project.fiberSignals : [];
        for (const signal of signals) {
            if (signal && signal.id) hold(fiberLinkLegs({ legs: signal.legs }), { signal });
        }
        const plan = this.project && this.project.fiberPlan;
        for (const bar of (plan && Array.isArray(plan.barrels) ? plan.barrels : [])) {
            if (!bar || bar.from !== cableId || !index.cables.has(bar.from)) continue;
            if (bar.to && (!index.cables.has(bar.to) || bar.to === bar.from)) continue;
            // only the strands no run on it holds yet
            const strands = fiberBarrelMap(bar, index.cables.get(bar.to), index.cables.get(bar.from)).map(Number).filter(s => !used.has(s));
            strands.forEach(s => used.set(s, { barrel: bar, leg: 0, legs: 1, strands }));
        }
        return used;
    }

    // "1-4", "1-2, 5", "3" - strands as runs.
    fiberStrandRangeText(strands) {
        const list = [...new Set((strands || []).map(Number))].filter(Number.isFinite).sort((a, b) => a - b);
        const out = [];
        let i = 0;
        while (i < list.length) {
            let j = i;
            while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
            out.push(j > i ? `${list[i]}-${list[j]}` : String(list[i]));
            i = j + 1;
        }
        return out.join(', ');
    }

    // Port names as one run: ["OPT 3", "OPT 4"] -> "OPT 3-4", ["X2"] ->
    // "X2"; names that do not run are listed.
    fiberPortRunText(names) {
        const parts = names.map(n => String(n).match(/^(.*?)(\d+)$/));
        if (names.length > 1 && parts.every(Boolean)
                && parts.every(m => m[1] === parts[0][1])
                && parts.every((m, i) => i === 0 || Number(m[2]) === Number(parts[i - 1][2]) + 1)) {
            return `${parts[0][1]}${parts[0][2]}-${parts[parts.length - 1][2]}`;
        }
        return names.join(', ');
    }

    // The box's links as one line: "X1 TAC A (TAC 8) 1-2 · X2 TAC A 3-4" -
    // each cable once per side, its strands as runs, EVERY input under its
    // port name, and the first mention of a named cable carrying what it is
    // in brackets (owner, 2026-09-26: "i see no mention of X1 and on the
    // data pages i see no mention of Tac 8"). A copper link reads by its
    // port and its name, "X1 Cat6A 1 150'" (a typed name with its kind,
    // "X1 Stage left (Cat6A) 150'"), with the plain warning where it runs past
    // its 10G length. '' where nothing is set.
    fiberLinkSummary(box) {
        return this.fiberLinkInputs(box).map(i => i.text).join(' · ');
    }

    // The same links one input at a time, in the order the summary says
    // them, for a sheet that lays each strand out on its own (the binder's
    // data-sheet band and Breakout boxes table): a fiber input is
    //   { text: 'X1 TAC A (TAC 8) 1-2', head: 'X1 TAC A (TAC 8)', cable, strands: [1, 2] }
    // - `head` the summary's words before the strands, `strands` in
    // order - and a copper one { text: "X1 Cat6A 1 150'" } alone.
    fiberLinkInputs(box) {
        const sides = { p: new Map(), b: new Map() };
        for (const l of this.fiberBoxLinks(box)) {
            const side = l.backup ? sides.b : sides.p;
            if (l.copper) {
                side.set(`cu:${l.key}`, { copper: l.copper, titles: [l.title] });
                continue;
            }
            if (!l.cable) continue;
            const got = side.get(l.cable.id) || { cable: l.cable, strands: [], titles: [] };
            got.strands.push(...(l.link.strands || []));
            got.titles.push(l.title);
            side.set(l.cable.id, got);
        }
        const typed = new Set();
        const say = (m) => [...m.values()].map(({ cable, copper, strands, titles }) => {
            if (copper) {
                const ft = this.parseCableLength(copper.ft);
                const over = this.copperOverText(copper);
                return { text: [titles[0], this.copperLinkWords(copper),
                                Number.isFinite(ft) && ft > 0 ? this.pullLengthText(ft) : '']
                    .filter(Boolean).join(' ') + (over ? ` (${over})` : '') };
            }
            let what = cable.name || this.fiberCableTypeText(cable);
            if (cable.name && !typed.has(cable.id)) what += ` (${this.fiberCableShortKind(cable, cable.name)})`;
            typed.add(cable.id);
            const head = `${this.fiberPortRunText(titles)} ${what}`;
            const list = [...new Set(strands.map(Number))].filter(Number.isFinite).sort((a, b) => a - b);
            // a Cat snake's channels read "Ch 1", its warning after them
            const snake = this.fiberCableIsSnake(cable);
            const over = this.fiberCableOverText(cable);
            const range = this.fiberStrandRangeText(strands);
            const run = (snake ? _t('Ch {n}', { n: range }) : range) + (over ? ` (${over})` : '');
            return { text: `${head} ${run}`, head, cable, strands: list };
        });
        return [...say(sides.p), ...say(sides.b)];
    }

    // A 1.3 box's typed fiber, kept as a NOTE: "12 Tac Fiber 250'", the type
    // alone where no length was typed, '' where nothing was.
    fiberLegacyNote(box) {
        if (!box) return '';
        const full = typeof this.pullBoxFiberText === 'function' ? this.pullBoxFiberText(box) : '';
        if (full) return full;
        return String(box.fiberType || '').trim();
    }

    // The URL of a box's own routes, from its id.
    _fiberBoxUrl(box) {
        const found = typeof this._dockFindCvt === 'function' ? this._dockFindCvt(box.id) : null;
        if (found) return `/api/processors/${found.proc.id}/cvts/${box.id}`;
        // A link-host card (a QD-S) takes its links at its card's URL.
        const card = box.linkHost && typeof this._dockFindCard === 'function'
            ? this._dockFindCard(box.id) : null;
        return card ? `/api/processors/${card.proc.id}/cards/${box.id}` : null;
    }

    // ---- writes: one request per gesture, one history entry ----------------

    createFiberCable(body, action = 'New Fiber Cable') {
        return this._processorRequest('/api/fiber-cables', 'POST', body, action);
    }

    setFiberCable(cableId, body, action = 'Edit Fiber Cable') {
        return this._processorRequest(`/api/fiber-cables/${cableId}`, 'PUT', body, action);
    }

    setFiberLink(box, key, body, action = 'Set Fiber Link') {
        const url = this._fiberBoxUrl(box);
        if (!url) return Promise.resolve();
        // A cable of the other mode is refused here, in the server's words
        // (check_fiber_link), and never sent: the reason reads where a
        // refusal reads and the picker snaps back to what is stored.
        const why = this.fiberLinkBodyModeRefusal(box, key, body);
        if (why) {
            // The log's line for the refusal (2026-11-19): the box, the link
            // and the cable picked, with the reason.
            const title = box.displayTitle || box.name || box.deviceName || box.id;
            const said = lrdI18n.within('en', () => this.fiberLinkBodyModeRefusal(box, key, body));   // (the log is English)
            sendClientLog('fiber_link_refused', {
                box: title, link: key, cable: body && body.cable ? (this.getFiberCable(body.cable) || {}).name || body.cable : null, why: said,
            }, { area: 'fiber', level: 'warn', msg: `Fiber link ${key} on ${title} refused: ${said}` });
            if (typeof this._toast === 'function') this._toast(why, true, 6000);
            if (typeof this.renderProcessorPanel === 'function') this.renderProcessorPanel();
            return Promise.resolve();
        }
        return this._processorRequest(`${url}/fiber-links/${key}`, 'PUT', body, action);
    }

    // A link's extension: {} adds one, the keys sent change it, null
    // removes it - one request, one history entry.
    setFiberExtension(box, key, body, action = 'Set Fiber Extension') {
        return this.setFiberLink(box, key, { extension: body }, action);
    }

    setBoxFiber(box, body, action = 'Set Box Fiber') {
        const url = this._fiberBoxUrl(box);
        if (!url) return Promise.resolve();
        return this._processorRequest(`${url}/fiber`, 'PUT', body, action);
    }
}

for (const k of Object.getOwnPropertyNames(_Fiber.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Fiber.prototype, k));
    }
}
