// app-distro-systems: what a distro IS electrically (1.5, owner rulings
// 2026-10-16) - its SYSTEM, its INPUT, and the OUTPUT ROWS on its face -
// and the rules that follow from them: which leg each circuit sits on,
// whether it is line-to-neutral or line-to-line, the breaker and connector
// checks, the presets, and the old {voltage, phase} record's migration.
//
// THE RULINGS, in the owner's terms:
//   * Systems in 1.5: 120/208 3φ wye, 120/240 1φ split-phase, 120 1φ,
//     230/400 3φ wye, 230 1φ. The distro picks one. US systems label their
//     legs X/Y/Z, EU systems L1/L2/L3 (display only - the stores stay
//     keyed X/Y/Z). Nothing else (220/380, 240/415, 127/220, Japan).
//   * A face is a list of OUTPUT ROWS, each a connector and a count. Rows
//     mix freely. A MULTI row (Socapex 19-pin, Harting 16E - six circuits
//     each; L21-30 - three 208V circuits each) breaks out at the screen as
//     multis always have; a DIRECT row is one circuit per connector with its
//     own cable from the distro to the screen.
//   * Coupling comes from the system plus the connector: stage pin, Edison,
//     L5-20 and a 120V Socapex (Type U) are line-to-neutral only; L6-20 is
//     line-to-line; True1, powerCON and Socapex on 120/208 can be either, so
//     the row says which; on 230/400 everything single-phase is 230V
//     line-to-neutral.
//   * Legs come from the distro, not the row: multis keep the phasing
//     schemes they always had (plus "whole multi on one leg", offered on EU
//     distros only), and direct outputs rotate X Y Z X Y Z by default.
//   * Breakers by region: US circuits stay at or under 80% of the breaker
//     (NEC 210.20(A), continuous) unless the distro says its breakers are
//     100% rated; UK/EU circuits stay at or under the breaker. Each row
//     carries its breaker, 20 A US / 16 A EU by default. Connectors carry
//     their rating by region (True1 20 A US / 16 A EU, powerCON 20A
//     20 A US / 16 A EU - classic powerCON on an EU distro like True1,
//     2026-10-18 - powerCON XX 16 A EU and US-listed only to 127V, CEE as
//     named, Schuko 16 A), and a row can override its connector's rating
//     (`connectorA`; blank is the default). Stage pin at 208V is refused
//     (ANSI E1.24).
//   * Paired rows: a row marked "paired with" another is the same circuits
//     on a second set of connectors (a UK distro's Socapex sharing the
//     True1 outputs' RCBOs). The circuits count once; a circuit can be
//     patched to either connector, never both.
//   * An old distro with no rows behaves exactly as it always did - it
//     offers every multi type, its boxes come and go with what is on them.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, escapeCovered } from './helpers.js';

// A screen voltage "is" a system's line-to-neutral or line-to-line figure
// when it is one of that figure's NOMINAL names (owner, 2026-10-16: "you
// cant have 220v on 208 distro right?"): 110, 115 and 120 are 120V - so a
// 110V circuit still rides one leg of a 208V distro; 208 is 208V; 220, 230
// and 240 are 230V on an EU system and 240V line-to-line on a 120/240
// split. Anything else matches nothing and is refused, saying what the
// distro gives (a 220V screen on 120/208, a 100V screen anywhere).
const NOMINAL_NAMES = {
    120: [110, 115, 120],
    208: [208],
    230: [220, 230, 240],
    240: [220, 230, 240],
};

export const DISTRO_SYSTEMS = [
    { id: '120/208', name: '120/208V 3φ', supply: '120/208V·3φ', region: 'us',
      vln: 120, vll: 208, legs: ['X', 'Y', 'Z'], voltage: 208, phase: 3 },
    { id: '120/240', get name() { return _t('120/240V 1φ split-phase'); }, supply: '120/240V·1φ', region: 'us',
      vln: 120, vll: 240, legs: ['X', 'Y'], voltage: 240, phase: 1 },
    { id: '120', name: '120V 1φ', supply: '120V·1φ', region: 'us',
      vln: 120, vll: null, legs: [], voltage: 120, phase: 1 },
    { id: '230/400', name: '230/400V 3φ', supply: '230/400V·3φ', region: 'eu',
      vln: 230, vll: 400, legs: ['X', 'Y', 'Z'], voltage: 400, phase: 3, lnOnly: true },
    { id: '230', name: '230V 1φ', supply: '230V·1φ', region: 'eu',
      vln: 230, vll: null, legs: [], voltage: 230, phase: 1, lnOnly: true },
];

// The connectors a face can carry. `kind` multi breaks out at the screen,
// direct is one circuit with its own cable. `circuits` is per connector.
// `couple`: 'ln' line-to-neutral only, 'll' line-to-line only, 'either'
// where the row says which. `rating` is the connector's amps by region,
// absent where no ruling gives one (a multi's contacts). `cable` is how a
// pull sheet names the run off it.
export const DISTRO_CONNECTORS = [
    { id: 'soca', name: 'Socapex 19-pin', short: 'Socapex', kind: 'multi', circuits: 6,
      regions: ['us', 'eu'], couple: 'either', glyph: 'soca', cable: 'Multi' },
    { id: 'harting', name: 'Harting 16E', short: 'Harting 16E', kind: 'multi', circuits: 6,
      regions: ['eu'], couple: 'ln', glyph: 'harting', cable: 'Harting 16E' },
    { id: 'l2130', name: 'L21-30 (3 × 208V)', short: 'L21-30', kind: 'multi', circuits: 3,
      regions: ['us'], systems: ['120/208'], couple: 'll', feedLegA: 30, glyph: 'l2130',
      cable: 'L21-30' },
    // The L21-30 EDISON box (owner, 2026-11-11): an L21-30 output feeding
    // a box of three 5-20 duplexes split-wired into six 120V circuits, two
    // per leg, each planned at 15 A (`circuitA`). One box per output; its
    // feed-through is not modeled.
    { id: 'l2130e', name: 'L21-30 Edison (6 × 120V)', short: 'L21-30 Edison', kind: 'multi', circuits: 6,
      regions: ['us'], systems: ['120/208'], couple: 'ln', feedLegA: 30, circuitA: 15, glyph: 'l2130',
      cable: 'L21-30' },
    { id: 'true1', name: 'TRUE1', short: 'TRUE1', kind: 'direct', circuits: 1,
      regions: ['us', 'eu'], couple: 'either', rating: { us: 20, eu: 16 }, glyph: 'true1',
      cable: 'TRUE1' },
    // Classic powerCON is 20 A under EN 61984 as well as UL; the EU default
    // is 16 A like TRUE1 (owner, 2026-10-18), so `maxRating` is how far a
    // row's typed rating may lift it (faceConnectorRatingA).
    { id: 'powercon20', name: 'powerCON 20A', short: 'powerCON 20A', kind: 'direct', circuits: 1,
      regions: ['us', 'eu'], couple: 'either', rating: { us: 20, eu: 16 }, maxRating: { us: 20, eu: 20 },
      glyph: 'powercon', cable: 'powerCON' },
    { id: 'powerconxx', name: 'powerCON XX', short: 'powerCON XX', kind: 'direct', circuits: 1,
      regions: ['us', 'eu'], couple: 'either', rating: { us: 20, eu: 16 }, usMaxV: 127,
      glyph: 'powercon', cable: 'powerCON XX' },
    // An Edison row says 5-15 or 5-20 (EDISON_TYPES, edisonRating); the
    // rating here is 5-15's, the default.
    { id: 'edison', name: 'Edison', short: 'Edison', kind: 'direct', circuits: 1,
      regions: ['us'], couple: 'ln', rating: { us: 15 }, glyph: 'edison', cable: 'Edison' },
    { id: 'l520', name: 'L5-20', short: 'L5-20', kind: 'direct', circuits: 1,
      regions: ['us'], couple: 'ln', rating: { us: 20 }, glyph: 'twist', cable: 'L5-20' },
    { id: 'l620', name: 'L6-20', short: 'L6-20', kind: 'direct', circuits: 1,
      regions: ['us'], couple: 'll', rating: { us: 20 }, glyph: 'twist', cable: 'L6-20' },
    { id: 'stagepin', name: 'Stage pin 20A', short: 'Stage pin', kind: 'direct', circuits: 1,
      regions: ['us'], couple: 'ln', rating: { us: 20 }, glyph: 'stagepin', cable: 'Stage pin' },
    { id: 'cee16', name: 'CEE 16A blue', short: 'CEE 16A', kind: 'direct', circuits: 1,
      regions: ['eu'], couple: 'ln', rating: { eu: 16 }, glyph: 'cee', cable: 'CEE 16A' },
    { id: 'cee32', name: 'CEE 32A blue', short: 'CEE 32A', kind: 'direct', circuits: 1,
      regions: ['eu'], couple: 'ln', rating: { eu: 32 }, glyph: 'cee', cable: 'CEE 32A' },
    { id: 'schuko', name: 'Schuko', short: 'Schuko', kind: 'direct', circuits: 1,
      regions: ['eu'], couple: 'ln', rating: { eu: 16 }, glyph: 'schuko', cable: 'Schuko' },
];

// EDISON OUTPUTS (owner, 2026-11-11): each Edison row is 5-15 or 5-20,
// 5-15 by default. A 5-15 receptacle is 15 A and a 5-20 is 20 A; a
// cord-and-plug load is held to 80% of the receptacle (NEC Table
// 210.21(B)(2): 12 A on a 15 A receptacle, 16 A on a 20 A one), so packing
// and the load check read 12 A or 16 A. A 15 A receptacle may sit on a
// 20 A circuit (NEC Table 210.21(B)(3)), so `maxBreakerA` is what the
// breaker check holds the row's breaker to. A row with no type stored (a
// show from before the choice) reads 5-15 on every check and still packs
// the way it was laid out, until somebody picks (edisonRowType).
export const EDISON_TYPES = [
    { id: '5-15', name: '5-15', ratingA: 15, maxBreakerA: 20 },
    { id: '5-20', name: '5-20', ratingA: 20, maxBreakerA: 20 },
];

// The connector a screen's circuits end at, by what the app calls it in a
// breakout (getPowerBreakoutTypes `connector`, panelInput `name`): the
// connector record whose rating the breaker check reads. A Multi -> Edison
// breakout is read as the 5-15 or 5-20 its Amperage picks instead
// (screenEdisonType, owner 2026-11-12).
const TAIL_CONNECTOR_IDS = { 'TRUE1': 'true1', 'powerCON': 'powercon20', 'L6-20': 'l620' };

// What feeds the distro. `ratingA` is the per-leg figure picking it sets;
// the Rating box stays typeable, because a cam connector does not set the
// rating - the distro's main or feeder does (a 600 or 800 A distro takes
// two sets of 400 A cams). `systems` are the services the input can feed:
// the gear's Input list shows only those for the distro's system. CEE red
// is 5-pin 3φ with a neutral, CEE blue is 1φ. Ids are stored on distros
// and presets, so an id never changes.
const US_SYSTEMS = ['120/208', '120/240', '120'];
// The US nominal voltages an old record with no system can carry: one of
// them puts the record on the US continuous rule (distroMainLimit).
const US_NOMINAL_VOLTS = [110, 115, 120, 208, 240, 277, 480];
// A US distro takes cams or an L21-30 and nothing else, so a cam input is
// named by its amps alone (owner, 2026-10-20: "just make it 200A instead
// of Cam 200A"); the ids stay cam*.
export const DISTRO_INPUTS = [
    { id: 'cam100', name: '100 A', ratingA: 100, systems: US_SYSTEMS },
    { id: 'cam200', name: '200 A', ratingA: 200, systems: US_SYSTEMS },
    { id: 'cam400', name: '400 A', ratingA: 400, systems: US_SYSTEMS },
    { id: 'cam600', name: '600 A', ratingA: 600, systems: US_SYSTEMS },
    { id: 'cam800', name: '800 A', ratingA: 800, systems: US_SYSTEMS },
    { id: 'l2130', name: 'L21-30', ratingA: 30, systems: ['120/208'] },
    { id: 'cee16r', name: 'CEE 16 A red', ratingA: 16, systems: ['230/400'] },
    { id: 'cee32r', name: 'CEE 32 A red', ratingA: 32, systems: ['230/400'] },
    { id: 'cee63', name: 'CEE 63 A red', ratingA: 63, systems: ['230/400'] },
    { id: 'cee125r', name: 'CEE 125 A red', ratingA: 125, systems: ['230/400'] },
    { id: 'cee16b', name: 'CEE 16 A blue', ratingA: 16, systems: ['230'] },
    { id: 'cee32b', name: 'CEE 32 A blue', ratingA: 32, systems: ['230'] },
    { id: 'cee63b', name: 'CEE 63 A blue', ratingA: 63, systems: ['230'] },
    { id: 'cee125b', name: 'CEE 125 A blue', ratingA: 125, systems: ['230'] },
    { id: 'powerlock400', name: 'Powerlock 400 A', ratingA: 400, systems: ['230/400', '230'] },
    { id: 'powerlock630', name: 'Powerlock 630 A', ratingA: 630, systems: ['230/400', '230'] },
];

// The breaker a new row starts with, by region.
export const DEFAULT_BREAKER = { us: 20, eu: 16 };

// The eleven presets (owner, 2026-10-16), their names read through _t where
// they are listed; the one a distro keeps as its Type is the English.
// Named plainly - what the face
// is, never who builds it. Rows reference each other by id for pairing.
const row = (id, connector, count, coupling, breakerA, pairedWith = null) =>
    ({ id, connector, count, coupling, breakerA, pairedWith });
export const DISTRO_PRESETS = [
    { id: 'us-200-4soca-3dup', name: _tk('200A 3φ: 4 × Socapex 208V + 3 duplex'),
      system: '120/208', input: 'cam200', ratingA: 200,
      rows: [row('r1', 'soca', 4, 'll', 20), row('r2', 'edison', 6, 'ln', 20)] },
    { id: 'us-200-4soca-6dup', name: _tk('200A 3φ: 24 circuits 208V on Socapex + 6 duplex'),
      system: '120/208', input: 'cam200', ratingA: 200,
      rows: [row('r1', 'soca', 4, 'll', 20), row('r2', 'edison', 12, 'ln', 20)] },
    { id: 'us-400-8soca120-8soca208', name: _tk('400A 3φ: 8 × Socapex 120V + 8 × Socapex 208V'),
      system: '120/208', input: 'cam400', ratingA: 400,
      rows: [row('r1', 'soca', 8, 'ln', 20), row('r2', 'soca', 8, 'll', 20)] },
    { id: 'us-200-6l2130-3dup', name: _tk('200A 3φ: 6 × L21-30 + 3 duplex'),
      system: '120/208', input: 'cam200', ratingA: 200,
      rows: [row('r1', 'l2130', 6, 'll', 20), row('r2', 'edison', 6, 'ln', 20)] },
    { id: 'us-l2130-3true1', name: _tk('L21-30 spider: 3 × TRUE1 208V'),
      system: '120/208', input: 'l2130', ratingA: 30,
      rows: [row('r1', 'true1', 3, 'll', 20)] },
    { id: 'us-l2130-3dup', name: _tk('L21-30 spider: 3 duplex as 6 × 120V'),
      system: '120/208', input: 'l2130', ratingA: 30,
      rows: [row('r1', 'edison', 6, 'ln', 20)] },
    { id: 'us-200-6soca120-6dup', name: _tk('200A 3φ: 6 × Socapex 120V + 6 duplex'),
      system: '120/208', input: 'cam200', ratingA: 200,
      rows: [row('r1', 'soca', 6, 'ln', 20), row('r2', 'edison', 12, 'ln', 20)] },
    { id: 'eu-63-3soca-true1', name: _tk('63A 3φ: 3 × Socapex, one per phase + 1 TRUE1'),
      system: '230/400', input: 'cee63', ratingA: 63, phasing: 'whole-ln',
      rows: [row('r1', 'soca', 3, 'ln', 16), row('r2', 'true1', 1, 'ln', 16)] },
    { id: 'eu-63-18true1', name: _tk('63A 3φ: 18 × TRUE1'),
      system: '230/400', input: 'cee63', ratingA: 63,
      rows: [row('r1', 'true1', 18, 'ln', 16)] },
    { id: 'eu-63-2soca-9schuko', name: _tk('63A 3φ: 2 × Socapex or 2 × Harting 16E + 9 Schuko'),
      system: '230/400', input: 'cee63', ratingA: 63,
      rows: [row('r1', 'soca', 2, 'ln', 16), row('r2', 'harting', 2, 'ln', 16, 'r1'),
             row('r3', 'schuko', 9, 'ln', 16)] },
    { id: 'eu-400-6soca', name: _tk('400A 3φ: 6 × Socapex, two per phase'),
      system: '230/400', input: 'powerlock400', ratingA: 400, phasing: 'whole-ln',
      rows: [row('r1', 'soca', 6, 'ln', 16)] },
];

// The extra phasing scheme EU distros offer (ruling 4, "one Socapex per
// phase"): every circuit of a multi on ONE leg, the multis taking L1, L2,
// L3 in turn along the face.
const WHOLE_MULTI_SCHEME = {
    id: 'whole-ln', lineToLine: false, order: 'whole multi',
    pattern: 'one multi per leg',
    get coupling() { return _t('Line-to-neutral'); },
    get name() { return _t('Line-to-neutral, whole multi on one leg (one multi per phase)'); },
    where: 'UK and EU distros wired one Socapex per phase.',
};

// Old {voltage, phase} -> system (ruling 1's migration table). The
// explicit rows are the owner's; the "nearest" rows are logged when they
// fire. Anything absent is ambiguous and stays on the old arithmetic until
// somebody picks a system.
const MIGRATE_EXPLICIT = {
    '208/3': '120/208', '120/3': '120/208',
    '230/3': '230/400', '400/3': '230/400',
    '120/1': '120', '230/1': '230',
};
const MIGRATE_NEAREST = {
    '110/3': '120/208', '110/1': '120',
    '415/3': '230/400', '220/1': '230',
};
// The old Preferences voltage + phase pair -> the system a new distro
// takes (owner, 2026-10-16). Unlike a distro on the page, a preference
// always lands somewhere: anything absent here is 120/208.
const PREF_SYSTEM_FROM_OLD = {
    '120/3': '120/208', '110/3': '120/208', '208/3': '120/208',
    '120/1': '120', '110/1': '120',
    '240/1': '120/240',
    '230/3': '230/400', '400/3': '230/400', '415/3': '230/400',
    '230/1': '230', '220/1': '230',
};

