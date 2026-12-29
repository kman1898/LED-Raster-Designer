// app-services: the SERVICE - the house power several distros are fed
// from (owner rulings, 2026-10-20: "in situations where I choose 600A
// service and 400A and 200A distros i then need to be able to use both on
// the same 600A"). The model, the checks it carries, and its card in the
// Hardware tray's Power view.
//
// THE RULINGS, in the owner's terms:
//   * A service is a name, an amps-per-leg rating, a system (the same
//     systems a distro offers) and its own "100% rated" switch, like a
//     distro's main. A show has any number of them, or none - and none is
//     exactly the show it always was: no key is written for it.
//   * A distro goes on a service by dragging its header bar onto the
//     Service card, or by picking the service behind its ⚙; it comes off
//     by picking None there, or from the service card's ⚙. Only a distro
//     of the SAME system goes on; anything else is refused, saying why.
//     Every change is one history entry.
//   * The checks, on the card and in the binder: each leg's load (its
//     distros' leg loads summed) against the service under the distro's own
//     continuous rule (80% of the rating on a US system unless the service
//     is 100% rated); the distros' ratings added up against the service;
//     and the imbalance across all its distros together, read the way a
//     distro's is.
//
// THE SHAPE, stored on the project beside the distros and riding the same
// push and the same project-wide history snapshot:
//     project['services'] -> [{id: 's1', name, ratingA, system, voltage,
//                              phase, main100?}]       in tray order
//     distro['serviceId'] -> 's1' | absent
// A service carries its system's voltage and phase the way a distro does,
// so every distro-systems reader (distroMainLimit, distroLegNames,
// distroSupplyText ...) reads a service record unchanged. The server's
// funnel (app.py _normalize_services) keeps the ids unique and clears a
// serviceId that names no service, or one of another system.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, sendClientLogOnChange } from './helpers.js';

class _Services {

    // ---- the model -----------------------------------------------------------

    // The project's services, never creating the key: a show with none
    // saves exactly as it always did.
    getServices() {
        const list = this.project && this.project.services;
        return Array.isArray(list) ? list.filter(s => s && typeof s === 'object' && s.id) : [];
    }

    serviceById(id) {
        if (!id) return null;
        return this.getServices().find(s => s.id === id) || null;
    }

    // The service a distro is on, or null - a serviceId naming no service,
    // or one of another system (a file edited by hand), is no service.
    distroService(d) {
        if (!d || !d.serviceId) return null;
        const s = this.serviceById(d.serviceId);
        return s && d.system && s.system === d.system ? s : null;
    }

    // The distros on one service, in tray order.
    serviceDistros(serviceId) {
        const all = typeof this.getDistros === 'function' ? this.getDistros() : [];
        return all.filter(d => {
            const s = this.distroService(d);
            return s && s.id === serviceId;
        });
    }

    // THRU LOADS (owner rulings, 2026-10-21): a distro fed thru another
    // (its feeder's `from`) draws through it from the service that one is
    // on - its load counts on that SERVICE, never on the pass-through
    // distro's own legs. So B fed thru A, A on HOUSE: B belongs to HOUSE
    // for the service's leg sums, its imbalance and its ratings added up,
    // even when B itself was never put on HOUSE. B on a DIFFERENT service
    // from A's is refused, saying why (_serviceRefusal, setDistroFeeder):
    // one cable cannot come from two houses.

    // The distro `d` is fed thru, or null (fed from its service).
    _feederSource(d) {
        const from = d && d.feeder && typeof d.feeder === 'object' ? d.feeder.from : null;
        if (from == null || from === d.id) return null;
        const all = typeof this.getDistros === 'function' ? this.getDistros() : [];
        return all.find(x => x.id === from) || null;
    }

    // The service up `d`'s chain of feeders - the first distro it is fed
    // thru (or that one is fed thru, and on) that is on a service - or
    // null. `d`'s own service is not read.
    _feedUpstreamService(d) {
        const seen = new Set([d && d.id]);
        for (let cur = this._feederSource(d); cur && !seen.has(cur.id); cur = this._feederSource(cur)) {
            seen.add(cur.id);
            const s = this.distroService(cur);
            if (s) return s;
        }
        return null;
    }

    // The service a distro's load counts on: its own, else the one it is
    // fed thru from - only where the systems match.
    distroEffectiveService(d) {
        const own = this.distroService(d);
        if (own) return own;
        const up = this._feedUpstreamService(d);
        return up && d && d.system && up.system === d.system ? up : null;
    }

    // Every distro fed thru `d`, down the chain, in tray order.
    _feedDownstream(d) {
        const all = typeof this.getDistros === 'function' ? this.getDistros() : [];
        const out = [];
        const seen = new Set([d && d.id]);
        const walk = [d];
        while (walk.length) {
            const cur = walk.shift();
            for (const x of all) {
                if (seen.has(x.id)) continue;
                const src = this._feederSource(x);
                if (src && src.id === cur.id) { seen.add(x.id); out.push(x); walk.push(x); }
            }
        }
        return all.filter(x => out.includes(x));
    }

    // Every distro whose load counts on one service: those on it and
    // those fed thru one of them - { distro, thru } with `thru` the
    // distro it is fed thru (null for one fed straight from it).
    serviceFedDistros(serviceId) {
        const all = typeof this.getDistros === 'function' ? this.getDistros() : [];
        return all.filter(d => {
            const s = this.distroEffectiveService(d);
            return s && s.id === serviceId;
        }).map(d => ({ distro: d, thru: this._feederSource(d) }));
    }

    // "600 A · 120/208V 3φ" - the service's size and system.
    serviceSizeText(s) {
        if (!s) return '';
        return `${+(Number(s.ratingA) || 0).toFixed(1)} A · ${this.distroSystemName(s)}`;
    }

    // "House · 600 A · 120/208V 3φ" - how the card, the gear and the
    // binder name a service.
    serviceLabel(s) {
        if (!s) return '';
        return `${s.name || s.id} · ${this.serviceSizeText(s)}`;
    }

    addService(opts = {}) {
        if (!this.project) return null;
        if (!Array.isArray(this.project.services)) this.project.services = [];
        const list = this.project.services;
        const n = list.reduce((m, s) => Math.max(m, Number(String(s && s.id).replace('s', '')) || 0), 0) + 1;
        const prefs = (typeof this.getPreferences === 'function') ? this.getPreferences() : {};
        const sys = this.distroSystemById(opts.system)
            || this.distroSystemById(this.preferenceDistroSystem(prefs))
            || this.distroSystems()[0];
        const s = {
            id: 's' + n,
            name: String(opts.name || '').trim() || `SERVICE ${n}`,
            // A new service starts at 400 A (owner ruling, 2026-10-21); the
            // gear's Rating sets the house's real size.
            ratingA: Number(opts.ratingA) > 0 ? Number(opts.ratingA) : 400,
            system: sys.id,
            voltage: sys.voltage,
            phase: sys.phase,
        };
        list.push(s);
        this.saveState('Add Service');
        this._persistDistros();
        return s;
    }