class _DistroSystems {

    // ---- systems -------------------------------------------------------------

    distroSystems() { return DISTRO_SYSTEMS; }

    distroSystemById(id) {
        return DISTRO_SYSTEMS.find(s => s.id === id) || null;
    }

    // The system record an old {voltage, phase} migrates to, or null when
    // the pair is ambiguous. `how` says which table answered.
    _systemForVoltagePhase(voltage, phase) {
        const key = `${Math.round(Number(voltage) || 0)}/${Number(phase) === 1 ? 1 : 3}`;
        if (MIGRATE_EXPLICIT[key]) return { id: MIGRATE_EXPLICIT[key], how: 'table', key };
        if (MIGRATE_NEAREST[key]) return { id: MIGRATE_NEAREST[key], how: 'nearest', key };
        return { id: null, how: 'ambiguous', key };
    }

    // Migrate one distro record in place, once: a record that carries a
    // `system` key (even null - ambiguous, already looked at) is left
    // alone. A migrated record's voltage/phase follow its system, so every
    // reader of the old fields sees the service as it is (a "230V 3φ"
    // distro is 230/400: 400V line to line - bug fix 1).
    _ensureDistroSystem(d) {
        if (!d || typeof d !== 'object') return d;
        if (Object.prototype.hasOwnProperty.call(d, 'system')) {
            if (d.system && !this.distroSystemById(d.system)) d.system = null;
            // A record carrying its system but not the voltage and phase
            // that follow it (written by hand, a script, a partial
            // paste) takes them from the system - every reader of the old
            // fields, the header's amps among them, sees the service.
            const sys = d.system ? this.distroSystemById(d.system) : null;
            if (sys && (Number(d.voltage) !== sys.voltage || Number(d.phase) !== sys.phase)) {
                d.voltage = sys.voltage;
                d.phase = sys.phase;
            }
            return d;
        }
        const m = this._systemForVoltagePhase(d.voltage, d.phase);
        d.system = m.id;
        if (m.id) {
            const sys = this.distroSystemById(m.id);
            const before = `${d.voltage}V ${Number(d.phase) === 1 ? 1 : 3}φ`;
            d.voltage = sys.voltage;
            d.phase = sys.phase;
            if (m.how === 'nearest') {
                sendClientLog('distro_system_nearest', { id: d.id, from: before, to: sys.id });
            }
        } else {
            sendClientLog('distro_system_ambiguous', { id: d.id, voltage: d.voltage, phase: d.phase });
        }
        return d;
    }

    // The distro's system record, or null for an old record whose
    // {voltage, phase} names no system unambiguously.
    distroSystem(d) {
        if (!d) return null;
        this._ensureDistroSystem(d);
        return d.system ? this.distroSystemById(d.system) : null;
    }

    distroRegion(d) {
        const sys = this.distroSystem(d);
        return sys ? sys.region : null;
    }

    // THE MAIN'S CONTINUOUS LIMIT (owner, 2026-10-18): a show load is
    // continuous, so on a US system (120/208, 120/240, 120) the busiest
    // leg stays at or under 80% of the rating per leg - NEC continuous
    // load on a standard overcurrent device - unless the distro says its
    // main is 100% rated (`main100`, separate from `breakers100`, which
    // governs the circuit breakers only). An EU system stays at the
    // rating (load at or under the breaker). An old record with no
    // system takes the US rule when its voltage is a US nominal, else the
    // rating. Absent `main100` is off: an old show reads 80% and nothing
    // is written for it.
    //   { ratingA, pct (0.8 or 1), limitA, us, main100 }
    distroMainLimit(d) {
        const ratingA = Number(d && d.ratingA) || 0;
        let us = false;
        if (d) {
            const sys = this.distroSystem(d);
            us = sys ? sys.region === 'us'
                : US_NOMINAL_VOLTS.some(v => Math.abs((Number(d.voltage) || 0) - v) < 0.5);
        }
        const main100 = us && !!(d && d.main100);
        const pct = us && !main100 ? 0.8 : 1;
        return { ratingA, pct, limitA: ratingA * pct, us, main100 };
    }

    // AN L21-30 BOX'S FEED LIMIT (owner, 2026-10-18): the feed is rated
    // per leg (30 A) and its load is as continuous as the main's, so it
    // takes the main's rule - 80% of the rating per leg on a US system
    // unless the distro's main is 100% rated (`main100`), the rating
    // itself elsewhere. The same shape as distroMainLimit, so
    // distroMainLimitNote says where it came from ("80% of 30 A").
    distroFeedLimit(d, feedLegA) {
        const main = this.distroMainLimit(d);
        const ratingA = Number(feedLegA) || 0;
        return { ratingA, pct: main.pct, limitA: ratingA * main.pct, us: main.us, main100: main.main100 };
    }

    // "80% of 100 A" - how a header and a strip say the limit came from
    // the rating; empty where the limit IS the rating.
    distroMainLimitNote(rule) {
        if (!rule || rule.pct >= 1) return '';
        return _t('{pct}% of {rating} A', { pct: Math.round(rule.pct * 100), rating: +rule.ratingA.toFixed(1) });
    }

    // The legs a distro has, as the stores key them: X/Y/Z on three-phase,
    // X/Y on split-phase, none on a single hot. An old unmigrated record
    // keeps its old rule (three legs on 3φ, none on 1φ).
    distroLegNames(d) {
        if (!d) return [];
        const sys = this.distroSystem(d);
        if (sys) return sys.legs;
        return Number(d.phase) === 3 ? ['X', 'Y', 'Z'] : [];
    }

    // A leg as a person reads it: X/Y/Z in North America, L1/L2/L3 on an
    // EU distro.
    distroLegLabel(d, leg) {
        if (this.distroRegion(d) === 'eu') {
            return { X: 'L1', Y: 'L2', Z: 'L3' }[leg] || leg;
        }
        return leg;
    }

    // The header's supply tag: "120/208V·3φ", "230V·1φ"; an old record its
    // old "208V·1φ".
    distroSupplyText(d) {
        const sys = this.distroSystem(d);
        if (sys) return sys.supply;
        return `${(d && d.voltage) || '?'}V·${Number(d && d.phase) === 3 ? '3φ' : '1φ'}`;
    }

    // "120/208V 3φ" - the system as a sentence names it.
    distroSystemName(d) {
        const sys = this.distroSystem(d);
        if (sys) return sys.name;
        return `${(d && d.voltage) || '?'}V ${Number(d && d.phase) === 3 ? '3φ' : '1φ'}`;
    }

    // The line-to-line figure a LL circuit on this distro draws at: the
    // system's, or an old record's own voltage.
    distroLineVolts(d) {
        const sys = this.distroSystem(d);
        if (sys) return sys.vll || 0;
        return Number(d && d.voltage) || 0;
    }

    // The line-to-neutral figure.
    distroNeutralVolts(d) {
        const sys = this.distroSystem(d);
        if (sys && sys.legs.length === 3) return sys.vll / Math.sqrt(3);
        if (sys) return sys.vln;
        const v = Number(d && d.voltage) || 0;
        return Number(d && d.phase) === 3 ? v / Math.sqrt(3) : v;
    }

    voltsMatch(v, nominal) {
        const a = Number(v), n = Number(nominal);
        if (!(a > 0) || !(n > 0)) return false;
        return (NOMINAL_NAMES[n] || [n]).some(x => Math.abs(a - x) < 0.5);
    }

    // The figures a system gives, as a sentence says them: "120V or 208V",
    // "230V".
    _systemFigures(sys) {
        return sys.vll && !sys.lnOnly ? [sys.vln, sys.vll] : [sys.vln];
    }

    // The figure a refused screen should be set to: the one the distro
    // gives nearest the screen's own voltage.
    _nearestFigure(figures, v) {
        return figures.slice().sort((a, b) => Math.abs(a - v) - Math.abs(b - v))[0];
    }

    // Line-to-line or not, for a circuit at `circuitV` on a distro with no
    // face to say: a migrated system decides by which of its figures the
    // circuit voltage is (by nominal name) - anything matching neither
    // falls back to line-to-neutral, the old catch-all, and is refused at
    // the drop; an old unmigrated record keeps the old test (the circuit
    // voltage equal to the service voltage within a volt).
    _distroLineToLine(d, circuitV) {
        const cv = Number(circuitV) || 0;
        if (!d || !(cv > 0)) return false;
        const sys = d.system ? this.distroSystemById(d.system) : null;
        if (sys) return !!sys.vll && !sys.lnOnly && this.voltsMatch(cv, sys.vll);
        return Math.abs(cv - (Number(d.voltage) || 0)) < 1;
    }

    // Which of a system's figures a screen voltage is: 'ln', 'll' or null
    // (neither - refused). A blank voltage matches anything.
    systemVoltsFor(sys, voltage) {
        const v = this.voltageNumber(voltage);
        if (!sys || !(v > 0)) return 'any';
        if (this.voltsMatch(v, sys.vln)) return 'ln';
        if (sys.vll && !sys.lnOnly && this.voltsMatch(v, sys.vll)) return 'll';
        return null;
    }

    // Why a screen cannot run on this distro at all (bug fix 4): its
    // voltage is neither the system's line-to-neutral nor its line-to-line
    // figure. Null when it can, or when the distro has no system to ask.
    distroVoltageRefusal(d, layer, volts = null) {
        const sys = this.distroSystem(d);
        if (!sys || !layer) return null;
        const at = volts != null ? volts : layer.powerVoltage;
        if (this.systemVoltsFor(sys, at) !== null) return null;
        const v = this.voltageNumber(at);
        const figures = this._systemFigures(sys);
            return _t('{screen} runs at {volts}V, and {distro} gives {gives}. Set the screen to {set}V.',
                { screen: layer.name, volts: v, distro: this.distroLabel(d), gives: this._orText(figures.map(f => `${f}V`)),
                  set: this._nearestFigure(figures, v) });
        }

        // "120V or 208V".
        _orText(list) {
            return list.length < 2 ? list.join('')
                : _t('{first} or {last}', { first: list.slice(0, -1).join(', '), last: list[list.length - 1] });
        }

    // ---- connectors, inputs ------------------------------------------------

    distroConnectors() { return DISTRO_CONNECTORS; }

    distroConnector(id) {
        return DISTRO_CONNECTORS.find(c => c.id === id) || null;
    }

    distroInputs() { return DISTRO_INPUTS; }

    // The couplings one connector offers on one system, as
    // [{ coupling: 'ln'|'ll', volts }] - empty where the connector is not
    // offered there at all (wrong region, L6-20 with no line-to-line
    // figure, L21-30 off 120/208).
    connectorCouplings(conn, sys) {
        if (!conn || !sys) return [];
        if (!conn.regions.includes(sys.region)) return [];
        if (conn.systems && !conn.systems.includes(sys.id)) return [];
        const ln = { coupling: 'ln', volts: sys.vln };
        const ll = sys.vll && !sys.lnOnly ? { coupling: 'll', volts: sys.vll } : null;
        if (sys.lnOnly) return conn.couple === 'll' ? [] : [ln];
        if (conn.couple === 'ln') return [ln];
        if (conn.couple === 'll') return ll ? [ll] : [];
        return ll ? [ln, ll] : [ln];
    }

    // A connector's rating where this distro is, or null where no ruling
    // gives one.
    connectorRatingA(conn, region) {
        if (!conn || !conn.rating) return null;
        const r = conn.rating[region];
        return Number.isFinite(r) ? r : null;
    }

    // The rating one face box's connector is checked at: its row's own
    // override (`connectorA`, the row's small "A" field) when one is set,
    // else the connector's default where this distro is - null where
    // neither gives one.
    //
    // The override can LOWER the rating, never raise it past the maker's
    // (owner, 2026-11-11: a typed 30 on a TRUE1 row must not silence the
    // checks): a figure above the maker's reads the maker's, and
    // faceRatingRaised says it was typed.
    faceConnectorRatingA(d, box) {
        if (!box) return null;
        const maker = this._faceMakerRatingA(d, box);
        const own = Number(box.row && box.row.connectorA);
        if (Number.isFinite(own) && own > 0) return maker != null ? Math.min(own, maker) : own;
        if (box.conn && box.conn.id === 'edison') return maker;
        return this.connectorRatingA(box.conn, this.distroRegion(d));
    }

    // The maker's rating of one face box's connector where this distro is:
    // an Edison row's by its 5-15 or 5-20, anything else the connector's.
    _faceMakerRatingA(d, box) {
        if (!box) return null;
        if (box.conn && box.conn.id === 'edison') return this.edisonRowType(box.row).ratingA;
        const region = this.distroRegion(d);
        const max = box.conn && box.conn.maxRating ? box.conn.maxRating[region] : null;
        return Number.isFinite(max) ? max : this.connectorRatingA(box.conn, region);
    }

    // { typed, maker } when a row's typed rating is past its connector's
    // maker rating, else null.
    faceRatingRaised(d, box) {
        if (!box) return null;
        const own = Number(box.row && box.row.connectorA);
        const maker = this._faceMakerRatingA(d, box);
        if (!(Number.isFinite(own) && own > 0) || maker == null || own <= maker + 1e-9) return null;
        return { typed: own, maker };
    }

    // An Edison row's type record (EDISON_TYPES) and whether it was picked:
    // { id, name, ratingA, maxBreakerA, picked }. A row with none stored -
    // a show from before the choice - reads 5-15, not picked.
    edisonRowType(row) {
        const id = row && row.edisonType;
        const t = EDISON_TYPES.find(x => x.id === id);
        return t ? { ...t, picked: true } : { ...EDISON_TYPES[0], picked: false };
    }

    edisonTypes() { return EDISON_TYPES; }

    // A face box's connector as a warning names it: "Edison 5-15",
    // "TRUE1".
    _faceConnName(box) {
        if (!box || !box.conn) return '';
        if (box.conn.id === 'edison') return `Edison ${this.edisonRowType(box.row).name}`;
        return box.conn.short;
    }

    // Set an Edison row's 5-15 or 5-20: row `rowId`, or with null every
    // Edison row of the distro that has none picked yet. One entry.
    setDistroEdisonType(distroId, rowId, type) {
        const d = (this.getDistros() || []).find(x => x.id === distroId);
        if (!d || !EDISON_TYPES.some(t => t.id === type)) return null;
        const rows = this.distroRows(d);
        let changed = false;
        const next = rows.map(r => {
            if (r.connector !== 'edison') return { ...r };
            const hit = rowId ? r.id === rowId : !r.edisonType;
            if (!hit || r.edisonType === type) return { ...r };
            changed = true;
            return { ...r, edisonType: type };
        });
        if (!changed) return null;
        return this.updateDistro(d.id, { outputRows: next }, 'Set Edison Type');
    }

    // ---- output rows -------------------------------------------------------

    // The rows as stored, cleaned for the system: unknown or unoffered
    // connectors dropped, counts 1..99, a coupling the connector offers
    // (the first it offers when the stored one is not), a positive breaker
    // (the region's default otherwise), a positive connector rating
    // override or none (null - the connector's default), and a pairing
    // only onto a real, unpaired row of the same circuits and coupling.
    _normalizeOutputRows(rows, sys) {
        if (!Array.isArray(rows) || !sys) return [];
        const out = [];
        const used = new Set();
        let next = 1;
        const freshId = () => {
            while (used.has(`r${next}`)) next++;
            return `r${next}`;
        };
        rows.forEach(r => {
            if (r && typeof r.id === 'string' && /^r\d+$/.test(r.id)) used.add(r.id);
        });
        const seen = new Set();
        for (const r of rows) {
            if (!r || typeof r !== 'object') continue;
            const conn = this.distroConnector(r.connector);
            const offered = this.connectorCouplings(conn, sys);
            if (!conn || !offered.length) continue;
            let id = typeof r.id === 'string' && /^r\d+$/.test(r.id) && !seen.has(r.id)
                ? r.id : freshId();
            used.add(id);
            seen.add(id);
            const count = Math.max(1, Math.min(99, parseInt(r.count, 10) || 1));
            const coupling = offered.some(o => o.coupling === r.coupling)
                ? r.coupling : offered[0].coupling;
            const b = Number(r.breakerA);
            const breakerA = Number.isFinite(b) && b > 0 ? b : DEFAULT_BREAKER[sys.region];
            const ca = r.connectorA == null || r.connectorA === '' ? NaN : Number(r.connectorA);
            const connectorA = Number.isFinite(ca) && ca > 0 && ca < 1000 ? ca : null;
            // An Edison row's 5-15 or 5-20 (EDISON_TYPES); no key at all on
            // any other row or on one saved before the choice (edisonRowType
            // reads 5-15 there).
            const edisonType = conn.id === 'edison' && EDISON_TYPES.some(t => t.id === r.edisonType)
                ? r.edisonType : undefined;
            out.push({ id, connector: conn.id, count, coupling, breakerA, connectorA,
                       pairedWith: typeof r.pairedWith === 'string' ? r.pairedWith : null,
                       edisonType });
            if (edisonType === undefined) delete out[out.length - 1].edisonType;
        }
        // Pairing: onto a row that is itself unpaired, carries the same
        // number of circuits and the same coupling - "same circuits, two
        // connectors" or it is not a pairing.
        const byId = new Map(out.map(r => [r.id, r]));
        const total = (r) => r.count * this.distroConnector(r.connector).circuits;
        for (const r of out) {
            if (!r.pairedWith) continue;
            const p = byId.get(r.pairedWith);
            const raw = rows.find(x => x && x.id === r.pairedWith);
            if (!p || p === r || (raw && raw.pairedWith) || total(p) !== total(r)
                    || p.coupling !== r.coupling) {
                r.pairedWith = null;
            }
        }
        for (const r of out) {
            if (r.pairedWith && byId.get(r.pairedWith).pairedWith) r.pairedWith = null;
        }
        return out;
    }

    // The distro's rows, cleaned. Empty for a distro with none - the old
    // demand-driven boxes - and for an old record with no system.
    distroRows(d) {
        const sys = this.distroSystem(d);
        if (!sys || !Array.isArray(d.outputRows) || !d.outputRows.length) return [];
        return this._normalizeOutputRows(d.outputRows, sys);
    }