    // One committed field, one entry. Returns the service, or null when
    // nothing changed - refused (said why) or not found.
    updateService(id, patch = {}, action = 'Edit Service') {
        const s = this.serviceById(id);
        if (!s) return null;
        if (patch.system !== undefined && patch.system !== s.system) {
            const sys = this.distroSystemById(patch.system);
            if (!sys) return null;
            // The distros on it are of its system; a service that changed
            // system under them would feed distros it cannot.
            const on = this.serviceDistros(s.id);
            if (on.length) {
                this._sayServiceRefusal(() => _t('{service} powers {distros}. Take them off before changing its system.',
                    { service: s.name || s.id, distros: on.map(d => this.distroLabel(d)).join(', ') }));
                return null;
            }
            s.system = sys.id;
            s.voltage = sys.voltage;
            s.phase = sys.phase;
            // "100% rated" is a US main's switch (distroMainLimit).
            if (sys.region !== 'us') delete s.main100;
        }
        if (patch.name !== undefined) s.name = String(patch.name).trim() || s.name;
        if (patch.ratingA !== undefined) s.ratingA = Number(patch.ratingA) > 0 ? Number(patch.ratingA) : s.ratingA;
        if (patch.main100 !== undefined) {
            if (patch.main100) s.main100 = true; else delete s.main100;
        }
        this.saveState(action || 'Edit Service');
        this._persistDistros();
        return s;
    }

    // The service goes, and every distro on it comes off it - ONE entry,
    // so a single undo brings the service back with its distros on it.
    removeService(id) {
        const list = this.project && this.project.services;
        if (!Array.isArray(list)) return false;
        const i = list.findIndex(s => s && s.id === id);
        if (i === -1) return false;
        list.splice(i, 1);
        for (const d of (typeof this.getDistros === 'function' ? this.getDistros() : [])) {
            if (d.serviceId === id) delete d.serviceId;
        }
        this.saveState('Remove Service');
        this._persistDistros();
        return true;
    }

    // Why a distro cannot go on a service, or null when it can: only a
    // distro of the service's own system.
    _serviceRefusal(d, s) {
        const dn = this.distroLabel(d);
        const sn = s.name || s.id;
        const sys = this.distroSystem(d);
        if (!sys) {
            return _t('{distro} has no system yet. Pick its system behind its ⚙, then put it on {service}.', { distro: dn, service: sn });
        }
        if (sys.id !== s.system) {
            return _t('{distro} is {system} and {service} is {other}. A distro goes only on a service of the same system.',
                { distro: dn, system: sys.name, service: sn, other: this.distroSystemName(s) });
        }
        // fed thru a distro on another service, or feeding one that is
        const up = this._feedUpstreamService(d);
        if (up && up.id !== s.id) {
            const src = this._feederSource(d);
            return _t("{distro} is powered thru {source}, which is on {other}. A distro powered thru another counts on that distro's service: "
                + 'power it from {service} directly, or leave it off a service.',
                { distro: dn, source: src ? this.distroLabel(src) : _t('another distro'), other: up.name || up.id, service: sn });
        }
        for (const x of this._feedDownstream(d)) {
            const xs = this.distroService(x);
            if (xs && xs.id !== s.id) {
                return _t('{fed} is powered thru {distro} and is on {other}. Take {fed} off {other}, or power it from its service, '
                    + 'before putting {distro} on {service}.',
                    { fed: this.distroLabel(x), distro: dn, other: xs.name || xs.id, service: sn });
            }
        }
        return null;
    }

    // (`say` gives the sentence; the log keeps it in English)
    _sayServiceRefusal(say) {
        const text = say();
        if (typeof this._toast === 'function') this._toast(text, true, 4000);
        if (typeof this._dockSay === 'function') this._dockSay(text);
        sendClientLog('service_refused', { text: lrdI18n.within('en', say) });
    }

    // Put a distro on a service, or take it off (`serviceId` null). One
    // entry when something changes; a refusal says why and changes
    // nothing. Returns whether the distro moved.
    setDistroService(distroId, serviceId) {
        const d = (typeof this.getDistros === 'function' ? this.getDistros() : [])
            .find(x => x.id === distroId);
        if (!d) return false;
        const want = serviceId || null;
        if (!want) {
            if (!d.serviceId) return false;
            delete d.serviceId;
            this.saveState('Take Distro off Service');
            this._persistDistros();
            return true;
        }
        const s = this.serviceById(want);
        if (!s) return false;
        const cur = this.distroService(d);
        if (cur && cur.id === s.id) return false;
        if (this._serviceRefusal(d, s)) {
            this._sayServiceRefusal(() => this._serviceRefusal(d, s));
            return false;
        }
        d.serviceId = s.id;
        this.saveState('Put Distro on Service');
        this._persistDistros();
        return true;
    }