    // ── No multi off the face (the owner, 2026-11-03) ─────────────────────
    //
    // "You can't have multis without them added to the distro." A distro
    // with no rows (a show saved before 1.5, or one plugged by demand)
    // with multis in use had a face of nothing: + Add output then made a
    // face of ONE Socapex, and every multi past it read "not on VX's
    // face". The rows that cover every multi in use, numbered as the
    // multis are (1 up to the highest in use, a gap a spare of its
    // neighbor's kind), each run of one kind a row: what the editor
    // shows and builds on, and what an older show opens with.
    // Null when the distro has rows, no system, or no multi in use.
    _inUseFaceRows(d) {
        const sys = d ? this.distroSystem(d) : null;
        if (!sys || this.distroRows(d).length) return null;
        const used = [...this._distroMultiNumbers(d.id).entries()]
            .filter(([n, members]) => Number.isFinite(n) && n >= 1 && (members || []).length)
            // a Soca two-fer's leg B is its output's, not a face number
            .map(([n]) => (typeof this.twoferOutputOf === 'function' ? this.twoferOutputOf(n) : n));
        if (!used.length) return null;
        const top = Math.max(...used);
        // The multi box types the old demand-driven boxes are, as rows.
        const asRow = (typeId) => (typeId === 'l2130' ? { connector: 'l2130', coupling: 'll' }
            : typeId === 'l2130e' ? { connector: 'l2130e', coupling: 'ln' }
            : typeId === 'soca120' ? { connector: 'soca', coupling: 'ln' }
                : { connector: 'soca', coupling: 'll' });
        // each on the breaker its circuits count at already (demandBreakerA)
        const typedOn = new Map();
        for (const [n, members] of this._distroMultiNumbers(d.id).entries()) {
            const at = typeof this.twoferOutputOf === 'function' ? this.twoferOutputOf(n) : n;
            (members || []).forEach(m => {
                const l = ((this.project && this.project.layers) || []).find(x => x.id === m.layerId);
                typedOn.set(at, Math.max(typedOn.get(at) || 0, parseFloat(l && l.powerAmperage) || 0));
            });
        }
        const rows = [];
        for (let n = 1; n <= top; n++) {
            const resolved = this.distroBoxType(d, n);
            const want = asRow(resolved && resolved.type ? resolved.type.id : null);
            const last = rows[rows.length - 1];
            const breakerA = typedOn.has(n) || !last ? this.demandBreakerA(d, typedOn.get(n)) : last.breakerA;
            if (last && last.connector === want.connector && last.coupling === want.coupling
                    && last.breakerA === breakerA) {
                last.count += 1;
            } else {
                rows.push({ id: `r${rows.length + 1}`, connector: want.connector, count: 1,
                            coupling: want.coupling, breakerA,
                            connectorA: null, pairedWith: null });
            }
        }
        const clean = this._normalizeOutputRows(rows, sys);
        return clean.length ? clean : null;
    }

    // The breaker a multi output of a distro with no rows is on: its
    // system's usual one, or one the size of the Amperage of the screen on
    // it (`typedA`) where that is larger. 0 with no system.
    demandBreakerA(d, typedA = 0) {
        const sys = d ? this.distroSystem(d) : null;
        return sys ? Math.max(DEFAULT_BREAKER[sys.region], Number(typedA) || 0) : 0;
    }

    // The open's repair: every distro with multis in use and no rows gets
    // the rows that cover them (_inUseFaceRows). Model only; returns the
    // distros changed, for the caller to send.
    fillFacesInUseOnOpen() {
        const changed = [];
        (this.getDistros() || []).forEach(d => {
            const rows = this._inUseFaceRows(d);
            if (!rows) return;
            d.outputRows = rows;
            changed.push(d);
        });
        if (changed.length) {
            this._circuitTailCache = null;
            sendClientLog('distro_faces_filled_on_open', { distros: changed.map(d => d.id) });
        }
        return changed;
    }

    // The coupling a row's circuits run at, as volts.
    _rowVolts(sys, r) {
        return r.coupling === 'll' ? sys.vll : sys.vln;
    }

    // The FACE: every connector the rows put on the distro, numbered in row
    // order from 1 - the same numbers the multis pin to - with what each
    // one is. Null for a distro with no rows. Memoized on the record
    // against everything it reads.
    distroFace(d) {
        const rows = this.distroRows(d);
        if (!rows.length) return null;
        const sys = this.distroSystem(d);
        const sig = JSON.stringify([sys.id, rows, d.directPhasing || null]);
        if (!this._distroFaceMemo) this._distroFaceMemo = new WeakMap();
        const hit = this._distroFaceMemo.get(d);
        if (hit && hit.sig === sig) return hit.face;
        const boxes = [];
        const rowInfo = new Map();
        let n = 0, directOrd = 0, multiOrd = 0;
        for (const r of rows) {
            const conn = this.distroConnector(r.connector);
            const size = conn.circuits;
            const primary = r.pairedWith ? rows.find(x => x.id === r.pairedWith) : r;
            const info = { row: r, conn, size, first: n + 1, boxes: [],
                           circuits: r.count * size, primaryRowId: primary.id };
            rowInfo.set(r.id, info);
            for (let j = 0; j < r.count; j++) {
                n += 1;
                const box = {
                    number: n, rowId: r.id, row: r, conn, kind: conn.kind, size,
                    index: j, coupling: r.coupling, volts: this._rowVolts(sys, r),
                    breakerA: primary.breakerA, paired: !!r.pairedWith,
                    primaryRowId: primary.id,
                };
                if (!r.pairedWith) {
                    if (conn.kind === 'direct') box.directOrdinal = directOrd++;
                    else box.multiOrdinal = multiOrd++;
                }
                boxes.push(box);
                info.boxes.push(box);
            }
        }
        const face = { rows, boxes, rowInfo, sys,
                       byNumber: new Map(boxes.map(b => [b.number, b])),
                       byKey: new Map() };
        // Every physical circuit, keyed by its PRIMARY row and its place in
        // that row - a paired connector's circuit is the same key as the
        // primary's - so "is this circuit in use on the other connector"
        // has one answer.
        for (const box of boxes) {
            for (let t = 1; t <= box.size; t++) {
                const key = this._facePhysical(face, box, t).key;
                const arr = face.byKey.get(key) || [];
                arr.push({ number: box.number, tail: t });
                face.byKey.set(key, arr);
            }
        }
        this._distroFaceMemo.set(d, { sig, face });
        return face;
    }

    faceBox(d, number) {
        const face = this.distroFace(d);
        if (!face) return null;
        const n = parseInt(number, 10);
        const hit = face.byNumber.get(n);
        if (hit) return hit;
        // A Soca two-fer's leg B (app-soca-twofer.js) is its output's box
        // under the leg's own number.
        return typeof this.isTwoferLegBNumber === 'function' && this.isTwoferLegBNumber(n)
            ? this.twoferLegBBox(d, face, n) : null;
    }

    // A face box's tail as the PHYSICAL circuit it is: its primary row's
    // box and tail, and the key every connector of that circuit shares.
    // A tail PAST the connector's own circuits - a six-circuit multi left
    // on a one-circuit direct output, or on a three-circuit L21-30, after
    // the rows changed under it - is no circuit on this face. It keys to
    // its own connector and tail, never to the next connector's circuits
    // (index x size + tail - 1 would walk into them and read as a pairing
    // that is not there). distroChecks says it; its legs stay the
    // connector's own (_faceCircuitLegs), the way an L21-30 wraps.
    _facePhysical(face, box, tail) {
        const t = Math.max(1, parseInt(tail, 10) || 1);
        if (t > box.size) {
            const first = this._facePhysical(face, box, 1);
            return { pbox: first.pbox, ptail: t, over: true, key: `over:${box.number}:${t}` };
        }
        if (!box.paired) {
            return { pbox: box, ptail: t, key: `${box.rowId}:${box.index * box.size + t - 1}` };
        }
        const k = box.index * box.size + t - 1;
        const p = face.rowInfo.get(box.primaryRowId);
        const pbox = p.boxes[Math.floor(k / p.size)] || p.boxes[p.boxes.length - 1];
        return { pbox, ptail: (k % p.size) + 1, key: `${box.primaryRowId}:${k}` };
    }

    // The other face numbers sharing any circuit with box `number` (its
    // paired counterparts), for the auto numbering's "taken".
    _facePairedNumbers(face, number) {
        const box = face.byNumber.get(number);
        const out = new Set();
        if (!box) return out;
        for (let t = 1; t <= box.size; t++) {
            const key = this._facePhysical(face, box, t).key;
            for (const hit of face.byKey.get(key) || []) {
                if (hit.number !== number) out.add(hit.number);
            }
        }
        return out;
    }

    // Who holds box `number`'s circuits through ANOTHER connector (its
    // paired counterparts): [{ number, tail, label }]. `tail` limits the
    // question to one circuit of the box; omitted, any circuit of it.
    // "A circuit can be patched to either connector, but not both."
    _facePairedHolders(d, number, tail = null) {
        const face = this.distroFace(d);
        const box = face ? face.byNumber.get(parseInt(number, 10)) : null;
        if (!box) return [];
        const out = [];
        const numbers = this._distroMultiNumbers(d.id);
        const tails = tail != null ? [parseInt(tail, 10)] : Array.from({ length: box.size }, (_, i) => i + 1);
        for (const t of tails) {
            const key = this._facePhysical(face, box, t).key;
            for (const hit of face.byKey.get(key) || []) {
                if (hit.number === box.number) continue;
                for (const m of numbers.get(hit.number) || []) {
                    const ml = ((this.project && this.project.layers) || []).find(l => l.id === m.layerId);
                    const rec = ml ? this._powerNaming(ml).socas.get(m.soca) : null;
                    if (!rec || !Array.isArray(rec.positions)) continue;
                    const i = rec.positions.indexOf(hit.tail);
                    if (i < 0) continue;
                    out.push({ number: hit.number, tail: hit.tail, layerId: ml.id,
                               label: this.getPowerCircuitLabel(ml, rec.circuits[i]) });
                }
            }
        }
        return out;
    }

    // A face box as a box TYPE - the record the dock, the pull list and the
    // binder already read off distroBoxType (name, glyph, boxSize, feedLegA,
    // breakouts, badge) - so a face box prints through the same paths a
    // typed multi does.
    faceBoxType(d, box) {
        const sys = this.distroSystem(d);
        const conn = box.conn;
        const offered = this.connectorCouplings(conn, sys);
        const volts = this._rowVolts(sys, box.row);
        // The volts go in the name where the connector could be either -
        // "Socapex 208V", "TRUE1 120V" - never where it cannot.
        const withVolts = (offered.length > 1 || conn.kind === 'multi') && conn.id !== 'l2130e';
        const name = withVolts ? `${conn.short} ${volts}V` : conn.short;
        let breakouts = [];
        if (conn.kind === 'multi') {
            if (conn.id === 'l2130') breakouts = ['l2130-true1', 'l2130-powercon'];
            else if (conn.id === 'l2130e') breakouts = ['l2130-edison'];
            else if (box.coupling === 'll') breakouts = ['soca-true1', 'soca-powercon'];
            else breakouts = ['soca-edison', 'soca-true1', 'soca-powercon'];
        }
        return {
            id: `face:${box.rowId}`, name, sub: conn.kind === 'direct' ? _t('direct') : conn.name,
            glyph: conn.glyph, faces: [], volts: [volts], breakouts,
            badge: name.toUpperCase(), boxSize: box.size, feedLegA: conn.feedLegA || 0,
            face: true, kind: conn.kind, connectorId: conn.id, coupling: box.coupling,
            rowId: box.rowId, cable: conn.cable,
        };
    }

    // The row a plug payload names on a face distro ('face:r2'), or null.
    _faceRowFor(d, output) {
        const m = /^face:(r\d+)$/.exec(String(output || ''));
        if (!m) return null;
        const face = this.distroFace(d);
        return face && face.rowInfo.get(m[1]) ? face.rowInfo.get(m[1]) : null;
    }

    // A face row's outputs nobody holds - nor its pair (ruling 7) - in
    // face order: what a drag of that row deals next, and what the OUTPUTS
    // chip counts as free.
    faceRowFreeBoxes(d, info) {
        const numbers = this._distroMultiNumbers(d.id);
        const direct = info.conn.kind === 'direct';
        // an output a breakout box is fed straight off is held (app-box-power.js)
        const held = typeof this.boxPowerHeldNumbers === 'function' ? this.boxPowerHeldNumbers(d) : new Set();
        return info.boxes.filter(b => !(numbers.get(b.number) || []).length && !held.has(b.number)
            && !this._facePairedHolders(d, b.number, direct ? 1 : null).length
            // a Soca two-fer's legs are dragged on their own
            && !(typeof this._twoferRecord === 'function' && this._twoferRecord(d, b.number)));
    }

    _isDirectBox(distroId, number) {
        const d = this.getDistros().find(x => x.id === distroId);
        const box = d ? this.faceBox(d, number) : null;
        return !!(box && box.kind === 'direct');
    }

    // Whether a screen's multi can land on a face box, and why not:
    // voltage first (bug fix 4 - the box's circuit voltage by its nominal
    // names; stage pin at 208V names ANSI E1.24), then the screen's
    // breakout for a multi connector (a Socapex breaks out to six True1 /
    // powerCON / Edison tails, an L21-30 to three).
    // `spec` (app-power-sources.js): the source the circuits in question
    // ride - on a screen fed from several kinds, its voltage and breakout
    // are asked instead of the screen's own. `mixable` on a refusal says a
    // drop may feed the circuits from this box as another kind of source
    // (a voltage or breakout that differs) rather than refuse.
    faceBoxEligible(d, box, layer, spec = null) {
        if (!box || !layer) return { ok: false, why: _t('no output') };
        const v = spec ? this.voltageNumber(spec.volts) : this.voltageNumber(layer.powerVoltage);
        const type = this.faceBoxType(d, box);
        if (v > 0 && !this.voltsMatch(v, box.volts)) {
            const sys = this.distroSystem(d);
            if (box.conn.id === 'stagepin' && sys.vll && this.voltsMatch(v, sys.vll)) {
                return { ok: false, why: _t('{screen} runs at {volts}V, and stage pin is never {vll}V (ANSI E1.24)',
                                         { screen: layer.name, volts: v, vll: sys.vll }) };
            }
            return { ok: false, mixable: true, why: _t('{screen} runs at {volts}V, and {output} ({type}) gives {gives}V. Set the screen to {gives}V.',
                                             { screen: layer.name, volts: v, output: this.distroBoxName(d, box.number),
                                               type: type.name, gives: box.volts }) };
        }
        // An L6-20 breakout takes an L6-20 cable off the distro's L6-20
        // output and nothing else (the owner's ruling, 2026-11-03: "L620
        // breakout should only be connected to an L620 cable, which would
        // come off of the distro at L620").
        const l620 = this._l620Refusal(layer, box.conn && box.conn.id, spec);
        if (l620) return { ok: false, mixable: true, why: l620 };
        if (box.kind === 'multi') {
            const bt = spec ? spec.breakout : this.getPowerBreakout(layer);
            if (!type.breakouts.includes(bt.id)) {
                return { ok: false, mixable: true, breakout: true, why: this._breakoutRefusalText(layer, bt, type, box.conn.id) };
            }
        }
        return { ok: true };
    }

    // Why a screen's breakout keeps it off a multi output of `type`.
    _breakoutRefusalText(layer, bt, type, connId) {
        const say = { screen: layer.name, breakout: this._breakoutShortName(bt), type: type.name };
        const an = this._aAn(type.name) === 'an';
        if (connId === 'l2130') {
            return an ? _t('{screen} is set to {breakout}, and an {type} breaks out to an L21-30 box; change its breakout first', say)
                : _t('{screen} is set to {breakout}, and a {type} breaks out to an L21-30 box; change its breakout first', say);
        }
        if (connId === 'l2130e') {
            return an ? _t('{screen} is set to {breakout}, and an {type} breaks out to an L21-30 Edison box; change its breakout first', say)
                : _t('{screen} is set to {breakout}, and a {type} breaks out to an L21-30 Edison box; change its breakout first', say);
        }
        return an ? _t('{screen} is set to {breakout}, and an {type} breaks out to a six-circuit multi; change its breakout first', say)
            : _t('{screen} is set to {breakout}, and a {type} breaks out to a six-circuit multi; change its breakout first', say);
    }

    // Why a screen on the L6-20 breakout cannot take an output of
    // connector `connId` - every output but an L6-20 one - or null. Said
    // the same on every surface that plugs a screen in.
    _l620Refusal(layer, connId, spec = null) {
        if (!layer || connId === 'l620') return null;
        const bt = spec ? spec.breakout : this.getPowerBreakout(layer);
        if (!bt || bt.id !== 'soca-l620') return null;
        return _t("{screen} is set to {breakout}: its circuits take an L6-20 cable off a distro's L6-20 output. "
            + 'Drag an L6-20 output onto a circuit', { screen: layer.name, breakout: this._breakoutShortName(bt) });
    }

    // The number an AUTO multi (no pin) takes on a face distro: the first
    // face box nobody holds - no pin, no earlier auto, no paired
    // counterpart of either - that the multi can land on. Autos never land
    // on a direct output or a paired second connector; those are reached
    // by dragging onto them, which pins. Past the face when nothing on it
    // fits, so the overflow is visible rather than silent. `issued` is the
    // naming pass's per-distro set of autos dealt so far.
    _faceAutoNumber(d, face, layer, pinned, issued) {
        // an output a breakout box is fed straight off is held too
        // (app-box-power.js): no multi is dealt onto it
        const held = typeof this.boxPowerHeldNumbers === 'function' ? this.boxPowerHeldNumbers(d) : [];
        const busy = new Set([...(pinned || []), ...(issued || []), ...held]);
        for (const n of [...busy]) {
            for (const m of this._facePairedNumbers(face, n)) busy.add(m);
        }
        for (const box of face.boxes) {
            if (busy.has(box.number) || box.kind !== 'multi' || box.paired) continue;
            // a Soca two-fer's legs are reached by dragging them
            if (typeof this._twoferRecord === 'function' && this._twoferRecord(d, box.number)) continue;
            if (!this.faceBoxEligible(d, box, layer).ok) continue;
            if (issued) issued.add(box.number);
            return box.number;
        }
        let n = face.boxes.length;
        do { n += 1; } while (busy.has(n));
        if (issued) issued.add(n);
        return n;
    }