    // A distro on a service keeps the service's system (rulings 2): a
    // patch that would move it to another is refused here, saying why.
    // A distro fed thru another, or feeding one, keeps their system too
    // (2026-10-22): a cable cannot run between two systems, so the change
    // is refused naming the linked distro, whichever end of the link is
    // being changed. Read by updateDistro before it changes anything.
    // True when refused.
    _serviceRefusesDistroPatch(d, patch) {
        let next = null;
        if (patch.system !== undefined) {
            // a system id that names none changes nothing (updateDistro)
            const sys = this.distroSystemById(patch.system);
            if (!sys) return false;
            next = sys.id;
        } else if (patch.voltage !== undefined || patch.phase !== undefined) {
            next = this._systemForVoltagePhase(
                patch.voltage !== undefined ? patch.voltage : d.voltage,
                patch.phase !== undefined ? patch.phase : d.phase).id;
        } else {
            return false;
        }
        const cur = this._distroSystemId(d);
        if (next && next === cur) return false;
        const dn = this.distroLabel(d);
        const s = this.distroService(d);
        if (s && next !== s.system) {
            this._sayServiceRefusal(() => _t('{distro} is on {service} ({system}). Take it off the service before changing its system.',
                { distro: dn, service: s.name || s.id, system: this.distroSystemName(s) }));
            return true;
        }
        const src = this._feederSource(d);
        if (src && this._distroSystemId(src) !== next) {
            const sys = this.distroSystem(src);
            const say = { distro: dn, source: this.distroLabel(src), system: sys ? sys.name : '' };
            this._sayServiceRefusal(() => (sys
                ? _t('{distro} is powered thru {source}, which is {system}. Power {distro} from its service before changing its system.', say)
                : _t('{distro} is powered thru {source}, which is of no system. Power {distro} from its service before changing its system.', say)));
            return true;
        }
        const all = typeof this.getDistros === 'function' ? this.getDistros() : [];
        const fed = all.filter(x => x.id !== d.id && this._feederSource(x) === d
            && this._distroSystemId(x) !== next);
        if (fed.length) {
            const sys = this.distroSystem(fed[0]);
            const say = { distros: fed.map(x => this.distroLabel(x)).join(', '), distro: dn, system: sys ? sys.name : '' };
            this._sayServiceRefusal(() => (fed.length > 1
                ? (sys ? _t("{distros} are powered thru {distro} and are {system}. Power {distros} from their service before changing {distro}'s system.", say)
                    : _t("{distros} are powered thru {distro} and are of no system. Power {distros} from their service before changing {distro}'s system.", say))
                : (sys ? _t("{distros} is powered thru {distro} and is {system}. Power {distros} from its service before changing {distro}'s system.", say)
                    : _t("{distros} is powered thru {distro} and is of no system. Power {distros} from its service before changing {distro}'s system.", say))));
            return true;
        }
        return false;
    }

    // A distro's system id, resolved the way every reader resolves it: an
    // old record saved as {voltage, phase} reads as the system that pair
    // names, or null when it names none.
    _distroSystemId(d) {
        const sys = d && typeof this.distroSystem === 'function' ? this.distroSystem(d) : null;
        return sys ? sys.id : null;
    }

    // ---- the feeder ---------------------------------------------------------
    //
    // FEEDERS (owner rulings, 2026-10-21): the cable that powers a distro,
    // set per distro behind its gear and listed on the pull sheet.
    //   * A length (blank prints a "no length" row, the way a multi does)
    //     and where it is FED FROM: the service - the distro's own, or the
    //     house when it is on none; distros sharing a service each run
    //     their own cams from it - or another distro (cam thru, a daisy
    //     chain from that distro).
    //   * The row follows the distro's INPUT: a cam input is ONE row per
    //     set, "400 A cam set", its length, qty 1, "5-wire" in Notes; any
    //     other input is "<input> power in" ("L21-30 power in", "Powerlock
    //     400 A power in"); a distro with no input picked is "Feeder" on
    //     paper (owner, 2026-12-15) and "Power in" in the app's own words.
    //     It is pulled where the distro sits, under the distro's name, and is on
    //     the distro's own pull list in the binder.
    //   * Its length is written from the show's cable stock ('feeder',
    //     app-cable-units.js).
    // Stored on the distro, only once somebody sets it:
    //     distro['feeder'] -> { ft?: number, from?: '<distro id>' }
    // no `from` is the service. A `from` naming no distro (it was removed)
    // or the distro itself reads as the service; the server's funnel
    // (app.py _normalize_services) clears it.

    // The distro's feeder as read: { ft (null for none), from (the feeding
    // distro, or null for the service), service (its service, or null),
    // input (its input record, or null), stored (whether it has one) }.
    distroFeeder(d) {
        const rec = d && d.feeder && typeof d.feeder === 'object' ? d.feeder : null;
        const all = typeof this.getDistros === 'function' ? this.getDistros() : [];
        const from = rec && rec.from && rec.from !== d.id ? all.find(x => x.id === rec.from) || null : null;
        const input = d && d.input && typeof this.distroInputs === 'function'
            ? this.distroInputs().find(i => i.id === d.input) || null : null;
        return {
            ft: rec ? this.parseCableLength(rec.ft) : null,
            from,
            service: this.distroService(d),
            input,
            stored: !!rec,
        };
    }

    // The feeder's type and the note it carries, from the distro's input.
    // `paper`: the pull sheet's word for it, where that is another.
    feederTypeOf(d) {
        const input = this.distroFeeder(d).input;
        if (input && /^cam\d+$/.test(input.id)) {
            const words = _t('{input} cam set', { input: input.name });
            return { words, bare: words, notes: _t('5-wire'), cam: true };
        }
        if (input) {
            return { words: _t('{input} power in', { input: input.name }), bare: input.name, notes: '', cam: false };
        }
        return { words: _t('Power in'), bare: '', paper: _t('Feeder'), notes: '', cam: false };
    }

    // The feeder's pull-sheet row (buildPullList lands it where the
    // distro sits): { type, length, qty: 1, label, notes, side }, the
    // stock pieces riding along for the sheet to count.
    pullFeederRow(d) {
        if (!d) return null;
        const f = this.distroFeeder(d);
        const t = this.feederTypeOf(d);
        const cell = this.pullCableLength(f.ft, 'feeder');
        const words = () => { const w = this.feederTypeOf(d); return w.paper || w.words; };
        const r = { type: this.pullType(words), length: cell.text, qty: 1, label: this.distroLabel(d),
                    notes: [t.notes, f.ft ? '' : _t('no length')].filter(Boolean).join(' · '),
                    side: 'power' };
        if (cell.pieces) r._pieces = cell.pieces.slice();
        return r;
    }

    // Where the feeder comes from, as the binder says it: the feeding
    // distro ("SR, cam thru"), the service's label, or null for the house.
    feederSourceText(d) {
        const f = this.distroFeeder(d);
        // "thru", the word the tray, the ⚙ and the service card use for a
        // distro powered from another; "daisy chain" said the same thing.
        if (f.from) return this.feederTypeOf(d).cam ? _t('{distro}, cam thru', { distro: this.distroLabel(f.from) })
            : _t('{distro}, thru', { distro: this.distroLabel(f.from) });
        return f.service ? this.serviceLabel(f.service) : null;
    }

    // The feeder in a few words: "400 A cam set 100'" ("... no length").
    // `bare` for a line already headed Power in: "L21-30 50'", "50'".
    feederText(d, bare = false) {
        const f = this.distroFeeder(d);
        const t = this.feederTypeOf(d);
        const cable = bare ? t.bare : t.words;
        if (f.ft) return [cable, this.cableStockText(f.ft, 'feeder')].filter(Boolean).join(' ');
        return cable ? _t('{cable}, no length', { cable }) : _t('no length');
    }