    // The cable a circuit on a DIRECT output runs on, distro to screen:
    // the output's home-run length in the show's unit and its type - the
    // screen's panel input, or both ends where the outlet is another plug
    // (directCableType) - { ft, name, text } ("25' TRUE1",
    // "8 m Schuko → powerCON") - or null where the circuit is not on a
    // direct output or no length is typed. What the map's cable tag prints
    // for it.
    directOutputCable(layer, circuitNum) {
        if (!layer) return null;
        const box = this._circuitBox(layer, circuitNum);
        if (!box.d || box.idx == null) return null;
        const fbox = this.faceBox(box.d, box.number);
        if (!fbox || fbox.kind !== 'direct') return null;
        const ft = this.parseCableLength((layer.powerSocaLengths || {})[box.idx]);
        if (ft === null) return null;
        const name = this.directCableType(fbox.conn.cable, layer);
        // written from the direct-output cables' own stock (2026-10-21)
        return { ft, name, text: this.cableText(ft, name, 'direct') };
    }

    // How many circuits sit on the DIRECT output that circuit `circuitNum`
    // is on - its own multi's, plus any other screen's pinned to the same
    // output - or 0 where the circuit is not on a direct output. One is the
    // legal case; more is a multi left on a one-circuit output (the rows
    // changed under it), the state distroChecks flags.
    directOutputCircuitCount(layer, circuitNum) {
        if (!layer) return 0;
        const box = this._circuitBox(layer, circuitNum);
        if (!box.d || box.idx == null) return 0;
        const fbox = this.faceBox(box.d, box.number);
        if (!fbox || fbox.kind !== 'direct') return 0;
        const rec = this._powerNaming(layer).socas.get(box.idx);
        if (!rec) return 1;
        if (rec.share) return rec.share.members.reduce((t, m) => t + (Number(m.legs) || 0), 0);
        return rec.circuits.length;
    }

    // THE one cable of a circuit alone on a DIRECT output, distro to screen:
    // the circuit's own cable when one is typed (it wins over the output's
    // home run), else the output's home run - { ft, name, text }. Null when
    // the circuit is not on a direct output, when nothing is typed, or when
    // the output carries more than one circuit (the flagged error state):
    // then no circuit's cable is the output's one cable, and each circuit's
    // cable and the home run are their own cables. The map's cable tag, the
    // pull sheet, the binder's captions and its Distro page all read this.
    directCircuitCable(layer, circuitNum) {
        if (this.directOutputCircuitCount(layer, circuitNum) !== 1) return null;
        // The circuit's own cable IS the output's cable here, so it is
        // written from the direct-output stock too (2026-10-21).
        const own = this.powerCircuitCable(layer, circuitNum);
        if (own) return { ...own, text: this.cableText(own.ft, own.name, 'direct') };
        return this.directOutputCable(layer, circuitNum);
    }

    // ---- legs ------------------------------------------------------------

    // THE one answer to "which legs does this circuit sit on, and is it
    // line-to-line": the leg roll-up, the box feed check, the balancer and
    // the binder all read it. `s` is the multi's soca-plan record (its
    // number is the box on `d`), `li` the circuit's index in it, `pos` its
    // tails. A face box answers from its row (coupling) and the distro
    // (legs); everything else - an old distro, a number past the face -
    // answers from the circuit's own voltage and the distro's phasing, the
    // way it always has. Returns { legs, ll, scheme? }.
    distroCircuitLegs(d, layer, s, li, pos) {
        const names = this.distroLegNames(d);
        if (!names.length) return { legs: [], ll: false };
        const box = this.faceBox(d, s.number);
        const tail = (pos && pos[li]) || li + 1;
        if (box) return this._faceCircuitLegs(d, box, tail);
        // A multi on its own source (a screen fed from several kinds)
        // reads that source's voltage and box.
        const circuitV = s.spec ? s.spec.volts : (parseFloat(layer.powerVoltage) || 0);
        // The L21-30 Edison box: its six 120V circuits are wired to the
        // legs two apiece, X Y Z X Y Z (three duplexes, each split across
        // two legs), whatever the distro's phasing says.
        const bt = s.spec ? s.spec.breakout : this.getPowerBreakout(layer);
        if (bt && bt.legOrder === 'xyz' && names.length === 3) {
            return { legs: [['X', 'Y', 'Z'][((tail - 1) % 3 + 3) % 3]], ll: false,
                     scheme: this._circuitSchemeFor(d, circuitV) };
        }
        const scheme = this._circuitSchemeFor(d, circuitV);
        if (names.length === 2) {
            if (scheme.lineToLine) return { legs: ['X', 'Y'], ll: true, scheme };
            const step = scheme.id === 'paired-ln' ? Math.floor((tail - 1) / 2) : tail - 1;
            return { legs: [['X', 'Y'][((step % 2) + 2) % 2]], ll: false, scheme };
        }
        if (scheme.id === 'whole-ln') {
            // a Soca two-fer's leg B rides its output's leg
            const num = typeof this.twoferOutputOf === 'function' ? this.twoferOutputOf(s.number) : s.number;
            const n = Math.max(1, parseInt(num, 10) || 1);
            return { legs: [['X', 'Y', 'Z'][(n - 1) % 3]], ll: false, scheme };
        }
        const legs = this._circuitLegs(tail, scheme.id, 0,
            s.spec ? s.spec.boxSize : this.socaBoxSize(layer));
        return { legs, ll: legs.length === 2, scheme };
    }

    _faceCircuitLegs(d, box, tail) {
        const face = this.distroFace(d);
        const sys = face.sys;
        const names = sys.legs;
        const ll = box.coupling === 'll';
        if (!names.length) return { legs: [], ll };
        const { pbox, ptail } = this._facePhysical(face, box, tail);
        if (pbox.kind === 'direct') {
            const ord = pbox.directOrdinal || 0;
            const step = d.directPhasing === 'paired' ? Math.floor(ord / 2) : ord;
            if (names.length === 2) return { legs: ll ? ['X', 'Y'] : [['X', 'Y'][step % 2]], ll };
            return { legs: ll ? [['X', 'Y'], ['Y', 'Z'], ['Z', 'X']][step % 3]
                                : [['X', 'Y', 'Z'][step % 3]], ll };
        }
        if (pbox.conn.id === 'l2130') {
            return { legs: this._circuitLegs(ptail, 'paired-ll', 0, 3), ll: true };
        }
        if (pbox.conn.id === 'l2130e') {
            // six 120V circuits, two per leg: X Y Z X Y Z
            return { legs: names.length === 3 ? [['X', 'Y', 'Z'][(ptail - 1) % 3]] : [names[0]], ll: false };
        }
        const scheme = this._circuitSchemeFor(d, ll ? sys.vll : sys.vln);
        if (names.length === 2) {
            if (ll) return { legs: ['X', 'Y'], ll, scheme };
            const step = scheme.id === 'paired-ln' ? Math.floor((ptail - 1) / 2) : ptail - 1;
            return { legs: [['X', 'Y'][step % 2]], ll, scheme };
        }
        if (scheme.id === 'whole-ln') {
            return { legs: [['X', 'Y', 'Z'][(pbox.multiOrdinal || 0) % 3]], ll: false, scheme };
        }
        return { legs: this._circuitLegs(ptail, scheme.id, 0, 6), ll, scheme };
    }

    // Book one circuit's watts onto a leg store ({legWatts, legPhasor,
    // pairWatts}). Three-phase: line-to-neutral is full current on one leg
    // at 0 deg; line-to-line is the SAME current in both legs, +30 deg on
    // the first of the cyclic pair and -30 on the second. Split-phase: the
    // two hots are 180 deg apart, so referred to each leg's own neutral a
    // 240V circuit is in phase on both - full current on each, at 0 deg.
    // Line-to-neutral amps are the circuit's own voltage (a 120V circuit
    // draws its watts at 120, owner 2026-12-04; a Custom figure typed is
    // read as typed); line-to-line amps are the
    // distro's line figure.
    //
    // A store carrying `ln` (getDistroLoads, app-neutral.js) also books a
    // line-to-neutral circuit's amps for the power in's neutral, read at
    // `triplen`, the circuit's LED supply harmonics; a line-to-line circuit
    // puts nothing on the neutral.
    _bookCircuitOnLegs(store, d, info, watts, circuitV, triplen) {
        const legs = info.legs || [];
        if (!legs.length) return;
        const names = this.distroLegNames(d);
        if (legs.length === 1) {
            // A blank circuit voltage reads the service's line-to-neutral -
            // on three-phase the line figure over root three, the figure
            // this roll-up has always used.
            const vln = names.length === 3
                ? this.distroLineVolts(d) / Math.sqrt(3) : this.distroNeutralVolts(d);
            const amps = watts / (circuitV > 0 ? circuitV : vln);
            store.legWatts[legs[0]] += watts;
            this._addLegPhasor(store.legPhasor, legs[0], amps, 0);
            if (store.ln) this._bookNeutral(store.ln, legs[0], amps, triplen);
            return;
        }
        const vll = this.distroLineVolts(d) || 1;
        if (names.length === 2) {
            // Single-phase reads the way its circuits read (audit, 1.5):
            // a 240V circuit draws its watts at the circuit's own voltage,
            // so the legs and the header agree with the circuit lines.
            const amps = watts / (circuitV > 0 ? circuitV : vll);
            this._addLegPhasor(store.legPhasor, legs[0], amps, 0);
            this._addLegPhasor(store.legPhasor, legs[1], amps, 0);
            store.legWatts[legs[0]] += watts / 2;
            store.legWatts[legs[1]] += watts / 2;
            store.pairWatts.XY = (store.pairWatts.XY || 0) + watts;
            return;
        }
        // Three-phase line-to-line stays on the distro's line figure
        // (bug fix 3).
        const amps = watts / vll;
        const [first, second] = this._cyclicPair(legs[0], legs[1]);
        this._addLegPhasor(store.legPhasor, first, amps, 30);
        this._addLegPhasor(store.legPhasor, second, amps, -30);
        store.legWatts[first] += watts / 2;
        store.legWatts[second] += watts / 2;
        const key = [first, second].join('');
        store.pairWatts[key] = (store.pairWatts[key] || 0) + watts;
    }

    // The schemes a distro's phasing select can name, beyond the five
    // documented North American ones: "whole multi on one leg" on an EU
    // distro (ruling 4 - offered there only).
    _distroExtraSchemes(d) {
        return this.distroRegion(d) === 'eu' ? [WHOLE_MULTI_SCHEME] : [];
    }

    _wholeMultiScheme() { return WHOLE_MULTI_SCHEME; }

    // A phasing scheme's name as this distro reads its legs: an EU distro
    // says "L1 L2 L3 L1 L2 L3" where a US one says "X Y Z X Y Z" (the
    // direct-outputs select already did).
    distroSchemeName(d, sc) {
        if (!sc || !sc.name) return '';
        if (this.distroRegion(d) !== 'eu' || !sc.pattern) return sc.name;
        const L = { X: 'L1', Y: 'L2', Z: 'L3' };
        const pattern = sc.pattern.split(' ').map(w => (/^[XYZ]+$/.test(w)
            ? w.split('').map(k => L[k]).join('-') : w)).join(' ');
        return sc.name.split(sc.pattern).join(pattern);
    }

    // The amps one multi draws on a SINGLE-HOT distro (120V, 230V): its
    // watts at the circuits' own voltage, the way its circuit lines read
    // them, so an old 110V show keeps its figure after its distro became
    // 120V. Null where the header keeps its own arithmetic: a distro
    // with legs, or an old record with no system.
    _singleHotAmps(d, watts, circuitV) {
        const sys = this.distroSystem(d);
        if (!sys || sys.legs.length) return null;
        return watts / (circuitV > 0 ? circuitV : sys.vln);
    }

    // An L21-30 box's feed legs on an old single-phase record with no
    // system (a 208V 1φ distro from an older show): the 1.4.1 walk, which
    // read every box as three legs whatever the distro's phase, so the
    // 30 A/leg check keeps the figure it had. Null for any other distro.
    // `fed`: the breakout boxes fed straight off it (boxPowerOnOutput).
    _legacyBoxFeedLegAmps(distro, members, fed = []) {
        if (!distro || this.distroSystem(distro) || this.distroLegNames(distro).length) return null;
        const phasor = { X: { re: 0, im: 0 }, Y: { re: 0, im: 0 }, Z: { re: 0, im: 0 } };
        const vln = (Number(distro.voltage) || 0) / Math.sqrt(3);
        const book = (watts, circuitV, tail, boxSize) => {
            const legs = this._circuitLegs(tail, this._circuitSchemeFor(distro, circuitV).id, 0, boxSize);
            if (legs.length === 1) {
                this._addLegPhasor(phasor, legs[0], watts / (circuitV > 0 ? circuitV : vln), 0);
            } else {
                const [first, second] = this._cyclicPair(legs[0], legs[1]);
                const amps = watts / (Number(distro.voltage) || 1);
                this._addLegPhasor(phasor, first, amps, 30);
                this._addLegPhasor(phasor, second, amps, -30);
            }
        };
        let fan = 3;
        for (const m of (members || [])) {
            if (!m || !m.layer || !m.s) continue;
            const circuitV = m.s.spec ? m.s.spec.volts : (parseFloat(m.layer.powerVoltage) || 0);
            const boxSize = m.s.spec ? m.s.spec.boxSize : this.socaBoxSize(m.layer);
            fan = boxSize;
            const pos = this.socaCircuitPositions(m.layer, m.s.soca, m.s.legs.length);
            m.s.legs.forEach((leg, li) => book(leg.watts, circuitV, pos[li], boxSize));
        }
        for (const f of fed) book(f.watts, f.p.volts, f.tail, fan);
        const mag = (p) => Math.sqrt(p.re * p.re + p.im * p.im);
        return { X: mag(phasor.X), Y: mag(phasor.Y), Z: mag(phasor.Z) };
    }

    // The system a new distro takes from Preferences: the stored system,
    // else the old voltage + phase pair the Preferences used to keep,
    // mapped (owner, 2026-10-16), else 120/208.
    preferenceDistroSystem(prefs) {
        const p = prefs || {};
        if (this.distroSystemById(p.distroSystem)) return p.distroSystem;
        if (p.distroVoltage == null && p.distroPhase == null) return '120/208';
        const key = `${Math.round(Number(p.distroVoltage) || 0)}/${Number(p.distroPhase) === 1 ? 1 : 3}`;
        return PREF_SYSTEM_FROM_OLD[key] || '120/208';
    }

    // ---- the show's region (owner, 2026-11-11) ---------------------------
    //
    // The app has no region setting of its own: a show's region is the
    // one its distros and services are on, when they all agree - 'us',
    // 'eu', or null (none with a system, or both). A screen on no distro
    // reads it for the 80% continuous rule, because a voltage cannot say:
    // 240 V is a US split-phase figure and an old UK one (_circuitPackRule).
    showPowerRegion() {
        const regions = new Set();
        for (const d of (typeof this.getDistros === 'function' ? this.getDistros() : []) || []) {
            const r = d ? this.distroRegion(d) : null;
            if (r) regions.add(r);
        }
        const services = typeof this.getServices === 'function' ? this.getServices() : [];
        for (const s of services || []) {
            const sys = s ? this.distroSystemById(s.system) : null;
            if (sys) regions.add(sys.region);
        }
        return regions.size === 1 ? [...regions][0] : null;
    }

    // ---- the screen's three-phase figure (bug fix 3) -------------------

    // The line-to-line voltage a screen's balanced 3φ figure divides by:
    // the service's, never the screen's own voltage read as if it were
    // line-to-line (a 120V screen on 120/208 is W / (208 x 1.73), not
    // W / (120 x 1.73)). The distros its multis are on decide when they
    // agree; otherwise the system its voltage belongs to (120 or 208 -
    // 120/208, 230 or 400 - 230/400); otherwise the old reading.
    // A bare voltage (a project total per voltage) is read the same way,
    // with no distros to ask.
    threePhaseLineVoltage(layer) {
        const bare = typeof layer === 'number' || typeof layer === 'string';
        const v = this.voltageNumber(bare ? layer : (layer && layer.powerVoltage));
        const seen = new Set();
        if (!bare && layer && (layer.type || 'screen') === 'screen') {
            const assign = layer.powerSocaDistro || {};
            const ids = new Set(Object.values(assign).filter(Boolean));
            for (const d of this.getDistros()) {
                if (!ids.has(d.id)) continue;
                const legs = this.distroLegNames(d);
                if (legs.length === 3) seen.add(this.distroLineVolts(d));
            }
        }
        if (seen.size === 1) return [...seen][0];
        for (const sys of DISTRO_SYSTEMS) {
            if (sys.legs.length !== 3) continue;
            if (this.voltsMatch(v, sys.vln) || this.voltsMatch(v, sys.vll)) return sys.vll;
        }
        return v;
    }

    // The balanced 3φ figure of `watts` on `layer` (or on a bare
    // voltage, as threePhaseLineVoltage reads one). Owner, 2026-12-03,
    // "Match the legs": a screen on line-to-neutral circuits (120V on a
    // 120/208 service, a typed 110 or 115 too, 220/230/240V on 230/400)
    // reads W / (3 x its own volts), what each of the three legs carries
    // with its circuits spread over them, the same as its LEGS line
    // (18,000 W at 120V is 50.0 A, a typed 110V 54.5 A). Line to line
    // (208V, an L21-30's
    // circuits) stays W / (208 x 1.73).
    threePhaseAmpsFor(watts, layer) {
        const bare = typeof layer === 'number' || typeof layer === 'string';
        const v = this.voltageNumber(bare ? layer : (layer && layer.powerVoltage));
        return this.threePhaseAmpsOn(watts, v, this.threePhaseLineVoltage(layer));
    }

    // The same for circuits of `volts` on a service of line voltage
    // `lineV` (a distro's own load).
    threePhaseAmpsOn(watts, volts, lineV) {
        const w = Number(watts) || 0;
        const v = Number(volts) || 0;
        const vl = Number(lineV) || 0;
        if (!(vl > 0)) return 0;
        if (v > 0 && this.lineToNeutralOn(v, vl)) return w / (3 * v);
        return w / (vl * 1.73);
    }