    // The distros `d` can be fed from: every other distro of the same
    // system whose own chain of feeders does not lead back to `d`.
    feederSources(d) {
        // Both resolve to one system (2026-10-22): an old record saved as
        // {voltage, phase} only is read through the same migration as
        // everywhere else, and one whose system is unknown feeds, and is
        // fed thru, nothing.
        const mine = this._distroSystemId(d);
        const all = (typeof this.getDistros === 'function' ? this.getDistros() : [])
            .filter(x => mine && this._distroSystemId(x) === mine);
        const feeds = (x, seen = new Set()) => {
            for (let cur = x; cur && !seen.has(cur.id); ) {
                if (cur.id === d.id) return true;
                seen.add(cur.id);
                const f = cur.feeder && cur.feeder.from;
                cur = f ? all.find(y => y.id === f) : null;
            }
            return false;
        };
        return all.filter(x => x.id !== d.id && !feeds(x));
    }

    // Set the feeder: `patch` { ft?, from? } - a blank length forgets it,
    // `from` null (or 'service') is the service. One 'Set Distro Feed'
    // entry when something changed; a feeder emptied of both forgets the
    // key, so an untouched distro saves as it always did. Returns whether
    // it changed.
    // A length in the other unit ("30m" in a feet show) is converted and
    // said; text that is no length at all is refused, saying so, and the
    // length that was there stays (2026-10-21). A `from` whose service is
    // not the one this distro - or a distro fed thru it - is on is
    // refused the same way.
    setDistroFeeder(distroId, patch = {}) {
        const d = (typeof this.getDistros === 'function' ? this.getDistros() : []).find(x => x.id === distroId);
        if (!d || !patch) return false;
        const before = JSON.stringify(d.feeder || null);
        const next = { ...(d.feeder && typeof d.feeder === 'object' ? d.feeder : {}) };
        if (patch.ft !== undefined) {
            const read = this.readTypedLength(patch.ft, 'power in cable');
            if (!read.ok) return false;
            if (read.n === null) delete next.ft; else next.ft = read.n;
        }
        if (patch.from !== undefined) {
            const id = patch.from && patch.from !== 'service' ? String(patch.from) : null;
            const src = id ? this.feederSources(d).find(x => x.id === id) : null;
            if (src) {
                if (this._feederRefusal(d, src)) {
                    this._sayServiceRefusal(() => this._feederRefusal(d, src));
                    return false;
                }
                next.from = id;
            } else {
                delete next.from;
            }
        }
        if (Object.keys(next).length) d.feeder = next; else delete d.feeder;
        if (JSON.stringify(d.feeder || null) === before) return false;
        this.saveState('Set Distro Power In');
        this._persistDistros();
        return true;
    }

    // Why `d` cannot be fed thru `src`, or null: the service `src` draws
    // from must be the one `d` - and every distro fed thru `d` - is on,
    // where they are on one.
    _feederRefusal(d, src) {
        const up = this.distroService(src) || this._feedUpstreamService(src);
        if (!up) return null;
        for (const x of [d, ...this._feedDownstream(d)]) {
            const xs = this.distroService(x);
            if (xs && xs.id !== up.id) {
                const say = { distro: this.distroLabel(x), via: this.distroLabel(d), service: xs.name || xs.id,
                              source: this.distroLabel(src), other: up.name || up.id };
                return x === d
                    ? _t("{distro} is on {service} and {source} draws from {other}. A distro powered thru another counts on that distro's service: "
                        + 'take {distro} off {service} first.', say)
                    : _t("{distro} (powered thru {via}) is on {service} and {source} draws from {other}. A distro powered thru another counts on that "
                        + "distro's service: take {distro} off {service} first.", say);
            }
        }
        return null;
    }

    // The distro gear's FEEDER row: its length and where it is fed from.
    _buildDistroFeederRow(d, wrap) {
        const r = this._distroGearRow();
        r.classList.add('hw-pop-supply', 'hw-pop-feeder');
        r.appendChild(this._distroGearCap(_t('Power in')));
        const t = this.feederTypeOf(d);
        const len = document.createElement('input');
        len.type = 'text';
        len.className = 'hw-pop-feeder-ft';
        len.dataset.lrdField = `distro-feeder-ft-${d.id}`;
        len.value = d.feeder && d.feeder.ft != null ? String(d.feeder.ft) : '';
        len.placeholder = this.cableUnit() === 'm' ? '30' : '100';
        len.style.width = '56px';
        // mid-sentence the bare "Power in" reads lower case; "L21-30 power
        // in" as is
        len.title = (this.distroFeeder(d).input ? _t("The length of this distro's {cable}, in {unit}. It goes on the pull sheet where the distro sits; blank lists it with no length.",
                 { cable: t.words, unit: this.cableUnitWord() })
            : _t("The length of this distro's power in, in {unit}. It goes on the pull sheet where the distro sits; blank lists it with no length.",
                 { unit: this.cableUnitWord() }))
            + this.cableStockHint(d.feeder && d.feeder.ft, 'feeder');
        len.addEventListener('change', () => {
            this.setDistroFeeder(d.id, { ft: len.value });
            // what is stored now: a refused entry goes back to the length
            // that stayed, a converted one reads in the show's unit
            const live = (this.getDistros() || []).find(x => x.id === d.id);
            len.value = live && live.feeder && live.feeder.ft != null ? String(live.feeder.ft) : '';
            if (typeof this.renderHardwareDock === 'function') this.renderHardwareDock();
        });
        r.appendChild(len);
        const unit = document.createElement('small');
        unit.textContent = this.cableUnitAbbr();
        unit.style.color = 'var(--ps-faint, #969696)';
        r.appendChild(unit);
        const sel = document.createElement('select');
        sel.className = 'info-select';
        sel.dataset.lrdField = `distro-feeder-from-${d.id}`;
        sel.style.flex = '1 1 0';
        sel.style.minWidth = '0';
        sel.title = _t('Where the power in comes from: the service (each distro on a service runs its own power in from it), '
            + "or another distro of the same system it is powered thru. Its load then counts on that distro's service.");
        const f = this.distroFeeder(d);
        const svc = document.createElement('option');
        svc.value = '';
        // no service to name: it says so rather than "from the service"
        svc.textContent = f.service ? _t('from {service}', { service: f.service.name || f.service.id }) : _t('Powered from: none');
        if (!f.from) svc.selected = true;
        sel.appendChild(svc);
        this.feederSources(d).forEach(x => {
            const opt = document.createElement('option');
            opt.value = x.id;
            opt.textContent = _t('thru {distro}', { distro: this.distroLabel(x) });
            if (f.from && f.from.id === x.id) opt.selected = true;
            sel.appendChild(opt);
        });
        sel.addEventListener('change', () => {
            this.setDistroFeeder(d.id, { from: sel.value || null });
            if (typeof this.renderHardwareDock === 'function') this.renderHardwareDock();
        });
        r.appendChild(sel);
        wrap.appendChild(r);
    }

    // ---- the checks ----------------------------------------------------------

    // One record per service, off the distros' own roll-up (getDistroLoads)
    // - never a second walk of the circuits:
    //   { id, name, label, ratingA, system, limitA, limitPct, main100,
    //     distros: [{ distro, thru, load }], ratingSum (the distros
    //     plugged into it, not those powered thru them), ratingsOver,
    //     watts, amps, legs, worstLeg, imbalancePct, pct, over }
    // A leg's load is its distros' figures for that leg ADDED, the way the
    // owner reads them off the headers (rulings 3a) - on the safe side of
    // the phasor sum where line-to-line and line-to-neutral distros share
    // a service, and the very sum where they do not. `legs` has the shape
    // a distro's has, so the LEGS line and the binder's Load line read a
    // service exactly as they read a distro.
    getServiceLoads() {
        const services = this.getServices();
        if (!services.length) return [];
        const loads = typeof this.getDistroLoads === 'function' ? this.getDistroLoads() : [];
        // Screens planned by average count at their average in the
        // distros' loads (owner, 2026-12-17), so a service sums the same;
        // the service at max, off its distros' own at-max figures, rides
        // along as `max` for the hover and the log (_attachLoadMax).
        const maxLoads = loads.some(L => L && L.max)
            ? loads.map(L => (L && L.max ? { ...L, ...L.max, max: null } : L)) : null;
        return services.map(s => {
            const rec = this._serviceLoad(s, loads);
            if (maxLoads && typeof this._attachLoadMax === 'function') {
                this._attachLoadMax(rec, this._serviceLoad(s, maxLoads));
            }
            return rec;
        });
    }

    _serviceLoad(s, loads) {
        const names = this.distroLegNames(s);
        // its distros and every distro fed thru one of them (thru loads):
        // each distro's own load once, `thru` naming the distro it is fed
        // thru
        const rows = this.serviceFedDistros(s.id).map(({ distro: d, thru }) => ({
            distro: d, thru, load: (loads || []).find(x => x.id === d.id) || null,
        }));
        const rating = Number(s.ratingA) || 0;
        const rule = this.distroMainLimit(s);
        const limit = rating > 0 ? rule.limitA : 0;
        const past = (a) => limit > 0 && a > limit + 1e-9;
        const watts = rows.reduce((t, r) => t + ((r.load && r.load.watts) || 0), 0);
        let amps = rows.reduce((t, r) => t + ((r.load && r.load.amps) || 0), 0);
        // the balanced 3φ figure, its distros' own added (getDistroLoads
        // amps3); null where one has none
        const amps3 = rows.every(r => !r.load || r.load.amps3 != null)
            ? rows.reduce((t, r) => t + ((r.load && r.load.amps3) || 0), 0) : null;
        let legs = null;
        let imbalancePct = 0;
        if (names.length) {
            const one = (k) => {
                let a = 0;
                let w = 0;
                for (const r of rows) {
                    const L = r.load && r.load.legs && r.load.legs[k];
                    if (L) { a += L.amps || 0; w += L.watts || 0; }
                }
                return { watts: w, amps: a, pct: rating > 0 ? (a / rating) * 100 : 0, over: past(a) };
            };
            legs = { X: one('X'), Y: one('Y'), Z: one('Z') };
            const legAmps = names.map(k => legs[k].amps);
            const avg = legAmps.reduce((t, x) => t + x, 0) / legAmps.length;
            // NEMA-style, as a distro's: max deviation from the average.
            imbalancePct = avg > 0
                ? (Math.max(...legAmps.map(x => Math.abs(x - avg))) / avg) * 100 : 0;
            legs.names = names.slice();
            legs.labels = names.map(k => this.distroLegLabel(s, k));
            legs.avgAmps = avg;
            legs.worstAmps = Math.max(...legAmps);
            legs.worst = names[legAmps.indexOf(legs.worstAmps)];
            legs.over = past(legs.worstAmps);
            amps = legs.worstAmps;
        }
        // The ratings on the service are the distros plugged INTO it. A
        // distro powered thru another draws thru that distro's rating, not
        // beside it: its load counts on the service above, its rating does
        // not (QA 1.6.0-beta.4, "800 A on 400 A" for SL with SR thru it).
        // A distro with nothing connected is skipped, as the binder's
        // Service sheet skips it; anything connected counts (the owner,
        // 2026-11-03: the tray read 430 A where the binder read 400 A).
        const ratingSum = rows.filter(r => !r.thru && this._distroConnected(r.distro))
            .reduce((t, r) => t + (Number(r.distro.ratingA) || 0), 0);
        return {
            id: s.id, name: s.name || s.id, label: this.serviceLabel(s),
            ratingA: rating, system: s.system || null,
            limitA: limit, limitPct: rule.pct, main100: !!rule.main100,
            distros: rows, ratingSum,
            ratingsOver: rating > 0 && ratingSum > rating + 1e-9,
            watts, amps, amps3, legs, worstLeg: legs ? legs.worst : null, imbalancePct,
            pct: rating > 0 ? (amps / rating) * 100 : 0,
            over: past(amps),
            // a service has no Accept overload: its OVER always reads red
            overloadAccepted: false,
        };
    }

    // ---- the card in the tray ------------------------------------------------

    // The services strip across the top of the Power view's tray, above the
    // distro columns: one card per service. Its warnings join the strip's.
    // Nothing at all for a show with no services.
    _dockRenderServices(host) {
        const services = this.getServices();
        if (!services.length) return;
        const loads = this.getServiceLoads();
        const strip = document.createElement('div');
        // one full-width row of the tray grid (_dockMasonry, style.css)
        strip.className = 'hw-dock-services hw-dock-span-all';
        services.forEach(s => {
            const load = loads.find(x => x.id === s.id);
            strip.appendChild(this._dockBuildService(s, load));
            this._dockServiceWarnings(s, load);
        });
        host.appendChild(strip);
    }