    // Whether circuits of `volts` ride one leg to neutral on a three-phase
    // service of line voltage `lineV`: the volts are the line-to-neutral
    // figure of a three-phase system of that line voltage (110/120V on
    // 120/208, 220/230/240V on 230/400; owner, 2026-12-03, "Yes, match the
    // legs" on EU too).
    lineToNeutralOn(volts, lineV) {
        return DISTRO_SYSTEMS.some(sys => sys.legs.length === 3 && sys.vll > 0
            && this.voltsMatch(lineV, sys.vll) && this.voltsMatch(volts, sys.vln));
    }

    // ---- checks (rulings 5 and 6) -----------------------------------------

    // Every circuit on a distro, resolved: [{ layer, s, leg, box, info,
    // amps, label }]. `box` is the face box (null off the face or on an
    // old distro). A hidden screen's are left out, as from the distro's
    // load (getDistroLoads): its checks match the pull sheet.
    _distroCircuitsOn(d) {
        const out = [];
        for (const layer of (this.project && this.project.layers) || []) {
            if ((layer.type || 'screen') !== 'screen') continue;
            if (layer.visible === false) continue;
            const assign = layer.powerSocaDistro || {};
            for (const s of this.getSocaPlan(layer)) {
                if (assign[s.soca] !== d.id) continue;
                const pos = this.socaCircuitPositions(layer, s.soca, s.legs.length);
                s.legs.forEach((leg, li) => {
                    out.push({ layer, s, leg, tail: pos[li], box: this.faceBox(d, s.number) });
                });
            }
        }
        return out;
    }

    // What the dock's strip says about one distro beyond its OVER: each a
    // { text, mild }. The voltage refusals, the breaker and connector
    // checks, XX at 208V, a paired circuit patched twice, a multi past
    // the face.
    distroChecks(d) {
        const out = [];
        if (!d) return out;
        const sys = this.distroSystem(d);
        const name = this.distroLabel(d);
        if (!sys) {
            out.push({ mild: true,
                       text: _t('{distro} is {system}. Pick its system (120/208V, 120/240V, 120V, 230/400V or 230V) behind its ⚙.',
                                                 { distro: name, system: this.distroSystemName(d) }) });
            return out;
        }
        const face = this.distroFace(d);
        const circuits = this._distroCircuitsOn(d);
        const said = new Set();
        const say = (key, text, mild = false, offer = null) => {
            if (said.has(key)) return;
            said.add(key);
            out.push(offer ? { text, mild, offer } : { text, mild });
        };
        // A screen whose voltage the system does not have (bug fix 4).
        for (const c of circuits) {
            if (c.box) continue;
            const why = this.distroVoltageRefusal(d, c.layer, c.s.spec ? c.s.spec.volts : null);
            if (why) say(`v:${c.layer.id}`, why);
        }
        if (face) {
            // XX at 208V (ruling 6): warned, not refused.
            for (const r of face.rows) {
                if (r.connector === 'powerconxx' && sys.region === 'us'
                        && r.coupling === 'll' && sys.vll > 127) {
                    say(`xx:${r.id}`, _tn("powerCON XX is only US-listed to 127V, and {distro}'s {n} powerCON XX output run at {volts}V.",
                        "powerCON XX is only US-listed to 127V, and {distro}'s {n} powerCON XX outputs run at {volts}V.",
                        r.count, { distro: name, volts: sys.vll }));
                }
                // A typed rating past the maker's (owner, 2026-11-11): the
                // checks read the maker's, and the strip says so.
                const info = face.rowInfo.get(r.id);
                const raised = info && info.boxes.length ? this.faceRatingRaised(d, info.boxes[0]) : null;
                if (raised) {
                    const cn = this._faceConnName(info.boxes[0]);
                    say(`raised:${r.id}`, _t("{distro}'s {connector} row is typed {typed} A, past the {connector}'s own {maker} A. The checks use {maker} A.",
                        { distro: name, connector: cn, typed: +raised.typed.toFixed(1), maker: raised.maker }), true);
                }
            }
            const physical = new Map();     // key -> [{c, label}]
            const crowded = this._faceCrowding(d);
            // The region's packing % (app-power _distroPackPct), the one
            // the screens on this distro are packed to, so a fully packed
            // circuit never trips this check.
            const limitOf = (box) => {
                const own = typeof this._distroPackPct === 'function' ? this._distroPackPct(d) : null;
                const pct = own === null ? (sys.region === 'us' && !d.breakers100 ? 0.8 : 1) : own;
                // a box that fixes its circuits' breaker (the L21-30 Edison
                // box, 15 A) is checked at that
                const brk = Number(box.conn && box.conn.circuitA) || box.breakerA;
                return { amps: brk * pct, pct, breakerA: brk };
            };
            for (const c of circuits) {
                if (!c.box) {
                    say(`past:${c.s.number}`, _tn("{output} is not on {distro}'s face: it has {n} output.",
                        "{output} is not on {distro}'s face: it has {n} outputs.", face.boxes.length,
                        { output: this.distroBoxName(d, c.s.number), distro: name }));
                    continue;
                }
                // A multi of several circuits on a one-circuit direct
                // output (the rows changed under it). A multi past a
                // smaller multi's circuits is the box's own strip line
                // (the dock's "more circuits than the three ...").
                if (c.box.kind === 'direct' && c.s.legs.length > c.box.size) {
                    const conn = c.box.conn.short;
                    const cr = crowded.find(r => r.number === c.box.number);
                    const where = (cr && cr.where) || c.s.name || this.distroBoxName(d, c.box.number);
                    // Other multis on the same output (a hidden screen's
                    // among them, which keeps its slot): the line says the
                    // output's whole count, as the pull sheet and the
                    // distro sheet do, and names the hidden holder (round
                    // 8). An over-capacity line below names it already.
                    const all = cr && cr.circuits > c.s.legs.length ? cr.circuits : 0;
                    const held = cr && !this._crowdCapacityText(d, cr)
                        ? this._hiddenHolderClause(cr.members) : '';
                    say(`dir:${c.layer.id}:${c.s.soca}`, this._oneCircuitOutputText(conn, { screen: c.layer.name, n: c.s.legs.length, output: where, connector: conn, all }) + held);
                }
                const elig = this.faceBoxEligible(d, c.box, c.layer, c.s.spec || null);
                if (!elig.ok && !elig.breakout) say(`fv:${c.layer.id}:${c.box.number}`, elig.why);
                const key = this._facePhysical(face, c.box, c.tail).key;
                const arr = physical.get(key) || [];
                arr.push(c);
                physical.set(key, arr);
            }
            for (const [key, list] of physical) {
                const box = list[0].box;
                // The two circuits a Soca two-fer puts on one breaker are
                // its own check below (twoferPairs), never one circuit
                // patched to two connectors.
                if (typeof this.twoferOf === 'function'
                        && list.every(c => this.twoferOf(d, c.box.number))) continue;
                const amps = list.reduce((t, c) => t + (Number(c.leg.amps) || 0), 0);
                const label = list.map(c => c.leg.label).join(' + ');
                const numbers = new Set(list.map(c => c.box.number));
                if (numbers.size > 1) {
                    say(`pair:${key}`, _t('{circuits} are one circuit on two connectors (paired). Patch it to one or the other.', { circuits: label }));
                }
                const lim = limitOf(box);
                // Planned by average power (owner, 2026-12-14), every
                // circuit on the breaker: the circuit is judged on its
                // average, and a line past the limit reads the average
                // against this breaker first, "17.1 A of 20 A", the max
                // after. One that fits says nothing.
                const ampsAvg = list.every(c => c.leg.ampsAvg != null)
                    ? list.reduce((t, c) => t + (Number(c.leg.ampsAvg) || 0), 0) : null;
                const readsAvg = ampsAvg != null && list.every(c => c.leg.readsAvg)
                    && typeof this.circuitAvgText === 'function';
                const reads = { circuits: label, amps: amps.toFixed(1), breaker: lim.breakerA, limit: +lim.amps.toFixed(1) };
                const avgSaid = readsAvg ? this.circuitAvgText(ampsAvg, lim.breakerA) : '';
                if (readsAvg) {
                    if (ampsAvg > lim.amps + 1e-9) {
                        say(`brk:${key}`, sys.region === 'us' && lim.pct < 1
                            ? _t('{circuits} draws {average} at average power ({amps} A at max), over the 80% continuous limit ({limit} A)',
                                 { ...reads, average: avgSaid })
                            : _t('{circuits} draws {average} at average power ({amps} A at max): OVER', { ...reads, average: avgSaid }));
                    }
                } else if (amps > lim.amps + 1e-9) {
                    say(`brk:${key}`, sys.region === 'us' && lim.pct < 1
                        ? _t('{circuits} draws {amps} A on a {breaker} A breaker, over the 80% continuous limit ({limit} A)', reads)
                        : _t('{circuits} draws {amps} A on a {breaker} A breaker: OVER', reads));
                }
                for (const c of list) {
                    // An Edison output holds a cord-and-plug load to 80% of
                    // its receptacle: 12 A on a 5-15, 16 A on a 5-20 (owner,
                    // 2026-11-11; EDISON_TYPES). A row from before the
                    // choice reads 5-15 and says how to settle it.
                    if (c.box.conn.id === 'edison') {
                        const et = this.edisonRowType(c.box.row);
                        const lim = et.ratingA * 0.8;
                        if (amps > lim + 1e-9) {
                            const where = this.distroBoxName(d, c.box.number);
                            say(`ed:${key}:${c.box.number}`, `${_t('{circuits} draws {amps} A on {output}, an Edison {type} ({limit} A continuous): OVER.',
                                    { circuits: label, amps: amps.toFixed(1), output: where, type: et.name, limit: +lim.toFixed(1) })} `
                            + (!et.picked ? _t('The output reads 5-15 until you pick: if its outlets are 5-20, pick 5-20 behind the ⚙; else Repack at 5-15.')
                                : et.id === '5-15' ? _t('Move panels off it, or use a 5-20 output.') : _t('Move panels off it.')),
                                false, et.picked ? null : {
                                    label: _t('Repack at 5-15'),
                                    title: _t("Mark {distro}'s Edison outputs 5-15: the screens on them repack to 12 A a circuit. One undoable step.",
                                              { distro: this.distroLabel(d) }),
                                    run: () => {
                                        this.setDistroEdisonType(d.id, null, '5-15');
                                        if (typeof this.renderHardwareDock === 'function') this.renderHardwareDock();
                                    },
                                });
                        }
                        continue;
                    }
                    const rating = this.faceConnectorRatingA(d, c.box);
                    if (rating != null && amps > rating + 1e-9 && c.box.kind === 'direct') {
                        say(`conn:${key}:${c.box.number}`, this._connectorOverText(c.box.conn.short, { circuits: label, amps: amps.toFixed(1), rating }));
                    }
                }
            }
            // A multi left on a one-circuit output (a show already in that
            // state) says the output's whole load against what it can
            // carry - its breaker and its connector's rating, the row's
            // override included (2026-10-18, "it should show over capacity").
            // Under its capacity, an output holding more circuits than it
            // takes is still crowded (several multis each within it - a
            // hidden screen's among them, which keeps its output: round
            // 6), said the way the pull sheet and the distro sheet say it.
            // A single multi past it already has its own line above.
            //
            // Round 7 (crowding is flagged on every surface, and they
            // agree): a single multi past the output has its own line
            // above only when its screen is SHOWING - a hidden screen's
            // circuits are not on this distro's list - so the crowd line is
            // said whenever no visible member's own line was, a hidden
            // member past the output included.
            for (const cr of crowded) {
                const held = this._hiddenHolderClause(cr.members);
                const text = this._crowdCapacityText(d, cr);
                if (text) {
                    say(`cap:${cr.number}`, held ? `${text}.${held}` : text);
                } else if (!cr.members.some(m => !m.hidden && m.legs > cr.box.size)) {
                    say(`cap:${cr.number}`, _t('{output} {connector} carries {n} circuits, and it takes {circuits} only. Move one to a multi output.',
                       { output: cr.where, connector: cr.box.conn.short, n: cr.circuits, circuits: this._circuitsWord(cr.box.size) }) + held);
                }
            }
        }
        // A multi output holding more circuits than its fan (round 7): two
        // multis pinned onto one box, a hidden screen's among them, deal
        // past the box's last socket. The tray's box strip says it in the
        // same words (the strip shows it once), naming the hidden holder.
        for (const ov of this._boxOverflows(d)) {
            say(`ovf:${ov.number}`, this._boxOverflowText(ov));
        }
        // A Soca two-fer's pair past its breaker's limit (app-soca-twofer.js).
        if (typeof this.twoferOverChecks === 'function') {
            for (const r of this.twoferOverChecks(d)) say(`tw:${r.output}:${r.tail}`, r.text);
        }
        // A screen's circuit dragged onto the circuit a breakout box is fed
        // straight off (app-box-power.js): red, the two named.
        if (typeof this.boxPowerDistroClashes === 'function') {
            for (const c of this.boxPowerDistroClashes(d)) say(c.key, c.text);
        }
        return out;
    }

    // ---- a breaker larger than what it feeds (owner, 2026-11-11) -----------
    //
    // A circuit's breaker may not be larger than the connectors it feeds
    // (NEC 210.21(B)(1), Table 210.21(B)(3)): a 30 A breaker on a TRUE1
    // that is rated 20 A. It is allowed, but it can't be missed: a red
    // OVER on the circuit and on its distro, and a strip line naming the
    // connector and its rating, never dismissed or hidden. What a circuit
    // feeds:
    //   * on a distro's DIRECT output, that output's connector at its
    //     rating (a typed rating lowers it, never raises it past the
    //     maker's: faceConnectorRatingA); an Edison output by its 5-15 or
    //     5-20, which may sit on a breaker up to 20 A (EDISON_TYPES);
    //   * on a multi, the screen's breakout tails where they are not the
    //     panel input (L6-20; a Multi -> Edison breakout as the 5-15 or
    //     5-20 its Amperage picks, owner 2026-11-12);
    //   * always, the panel input every circuit ends at (TRUE1 or
    //     powerCON, panelInput), at its rating where the circuit is - 20 A
    //     US, 16 A UK/EU.
    // The multi cable itself (Socapex, Harting, L21-30) has no
    // per-circuit rating in the app, so it is not checked.
    // The breaker is the row's on a distro's face (the breaker the circuit
    // is really on), else the screen's Amperage box.
    // [{ layer, distro, breakerA, item, ratingA, maxA, circuits, keys, text }]
    // one record per screen, distro, breaker and connector, `circuits` the
    // circuit numbers, `keys` "layerId:circuit" for the chips. A hidden
    // screen is left out, as from every distro check.
    // `only` (a screen) narrows it to that screen's circuits.
    breakerOverChecks(only = null) {
        const groups = new Map();
        const distros = (typeof this.getDistros === 'function' ? this.getDistros() : []) || [];
        const ratingOf = (name, region) => {
            const id = TAIL_CONNECTOR_IDS[name];
            return id ? this.connectorRatingA(this.distroConnector(id), region) : null;
        };
        for (const layer of (this.project && this.project.layers) || []) {
            if ((layer.type || 'screen') !== 'screen' || layer.visible === false) continue;
            if (only && layer !== only && layer.id !== only.id) continue;
            const plan = this.getSocaPlan(layer);
            if (!plan.length) continue;
            const assign = layer.powerSocaDistro || {};
            const screenA = parseFloat(layer.powerAmperage) || 0;
            const bt = typeof this.getPowerBreakout === 'function' ? this.getPowerBreakout(layer) : null;
            const input = typeof this.panelInput === 'function' ? this.panelInput(layer) : null;
            let capUs = null;
            const ownRegion = () => {
                if (capUs === null) capUs = !!this.circuitCapacity(layer).us;
                return capUs ? 'us' : 'eu';
            };
            for (const s of plan) {
                const d = assign[s.soca] ? distros.find(x => x && x.id === assign[s.soca]) || null : null;
                const box = d ? this.faceBox(d, s.number) : null;
                const region = (d && this.distroRegion(d)) || ownRegion();
                const items = [];
                // a multi on its own source (a screen fed from several
                // kinds, app-power-sources.js) breaks out its own way
                const sbt = (s.spec && s.spec.breakout) || bt;
                // The L21-30 Edison box (2026-11-11): each of its six
                // outlets is a 5-20 behind its own 20 A breaker in the box,
                // so that breaker and that outlet are what the circuit is
                // on - never the 30 A L21-30 feed.
                const outletA = Number(sbt && sbt.outletBreakerA) || 0;
                if (outletA > 0 && !(box && box.kind === 'direct')) {
                    items.push({ name: sbt.outletName, ratingA: sbt.outletRatingA, maxA: sbt.outletRatingA });
                } else if (box && box.kind === 'direct') {
                    if (box.conn.id === 'edison') {
                        const et = this.edisonRowType(box.row);
                        items.push({ name: `Edison ${et.name}`, ratingA: et.ratingA, maxA: et.maxBreakerA });
                    } else {
                        const r = this.faceConnectorRatingA(d, box);
                        items.push({ name: box.conn.short, ratingA: r, maxA: r });
                    }
                } else if (sbt && typeof this.breakoutHasPanelInputChoice === 'function'
                        && this.breakoutHasPanelInputChoice(sbt)) {
                    // a Multi -> Edison breakout's outlet is the 5-15 or
                    // 5-20 its Amperage picks (owner, 2026-11-12), on up to
                    // a 20 A breaker (EDISON_TYPES)
                    const et = typeof this.specEdisonType === 'function'
                        ? this.specEdisonType(s.spec && !s.spec.own ? s.spec : this._ownSpecBase(layer)) : null;
                    if (et) {
                        items.push({ name: `Edison ${et.name}`, ratingA: et.ratingA, maxA: et.maxBreakerA });
                    } else {
                        const r = ratingOf(sbt.connector, region);
                        items.push({ name: sbt.connector, ratingA: r, maxA: r });
                    }
                }
                if (input) {
                    const r = ratingOf(input.name, region);
                    items.push({ name: input.name, ratingA: r, maxA: r });
                }
                // the breaker the circuit is on: its face row's, else the
                // screen's Amperage box
                const breakerA = (outletA > 0 && !(box && box.kind === 'direct')) ? outletA
                    : (box && Number(box.breakerA) > 0 ? Number(box.breakerA)
                        : (s.spec && !s.spec.own && Number(s.spec.breakerA) > 0 ? Number(s.spec.breakerA) : screenA));
                if (!(breakerA > 0)) continue;
                const past = items.filter(it => it.maxA != null && breakerA > it.maxA + 1e-9);
                if (!past.length) continue;
                const worst = past.reduce((m, it) => (it.maxA < m.maxA ? it : m));
                const gkey = `${layer.id}|${d ? d.id : ''}|${breakerA}|${worst.name}`;
                let g = groups.get(gkey);
                if (!g) {
                    g = { layer, distro: d, breakerA, item: worst.name, ratingA: worst.ratingA,
                          maxA: worst.maxA, circuits: [], keys: [] };
                    groups.set(gkey, g);
                }
                for (const leg of s.legs) {
                    g.circuits.push(leg.circuit);
                    g.keys.push(`${layer.id}:${leg.circuit}`);
                }
            }
        }
        const out = [...groups.values()];
        out.forEach(g => {
            g.circuits.sort((a, b) => a - b);
            g.text = this.breakerOverText(g);
        });
        return out;
    }