    _dockServiceWarnings(s, load) {
        if (!load || !this._dockPowerWarnings) return;
        // "HOUSE service", but a name that already says it - the default
        // "SERVICE 1" - is not followed by the word again (QA
        // 1.6.0-beta.4: "SERVICE 1 service (400 A)").
        const raw = s.name || s.id;
        const named = /\bservice\b/i.test(String(raw));
        const name = named ? raw : _t('{name} service', { name: raw });
        // The log's line when the service goes over its limit or comes
        // back under it (2026-11-19): once a change, never per render.
        // Screens planned by average count at their average (owner,
        // 2026-12-17): the line gives the figure at max beside it.
        const atMax = load.max && Math.abs(load.max.amps - load.amps) >= 0.05 ? load.max : null;
        sendClientLogOnChange(`service-load:${s.id}`, !!load.over, 'service_load_warning', (first) => (
            first && !load.over ? null : {
                service: String(raw), over: !!load.over, amps: Math.round(load.amps * 10) / 10,
                limitA: load.limitA, worstLeg: load.worstLeg || null,
                ...(atMax ? { ampsMax: Math.round(atMax.amps * 10) / 10, worstLegMax: atMax.worstLeg || null,
                              overMax: !!atMax.over } : {}),
            }), {
            area: 'distro', level: load.over ? 'warn' : 'info',
            msg: `${named ? raw : `${raw} service`}: ${load.amps.toFixed(1)} A of ${+Number(load.limitA).toFixed(1)} A`
                + (atMax ? ` (${atMax.amps.toFixed(1)} A at max)` : '')
                + (load.over ? ', OVER' : ', back within its limit'),
        });
        if (load.over) {
            const leg = load.legs && load.worstLeg ? this.distroLegLabel(s, load.worstLeg) : '';
            const note = this.distroMainLimitNote(this.distroMainLimit(s));
            const maxText = typeof this.loadAtMaxText === 'function' ? this.loadAtMaxText(load, s) : '';
            const say = { name, leg, amps: load.amps.toFixed(1), limit: +load.limitA.toFixed(1), note, pct: Math.round(load.pct) };
            this._dockPowerWarnings.push({
                text: leg
                    ? (note ? _t('{name}: worst leg {leg} {amps} A / {limit} A ({note}, continuous), OVER', say)
                        : _t('{name}: worst leg {leg} {amps} A / {limit} A ({pct}%), OVER', say))
                    : (note ? _t('{name}: {amps} A / {limit} A ({note}, continuous), OVER', say)
                        : _t('{name}: {amps} A / {limit} A ({pct}%), OVER', say)),
                ...(maxText ? { title: maxText } : {}),
            });
        }
        // The distros' ratings added up past the service are no warning
        // (the owner, 2026-11-03: "a 400 and 200 amp distro connected to a
        // 400 amp service that are only using 300 amps isn't a big deal"):
        // the load against the service's limit, above, is what is checked.
        // The sum stays a plain fact on the card (_dockServiceFeeds).
    }

    // Is anything connected to distro `d`: a multi or circuit on it (any
    // screen), another distro powered thru it, or its power in set. The
    // binder's _bDistroPrints without its hidden-screen rule (a hidden
    // screen is off the paperwork, still on the distro).
    _distroConnected(d) {
        if (!d) return false;
        const id = String(d.id);
        if (d.feeder && typeof d.feeder === 'object') return true;
        if (this.getDistros().some(x => x && x.feeder && typeof x.feeder === 'object'
                && x.feeder.from != null && String(x.feeder.from) === id
                && String(x.id) !== id)) return true;
        for (const members of this._distroMultiNumbers(d.id).values()) {
            if ((members || []).length) return true;
        }
        return false;
    }

    _dockBuildService(s, load) {
        const card = document.createElement('div');
        card.className = 'hw-dock-service';
        card.dataset.lrdService = s.id;
        card.dataset.hwdock = `service-${s.id}`;
        card.title = _t("{service}: the house power these distros draw from. Drag a distro's header bar here to put it on this service. "
            + 'The ⚙ sets its rating and system and takes distros off.', { service: s.name || s.id });
        const head = document.createElement('div');
        head.className = 'hw-dock-svc-head';
        const tag = document.createElement('span');
        tag.className = 'hw-dock-svc-tag';
        tag.textContent = _t('SERVICE');
        head.appendChild(tag);
        head.appendChild(this._dockHeadName({
            value: s.name,
            placeholder: _t('service'),
            key: `service-name-${s.id}`,
            title: _t('Name this service, like House or Generator A.'),
            onCommit: (val) => {
                this.updateService(s.id, { name: val }, 'Rename Service');
                this.renderHardwareDock();
            },
        }));
        const size = document.createElement('span');
        size.className = 'hw-dock-svc-size';
        size.textContent = this.serviceSizeText(s);
        head.appendChild(size);
        if (load) this._dockServiceGlance(head, s, load);
        const gear = document.createElement('button');
        gear.className = 'hw-dock-gear';
        gear.textContent = '⚙';
        gear.title = _t('Configure this service: rating, system, 100% rated, the distros on it, remove.');
        gear.dataset.hwpop = `service-${s.id}`;
        gear.dataset.lrdField = `hwgear-service-${s.id}`;
        gear.addEventListener('click', (e) => {
            e.stopPropagation();
            this._hwPopoverToggle(gear, `service-${s.id}`, () => {
                const live = this.serviceById(s.id);
                return live ? this._buildServiceGearContent(live) : null;
            });
        });
        head.appendChild(gear);
        card.appendChild(head);
        const legs = load && load.distros.length ? this._dockDistroLegsLine(load) : null;
        if (legs) {
            const atMax = typeof this.loadLegsAtMaxText === 'function' ? this.loadLegsAtMaxText(load, s) : '';
            legs.title = _t("Each leg is its distros' loads on that leg added together, read against the service. "
                + 'Imbalance is NEMA-style: max deviation from the average, across every distro on the service.') + (atMax ? ` ${atMax}` : '');
            card.appendChild(legs);
        }
        card.appendChild(this._dockServiceFeeds(s, load));
        return card;
    }

    // The busiest leg against the service's continuous limit, the way a
    // distro header reads it: "412.0/480 A", "· 80% of 600 A", OVER, and a
    // bar filled against the rating.
    _dockServiceGlance(head, s, load) {
        const rule = this.distroMainLimit(s);
        const limit = load.limitA > 0 ? load.limitA : load.ratingA;
        const note = this.distroMainLimitNote(rule);
        const say = { amps: load.amps.toFixed(1), limit: +limit.toFixed(1), note };
        const title = (note
            ? _t('Busiest leg {amps} A of a {limit} A limit, {note}: a show load is continuous. Check 100% rated behind the ⚙ if the service is.', say)
            : rule.main100 ? _t('Busiest leg {amps} A of a {limit} A limit. The service is 100% rated.', say)
                : _t('Busiest leg {amps} A of a {limit} A limit, the rating.', say))
            // the figure at max where screens planned by average count at
            // their average (owner, 2026-12-17): no mark, the max here
            + (typeof this.loadAtMaxText === 'function' && this.loadAtMaxText(load, s)
                ? ` ${this.loadAtMaxText(load, s)}` : '');
        const use = document.createElement('span');
        use.className = 'hw-dock-unit-use' + (load.over ? ' hw-dock-unit-use-over' : '');
        use.textContent = `${load.amps.toFixed(1)}/${+limit.toFixed(1)} A`;
        use.title = title;
        head.appendChild(use);
        if (note) {
            const lim = document.createElement('span');
            lim.className = 'hw-dock-unit-lim';
            lim.textContent = `· ${note}`;
            lim.title = title;
            head.appendChild(lim);
        }
        if (load.over) {
            const flag = document.createElement('span');
            flag.className = 'hw-dock-unit-flag';
            flag.textContent = _t('OVER');
            flag.title = _t("The busiest leg is past the service's limit.");
            head.appendChild(flag);
        }
        const bar = document.createElement('span');
        bar.className = 'hw-dock-headbar';
        const meat = document.createElement('i');
        if (load.over) meat.className = 'hw-dock-bar-over';
        meat.style.width = `${Math.min(Math.max(load.ratingA > 0 ? load.amps / load.ratingA : 0, 0), 1) * 100}%`;
        bar.appendChild(meat);
        head.appendChild(bar);
    }

    // The FEEDS line: one chip per distro on the service with its rating,
    // then the ratings of the connected ones added up beside the
    // service's own.
    _dockServiceFeeds(s, load) {
        const row = document.createElement('div');
        row.className = 'hw-dock-svc-feeds';
        const cap = document.createElement('span');
        cap.className = 'hw-dock-legs-cap';
        cap.textContent = _t('POWERS');
        row.appendChild(cap);
        const rows = load ? load.distros : [];
        if (!rows.length) {
            const empty = document.createElement('span');
            empty.className = 'hw-dock-svc-empty';
            empty.textContent = _t("Drag a distro's header bar here.");
            row.appendChild(empty);
            return row;
        }
        rows.forEach(({ distro: d, thru, load: dl }) => {
            const chip = document.createElement('span');
            chip.className = 'hw-dock-svc-chip';
            chip.dataset.lrdSvcDistro = d.id;
            const rated = { distro: this.distroLabel(d), amps: +(Number(d.ratingA) || 0).toFixed(1) };
            const idle = !thru && !this._distroConnected(d);
            chip.textContent = thru ? _t('{distro} {amps} A thru {source}', { ...rated, source: this.distroLabel(thru) })
                : idle ? _t('{distro} {amps} A · nothing connected', rated) : `${rated.distro} ${rated.amps} A`;
            // A distro others are powered thru says what its power in
            // carries, plainly (owner, 2026-11-11): "Feeds D2: 99.9 A per
            // leg on an 80 A limit", red past it.
            if (dl && dl.thru && typeof this.distroThruText === 'function') {
                chip.textContent += ` · ${this.distroThruText(dl)}`;
                chip.dataset.lrdSvcThruTotal = d.id;
                if (dl.thru.over) {
                    chip.classList.add(dl.overloadAccepted ? 'hw-dock-thru-accepted' : 'hw-dock-thru-over');
                }
            }
            if (thru) {
                chip.dataset.lrdSvcThru = thru.id;
                chip.title = _t("{distro} is powered thru {source}: its load counts on this service, not on that distro's legs.",
                    { distro: rated.distro, source: this.distroLabel(thru) });
            } else if (idle) {
                // Still on the service (it can be plugged into), but a
                // service counts only the distros with something connected
                // (the owner, 2026-11-03), as the sum beside it and the
                // binder's Service sheet do: muted, and saying why.
                chip.classList.add('hw-dock-svc-chip-idle');
                chip.dataset.lrdSvcIdle = '1';
                chip.title = _t('Nothing is connected to {distro}, so this service does not count it.', { distro: rated.distro });
            }
            row.appendChild(chip);
        });
        // A plain fact, never amber: the ratings past the service are no
        // problem while the load is under its limit (owner, 2026-11-03).
        const sum = document.createElement('span');
        sum.className = 'hw-dock-svc-sum';
        sum.textContent = _t('ratings {sum} A on {rating} A', { sum: +load.ratingSum.toFixed(1), rating: +load.ratingA.toFixed(1) });
        sum.title = _t('The ratings of the distros connected here, added up. The load is what is '
            + "held to the service's limit, leg by leg.");
        row.appendChild(sum);
        return row;
    }