    // "Screen1 circuit 3: 30 A breaker on TRUE1 (20 A). Use a 20 A
    // breaker or a connector rated for 30 A." - the owner's words.
    breakerOverText(g) {
        return this._breakerOverSentence([g]);
    }

    // One sentence for several screens on the same breaker and connector,
    // so the strip says one problem once: "WALL A circuits 1-6 and WALL B
    // circuits 1-4: 25 A breaker on TRUE1 (20 A). ..."
    _breakerOverSentence(list) {
        const g = list[0];
        const circuits = _tList(list.map(x => (x.circuits.length === 1
            ? _t('{screen} circuit {n}', { screen: x.layer.name, n: this._circuitRanges(x.circuits) })
            : _t('{screen} circuits {circuits}', { screen: x.layer.name, circuits: this._circuitRanges(x.circuits) }))));
        const say = { circuits, breaker: +g.breakerA.toFixed(1), connector: g.item, rating: g.ratingA, max: g.maxA };
        return g.maxA !== g.ratingA
            ? _t('{circuits}: {breaker} A breaker on {connector} ({rating} A, on up to a {max} A breaker). '
                + 'Use a {max} A breaker or a connector rated for {breaker} A.', say)
            : _t('{circuits}: {breaker} A breaker on {connector} ({rating} A). '
                + 'Use a {max} A breaker or a connector rated for {breaker} A.', say);
    }

    // The checks as the strip and a distro's sheet say them: the screens
    // sharing a distro, a breaker and a connector in one line each.
    breakerOverLines(groups) {
        const by = new Map();
        for (const g of groups || []) {
            const k = `${g.distro ? g.distro.id : ''}|${g.breakerA}|${g.item}|${g.ratingA}|${g.maxA}`;
            if (!by.has(k)) by.set(k, []);
            by.get(k).push(g);
        }
        return [...by.values()].map(list => this._breakerOverSentence(list));
    }

    // [1,2,3,5] -> "1-3, 5"
    _circuitRanges(list) {
        const nums = [...new Set((list || []).map(Number).filter(Number.isFinite))].sort((a, b) => a - b);
        const parts = [];
        for (let i = 0; i < nums.length; i++) {
            let j = i;
            while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
            parts.push(j > i ? `${nums[i]}-${nums[j]}` : String(nums[i]));
            i = j;
        }
        return parts.join(', ');
    }

    // " WALL A is hidden and still holds it." for the hidden members of a
    // crowded or overfull output, '' when none is hidden.
    _hiddenHolderClause(members) {
        const hidden = [...new Set((members || []).filter(m => m.hidden).map(m => m.layer.name))];
        if (!hidden.length) return '';
            return ` ${hidden.length === 1 ? _t('{screen} is hidden and still holds it.', { screen: hidden[0] })
                : _t('{screens} are hidden and still hold it.', { screens: _tList(hidden) })}`;
        }

        // A multi on an output that takes one circuit: `all`, the output's whole
        // count, where other multis sit on it too.
        _oneCircuitOutputText(conn, say) {
            if (this._aAn(conn) === 'an') {
                return say.all
                    ? _t("{screen}'s {n} circuits are on {output}, an {connector} that takes one circuit only, and {output} carries {all} circuits in all. Move it to a multi output.", say)
                    : _t("{screen}'s {n} circuits are on {output}, an {connector} that takes one circuit only. Move it to a multi output.", say);
            }
            return say.all
                ? _t("{screen}'s {n} circuits are on {output}, a {connector} that takes one circuit only, and {output} carries {all} circuits in all. Move it to a multi output.", say)
                : _t("{screen}'s {n} circuits are on {output}, a {connector} that takes one circuit only. Move it to a multi output.", say);
        }

        // A circuit past its connector's rating.
        _connectorOverText(connector, say) {
            return this._aAn(connector) === 'an'
                ? _t('{circuits} draws {amps} A, and an {connector} is rated {rating} A here', { ...say, connector })
                : _t('{circuits} draws {amps} A, and a {connector} is rated {rating} A here', { ...say, connector });
        }

    // "a" or "an" before a connector or box name, as it is said: "an
    // L21-30", "an Edison", "a TRUE1", "a Socapex 208V". The one rule
    // every crowding and overflow line reads.
    _aAn(word) {
        return /^(?:[aeiou]|L\d)/i.test(String(word || '').trim()) ? 'an' : 'a';
    }

    // ---- overfull multi outputs (round 7) ----------------------------------
    //
    // A multi output (a Socapex, an L21-30, a box on an old distro) has as
    // many sockets as its type's fan. Multis pinned onto one box share its
    // sockets (_resolveSharedSocas); asked for more, the extra circuits run
    // off the fan (PD4-7, PD4-8 on a six-way) and the box is OVERFULL. A
    // hidden screen keeps its slots (round 6), so its multi still fills the
    // box. Every surface says it, from this one reading: the tray strip,
    // the distro checks, the pull sheet and the distro sheet. A box only
    // hidden screens fill is on no paper and is left out, as a crowded
    // direct output is (_faceCrowding). Direct outputs are _faceCrowding's.
    //
    // [{ number, where, label, type, size, circuits, members: [{ layer,
    // soca, legs, hidden }] }] - `where` is the tray's name for the box
    // and `label` the name the multis wear on paper ("PD4" both, unless
    // the paper has to tell two same-named boxes apart).
    _boxOverflows(d) {
        if (!d || typeof this._distroMultiNumbers !== 'function') return [];
        const layers = (this.project && this.project.layers) || [];
        const out = [];
        let labels;
        for (const [n, list] of this._distroMultiNumbers(d.id)) {
            const info = this.distroBoxType(d, n, list);
            if (info.faceBox && info.faceBox.kind === 'direct') continue;
            const size = Number(info.type && info.type.boxSize) || 6;
            const circuits = list.reduce((t, m) => t + (m.legs || 0), 0);
            if (!(circuits > size)) continue;
            const members = list.map(m => {
                const layer = layers.find(l => l.id === m.layerId);
                return layer ? { layer, soca: m.soca, legs: m.legs, hidden: layer.visible === false } : null;
            }).filter(Boolean);
            if (!members.some(m => !m.hidden)) continue;
            if (labels === undefined) {
                labels = typeof this.distroBoxLabels === 'function' ? this.distroBoxLabels() : null;
            }
            // `label` is the box's name on paper, the one the distro
            // sheet's table and the pull sheet print (distroBoxLabels,
            // round 8); the first named multi when the map has none.
            const paper = labels ? labels.get(`${d.id}|${n}`) : null;
            const named = paper ? null : members.filter(m => !m.hidden).concat(members.filter(m => m.hidden))
                .map(m => this.getSocaPlan(m.layer).find(s => s.soca === m.soca))
                .find(s => s && s.name);
            out.push({ number: n, where: this.distroBoxName(d, n),
                       label: paper || (named && named.name) || this.distroBoxName(d, n),
                       type: info.type, size, circuits, members });
        }
        return out.sort((a, b) => a.number - b.number);
    }

    // Every distro's overfull boxes, keyed "distroId|number" (the pull
    // sheet's box key).
    _boxOverflowMap() {
        const out = new Map();
        for (const d of this.getDistros()) {
            for (const ov of this._boxOverflows(d)) out.set(`${d.id}|${ov.number}`, ov);
        }
        return out;
    }

    _fanWord(n) {
        return n === 1 ? _tc('one', 'circuits an output holds') : n === 3 ? _tc('three', 'circuits an output holds')
            : n === 6 ? _tc('six', 'circuits an output holds') : String(n);
    }

    // The tray's and the checks' line: "PD 4 has more circuits than the six
    // a Socapex 208V holds. WALL A is hidden and still holds it."
    _boxOverflowText(ov) {
        const say = { output: ov.where, n: this._fanWord(ov.size), type: ov.type.name };
        return (this._aAn(ov.type.name) === 'an'
            ? _t('{output} has more circuits than the {n} an {type} holds.', say)
            : _t('{output} has more circuits than the {n} a {type} holds.', say)) + this._hiddenHolderClause(ov.members);
    }

    // ---- crowded outputs (owner, 2026-10-18) -------------------------------
    //
    // "you cannot put a 6 circuit multi on tru 1 ... if you change then throw
    // an error and ask for a fix. dont let it go unchanged." A DIRECT output
    // carries one circuit; a multi pinned to it with more is never made by
    // an edit: the row edit, preset or removal that would make it asks
    // first (take the multi off, or cancel), and a pin or a carried pin
    // onto one is refused. A show already in that state keeps its flag and
    // opens unchanged - and says the output's load against its capacity.

    // The direct outputs on `d`'s face (d may be a prospective copy) whose
    // PINNED multis carry more circuits than the output has:
    // [{ number, box, circuits, amps, members: [{ layer, soca, legs, amps,
    // name, hidden }] }]. Autos never land on a direct output, so pins are
    // all of it.
    //
    // HIDDEN SCREENS KEEP THEIR SLOTS (the owner's ruling, round 6): a
    // hidden screen's multi still holds its output, so a visible screen
    // pinned onto that output crowds it, and the tray, the distro checks,
    // the pull sheet and the distro sheet all say so (the pull sheet reads
    // directOutputCircuitCount, which counts the box's every member). Its
    // LOAD stays out (round 5): `amps` is what the visible screens draw.
    // An output only hidden screens crowd is on no paper and is left out.
    //
    // `includeHidden` (the face-edit guard, _crowdingMadeBy): every member
    // counts whole, hidden or not, and an output only hidden screens crowd
    // is crowded too, as in v1.5.3 - an edit that would crowd one asks.
    _faceCrowding(d, { includeHidden = false } = {}) {
        const face = d ? this.distroFace(d) : null;
        if (!face) return [];
        const by = new Map();
        for (const layer of (this.project && this.project.layers) || []) {
            if ((layer.type || 'screen') !== 'screen') continue;
            const hidden = layer.visible === false;
            const assign = layer.powerSocaDistro || {};
            const pins = layer.powerSocaNumber || {};
            for (const s of this.getSocaPlan(layer)) {
                if (assign[s.soca] !== d.id) continue;
                const n = parseInt(pins[s.soca], 10);
                if (!Number.isFinite(n) || n < 1) continue;
                const box = face.byNumber.get(n);
                if (!box || box.kind !== 'direct') continue;
                const amps = (s.legs || []).reduce((t, g) => t + (Number(g.amps) || 0), 0);
                const rec = by.get(n) || { number: n, box, circuits: 0, amps: 0, members: [] };
                rec.circuits += s.legs.length;
                if (includeHidden || !hidden) rec.amps += amps;
                rec.members.push({ layer, soca: s.soca, legs: s.legs.length, amps, name: s.name, hidden });
                by.set(n, rec);
            }
        }
        // `where` is the output as paper names it: the distro sheet's table
        // and the pull sheet's label (distroBoxLabels, round 8), else the
        // name the multis on it wear (a visible one's first), else the
        // distro and number.
        const crowded = [...by.values()]
            .filter(r => r.circuits > r.box.size
                && (includeHidden || r.members.some(m => !m.hidden)));
        const labels = crowded.length && typeof this.distroBoxLabels === 'function'
            ? this.distroBoxLabels() : null;
        return crowded
            .map(r => {
                const paper = labels ? labels.get(`${d.id}|${r.number}`) : null;
                const named = r.members.find(m => !m.hidden && m.name)
                    || r.members.find(m => m.name);
                return { ...r, where: paper || (named && named.name) || this.distroBoxName(d, r.number) };
            })
            .sort((a, b) => a.number - b.number);
    }

    // What one crowded output can carry: the smaller of its breaker and
    // its connector's rating (the row's override when set) - null where
    // neither gives a figure.
    _crowdCapacityA(d, box) {
        const figs = [Number(box.breakerA), this.faceConnectorRatingA(d, box)]
            .filter(x => Number.isFinite(x) && x > 0);
        return figs.length ? Math.min(...figs) : null;
    }

    // "PD4 True1 at 92.3 A of 20 A — over capacity", or null under it.
    _crowdCapacityText(d, cr) {
        const cap = this._crowdCapacityA(d, cr.box);
        if (cap == null || !(cr.amps > cap + 1e-9)) return null;
        return _t('{output} {connector} at {amps} A of {limit} A: over capacity',
            { output: cr.where, connector: cr.box.conn.short, amps: cr.amps.toFixed(1), limit: +cap.toFixed(1) });
    }

    // The distro a patch would make, for asking - never stored: its system
    // and its rows as the patch leaves them.
    _distroAfterPatch(d, patch) {
        const t = JSON.parse(JSON.stringify(d));
        if (patch.system !== undefined) {
            const sys = this.distroSystemById(patch.system);
            if (sys) { t.system = sys.id; t.voltage = sys.voltage; t.phase = sys.phase; }
        }
        if (patch.outputRows !== undefined) {
            if (Array.isArray(patch.outputRows) && patch.outputRows.length) {
                t.outputRows = patch.outputRows.map(r => ({ ...r }));
            } else {
                delete t.outputRows;
            }
        }
        return t;
    }

    // The crowding a patch would MAKE: entries of the patched face holding
    // a multi that is not already crowded there today.
    _crowdingMadeBy(d, patch) {
        if (!d || (patch.outputRows === undefined && patch.system === undefined)) return [];
        const key = (m, n) => `${m.layer.id}:${m.soca}@${n}`;
        const before = new Set();
        // Hidden screens' multis count (the owner's ruling, round 6: "Yes,
        // still ask for hidden screens"): a hidden screen keeps its output,
        // so an edit that would crowd it asks like any other.
        const all = { includeHidden: true };
        this._faceCrowding(d, all).forEach(cr => cr.members.forEach(m => before.add(key(m, cr.number))));
        return this._faceCrowding(this._distroAfterPatch(d, patch), all)
            .filter(cr => cr.members.some(m => !before.has(key(m, cr.number))));
    }

    // "WALL A's 6-circuit multi" / "WALL A's and WALL B's multis".
    _crowdWho(members) {
        const names = [...new Set(members.map(m => m.layer.name))];
        if (members.length === 1) {
                return _t("{screen}'s {n}-circuit multi", { screen: names[0], n: members[0].legs });
            }
            return names.length === 1 ? _t("{screen}'s multis", { screen: names[0] })
                : _t('{owners} multis', { owners: _tList(names.map(n => _t("{screen}'s", { screen: n }))) });
    }

    _circuitsWord(n) {
        return n === 1 ? _t('one circuit') : n === 3 ? _t('three circuits') : n === 6 ? _t('six circuits')
            : _t('{n} circuits', { n });
    }