    // The service card's ⚙: system, rating per leg, 100% rated, the
    // distros on it (each with Take off), and Remove service. Every field
    // one history entry, through updateService.
    _buildServiceGearContent(s) {
        const wrap = document.createElement('div');
        const heading = document.createElement('div');
        heading.className = 'hw-pop-heading';
        heading.textContent = s.name || _t('service');
        wrap.appendChild(heading);
        const cap = (t) => this._distroGearCap(t);
        const done = () => this.renderHardwareDock();

        const r1 = this._distroGearRow();
        r1.classList.add('hw-pop-supply');
        r1.appendChild(cap(_t('System')));
        const sel = document.createElement('select');
        sel.className = 'info-select';
        sel.dataset.lrdField = `service-system-${s.id}`;
        sel.title = _t("The service's system. Only distros of the same system go on it.");
        this.distroSystems().forEach(sys => {
            const opt = document.createElement('option');
            opt.value = sys.id;
            opt.textContent = sys.name;
            if (sys.id === s.system) opt.selected = true;
            sel.appendChild(opt);
        });
        sel.addEventListener('change', () => {
            this.updateService(s.id, { system: sel.value }, 'Set Service System');
            done();
        });
        r1.appendChild(sel);
        wrap.appendChild(r1);

        const r2 = this._distroGearRow();
        r2.classList.add('hw-pop-supply');
        r2.appendChild(cap(_t('Rating')));
        const rate = document.createElement('input');
        rate.type = 'number';
        rate.min = '1';
        rate.value = s.ratingA;
        rate.style.width = '64px';
        rate.dataset.lrdField = `service-rating-${s.id}`;
        rate.title = _t("The service's rating per leg in amps. Its distros' leg loads added up are read against it.");
        rate.addEventListener('change', () => {
            this.updateService(s.id, { ratingA: rate.value }, 'Set Service Rating');
            done();
        });
        r2.appendChild(rate);
        const per = document.createElement('small');
        per.textContent = _t('A per leg');
        per.style.color = 'var(--ps-faint, #969696)';
        r2.appendChild(per);
        wrap.appendChild(r2);

        if (this.distroMainLimit(s).us) {
            const r3 = this._distroGearRow();
            const lab = document.createElement('label');
            lab.className = 'hw-pop-check';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = !!s.main100;
            cb.dataset.lrdField = `service-main100-${s.id}`;
            cb.addEventListener('change', () => {
                this.updateService(s.id, { main100: cb.checked }, 'Set Service 100% Rated');
                done();
            });
            lab.appendChild(cb);
            lab.appendChild(document.createTextNode(_t('100% rated')));
            lab.title = _t("Off: the busiest leg is held to 80% of the rating per leg, the way a distro's main is (a show load is continuous). "
                + 'On: the service carries its full rating.');
            r3.appendChild(lab);
            wrap.appendChild(r3);
        }

        const list = document.createElement('div');
        list.className = 'hw-pop-svc-list';
        const listCap = this._distroGearRow();
        listCap.appendChild(cap(_t('Distros on it')));
        list.appendChild(listCap);
        const on = this.serviceDistros(s.id);
        if (!on.length) {
            const hint = document.createElement('div');
            hint.className = 'hw-pop-outs-hint';
            hint.textContent = _t("None yet. Drag a distro's header bar onto the card, or pick this service behind the distro's ⚙.");
            list.appendChild(hint);
        }
        on.forEach(d => {
            const r = this._distroGearRow();
            r.classList.add('hw-pop-svc-row');
            const name = document.createElement('span');
            name.className = 'hw-pop-svc-name';
            name.textContent = `${this.distroLabel(d)} · ${+(Number(d.ratingA) || 0).toFixed(1)} A`;
            r.appendChild(name);
            const off = document.createElement('button');
            off.className = 'btn';
            off.textContent = _t('Take off');
            off.dataset.lrdField = `service-off-${s.id}-${d.id}`;
            off.title = _t('Take {distro} off {service}. Undo puts it back.', { distro: this.distroLabel(d), service: s.name || s.id });
            off.addEventListener('click', () => {
                this.setDistroService(d.id, null);
                done();
            });
            r.appendChild(off);
            list.appendChild(r);
        });
        // the distros fed thru one on it count here too; they come off by
        // their own feeder, so no Take off
        this.serviceFedDistros(s.id).filter(x => !on.includes(x.distro)).forEach(({ distro: d, thru }) => {
            const r = this._distroGearRow();
            r.classList.add('hw-pop-svc-row');
            const name = document.createElement('span');
            name.className = 'hw-pop-svc-name';
            name.dataset.lrdSvcThru = d.id;
            const say = { distro: this.distroLabel(d), amps: +(Number(d.ratingA) || 0).toFixed(1),
                          source: thru ? this.distroLabel(thru) : _t('a distro on it') };
            name.textContent = thru ? _t('{distro} · {amps} A · thru {source}', say) : `${say.distro} · ${say.amps} A`;
            name.title = _t('{distro} is powered thru {source}: its load counts on this service. Its power in, behind its ⚙, changes that.', say);
            r.appendChild(name);
            list.appendChild(r);
        });
        wrap.appendChild(list);

        const remove = document.createElement('button');
        remove.className = 'btn hw-pop-remove';
        remove.textContent = _t('Remove service');
        remove.title = _t('Remove this service. Its distros come off it and stay in the tray; undo puts it back.');
        remove.dataset.lrdField = `service-del-${s.id}`;
        remove.addEventListener('click', () => {
            if (typeof this._hwPopoverClose === 'function') this._hwPopoverClose();
            this.removeService(s.id);
            done();
        });
        wrap.appendChild(remove);
        return wrap;
    }

    // The distro gear's SERVICE row: None, or one of the show's services.
    // Shown once the show has a service (a show with none reads as it
    // always did). A pick of another system is refused, saying why, and
    // the rebuilt popover shows the distro where it still is.
    _buildDistroServiceRow(d, wrap) {
        const services = this.getServices();
        if (!services.length && !d.serviceId) return;
        const r = this._distroGearRow();
        r.classList.add('hw-pop-supply');
        r.appendChild(this._distroGearCap(_t('Service')));
        const sel = document.createElement('select');
        sel.className = 'info-select';
        sel.dataset.lrdField = `distro-service-${d.id}`;
        sel.title = _t("The service this distro is powered from. Only a service of the distro's own system takes it.");
        const cur = this.distroService(d);
        const none = document.createElement('option');
        none.value = '';
        none.textContent = _t('None');
        if (!cur) none.selected = true;
        sel.appendChild(none);
        services.forEach(s => {
            const opt = document.createElement('option');
            opt.value = s.id;
            opt.textContent = this.serviceLabel(s);
            if (cur && cur.id === s.id) opt.selected = true;
            sel.appendChild(opt);
        });
        sel.addEventListener('change', () => {
            this.setDistroService(d.id, sel.value || null);
            this.renderHardwareDock();
        });
        r.appendChild(sel);
        wrap.appendChild(r);
    }

    // The Service card under a point, by its rectangle - a distro dragged
    // over it is the "put it on" gesture (app-dock-drag.js _dockHitTest).
    _dockServiceAt(ev) {
        for (const el of document.querySelectorAll('#hardware-dock-body [data-lrd-service]')) {
            const r = el.getBoundingClientRect();
            if (r.width && ev.clientX >= r.left && ev.clientX <= r.right
                    && ev.clientY >= r.top && ev.clientY <= r.bottom) {
                return el.dataset.lrdService;
            }
        }
        return null;
    }

    // The card a distro drag hovers lights up - accent where the drop
    // takes, red where it would be refused. Null clears every card.
    _dockMarkServiceDrop(target, payload) {
        const want = target && target.kind === 'service' ? target.serviceId : null;
        let refused = false;
        if (want && payload && payload.type === 'distro') {
            const d = (typeof this.getDistros === 'function' ? this.getDistros() : [])
                .find(x => x.id === payload.distroId);
            const s = this.serviceById(want);
            refused = !d || !s || !!this._serviceRefusal(d, s);
        }
        document.querySelectorAll('#hardware-dock-body [data-lrd-service]').forEach(el => {
            const on = el.dataset.lrdService === want;
            el.classList.toggle('hw-dock-svc-drop', on && !refused);
            el.classList.toggle('hw-dock-svc-drop-no', on && refused);
        });
    }
}

for (const k of Object.getOwnPropertyNames(_Services.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Services.prototype, k));
    }
}