    // The ask: which multis sit where, what the output would become, and
    // the two ways out - take them off and apply, or cancel. A locked
    // screen's multi cannot come off: then Cancel alone, the lock named.
    // `apply` runs the change; resolves true when it was applied.
    _askCrowding(d, made, apply) {
        const ID = 'crowd-modal';
        document.getElementById(ID)?.remove();
        const esc = (x) => String(x).replace(/[&<>"]/g, c => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
        const name = this.distroLabel(d);
        const members = made.flatMap(cr => cr.members.map(m => ({ ...m, cr })));
        const locked = [...new Set(members.filter(m => this._layerLocked(m.layer)).map(m => m.layer))];
        // A hidden screen's multi is asked about too (round 6), and the
        // dialog says it is hidden, as the tray line does (round 7).
        const lines = made.map(cr => {
            const where = cr.where;
            const cap = this._crowdCapacityText(d, cr);
            const say = { multis: this._crowdWho(cr.members), output: where, connector: cr.box.conn.short,
                          circuits: this._circuitsWord(cr.box.size) };
            return `<p style="margin:0 0 8px;">${cr.members.length === 1 ? _h('{multis} is on {output}.', say) : _h('{multis} are on {output}.', say)}`
                + `${esc(this._hiddenHolderClause(cr.members))} ${this._aAn(cr.box.conn.short) === 'an'
                    ? _h('{output} would become an {connector}, which carries {circuits}.', say)
                    : _h('{output} would become a {connector}, which carries {circuits}.', say)}</p>`
                + (cap ? `<p class="crowd-cap" style="margin:0 0 8px; color:#e05050;">${esc(cap)}</p>` : '');
        }).join('');
        const where = [...new Set(made.map(cr => cr.where))].join(', ');
        const who = this._crowdWho(members);
        // The lock note names the LOCKED screens (round 7): an unlocked
        // member of a half-locked group is held by its group's locked
        // members, and those are the screens named (_lockedErrorNames,
        // the locked error's own reading). The multis that cannot come off
        // are named by their own screens when that is not the locked one.
        const lockNames = typeof this._lockedErrorNames === 'function'
            ? this._lockedErrorNames(locked) : locked.map(l => l.name);
        const ownLocks = locked.every(l => l.locked);
        const one = lockNames.length === 1;
        const lockSay = { screens: _tList(lockNames),
                          multis: ownLocks ? '' : locked.length === 1 ? _t("{screen}'s multi", { screen: locked[0].name })
                              : _t('{owners} multis', { owners: _tList(locked.map(l => _t("{screen}'s", { screen: l.name }))) }) };
        const lockText = !ownLocks
            ? (locked.length === 1
                ? (one ? _h('{screens} is locked, so {multis} cannot come off. Unlock to take it off, or cancel the change.', lockSay)
                    : _h('{screens} are locked, so {multis} cannot come off. Unlock to take it off, or cancel the change.', lockSay))
                : (one ? _h('{screens} is locked, so {multis} cannot come off. Unlock to take them off, or cancel the change.', lockSay)
                    : _h('{screens} are locked, so {multis} cannot come off. Unlock to take them off, or cancel the change.', lockSay)))
            : one ? _h('{screens} is locked, so its multi cannot come off. Unlock to take it off, or cancel the change.', lockSay)
                : _h('{screens} are locked, so their multis cannot come off. Unlock to take them off, or cancel the change.', lockSay);
        const lockNote = locked.length
            ? `<p class="crowd-locked" style="margin:8px 0 0; color:#dcb968;">${lockText}</p>`
            : '';
        const el = document.createElement('div');
        el.id = ID;
        el.className = 'modal';
        el.style.display = 'block';
        el.innerHTML = `
<div class="modal-content" style="background:#252525; border-radius:8px; padding:0; width:520px; max-width:94vw; margin:100px auto; border:1px solid #6a2c2c; overflow:hidden;">
  <div style="padding:14px 20px; border-bottom:1px solid #3a3a3a;">
    <h2 style="margin:0; font-size:15px; letter-spacing:0.5px; color:#ff9a9a;">${_h('A MULTI WOULD SIT ON A ONE-CIRCUIT OUTPUT')}</h2>
  </div>
  <div style="padding:16px 20px; font-size:12px; line-height:1.55; color:#d8d8d8;">${lines}${lockNote}</div>
  <div style="display:flex; flex-wrap:wrap; gap:8px; justify-content:flex-end; padding:0 20px 16px;">
    <button class="btn btn-secondary crowd-cancel">${_h('Cancel the change')}</button>
    ${locked.length ? '' : `<button class="btn crowd-take">${_h('Take {multis} off {output} and apply the change', { multis: who, output: where })}</button>`}
  </div>
</div>`;
        document.body.appendChild(el);
        sendClientLog('distro_crowding_asked', { distroId: d.id, outputs: made.map(cr => cr.number),
                                                 locked: locked.map(l => l.id) });
        return new Promise(resolve => {
            const close = (applied) => {
                el.remove();
                document.removeEventListener('keydown', onKey, true);
                resolve(applied);
            };
            const onKey = (e) => {
                if (e.key === 'Escape' && !escapeCovered(el, e)) { e.stopPropagation(); close(false); }
            };
            document.addEventListener('keydown', onKey, true);
            el.querySelector('.crowd-cancel').addEventListener('click', () => {
                sendClientLog('distro_crowding_cancelled', { distroId: d.id });
                close(false);
            });
            const take = el.querySelector('.crowd-take');
            if (take) take.addEventListener('click', () => {
                this._takeCrowdedOff(members);
                apply();
                sendClientLog('distro_crowding_taken_off', { distroId: d.id,
                    multis: members.map(m => ({ layerId: m.layer.id, soca: m.soca, number: m.cr.number })) });
                close(true);
            });
        });
    }

    // Take each multi off the output it is pinned to: the pin goes (it is
    // an auto on its distro again, dealt to a free multi output) and the
    // feed's typed lengths go with it - the home run and its circuits'
    // cables were that output's (the feed-lengths rule). No history entry:
    // the change that follows takes the one entry for both.
    _takeCrowdedOff(members) {
        const touched = new Set();
        for (const m of members) {
            const circuits = this._socaClearTargets(m.layer, m.soca).circuits;
            this._forgetFeedLengths(m.layer, m.soca, circuits);
            const pins = m.layer.powerSocaNumber || (m.layer.powerSocaNumber = {});
            delete pins[m.soca];
            touched.add(m.layer);
        }
        this._circuitTailCache = null;
        if (touched.size) this.updateLayers([...touched], false);
    }

    // Why multi `socaIndex` of `layer` cannot be pinned to (distroId,
    // number), or null: a direct output carries one circuit.
    _crowdRefusal(layer, socaIndex, distroId, number) {
        const d = distroId ? this.getDistros().find(x => x.id === distroId) : null;
        const n = parseInt(number, 10);
        const box = d && Number.isFinite(n) ? this.faceBox(d, n) : null;
        if (!box || box.kind !== 'direct') return null;
        const s = this.getSocaPlan(layer).find(x => x.soca === Number(socaIndex));
        if (!s) return null;
        let others = 0;
        const holders = [];
        for (const l of (this.project && this.project.layers) || []) {
            if ((l.type || 'screen') !== 'screen') continue;
            const assign = l.powerSocaDistro || {};
            const pins = l.powerSocaNumber || {};
            for (const o of this.getSocaPlan(l)) {
                if (l === layer && o.soca === s.soca) continue;
                if (assign[o.soca] === d.id && parseInt(pins[o.soca], 10) === n) {
                    others += o.legs.length;
                    holders.push({ layer: l, hidden: l.visible === false });
                }
            }
        }
        if (s.legs.length + others <= box.size) return null;
        const where = this.distroBoxName(d, n);
        const an = this._aAn(box.conn.short) === 'an';
        const say = { screen: layer.name, n: s.legs.length, output: where, connector: box.conn.short,
                      circuits: this._circuitsWord(box.size) };
        // The output already full because of a hidden screen's multi (it
        // keeps its slot, round 6) names that screen, as the tray does.
        if (s.legs.length > box.size) {
            return an ? _t("{screen}'s {n}-circuit multi cannot go on {output}: an {connector} carries {circuits}. Use a multi output.", say)
                : _t("{screen}'s {n}-circuit multi cannot go on {output}: a {connector} carries {circuits}. Use a multi output.", say);
        }
        return (an ? _t('{output} already carries its {circuits}, and an {connector} takes no more.', say)
            : _t('{output} already carries its {circuits}, and a {connector} takes no more.', say)) + this._hiddenHolderClause(holders);
    }

    // (`say` gives the sentence; the log keeps it in English)
    _sayCrowdRefusal(say) {
        const text = say();
        if (typeof this._toast === 'function') this._toast(text, true);
        if (typeof this._dockSay === 'function') this._dockSay(text);
        sendClientLog('distro_crowding_refused', { text: lrdI18n.within('en', say) });
    }

    // ---- presets ---------------------------------------------------------

    builtInDistroPresets() { return DISTRO_PRESETS; }

    // The presets people saved (server-side, shared like named layouts).
    // Cached once fetched; `refresh` asks again.
    loadCustomDistroPresets(refresh = false) {
        if (this._customDistroPresets && !refresh) {
            return Promise.resolve(this._customDistroPresets);
        }
        return fetch('/api/distro-presets')
            .then(r => r.ok ? r.json() : { presets: [] })
            .then(data => {
                this._customDistroPresets = Array.isArray(data.presets) ? data.presets : [];
                return this._customDistroPresets;
            })
            .catch(() => (this._customDistroPresets = this._customDistroPresets || []));
    }

    // The part of a distro a preset carries: the gear, never the show -
    // `main100` is the main's rating, `overloadAccepted` is a call made
    // about one show's load and stays with the show.
    _distroPresetBody(d) {
        return {
            typeName: d.typeName || null,
            system: d.system, input: d.input || null, ratingA: d.ratingA,
            breakers100: !!d.breakers100, main100: !!d.main100,
            neutral200: !!d.neutral200,
            phasing: d.phasing || null,
            directPhasing: d.directPhasing || null,
            rows: this.distroRows(d).map(r => ({ ...r })),
        };
    }

    // Lay a preset on a distro: system, input, rating, breakers, main,
    // phasing and rows in ONE 'Apply Distro Preset' entry. A preset saved
    // before `main100` existed carries none, which is off. The distro's
    // Type becomes the Type the preset carries, else the preset's own name
    // (2026-10-18) - still editable after. The multis on it keep their numbers
    // and are checked against the new face like any other.
    applyDistroPreset(distroId, preset) {
        if (!preset) return null;
        const body = preset.distro || preset;
        const typeName = String(body.typeName || preset.name || '').trim();
        return this.updateDistro(distroId, {
            typeName: typeName || null,
            system: body.system, input: body.input || null,
            ratingA: body.ratingA, breakers100: !!body.breakers100,
            main100: !!body.main100, neutral200: !!body.neutral200,
            phasing: body.phasing || null, directPhasing: body.directPhasing || null,
            // an Edison row laid now is a new row: 5-15 unless the preset
            // says 5-20 (EDISON_TYPES)
            outputRows: (body.rows || []).map(r => (r && r.connector === 'edison'
                ? { ...r, edisonType: r.edisonType === '5-20' ? '5-20' : '5-15' } : { ...r })),
        }, 'Apply Distro Preset');
    }

    saveDistroPreset(distroId, name) {
        const d = this.getDistros().find(x => x.id === distroId);
        const clean = String(name || '').trim();
        if (!d || !clean) return Promise.resolve(null);
        return this._distroPresetRequest('PUT',
            { name: clean, distro: this._distroPresetBody(d) },
            (why) => _t('Preset not saved: {why}.', { why }));
    }

    deleteDistroPreset(name) {
        return this._distroPresetRequest('DELETE', { name }, (why) => _t('Preset not deleted: {why}.', { why }));
    }

    // One preset request. A refusal rejects with a sentence that says why:
    // the server's own reason when it sent one, its status when the reply
    // is not JSON (an error page), and plainly when it could not be reached.
    _distroPresetRequest(method, payload, failed) {
        return fetch('/api/distro-presets', {
            method, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        }).catch(() => {
            throw new Error(failed(_t("the app's server could not be reached")));
        }).then(r => r.text().then(text => {
            let j = null;
            try { j = JSON.parse(text); } catch (e) { j = null; }
            if (!r.ok || !j || typeof j !== 'object') {
                throw new Error(failed(_tError(j, _t('the server said {status}', { status: r.status }))));
            }
            this._customDistroPresets = Array.isArray(j.presets) ? j.presets : [];
            return this._customDistroPresets;
        }));
    }

    // ---- the gear popover's sections ---------------------------------------

    _distroGearCap(text) {
        const c = document.createElement('label');
        c.style.fontSize = '10px';
        c.style.color = 'var(--ps-dim, #c0c0c0)';
        c.style.textTransform = 'uppercase';
        c.textContent = text;
        return c;
    }

    _distroGearRow() {
        const r = document.createElement('div');
        r.style.display = 'flex';
        r.style.flexWrap = 'wrap';
        r.style.gap = '6px';
        r.style.alignItems = 'center';
        r.style.marginTop = '6px';
        return r;
    }

    // SYSTEM · INPUT · RATING per leg · 100% breakers (US). `patch` is the
    // gear's own updateDistro + restate.
    _buildDistroSupplySection(d, wrap, patch) {
        const cap = (t) => this._distroGearCap(t);
        const sys = this.distroSystem(d);
        // TYPE: what the gear is, as the pull sheet and the binder's pull
        // lists name it (2026-10-18). A preset fills it with its name.
        const r0 = this._distroGearRow();
        r0.classList.add('hw-pop-supply');
        r0.style.marginTop = '0';
        r0.appendChild(cap(_t('Type')));
        const type = document.createElement('input');
        type.type = 'text';
        type.className = 'hw-pop-type';
        type.value = d.typeName || '';
        type.placeholder = this.pullDistroType(d, true);
        type.maxLength = 60;
        type.style.flex = '1 1 0';
        type.style.minWidth = '0';
        type.dataset.lrdField = `distro-type-${d.id}`;
        type.title = _t('What this distro is, the way the pull sheet lists it, like "200A 24 circuits". Blank prints "{type}", its rating. '
            + "Starting from a preset fills it with the preset's name.", { type: type.placeholder });
        type.addEventListener('change', () => patch({ typeName: type.value }));
        r0.appendChild(type);
        wrap.appendChild(r0);
        const r1 = this._distroGearRow();
        r1.classList.add('hw-pop-supply');
        r1.appendChild(cap(_t('System')));
        const sel = document.createElement('select');
        sel.className = 'info-select';
        sel.dataset.lrdField = `distro-system-${d.id}`;
        sel.title = _t('The service this distro is: its line-to-neutral and line-to-line voltages and how many legs it has. '
            + 'US distros label their legs X/Y/Z, EU distros L1/L2/L3.');
        if (!sys) {
            const opt = document.createElement('option');
            opt.value = '';
            opt.textContent = _t('{system}: pick a system', { system: this.distroSystemName(d) });
            opt.selected = true;
            sel.appendChild(opt);
        }
        DISTRO_SYSTEMS.forEach(s => {
            const opt = document.createElement('option');
            opt.value = s.id;
            opt.textContent = s.name;
            if (sys && sys.id === s.id) opt.selected = true;
            sel.appendChild(opt);
        });
        sel.addEventListener('change', () => { if (sel.value) patch({ system: sel.value }); });
        r1.appendChild(sel);
        wrap.appendChild(r1);

        const r2 = this._distroGearRow();
        r2.classList.add('hw-pop-supply');
        r2.appendChild(cap(_t('Input')));
        const input = document.createElement('select');
        input.className = 'info-select';
        input.dataset.lrdField = `distro-input-${d.id}`;
        input.title = _t("What powers the distro. Picking one sets the rating per leg to the input's own figure.");
        const none = document.createElement('option');
        none.value = '';
        none.textContent = '';
        input.appendChild(none);
        // Only the inputs that can feed this system - except the one the
        // distro already has, which stays listed and selected even when it
        // no longer fits (an old record, or the system changed after it
        // was picked): nothing is dropped behind the reader's back. A
        // distro with no system yet lists them all.
        DISTRO_INPUTS.forEach(i => {
            if (sys && d.input !== i.id && !i.systems.includes(sys.id)) return;
            const opt = document.createElement('option');
            opt.value = i.id;
            opt.textContent = i.name;
            if (d.input === i.id) opt.selected = true;
            input.appendChild(opt);
        });
        input.addEventListener('change', () => {
            const pick = DISTRO_INPUTS.find(i => i.id === input.value);
            patch(pick ? { input: pick.id, ratingA: pick.ratingA } : { input: null });
        });
        r2.appendChild(input);
        r2.appendChild(cap(_t('Rating')));
        const rate = document.createElement('input');
        rate.type = 'number';
        rate.min = '1';
        rate.value = d.ratingA;
        rate.style.width = '56px';
        rate.dataset.lrdField = `distro-rating-${d.id}`;
        rate.title = _t('The rating of each leg in amps. The header reads the worst leg against it.');
        rate.addEventListener('change', () => patch({ ratingA: rate.value }));
        r2.appendChild(rate);
        const per = document.createElement('small');
        per.textContent = _t('A per leg');
        per.style.color = 'var(--ps-faint, #969696)';
        r2.appendChild(per);
        wrap.appendChild(r2);

        // The two 100% switches sit side by side on US distros: the
        // circuits' breakers, and the distro's main (2026-10-18, a
        // separate switch). An old record with no system on a US voltage
        // takes the US main rule, so it is offered its main switch too.
        const rule = this.distroMainLimit(d);
        const check = (field, on, text, title, key) => {
            const lab = document.createElement('label');
            lab.className = 'hw-pop-check';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = !!on;
            cb.dataset.lrdField = `distro-${field}-${d.id}`;
            cb.addEventListener('change', () => {
                // A refused check (a locked screen it would repack) puts
                // the box back the way the distro still is.
                if (patch({ [key]: cb.checked }) === null) {
                    const live = this.getDistros().find(x => x.id === d.id);
                    cb.checked = !!(live && live[key]);
                }
            });
            lab.appendChild(cb);
            lab.appendChild(document.createTextNode(text));
            lab.title = title;
            return lab;
        };
        if ((sys && sys.region === 'us') || (!sys && rule.us)) {
            const r3 = this._distroGearRow();
            if (sys) {
                r3.appendChild(check('breakers100', d.breakers100, _t('100% rated breakers'),
                _t('Off: every circuit is checked at 80% of its breaker (NEC 210.20(A), continuous load). On: at the full breaker.'),
                    'breakers100'));
            }
            r3.appendChild(check('main100', d.main100, _t('Main 100% rated'),
            _t('Off: the busiest leg is held to 80% of the rating per leg. A show load is continuous, and a standard main breaker '
                + 'carries 80% of its rating continuously (NEC). On: the main is 100% rated and carries the full rating. '
                + "The circuits' breakers have their own switch."), 'main100'));
            wrap.appendChild(r3);
        }
        const load = typeof this.getDistroLoads === 'function'
            ? this.getDistroLoads().find(x => x.id === d.id) : null;
        // NEUTRAL (2026-11-11, app-neutral.js): whether the power in's
        // neutral is 100% or 200% of its rating per leg, on a three-phase
        // distro - the one whose neutral the LED supplies' harmonics can
        // load past a leg. Absent is 100%, written for nobody.
        if (this.distroLegNames(d).length === 3) {
            const r5 = this._distroGearRow();
            r5.classList.add('hw-pop-supply');
            r5.appendChild(cap(_t('Neutral')));
            const ns = document.createElement('select');
            ns.className = 'info-select';
            ns.dataset.lrdField = `distro-neutral-${d.id}`;
            [['100', '100%'], ['200', '200%']].forEach(([v, t]) => {
                const opt = document.createElement('option');
                opt.value = v;
                opt.textContent = t;
                if ((d.neutral200 ? '200' : '100') === v) opt.selected = true;
                ns.appendChild(opt);
            });
            ns.title = _t("How big the neutral in this distro's power in is: 100% is the same size as each leg, 200% is twice it. "
                + 'LED panel power supplies put third-harmonic current on the neutral that adds up instead of canceling, '
                + 'so a neutral can carry more than a leg even when the legs are even. The Power tab warns when it is over.');
            ns.addEventListener('change', () => {
                if (patch({ neutral200: ns.value === '200' }) === null) {
                    const live = this.getDistros().find(x => x.id === d.id);
                    ns.value = live && live.neutral200 ? '200' : '100';
                }
            });
            r5.appendChild(ns);
            const N = load && load.neutral;
            const reads = document.createElement('small');
            reads.dataset.lrdNeutralReads = d.id;
            reads.style.color = N && N.over ? '#e05050'
                : (N && N.pastLimit ? '#d8a13c' : 'var(--ps-faint, #969696)');
            reads.textContent = N
                ? _t('{rating} A, carrying about {amps} A', { rating: +this.distroNeutralRatingA(d).toFixed(1), amps: Math.round(N.amps) })
                : `${+this.distroNeutralRatingA(d).toFixed(1)} A`;
            if (N) reads.title = this.distroNeutralTitle(d, N);
            r5.appendChild(reads);
            wrap.appendChild(r5);
        }
        // Accept overload: offered while the busiest leg is past the
        // limit, and kept on show while checked - an acceptance stays until
        // somebody unchecks it, whatever the load does after.
        if ((load && load.over) || d.overloadAccepted) {
            const r4 = this._distroGearRow();
            const say = { amps: load && load.amps.toFixed(1), limit: load && +load.limitA.toFixed(1), note: this.distroMainLimitNote(rule) };
            const reads = !(load && load.over) ? _t('Accept overload: under the limit now')
                : rule.pct < 1 ? _t('Accept overload: busiest leg {amps} A of {limit} A ({note})', say)
                    : _t('Accept overload: busiest leg {amps} A of {limit} A', say);
            r4.appendChild(check('overload-accepted', d.overloadAccepted,
                reads,
                _t("Accept this distro's overload: its error turns amber and reads accepted. The figures stay as they are, "
                    + 'and the acceptance stays until you uncheck it.'), 'overloadAccepted'));
            wrap.appendChild(r4);
        }
    }

    // The order direct outputs take the legs in - rotating by default
    // (ruling 4), paired as the other documented order.
    _buildDistroDirectPhasing(d, wrap, patch) {
        const face = this.distroFace(d);
        if (!face || !face.boxes.some(b => b.kind === 'direct')) return;
        if (this.distroLegNames(d).length < 2) return;
        const r = this._distroGearRow();
        r.classList.add('hw-pop-supply');
        r.appendChild(this._distroGearCap(_t('Direct outputs')));
        const sel = document.createElement('select');
        sel.className = 'info-select';
        sel.dataset.lrdField = `distro-direct-phasing-${d.id}`;
        sel.title = _t('How the direct outputs land on the legs, in face order.');
        const L = (k) => this.distroLegLabel(d, k);
        const three = this.distroLegNames(d).length === 3;
        const rot = three ? `${L('X')} ${L('Y')} ${L('Z')} ${L('X')} ${L('Y')} ${L('Z')}`
            : `${L('X')} ${L('Y')} ${L('X')} ${L('Y')}`;
        const pair = three ? `${L('X')} ${L('X')} ${L('Y')} ${L('Y')} ${L('Z')} ${L('Z')}`
            : `${L('X')} ${L('X')} ${L('Y')} ${L('Y')}`;
        [['', _t('Rotating ({pattern})', { pattern: rot })], ['paired', _t('Paired ({pattern})', { pattern: pair })]].forEach(([v, t]) => {
            const opt = document.createElement('option');
            opt.value = v;
            opt.textContent = t;
            if ((d.directPhasing || '') === v) opt.selected = true;
            sel.appendChild(opt);
        });
        sel.addEventListener('change', () => patch({ directPhasing: sel.value || null }));
        r.appendChild(sel);
        wrap.appendChild(r);
    }

    // OUTPUT ROWS: one line per row - connector, count, coupling where the
    // connector offers two, breaker, paired-with, remove - then Add output,
    // the presets and Save as preset. A distro with no rows keeps the old
    // multi-type checklist (the caller's), and this section offers the
    // first row and the presets under it.
    _buildDistroOutputRows(d, wrap, patch) {
        const sys = this.distroSystem(d);
        const sec = document.createElement('div');
        sec.className = 'hw-pop-outs hw-pop-rows';
        const capRow = document.createElement('div');
        capRow.className = 'hw-pop-outs-cap';
        capRow.appendChild(this._distroGearCap(_t('Output rows')));
        const sub = document.createElement('small');
        sub.textContent = sys ? _t("the connectors on this distro's face") : _t('pick a system first');
        capRow.appendChild(sub);
        sec.appendChild(capRow);
        if (!sys) { wrap.appendChild(sec); return; }
        // No rows with multis in use: the rows that cover them are shown,
        // and every edit (+ Add output first) builds on them, so no multi
        // in use is left off the face (_inUseFaceRows).
        const stored = this.distroRows(d);
        const rows = stored.length ? stored : (this._inUseFaceRows(d) || []);
        const commit = (next) => patch({ outputRows: next });
        const total = (r) => r.count * this.distroConnector(r.connector).circuits;
        rows.forEach((r, i) => {
            const line = document.createElement('div');
            line.className = 'hw-pop-row';
            line.dataset.lrdRow = r.id;
            const conn = document.createElement('select');
            conn.className = 'info-select hw-pop-row-conn';
            conn.dataset.lrdField = `distro-row-conn-${d.id}-${r.id}`;
            DISTRO_CONNECTORS.forEach(c => {
                if (!this.connectorCouplings(c, sys).length) return;
                const opt = document.createElement('option');
                opt.value = c.id;
                opt.textContent = c.name;
                if (c.id === r.connector) opt.selected = true;
                conn.appendChild(opt);
            });
            conn.addEventListener('change', () => {
                const next = rows.map(x => ({ ...x }));
                next[i].connector = conn.value;
                // a row turned Edison is a new Edison row: 5-15 until picked
                if (conn.value === 'edison') next[i].edisonType = '5-15';
                else delete next[i].edisonType;
                commit(next);
            });
            line.appendChild(conn);
            // An Edison row's 5-15 or 5-20 (owner, 2026-11-11): what its
            // receptacles are, so what its circuits pack to - 12 A on a
            // 5-15, 16 A on a 5-20. A row from before the choice shows
            // 5-15, the rule it is checked by, until somebody picks.
            if (r.connector === 'edison') {
                const et = this.edisonRowType(r);
                const es = document.createElement('select');
                es.className = 'info-select hw-pop-row-edison';
                es.dataset.lrdField = `distro-row-edison-${d.id}-${r.id}`;
                es.title = _t('The receptacles on this row. A 5-15 carries 12 A continuous (80% of 15 A), a 5-20 carries 16 A, '
                        + 'and the screens on it pack to that.')
                    + (et.picked ? '' : ` ${_t('Not picked yet: it reads 5-15 until you pick.')}`);
                EDISON_TYPES.forEach(t => {
                    const opt = document.createElement('option');
                    opt.value = t.id;
                    opt.textContent = t.name;
                    if (t.id === et.id) opt.selected = true;
                    es.appendChild(opt);
                });
                es.disabled = !!r.pairedWith;
                es.addEventListener('change', () => {
                    const next = rows.map(x => ({ ...x }));
                    next[i].edisonType = es.value;
                    commit(next);
                });
                line.appendChild(es);
            }
            const count = document.createElement('input');
            count.type = 'number';
            count.min = '1';
            count.max = '99';
            count.value = r.count;
            count.style.width = '44px';
            count.dataset.lrdField = `distro-row-count-${d.id}-${r.id}`;
            count.title = r.connector === 'edison'
                ? _t('How many receptacles. Each receptacle of a duplex is its own circuit.')
                : _t('How many of this connector the face carries.');
            count.addEventListener('change', () => {
                const next = rows.map(x => ({ ...x }));
                next[i].count = count.value;
                commit(next);
            });
            line.appendChild(count);
            const offered = this.connectorCouplings(this.distroConnector(r.connector), sys);
            if (offered.length > 1) {
                const cp = document.createElement('select');
                cp.className = 'info-select';
                cp.dataset.lrdField = `distro-row-coupling-${d.id}-${r.id}`;
                cp.title = _t('Line-to-neutral (one hot and the neutral) or line-to-line (two hots).');
                offered.forEach(o => {
                    const opt = document.createElement('option');
                    opt.value = o.coupling;
                    opt.textContent = `${o.volts}V`;
                    if (o.coupling === r.coupling) opt.selected = true;
                    cp.appendChild(opt);
                });
                cp.addEventListener('change', () => {
                    const next = rows.map(x => ({ ...x }));
                    next[i].coupling = cp.value;
                    commit(next);
                });
                line.appendChild(cp);
            } else {
                const v = document.createElement('small');
                v.textContent = `${offered[0].volts}V`;
                v.style.color = 'var(--ps-faint, #969696)';
                line.appendChild(v);
            }
            const brk = document.createElement('input');
            brk.type = 'number';
            brk.min = '1';
            brk.value = r.breakerA;
            brk.style.width = '44px';
            brk.dataset.lrdField = `distro-row-breaker-${d.id}-${r.id}`;
            brk.title = _t("The breaker on each of this row's circuits, in amps.");
            brk.disabled = !!r.pairedWith;
            brk.addEventListener('change', () => {
                const next = rows.map(x => ({ ...x }));
                next[i].breakerA = brk.value;
                commit(next);
            });
            line.appendChild(brk);
            const a = document.createElement('small');
            a.textContent = 'A';
            a.style.color = 'var(--ps-faint, #969696)';
            line.appendChild(a);
            // The connector's own rating on a direct row (2026-10-18): its
            // default for the region as the placeholder, a typed figure
            // overriding it, blank back to the default. The connector check
            // reads it (faceConnectorRatingA).
            const rconn = this.distroConnector(r.connector);
            if (rconn && rconn.kind === 'direct') {
                const dflt = rconn.id === 'edison' ? this.edisonRowType(r).ratingA
                    : this.connectorRatingA(rconn, sys.region);
                const top = this._faceMakerRatingA(d, { conn: rconn, row: r });
                const rl = document.createElement('small');
                rl.textContent = _t('rated');
                rl.style.color = 'var(--ps-faint, #969696)';
                line.appendChild(rl);
                const ca = document.createElement('input');
                ca.type = 'number';
                ca.min = '1';
                ca.value = r.connectorA != null ? r.connectorA : '';
                ca.placeholder = dflt != null ? String(dflt) : '';
                ca.style.width = '44px';
                ca.dataset.lrdField = `distro-row-connector-a-${d.id}-${r.id}`;
                ca.title = [
                    _t('The rating of each {connector} on this row, in amps.', { connector: rconn.short }),
                    dflt != null ? _t('Blank is the default, {amps} A here.', { amps: dflt }) : _t('Blank is no rating.'),
                    top != null
                        ? _t("Type a figure to override it, up to the {connector}'s own {amps} A; a figure past that is shown as an error and the checks keep {amps} A.",
                             { connector: rconn.short, amps: top })
                        : _t('Type a figure to override it.')].join(' ');
                ca.addEventListener('change', () => {
                    const next = rows.map(x => ({ ...x }));
                    next[i].connectorA = ca.value === '' ? null : ca.value;
                    commit(next);
                });
                line.appendChild(ca);
                const a2 = document.createElement('small');
                a2.textContent = 'A';
                a2.style.color = 'var(--ps-faint, #969696)';
                line.appendChild(a2);
            }
            // Paired with: rows of the same circuits and coupling, unpaired.
            const partners = rows.filter(x => x.id !== r.id && !x.pairedWith
                && total(x) === total(r) && x.coupling === r.coupling
                && !rows.some(y => y.pairedWith === r.id));
            if (partners.length || r.pairedWith) {
                const pw = document.createElement('select');
                pw.className = 'info-select';
                pw.dataset.lrdField = `distro-row-paired-${d.id}-${r.id}`;
                pw.title = _t('Paired: the same circuits on a second set of connectors. They count once, and a circuit can be patched to either, not both.');
                const noneOpt = document.createElement('option');
                noneOpt.value = '';
                noneOpt.textContent = _t('not paired');
                pw.appendChild(noneOpt);
                partners.forEach(p => {
                    const opt = document.createElement('option');
                    opt.value = p.id;
                    opt.textContent = _t('paired with {n} × {connector}', { n: p.count, connector: this.distroConnector(p.connector).short });
                    if (r.pairedWith === p.id) opt.selected = true;
                    pw.appendChild(opt);
                });
                pw.addEventListener('change', () => {
                    const next = rows.map(x => ({ ...x }));
                    next[i].pairedWith = pw.value || null;
                    commit(next);
                });
                line.appendChild(pw);
            }
            const del = document.createElement('button');
            del.className = 'btn hw-dock-btn';
            del.textContent = '✕';
            del.title = _t('Remove this row.');
            del.dataset.lrdField = `distro-row-del-${d.id}-${r.id}`;
            del.addEventListener('click', () => {
                commit(rows.filter(x => x.id !== r.id)
                    .map(x => ({ ...x, pairedWith: x.pairedWith === r.id ? null : x.pairedWith })));
            });
            line.appendChild(del);
            sec.appendChild(line);
        });
        const actions = document.createElement('div');
        actions.className = 'hw-pop-row hw-pop-row-actions';
        const add = document.createElement('button');
        add.className = 'btn hw-dock-btn';
        add.textContent = _t('+ Add output');
        add.dataset.lrdField = `distro-row-add-${d.id}`;
        add.title = _t("Add a row of connectors to this distro's face.");
        add.addEventListener('click', () => {
            const first = DISTRO_CONNECTORS.find(c => this.connectorCouplings(c, sys).length);
            const offered = this.connectorCouplings(first, sys);
            const pickLL = offered.find(o => o.coupling === 'll');
            commit([...rows.map(x => ({ ...x })),
                    { connector: first.id, count: 1,
                      coupling: (pickLL || offered[0]).coupling,
                      breakerA: DEFAULT_BREAKER[sys.region] }]);
        });
        actions.appendChild(add);
        sec.appendChild(actions);

        // Presets: the eleven built in, then the saved ones; picking one
        // lays it on this distro (one undo step).
        const pr = document.createElement('div');
        pr.className = 'hw-pop-row hw-pop-row-actions';
        const ps = document.createElement('select');
        ps.className = 'info-select';
        ps.dataset.lrdField = `distro-preset-${d.id}`;
        ps.title = _t('Start from a preset: it sets the system, input, rating and rows. One undo step.');
        const fill = (custom) => {
            ps.innerHTML = '';
            const head = document.createElement('option');
            head.value = '';
            head.textContent = _t('Start from a preset…');
            ps.appendChild(head);
            const gb = document.createElement('optgroup');
            gb.label = _t('Presets');
            DISTRO_PRESETS.forEach(p => {
                const opt = document.createElement('option');
                opt.value = `b:${p.id}`;
                opt.textContent = _t(p.name);
                gb.appendChild(opt);
            });
            ps.appendChild(gb);
            if (custom && custom.length) {
                const gc = document.createElement('optgroup');
                gc.label = _t('Saved');
                custom.forEach(p => {
                    const opt = document.createElement('option');
                    opt.value = `c:${p.name}`;
                    opt.textContent = p.name;
                    gc.appendChild(opt);
                });
                ps.appendChild(gc);
            }
        };
        // The popover can be rebuilt while a request is out (any dock
        // render does it); a reply then lands on the rebuilt one, which
        // reads the list just cached, not on these detached lists.
        const relist = (list) => {
            if (ps.isConnected) {
                fill(list);
                fillDelete(list);
            } else if (this._hwPopoverRefresh) {
                this._hwPopoverRefresh();
            }
        };
        fill(this._customDistroPresets || []);
        if (!this._customDistroPresets) {
            this.loadCustomDistroPresets().then(relist);
        }
        ps.addEventListener('change', () => {
            const v = ps.value;
            if (!v) return;
            const preset = v.startsWith('b:')
                ? DISTRO_PRESETS.find(p => `b:${p.id}` === v)
                : (this._customDistroPresets || []).find(p => `c:${p.name}` === v);
            if (preset) {
                this.applyDistroPreset(d.id, preset);
                this._restateNaming();
            }
        });
        pr.appendChild(ps);
        const save = document.createElement('button');
        save.className = 'btn hw-dock-btn';
        save.textContent = _t('Save as preset…');
        save.dataset.lrdField = `distro-preset-save-${d.id}`;
        save.title = _t("Save this distro's system, input, rating and rows as a preset everyone connected can pick.");
        save.disabled = !rows.length;
        save.addEventListener('click', async () => {
            const name = await this.appPrompt(_t('Name this preset'), d.name || '',
                { id: 'distro-preset-name-modal', title: _t('Save preset'), okLabel: _t('Save') });
            if (!name || !name.trim()) return;
            this.saveDistroPreset(d.id, name).then(list => {
                relist(list);
                this._dockSay && this._dockSay(_t('Saved preset "{name}".', { name: name.trim() }));
            }).catch(err => this._dockSay && this._dockSay(String(err.message || err)));
        });
        pr.appendChild(save);
        sec.appendChild(pr);

        // Deleting a saved preset (the built-in ones cannot be): a list of
        // the saved ones only, shown while there are any; picking one asks
        // first. Distros already laid from it keep their outputs.
        const dr = document.createElement('div');
        dr.className = 'hw-pop-row hw-pop-row-actions';
        const del = document.createElement('select');
        del.className = 'info-select';
        del.dataset.lrdField = `distro-preset-delete-${d.id}`;
        del.title = _t('Delete a saved preset for everyone connected. Distros already set from it keep their outputs.');
        const fillDelete = (custom) => {
            del.innerHTML = '';
            const head = document.createElement('option');
            head.value = '';
            head.textContent = _t('Delete a saved preset…');
            del.appendChild(head);
            (custom || []).forEach(p => {
                const opt = document.createElement('option');
                opt.value = p.name;
                opt.textContent = p.name;
                del.appendChild(opt);
            });
            dr.style.display = custom && custom.length ? '' : 'none';
        };
        fillDelete(this._customDistroPresets || []);
        del.addEventListener('change', async () => {
            const name = del.value;
            del.value = '';
            if (!name) return;
            if (!(await this.appConfirm(_t('Delete the preset "{name}"? Distros already set from it keep their outputs.', { name }),
                    { id: 'distro-preset-delete-modal', title: _t('Delete preset'), okLabel: _t('Delete'), danger: true }))) return;
            this.deleteDistroPreset(name).then(list => {
                relist(list);
                this._dockSay && this._dockSay(_t('Deleted preset "{name}".', { name }));
            }).catch(err => this._dockSay && this._dockSay(String(err.message || err)));
        });
        dr.appendChild(del);
        sec.appendChild(dr);
        wrap.appendChild(sec);
    }
}

for (const k of Object.getOwnPropertyNames(_DistroSystems.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_DistroSystems.prototype, k));
    }
}
