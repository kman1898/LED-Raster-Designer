// app-naming: the label engine for LEDRasterApp - port labels (processor
// first, then per-layer overrides and templates), the return-label rule,
// multi/circuit naming and shared-soca resolution, circuit letters and
// colors. The label editors' focus-preserving rebuild helpers live here
// with the editors they serve.
import { LEDRasterApp } from './app-core.js';
import { sendClientLogOnChange } from './helpers.js';

// The naming log's wait after the last rebuild, and its longest wait while
// rebuilds never stop (_noteNamingRebuilt).
const NAMING_LOG_MS = 700;
const NAMING_LOG_MAX_MS = 3000;

// The build that first stamped app_version on a saved project, and the
// one whose shipped circuit green replaced the old #79FC4C: a project
// written by this build or later is never migrated away from that green
// (normalizePowerCircuitColors).
const OLD_GREEN_MIGRATED_IN = '1.3.0';

class _Naming {

    // The label this port takes off the processor, or null when it takes none
    // - which is every port of every project that defines no processor.
    //
    // Split out from getPortLabelText only so the label editor can ask the
    // same question without re-deriving it: it needs to know not just what the
    // label is but where it came from, because a box the user can type in that
    // no longer changes the drawing is a trap.
    getProcessorPortLabel(layer, portNum) {
        const onProcessor = this._processorPortLabels
            && this._processorPortLabels[String(layer && layer.id)];
        return (onProcessor && onProcessor[portNum]) || null;
    }

    // The same question for the RETURN end of the same socket. A separate
    // lookup rather than a suffix rule here, because the return label is now
    // resolved where the primary is (resolve_card): a name typed on the
    // return end wins, and only an untyped one derives from the primary
    // (deriveReturnLabel). Same per-frame budget as the primary: two object
    // lookups, nothing resolved.
    getProcessorPortReturnLabel(layer, portNum) {
        const onProcessor = this._processorPortReturnLabels
            && this._processorPortReturnLabels[String(layer && layer.id)];
        return (onProcessor && onProcessor[portNum]) || null;
    }

    // The return end's name when nobody typed one: the primary with its
    // leading P turned into an R, else the primary with an R after it.
    //
    // P is primary and R is redundant - that is what the screen's own
    // templates say (P# out, R# back), and a card named P1 has to read the
    // same way: P1-1 out, R1-1 back, never P1-1R. Case follows the name
    // (p1-1 back as r1-1). The P is a prefix only when what follows it is
    // not a letter - a digit (P1-1), a separator (P-1), or nothing (P); a P
    // that begins a word (PORT-3, PANEL-2, Px) is the first letter of a
    // name and there is nothing to swap. Those, and every primary with no
    // P at all - SR-1, HOUSE-LEFT - keep the R after them, so a drawing
    // already issued with SR-1R prints SR-1R again.
    //
    // The server states this rule in derive_return_label (processor_catalog)
    // and every resolved port arrives with its return already derived; this
    // copy exists for the Processors panel's placeholders, which advertise
    // the rule before a port has a label, and as the frame loop's fallback
    // for an index with no return entry. A test holds the two byte-for-byte.
    deriveReturnLabel(primary) {
        if (!primary) return null;
        const first = primary.charAt(0);
        // ASCII letters only, spelled the same way the server spells it, so
        // the two copies cannot disagree over what counts as a letter.
        const word = /^[A-Za-z]/.test(primary.slice(1, 2));
        if (!word) {
            if (first === 'P') return `R${primary.slice(1)}`;
            if (first === 'p') return `r${primary.slice(1)}`;
        }
        return `${primary}R`;
    }

    // The one place a port's label is decided. The canvas, both label editors
    // and every export come through here, so a rule added here reaches all of
    // them at once - and a second path added anywhere else would print one
    // thing on screen and another on the PDF.
    getPortLabelText(layer, portNum, type) {
        // THE PROCESSOR NAMES ITS OWN PORTS, AND IT WINS OUTRIGHT.
        //
        // A port that is assigned to a sending-card port takes that port's
        // label - the name on the card or the box a tech is standing in front
        // of - and no per-layer override applies to it. That is the point of
        // the Processors panel: the wall labels itself off the machine driving
        // it instead of off a template typed into every screen. The way to
        // change an assigned port's label is to rename the port, or the card,
        // in the Processors panel; both ends of the run take that name.
        //
        // BOTH ENDS, NOT THE SAME TEXT. A redundant loop leaves the socket and
        // comes back to it, so the two ends print at opposite corners of the
        // wall and the drawing is the only thing saying which is which. Two
        // labels reading SR-1 make a backup run impossible to trace, which is
        // the one job the return label has. The return end is nameable in the
        // Processors panel the same way the primary is - the house's backup
        // loom is often labeled off its own series, BU-1 back for SR-1 out -
        // and a typed name arrives here through the return index. With none
        // typed the return is derived from the primary (deriveReturnLabel):
        // P1-1 out, R1-1 back - which is what P1 / R1 said before a
        // processor was naming anything - and SR-1 out, SR-1R back where
        // there is no P to swap.
        //
        // _processorPortLabels and _processorPortReturnLabels are flat
        // layerId -> portNum -> label lookups, rebuilt only when the
        // assignment changes (see _indexAssignmentLabels in
        // app-port-assignment.js). This runs for every port of every screen
        // on every frame, so it must never resolve anything itself.
        const assigned = this.getProcessorPortLabel(layer, portNum);
        if (type === 'return') {
            const assignedReturn = this.getProcessorPortReturnLabel(layer, portNum);
            if (assignedReturn) return assignedReturn;
            if (assigned) return this.deriveReturnLabel(assigned);
        } else if (assigned) {
            return assigned;
        }

        // No processor in the project, or a port that is not on one: exactly
        // what every project did before processors existed, override included.
        // This is the fallback that keeps drawings already issued printing the
        // labels they were issued with.
        const template = type === 'return' ? (layer.portLabelTemplateReturn || 'R#') : (layer.portLabelTemplatePrimary || 'P#');
        const overrides = type === 'return' ? (layer.portLabelOverridesReturn || {}) : (layer.portLabelOverridesPrimary || {});
        if (overrides && overrides[portNum]) return overrides[portNum];
        return template.replace('#', portNum);
    }

    // The template broken into the parts a label is built from:
    // <prefix><number><separator>#<suffix>, e.g. S1-#, S2-#, MULTI3-#.
    // `ok` is false for a template with no multi number in it at all (C#),
    // which has no multi concept to name and falls back to the raw replace.
    _powerTemplateParts(layer) {
        const raw = String((layer && layer.powerLabelTemplate) || 'S1-#');
        const m = raw.match(/^(.*?)(\d+)([^#\d]*)#(.*)$/);
        if (!m) return { ok: false, raw, prefix: '', start: 1, sep: '-', suffix: '' };
        return {
            ok: true, raw,
            prefix: m[1], start: parseInt(m[2], 10) || 1,
            sep: m[3], suffix: m[4],
        };
    }

    // A DERIVED multi name is <base><number> - a distro named SL numbers its
    // multis SL1, SL2, and that shape reads correctly. A base that ITSELF
    // ends in a digit does not: the default distro name is DISTRO 1, and
    // glueing its multis on printed DISTRO 11, DISTRO 12 - unreadable as
    // anything but distros eleven and twelve. So a digit-ending base takes a
    // separator before the number - the same one the screen's label template
    // carries (the '-' of S1-#), so the circuit labels built on top of the
    // name stay in one register: DISTRO 1-1 yields DISTRO 1-1-1..-6.
    // Only derived names come through here. A hand-typed multi name is the
    // user's text and is never reformatted.
    _deriveMultiName(base, number, tpl) {
        const sep = /\d$/.test(base) ? ((tpl && tpl.sep) || '-') : '';
        return `${base}${sep}${number}`;
    }

    // Box `number` of distro `d` in words: the name a multi on it derives
    // ("DISTRO 1-1", "SR1"), the name the paper prints for it
    // (distroBoxLabels). The tray's chips, its refusals and its menus say
    // a box this way too - never the distro's name and the number with a
    // space, "DISTRO 1 1" beside a multi reading DISTRO 1-1 (QA
    // 1.6.0-beta.4).
    distroBoxName(d, number) {
        return this._deriveMultiName(this.distroLabel(d), this._boxNumberText(d, number), null);
    }

    // The number a box's name carries: the leg letters of a Soca two-fer's
    // legs ("2A", "2B", app-soca-twofer.js), else the number.
    _boxNumberText(d, number) {
        return typeof this.distroBoxNumberText === 'function'
            ? this.distroBoxNumberText(d, number) : number;
    }

    // Old projects keyed the per-multi stores - lengths, tail positions,
    // breaker offsets, distro assignments - by the number the SCREEN's own
    // template produced, so `S3-#` stored its multis under 3, 4, 5. That was
    // only safe while the number WAS the identity. It is not any more: a
    // multi's number now comes from the distro it lands on, so keying by it
    // would orphan a multi's length and its tails the moment it was assigned.
    //
    // The stable identity is (layer, socaIndex) - the 1-based ordinal of the
    // multi inside its own screen's circuit plan - exactly as a port is
    // identified by (layerId, index) on the Data tab. The shift back to it is
    // the template's own start digit minus one, which is zero for every
    // project on the default `S1-#`.
    _socaKeyShift(layer) {
        return Math.max(0, this._powerTemplateParts(layer).start - 1);
    }

    // Rekey one layer's per-multi stores onto the stable index, once.
    //
    // The stamp is what makes it once: it rides on the layer through every
    // save path, so a project that has already been rekeyed is never shifted a
    // second time - which on an `S3-#` screen would walk its keys down past 1
    // and delete them.
    migrateSocaKeying(layer) {
        if (!layer || layer.powerSocaKeying === 'index') return false;
        layer.powerSocaKeying = 'index';
        const shift = this._socaKeyShift(layer);
        if (!shift) return false;
        let changed = false;
        for (const field of ['powerSocaDistro', 'powerSocaLengths',
                             'powerSocaPhasePos', 'powerSocaPhaseOffset',
                             'powerSocaNames', 'powerSocaNumber']) {
            const map = layer[field];
            if (!map || typeof map !== 'object') continue;
            const next = {};
            for (const key of Object.keys(map)) {
                const n = parseInt(key, 10);
                // Not a multi number, so not ours to move. Carried across
                // rather than dropped: this pass rewrites the store, and
                // anything it did not understand still has to survive it.
                if (!Number.isFinite(n)) { next[key] = map[key]; continue; }
                const idx = n - shift;
                if (idx >= 1) next[idx] = map[key];
            }
            layer[field] = next;
            changed = true;
        }
        return changed;
    }

    // What a multi is CALLED, and which physical tail of its 6-way fan each
    // circuit lands on - for the whole show, prepared once.
    //
    // It is show-wide because a multi's number is: numbering runs per distro,
    // over every screen, in layer-list order BOTTOM UP - which is project
    // layer order, the same order the Data tab hands out card ports
    // (_assignmentScreens: "project layer order, untouched"). Numbering per
    // screen is what let two screens both own an S1. Layer order deals a
    // number only once: after that the number is HELD, so no other screen
    // joining, leaving or moving can shift it (ruling 2026-10-16 - see
    // "multi numbers do not shift" below).
    //
    // THE NAME LADDER, top wins, mirroring manual -> box -> card -> processor
    // on the Data tab:
    //   1. an explicit powerLabelOverrides entry - handled by the label
    //      authority itself, because that names one CIRCUIT, not a multi
    //   2. the multi's own name, if somebody typed one
    //   3. the distro's name plus the multi's number under it: two multis on
    //      a distro named SL are SL1 and SL2, so their circuits read SL1-1..6.
    //      A digit-ending distro name gets a separator first (_deriveMultiName):
    //      DISTRO 1's multis are DISTRO 1-1, DISTRO 1-2, never DISTRO 11
    //   4. the screen's powerLabelTemplate prefix plus the number - the
    //      fallback for a multi on no distro. Numbered PER SCREEN from the
    //      template's own number (S1-# -> S1, S2, S3 on every screen that
    //      carries it), never out of a show-wide bucket: uniqueness across
    //      screens is the distro's job, not the template's (ruling
    //      2026-09-03, "SL main starts with 7-1")
    //
    // The circuits a screen is NAMED by. For an automatic screen that is its
    // plan. For a screen in custom mode it is the circuits the user DREW
    // and nothing else - never the automatic requirement screenCircuits
    // offers an unrouted custom screen for the distro roll-ups. That
    // fallback is the right count of cables to order, but as a naming
    // source it is a phantom: on the user's 28-wide wall it is empty (a
    // full row does not fit one circuit) and on a narrower wall it is 52
    // circuits that vanish the moment the first cabinet is clicked. A label
    // read off it named the active circuit by boxes that were never going
    // to exist (user, 2026-09-03: "i dont even have a port drawn and it
    // shows S3-1 but when i draw it changes to 1-1"). An unrouted custom
    // screen has no multis, so it takes no multi numbers and shifts no
    // other screen's - its first drawn circuit opens its first box.
    //
    // A redraw in progress keeps its circuit's place (1.6.0 QA, beta.6). An
    // automatic screen's circuit taken over by Redraw circuit and emptied by
    // Clear Circuit is out of the plan until a cabinet is drawn on it (or
    // Esc hands it back to the walk), so the circuit after it was named by
    // the place the redrawn one still held: Redraw S1-2, Clear Circuit, and
    // circuit 3 read S1-2 beside the redraw's own S1-2 badge until Esc. The
    // circuit being redrawn is counted where it stands, so every other
    // circuit keeps its name while it is drawn again.
    _labelCircuits(layer) {
        if (!layer || typeof this.screenCircuits !== 'function') return [];
        if (this.isCustomPower(layer) && !this.usesCustomCircuits(layer)) return [];
        return this._withHeldRedraw(layer, this.screenCircuits(layer) || []);
    }

    // `circuits` with the circuit an open power redraw holds empty on
    // `layer` put back in its place (an entry with no cabinets).
    _withHeldRedraw(layer, circuits) {
        const ed = this._overrideEditing;
        if (!ed || ed.kind !== 'power' || ed.layerId !== layer.id) return circuits;
        if (this.isCustomPower(layer)) return circuits;
        const num = Number(ed.num);
        if (!Number.isFinite(num) || circuits.some(c => Number(c.num) === num)) return circuits;
        if (typeof this.isRunOverridden !== 'function' || !this.isRunOverridden(layer, 'power', num)) {
            return circuits;
        }
        // A number a Clear Circuits left (app-clear-runs.js) gave its place
        // up when it was cleared: it takes one again with its first cabinet.
        if (typeof this.isClearedRunNum === 'function' && this.isClearedRunNum(layer, 'power', num)) {
            return circuits;
        }
        const at = circuits.findIndex(c => Number(c.num) > num);
        const held = { num, panels: [], layers: [], held: true };
        return at < 0 ? circuits.concat([held])
            : circuits.slice(0, at).concat([held], circuits.slice(at));
    }

    // Cached by layer object for the current render burst and dropped on the
    // next microtask: getPowerCircuitLabel runs for every circuit of every
    // screen on every frame, so it must never walk the show itself.
    // A canvas pass keeps the naming it drew with in its plan memo (canvas.js
    // render), so a pass that only moves the view names every circuit from
    // it again instead of walking the show once more.
    _powerNaming(layer) {
        const memo = this._planMemo;
        if (!this._circuitTailCache) {
            const kept = memo ? memo.get('powerNaming') : null;
            this._circuitTailCache = kept || new Map();
            Promise.resolve().then(() => { this._circuitTailCache = null; });
        }
        if (memo && !memo.has('powerNaming')) memo.set('powerNaming', this._circuitTailCache);
        let entry = this._circuitTailCache.get(layer);
        if (entry) return entry;
        this._noteNamingRebuilt();
        // A miss rebuilds the WHOLE show, not this layer: one screen's numbers
        // depend on every screen before it, so there is no such thing as
        // naming one of them on its own.
        const screens = ((this.project && this.project.layers) || [])
            .filter(l => (l.type || 'screen') === 'screen');
        // Every pinned number per distro, collected BEFORE any number is
        // issued: auto numbering deals around a pin wherever it sits in
        // layer order, the way auto port numbering deals around a pinned
        // port. The circuit plans are kept and handed down so each screen
        // is planned once per rebuild, not once per pass.
        const pins = new Map();         // distro id -> Set(pinned numbers)
        const circuitsBy = new Map();
        const countBy = new Map();
        for (const l of screens) {
            const circuits = this._labelCircuits(l);
            circuitsBy.set(l, circuits);
            const assign = l.powerSocaDistro || {};
            const chosen = l.powerSocaNumber || {};
            const count = this._socaSegments(l, circuits.length).length;
            countBy.set(l, count);
            for (let idx = 1; idx <= count; idx++) {
                // A pin means nothing off a distro: the number is the slot on
                // a physical box, and with no box named there is no slot.
                const d = assign[idx];
                const n = parseInt(chosen[idx], 10);
                if (!d || !Number.isFinite(n) || n < 1) continue;
                const set = pins.get(d) || new Set();
                set.add(n);
                pins.set(d, set);
            }
        }
        // Every HELD number per distro (ruling 2026-10-16, "they should not
        // shift unless being balanced"): an auto multi that already has a
        // number keeps it - see _multiHeldNumbers. Held numbers are taken
        // the way pins are, so a newcomer deals into the lowest number
        // nobody holds and a gap a leaver left is the first one filled.
        const held = this._multiHeldNumbers(screens, pins, countBy);
        const taken = new Map(pins);
        for (const [d, set] of held.byDistro) {
            taken.set(d, new Set([...(pins.get(d) || []), ...set]));
        }
        const seq = new Map();          // distro id ('' = unassigned) -> issued
        for (const l of screens) {
            this._circuitTailCache.set(l,
                this._namingFor(l, seq, taken, circuitsBy.get(l), held.of));
        }
        // Second pass, once every multi has its number: two multis pinned to
        // one (distro, number) are ONE physical box, and a box's tails can
        // only be dealt with every member on the table.
        this._resolveSharedSocas(screens);
        this._dealAutosBesideBoxes(screens);
        entry = this._circuitTailCache.get(layer);
        if (!entry) {
            // A screen no project holds - a preset preview, a paste in
            // flight. Number it on its own rather than leave it nameless.
            // A pin on such a screen has no show to share with, so it
            // resolves standalone: stored tails or the natural 1..L.
            entry = this._namingFor(layer, new Map(), new Map());
            for (const rec of entry.socas.values()) {
                if (!rec.pinned) continue;
                rec.positions = this.socaCircuitPositions(
                    // read the STORE only - rec.positions is still null, so
                    // the pinned branch below cannot answer yet. The
                    // breakout type rides along so the tail clamp reads the
                    // screen's own box size, not the default six.
                    { powerSocaPhasePos: layer.powerSocaPhasePos,
                      powerBreakoutType: layer.powerBreakoutType },
                    rec.index, rec.circuits.length);
                rec.moved = !rec.positions.every((p, i) => p === i + 1);
                rec.circuits.forEach((num, i) => entry.slots.set(num, {
                    multi: rec.index, number: rec.number, name: rec.name,
                    tail: rec.positions[i], moved: rec.moved,
                }));
            }
            this._circuitTailCache.set(layer, entry);
        }
        return entry;
    }

    // ---- the log (2026-11-19 logging audit, phase 3) ---------------------
    //
    // The names above are rebuilt for every render burst. A rebuild only
    // notes that one happened; once they have been quiet for NAMING_LOG_MS
    // the names are read once more and each screen whose multi names,
    // numbers, distros or shared-box problems changed gets one line
    // (naming_resolved). A first look says nothing unless a shared box
    // has a clash or too many circuits.
    _noteNamingRebuilt() {
        if (this._namingLogging) return;
        const now = Date.now();
        if (!this._namingLogSince) this._namingLogSince = now;
        clearTimeout(this._namingLogTimer);
        const wait = now - this._namingLogSince >= NAMING_LOG_MAX_MS ? 0 : NAMING_LOG_MS;
        this._namingLogTimer = setTimeout(() => this._flushNamingLog(), wait);
    }

    _flushNamingLog() {
        this._namingLogSince = 0;
        if (!this.project || !Array.isArray(this.project.layers)) return;
        this._namingLogging = true;
        try {
            const screens = this.project.layers.filter(l => l && (l.type || 'screen') === 'screen');
            for (const l of screens) {
                const entry = this._powerNaming(l);
                const recs = [...((entry && entry.socas) || new Map()).values()];
                const rows = recs.map(rec => {
                    const clash = (rec.clashTails || []).length;
                    const over = (rec.overTails || []).length;
                    return [rec.name, rec.distroId || null, (rec.circuits || []).length,
                            rec.pinned ? 1 : 0, rec.hand ? 1 : 0, clash, over];
                });
                const trouble = rows.some(r => r[5] || r[6]);
                sendClientLogOnChange(`naming:${l.id}`, rows, 'naming_resolved', (first) => (
                    (first && !trouble) || (first && !rows.length) ? null : {
                        id: l.id, name: l.name,
                        multis: rows.slice(0, 16).map(([name, distro, circuits, pinned, hand, clash, over]) => ({
                            name, distro, circuits, ...(pinned ? { pinned: true } : {}), ...(hand ? { typed: true } : {}),
                            ...(clash ? { clashCircuits: clash } : {}), ...(over ? { overCircuits: over } : {}),
                        })),
                    }), {
                    area: 'power', level: trouble ? 'warn' : 'info',
                    msg: `Multi names on ${l.name} (#${l.id}): ` + (rows.length
                        ? rows.slice(0, 8).map(([name, distro, circuits, pinned, hand, clash, over]) =>
                            `${name} (${circuits} circuits${distro ? `, ${this._namingDistroName(distro)}` : ', no distro'}`
                            + `${pinned ? ', number picked' : ''}${hand ? ', typed' : ''}`
                            + `${clash ? `, ${clash} circuits clash in a shared box` : ''}${over ? `, ${over} circuits past the box size` : ''})`).join(', ')
                          + (rows.length > 8 ? ', ...' : '')
                        : 'none'),
                    fold: `naming:${l.id}`,
                });
            }
        } catch (e) {
            /* the log never breaks the names */
        } finally {
            this._namingLogging = false;
        }
    }

    _namingDistroName(id) {
        const d = typeof this.getDistros === 'function' ? this.getDistros().find(x => x.id === id) : null;
        return d ? this.distroLabel(d) : String(id);
    }

    // One screen's share of the naming index, taking its numbers from the
    // running per-distro sequence the caller carries across screens - and
    // dealing those numbers around `pins`, the show-wide set of hand-picked
    // slots per distro. A pinned multi takes exactly the number picked;
    // its tails wait for _resolveSharedSocas, which knows whether the pin
    // shares its box.
    // `heldOf` (layerId:socaIndex -> number) carries the numbers auto
    // multis already hold; `pins` then holds those numbers too, so the
    // dealing below never hands one out again.
    _namingFor(layer, seq, pins, circuitsIn, heldOf) {
        const tpl = this._powerTemplateParts(layer);
        const socas = new Map();        // socaIndex -> {number, name, ...}
        const slots = new Map();        // circuit num -> {multi, tail, moved}
        if (!layer || typeof this.screenCircuits !== 'function') {
            return { socas, slots, tpl };
        }
        const circuits = circuitsIn || this._labelCircuits(layer);
        const assign = layer.powerSocaDistro || {};
        const named = layer.powerSocaNames || {};
        const chosen = layer.powerSocaNumber || {};
        const distros = this.getDistros();
        const perSoca = new Map();      // socaIndex -> [circuit num], plan order
        // Same split-aware segmentation as getSocaPlan - the naming index
        // and the plan must never disagree on what a multi is.
        const idxOf = this._socaIndexByOrdinal(
            this._socaSegments(layer, circuits.length));
        circuits.forEach((c, ci) => {
            const idx = idxOf[ci + 1];
            const arr = perSoca.get(idx) || [];
            arr.push(c.num);
            perSoca.set(idx, arr);
        });
        for (const [idx, nums] of perSoca) {
            const distroId = assign[idx] || null;
            const pin = distroId ? parseInt(chosen[idx], 10) : NaN;
            const pinned = Number.isFinite(pin) && pin >= 1;
            let number;
            const keep = (!pinned && distroId && heldOf)
                ? heldOf.get(this._multiHoldKey(layer.id, idx)) : undefined;
            if (pinned) {
                number = pin;
            } else if (keep !== undefined) {
                // Already numbered: it keeps its number, wherever the
                // screens around it moved.
                number = keep;
            } else if (distroId) {
                const d = distros.find(x => x.id === distroId);
                const face = d && typeof this.distroFace === 'function'
                    ? this.distroFace(d) : null;
                if (face) {
                    // A distro with a FACE (1.5) has real outputs: an auto
                    // multi takes the first one nobody holds that it can
                    // land on (_faceAutoNumber) - never a direct output,
                    // never a 120V Socapex for a 208V screen.
                    const key = `face:${distroId}`;
                    const issued = seq.get(key) || new Set();
                    seq.set(key, issued);
                    number = this._faceAutoNumber(d, face, layer,
                        pins && pins.get(distroId), issued);
                } else {
                    // Next auto number ON THAT DISTRO, skipping every slot a
                    // pin claimed - a pin owns its number outright, wherever
                    // the pinned screen sits in layer order. With no pins this
                    // is the plain per-distro sequence it has always been.
                    const taken = (pins && pins.get(distroId)) || null;
                    let n = seq.get(distroId) || 0;
                    // A Soca two-fer's output is reached by dragging its
                    // legs (app-soca-twofer.js), never dealt to an auto.
                    const twofer = (k) => !!d && typeof this._twoferRecord === 'function'
                        && !!this._twoferRecord(d, k);
                    do { n += 1; } while ((taken && taken.has(n)) || twofer(n));
                    seq.set(distroId, n);
                    number = n;
                }
            } else {
                // No distro: the SCREEN'S OWN template numbers its multis,
                // from the template's number, per screen - S1-# names this
                // screen's boxes S1, S2, S3 whatever every other screen
                // prints. These multis used to take numbers out of a
                // show-wide "unassigned" bucket in layer order, so a show
                // of four S1-# screens with no distro read S1, S6, S7 and
                // S12 down its layer list (user, 2026-09-03: "look at all
                // the drawn ports they are all wrong SL main starts with
                // 7-1"). Ruling: uniqueness across screens is not the
                // template's job - a distro names its multis uniquely, a
                // template names them the way it says. This is also the
                // number the pre-index arithmetic always printed, so the
                // per-screen ordinal and the raw number agree wherever the
                // drawn set has no gap.
                number = tpl.start + idx - 1;
            }
            const hand = String(named[idx] || '').trim();
            const name = this._multiNameFor(layer, idx, number, distroId, tpl, distros);
            if (pinned) {
                // Tails deferred: whether this pin shares its (distro,
                // number) - and therefore which tails are free - is only
                // knowable once every screen is numbered. The slots are
                // stamped in _resolveSharedSocas with the rest.
                socas.set(idx, {
                    index: idx, number, name, distroId, hand: !!hand,
                    pinned: true, circuits: nums.slice(),
                    positions: null, moved: false, share: null,
                });
                continue;
            }
            const pos = this.socaCircuitPositions(layer, idx, nums.length);
            const moved = !pos.every((p, i) => p === i + 1);
            socas.set(idx, {
                index: idx, number, name, distroId, hand: !!hand,
                pinned: false, circuits: nums.slice(), positions: pos, moved,
                share: null,
            });
            nums.forEach((num, i) => slots.set(num, {
                multi: idx, number, name, tail: pos[i], moved,
            }));
        }
        return { socas, slots, tpl };
    }

    // THE DISTRO'S DISPLAY LABEL (owner, 2026-10-22: "Suffix the distro:
    // SR-1 and SR-2"): its name (its id when it has none) - and where two
    // or more distros share exactly that name, "-1", "-2" after it, in
    // tray order. Everything that names a distro on screen or on paper
    // reads it: the tray, the pull sheet's Distro rows, the binder's
    // distro sheets and FACTS, the map. Its boxes and circuits derive from
    // it (_multiNameFor), so SR-1's boxes are SR-1-1, SR-1-2 and their
    // circuits SR-1-1-1 ..., and a box can never read the same as another
    // distro's circuit. A unique name is unchanged. Only a distro that
    // prints is counted (_distroShownIds): one with nothing plugged in, or
    // only hidden screens, neither takes a suffix nor gives one unless it
    // still prints (its feeder is set, or another distro is fed thru it),
    // and then it counts like any other.
    //
    // A suffix never reads as a name another distro already has (owner,
    // 2026-10-22). With distros named SR, SR and SR-1, the two SRs skip
    // SR-1 and read SR-2 and SR-3; the one typed SR-1 keeps its own name.
    // A typed name is the user's and is never changed, so the suffixes
    // step around it. Built once per burst, with the naming index.
    distroLabel(d) {
        if (!d) return '';
        const own = String(d.name || '').trim() || String(d.id || '');
        return this._distroLabels().get(d.id) || own;
    }

    // distro id -> display label, every distro. Rebuilt whenever the naming
    // index is (_circuitTailCache: dropped on the next microtask, and by
    // every edit that renames or renumbers).
    _distroLabels() {
        if (!this._circuitTailCache) {
            this._circuitTailCache = new Map();
            Promise.resolve().then(() => { this._circuitTailCache = null; });
        }
        if (this._distroLabelsFor === this._circuitTailCache && this._distroLabelsMap) {
            return this._distroLabelsMap;
        }
        const distros = typeof this.getDistros === 'function' ? this.getDistros() : [];
        const shown = this._distroShownIds();
        const own = (d) => String(d.name || '').trim() || String(d.id || '');
        const count = new Map();
        for (const d of distros) {
            if (!shown.has(d.id)) continue;
            count.set(own(d), (count.get(own(d)) || 0) + 1);
        }
        // Every name a distro already reads by: the typed names of all of
        // them, and each suffix as it is handed out.
        const taken = new Set(distros.map(own));
        const seen = new Map();
        const out = new Map();
        for (const d of distros) {
            const name = own(d);
            if (!shown.has(d.id) || (count.get(name) || 0) < 2) { out.set(d.id, name); continue; }
            let i = seen.get(name) || 0;
            let label;
            do { i += 1; label = `${name}-${i}`; } while (taken.has(label));
            seen.set(name, i);
            taken.add(label);
            out.set(d.id, label);
        }
        this._distroLabelsFor = this._circuitTailCache;
        this._distroLabelsMap = out;
        return out;
    }

    // Whether a screen is hidden, as the user left it: while the binder
    // draws one subject's map it hides every other screen for a moment,
    // and hands the visibility the show really has here
    // (_labelVisibility), so no label changes from page to page.
    _screenHidden(l) {
        const vis = this._labelVisibility;
        const v = vis && vis.has(l) ? vis.get(l) : (l && l.visible);
        return v === false;
    }

    // The distros counted when names are compared: only the ones that
    // PRINT (the owner's ruling, 2026-10-23: "Only distros that print"). A
    // distro prints when a shown screen is plugged into it, with its
    // feeder set, or when another distro is fed thru it - the pull sheet
    // lists it, so its name is compared. One with nothing plugged in, no
    // feeder and nothing fed thru it, or only hidden screens on it, is not
    // counted: an unused duplicate never forces SR-1 / SR-2 on the one
    // that prints.
    //
    // "Plugged in" reads the screen's REAL multis (round 6): its plan's
    // multi count, as the naming index deals them (_powerNaming's countBy),
    // so a stale powerSocaDistro entry for a multi the screen no longer
    // has (300 W typed, one multi left, `{2: 'd2'}` still stored) plugs
    // nothing in, and the names agree with the binder (_bDistroPrints).
    // Not through _distroMultiNumbers: that reads the naming index, which
    // reads these labels.
    _distroShownIds() {
        const distros = typeof this.getDistros === 'function' ? this.getDistros() : [];
        const prints = new Set();
        for (const d of distros) {
            const f = d && d.feeder && typeof d.feeder === 'object' ? d.feeder : null;
            if (!f) continue;
            prints.add(d.id);
            if (f.from != null && String(f.from) !== String(d.id)) {
                const src = distros.find(x => x && String(x.id) === String(f.from));
                if (src) prints.add(src.id);
            }
        }
        const fed = new Map();          // distro id -> fed a shown screen
        for (const l of ((this.project && this.project.layers) || [])) {
            if (!l || (l.type || 'screen') !== 'screen') continue;
            const hidden = this._screenHidden(l);
            const assign = l.powerSocaDistro || {};
            // counted only where it could still change the answer: a
            // distro some shown screen already feeds needs no more
            if (!Object.values(assign).some(id => id && fed.get(id) !== true)) continue;
            const count = typeof this._socaSegments === 'function'
                ? this._socaSegments(l, this._labelCircuits(l).length).length : 0;
            for (let idx = 1; idx <= count; idx++) {
                const id = assign[idx];
                if (!id) continue;
                fed.set(id, (fed.get(id) || false) || !hidden);
            }
        }
        return new Set(distros.filter(d => fed.get(d.id) || prints.has(d.id))
            .map(d => d.id));
    }

    // Rungs 2-4 of the name ladder for one multi (rung 1, the per-circuit
    // override, is the label authority's): the name somebody typed on it,
    // else its distro's name plus its number under that distro, else the
    // screen's template prefix plus its number. One function so the multis
    // the plan holds and the one a circuit is about to open climb the same
    // ladder - _predictedCircuitSlot names the box a not-yet-drawn circuit
    // will land on with this, and it must print what _namingFor will print
    // once the circuit is drawn.
    _multiNameFor(layer, idx, number, distroId, tpl, distros) {
        const hand = String(((layer && layer.powerSocaNames) || {})[idx] || '').trim();
        if (hand) return hand;
        const list = distros || this.getDistros();
        const distro = distroId ? list.find(d => d.id === distroId) : null;
        // the distro's DISPLAY label (distroLabel): SR-1's boxes are
        // SR-1-1, SR-1-2 where two distros are named SR
        const base = distro && String(distro.name || '').trim() ? this.distroLabel(distro) : '';
        if (base) return this._deriveMultiName(base, this._boxNumberText(distro, number), tpl);
        return tpl.ok ? this._deriveMultiName(tpl.prefix, number, tpl) : '';
    }

    // A multi nobody pinned whose output also powers a breakout box off one
    // of its circuits: its own circuits go beside the box, as a pinned
    // one's do (_resolveSharedSocas). One with its sockets stored stays.
    _dealAutosBesideBoxes(screens) {
        if (!this.project || !this.project.boxPower || typeof this._socketsBesideBoxes !== 'function') return;
        for (const l of screens) {
            const entry = this._circuitTailCache.get(l);
            if (!entry) continue;
            for (const rec of entry.socas.values()) {
                if (rec.pinned || !rec.distroId || !Array.isArray(rec.positions)) continue;
                if (Array.isArray((l.powerSocaPhasePos || {})[rec.index])) continue;
                const pos = this._socketsBesideBoxes(rec.distroId, rec.number, rec.positions, this.socaBoxSize(l, rec.index));
                if (pos === rec.positions) continue;
                rec.positions = pos.slice();
                rec.moved = !rec.positions.every((p, i) => p === i + 1);
                rec.besideBox = true;
                rec.circuits.forEach((num, i) => entry.slots.set(num, {
                    multi: rec.index, number: rec.number, name: rec.name,
                    tail: rec.positions[i], moved: rec.moved,
                }));
            }
        }
    }

    // Deal each shared box's six tails across its members, and say out loud
    // when they do not fit.
    //
    // Member order is PROJECT LAYER ORDER (soca index within a screen) -
    // the same bottom-up walk that numbers the multis - so the earlier
    // screen owns the lower tails and the wall reads on in order across the
    // seam. Within its slice every member's circuits ascend in wall order,
    // the same rule a single screen has always followed.
    //
    // Per member: a valid stored tail set (phase balancing, a hand move, a
    // join stamping the incumbents) is the user's arrangement and is NEVER
    // rearranged - stored sets claim their tails FIRST, so an unstored
    // member deals into the tails no stored set holds, wherever either
    // member sits in layer order. Two stored sets landing on one tail is a
    // CLASH, reported on the tiles the way port assignment reports an
    // occupied socket - both print verbatim, nothing is rearranged. Layer
    // order decides tails only among the unstored members. A box asked for
    // more than 6 legs runs off the fan: the extra circuits take tails
    // 7, 8, ... and the box reports the overflow - a soca has six tails,
    // and pretending otherwise would hide the one fact a tech needs.
    _resolveSharedSocas(screens) {
        const boxes = new Map();        // 'distroId:number' -> [{layer, entry, rec}]
        for (const l of screens) {
            const entry = this._circuitTailCache.get(l);
            if (!entry) continue;
            for (const rec of entry.socas.values()) {
                if (!rec.pinned) continue;
                const key = `${rec.distroId}:${rec.number}`;
                const arr = boxes.get(key) || [];
                arr.push({ layer: l, entry, rec });
                boxes.set(key, arr);
            }
        }
        for (const [key, members] of boxes) {
            const taken = new Set();
            let clash = false, overflow = false;
            // The physical box has as many tails as the SMALLEST member
            // breakout says it does - six for socas, three for an L21-30 -
            // and every claim past that is overflow whichever member made
            // it. Members of one box virtually always agree; when they do
            // not, the smaller figure is the only honest capacity.
            // A face box (1.5) is as big as its connector, whoever claims it.
            const [boxDistro, boxNumber] = key.split(':');
            const faceD = typeof this.faceBox === 'function'
                ? this.getDistros().find(x => x.id === boxDistro) : null;
            const fbox = faceD ? this.faceBox(faceD, boxNumber) : null;
            const cap = Math.min(...members
                .map(m => this.socaBoxSize(m.layer, m.rec.index)),
                fbox ? fbox.size : Infinity);
            // Pass 1: every stored set takes exactly its tails. Doing this
            // before ANY dealing is what makes a stored set law: an
            // unstored member earlier in layer order can no longer sit
            // down on tails a later member's paperwork already claims.
            const dealt = [];
            for (const m of members) {
                const L = m.rec.circuits.length;
                const saved = ((m.layer.powerSocaPhasePos) || {})[m.rec.index];
                const valid = Array.isArray(saved) && saved.length === L
                    && saved.every(p => Number.isInteger(p) && p >= 1 && p <= cap)
                    && new Set(saved).size === L;
                if (!valid) { dealt.push(m); continue; }
                const pos = saved.slice().sort((a, b) => a - b);
                m.rec.clashTails = pos.filter(p => taken.has(p));
                m.rec.overTails = pos.filter(p => p > cap);
                pos.forEach(p => taken.add(p));
                m.rec.positions = pos;
            }
            // Pass 2: the unstored members take the box's free tails in
            // member (layer) order - the initial construction of a box in
            // one gesture, and the only place layer order breaks a tie.
            // A tail that powers a breakout box is not free (app-box-
            // power.js, owner 2026-12-15) - unless the circuits cannot all
            // fit beside the boxes, which the distro's checks then say.
            const fed = typeof this.boxPowerTailsOn === 'function' ? this.boxPowerTailsOn(boxDistro, boxNumber) : new Set();
            const asked = dealt.reduce((t, m) => t + m.rec.circuits.length, 0);
            const open = Array.from({ length: Number.isFinite(cap) ? cap : 6 }, (_, i) => i + 1)
                .filter(t => !taken.has(t) && !fed.has(t)).length;
            if (fed.size && asked <= open) fed.forEach(t => taken.add(t));
            for (const m of dealt) {
                const L = m.rec.circuits.length;
                const pos = [];
                let t = 1;
                while (pos.length < L) {
                    if (!taken.has(t)) pos.push(t);
                    t += 1;
                }
                m.rec.clashTails = [];
                m.rec.overTails = pos.filter(p => p > cap);
                pos.forEach(p => taken.add(p));
                m.rec.positions = pos;
            }
            for (const m of members) {
                m.rec.moved = !m.rec.positions.every((p, i) => p === i + 1);
                if (m.rec.clashTails.length) clash = true;
                if (m.rec.overTails.length) overflow = true;
            }
            for (const m of members) {
                m.rec.share = members.length > 1 ? {
                    key, number: m.rec.number, distroId: m.rec.distroId,
                    clash, overflow,
                    members: members.map(x => ({
                        layerId: x.layer.id, layerName: x.layer.name,
                        soca: x.rec.index, legs: x.rec.circuits.length,
                        tails: x.rec.positions.slice(),
                        clashTails: x.rec.clashTails.slice(),
                        overTails: x.rec.overTails.slice(),
                    })),
                } : null;
                m.rec.circuits.forEach((num, i) => m.entry.slots.set(num, {
                    multi: m.rec.index, number: m.rec.number, name: m.rec.name,
                    tail: m.rec.positions[i], moved: m.rec.moved,
                }));
            }
        }
    }

    // ---- multi numbers do not shift ----------------------------------------
    //
    // Owner's ruling, 2026-10-16: "They should not shift unless being
    // balanced. If they are already numbered, then they will definitely not
    // be shifting unless the numbers are cleared, phase balance or reset."
    // A leaver leaves its gap ("Leave the gap"), and the next multi to land
    // on the distro takes the lowest number free - S1, S2, S4 stay, the
    // newcomer is S3.
    //
    // An AUTO multi's number used to be dealt fresh on every rebuild - per
    // distro, in layer order - so a screen joining a shared distro, leaving
    // it, or moving in the layer list renumbered multis on screens already
    // cabled. Now a number, once dealt, is HELD. Two sources hold it:
    //
    //   the distro's store - `multiNumbers` on the distro record,
    //     { '<layerId>:<socaIndex>': number }. Project-level, so a locked
    //     screen is never written for it; undo, redo and save carry it with
    //     the distros. Written only where the plain layer-order deal would
    //     now give that multi a different number - an untouched show stores
    //     nothing and opens exactly as it always printed.
    //   the baseline - the numbers the show printed at its last committed
    //     state (open, every history entry, undo/redo), in memory only. It
    //     holds every number between a change and the history entry that
    //     records it, so nothing in the middle of a gesture reads a shifted
    //     number either.
    //
    // _commitMultiNumbers (run by every saveState) then writes into the
    // store exactly the held numbers the plain deal would not reproduce,
    // so the store alone prints what the baseline printed - after a reload,
    // an undo, anywhere. One number per multi: per soca box, a whole multi
    // of up to six circuits (three on an L21-30) is one number, its
    // circuits the tails under it. A pin (powerSocaNumber) still wins: it
    // is somebody choosing that box by hand. Only the Balance dialog's
    // reset clears the held numbers (_releaseMultiNumbers).

    _multiHoldKey(layerId, socaIndex) {
        return `${layerId}:${socaIndex}`;
    }

    // Which auto multis keep which number on this rebuild: { byDistro:
    // distro id -> Set(number), of: key -> number }. Store first, then the
    // baseline (for the same distro only - a multi moved to another distro
    // is new there). A number a pin claims, or one an earlier multi in
    // layer order already holds, is not held: that multi deals afresh.
    // `counts` (layer -> how many multis it has) keeps an assignment past
    // the plan - a multi the drawing no longer makes - from holding a
    // number nobody prints.
    _multiHeldNumbers(screens, pins, counts) {
        const byDistro = new Map();
        const of = new Map();
        const stores = new Map();
        for (const d of ((this.project && this.project.distros) || [])) {
            if (d && d.multiNumbers && typeof d.multiNumbers === 'object') {
                stores.set(d.id, d.multiNumbers);
            }
        }
        const base = this._multiHoldPure ? null : this._multiBaseline;
        if (!stores.size && !(base && base.size)) return { byDistro, of };
        for (const l of screens) {
            const assign = l.powerSocaDistro || {};
            const chosen = l.powerSocaNumber || {};
            const count = counts.get(l) || 0;
            for (let idx = 1; idx <= count; idx++) {
                const d = assign[idx];
                if (!d) continue;
                const pin = parseInt(chosen[idx], 10);
                if (Number.isFinite(pin) && pin >= 1) continue;
                const key = this._multiHoldKey(l.id, idx);
                let n = parseInt((stores.get(d) || {})[key], 10);
                if (!(Number.isFinite(n) && n >= 1)) {
                    const b = base && base.get(key);
                    n = (b && b.distroId === d) ? b.number : NaN;
                }
                if (!(Number.isFinite(n) && n >= 1)) continue;
                if (pins && pins.get(d) && pins.get(d).has(n)) continue;
                const set = byDistro.get(d) || new Set();
                if (set.has(n)) continue;
                set.add(n);
                byDistro.set(d, set);
                of.set(key, n);
            }
        }
        return { byDistro, of };
    }

    // Every multi on a distro as the naming index has it now:
    // key -> { distroId, number, pinned }, in layer order.
    _multiNumberMap() {
        const out = new Map();
        for (const l of ((this.project && this.project.layers) || [])) {
            if ((l.type || 'screen') !== 'screen') continue;
            for (const rec of this._powerNaming(l).socas.values()) {
                if (!rec.distroId) continue;
                out.set(this._multiHoldKey(l.id, rec.index), {
                    distroId: rec.distroId, number: rec.number, pinned: !!rec.pinned,
                });
            }
        }
        return out;
    }

    // The baseline: the auto numbers the show prints in its current,
    // committed state. Taken on open, after undo/redo and by every commit.
    _resetMultiBaseline() {
        this._multiBaseline = null;
        this._circuitTailCache = null;
        const map = new Map();
        for (const [key, m] of this._multiNumberMap()) {
            if (!m.pinned) map.set(key, { distroId: m.distroId, number: m.number });
        }
        this._multiBaseline = map;
        this._circuitTailCache = null;
    }

    // Make the distros' stores say what the show prints now, before the
    // history entry is taken. Each pass compares the numbers in force (store
    // + baseline) with what the store alone would deal; every multi that
    // differs gets its number written, and every entry the show no longer
    // honors (its screen gone, its multi off that distro, pinned, or
    // outvoted by a pin) is dropped. Repeated until the two agree - each
    // pass writes at least one entry, so it ends; should it ever not have
    // after a generous number of passes, every number in force is written,
    // which the store alone then deals exactly. Pushes the distros when
    // anything changed. Returns whether it did.
    _commitMultiNumbers() {
        if (!this.project) return false;
        if (!this._multiBaseline) {
            this._resetMultiBaseline();
            return false;
        }
        const distros = this.project.distros || [];
        const byId = new Map(distros.map(d => [d.id, d]));
        let changed = !!this._multiHoldsDirty;
        // Nothing on a distro and nothing stored: no number to hold, and no
        // reason to name the show twice on every history entry.
        const fed = ((this.project.layers) || []).some(l => l
            && (l.type || 'screen') === 'screen'
            && Object.values(l.powerSocaDistro || {}).some(Boolean));
        if (!fed && !distros.some(d => d && d.multiNumbers)) {
            this._multiBaseline = new Map();
            this._multiHoldsDirty = false;
            if (changed && typeof this._persistDistros === 'function') this._persistDistros();
            return changed;
        }
        let now = null;
        let settled = false;
        const passes = 8 + distros.length + ((this.project.layers) || []).length;
        for (let pass = 0; pass < passes; pass++) {
            this._circuitTailCache = null;
            now = this._multiNumberMap();
            let plain;
            this._multiHoldPure = true;
            this._circuitTailCache = null;
            try {
                plain = this._multiNumberMap();
            } finally {
                this._multiHoldPure = false;
                this._circuitTailCache = null;
            }
            let dirty = false;
            for (const d of distros) {
                const store = d && d.multiNumbers;
                if (!store || typeof store !== 'object') continue;
                for (const key of Object.keys(store)) {
                    const m = now.get(key);
                    if (!m || m.pinned || m.distroId !== d.id
                            || m.number !== parseInt(store[key], 10)) {
                        delete store[key];
                        dirty = true;
                    }
                }
                if (!Object.keys(store).length) delete d.multiNumbers;
            }
            for (const [key, m] of now) {
                if (m.pinned) continue;
                const p = plain.get(key);
                if (p && p.number === m.number) continue;
                const d = byId.get(m.distroId);
                if (!d) continue;
                (d.multiNumbers || (d.multiNumbers = {}))[key] = m.number;
                dirty = true;
            }
            if (!dirty) { settled = true; break; }
            changed = true;
        }
        if (!settled && now) {
            for (const [key, m] of now) {
                const d = !m.pinned && byId.get(m.distroId);
                if (d) (d.multiNumbers || (d.multiNumbers = {}))[key] = m.number;
            }
        }
        const base = new Map();
        for (const [key, m] of (now || new Map())) {
            if (!m.pinned) base.set(key, { distroId: m.distroId, number: m.number });
        }
        this._multiBaseline = base;
        this._multiHoldsDirty = false;
        this._circuitTailCache = null;
        if (changed && typeof this._persistDistros === 'function') this._persistDistros();
        return changed;
    }

    // A screen's multis changed index (a split, an un-split, a clear that
    // re-segments): their held numbers follow them, in the store and the
    // baseline both. `indexOf(oldIndex)` gives the new index, or null for a
    // multi that is gone. First claimant wins, the per-multi stores' rule.
    _rekeyMultiHolds(layer, indexOf) {
        if (!layer || !this.project) return;
        const prefix = `${layer.id}:`;
        const remap = (keys, get, put) => {
            const sorted = keys.filter(k => k.startsWith(prefix))
                .sort((a, b) => parseInt(a.slice(prefix.length), 10)
                    - parseInt(b.slice(prefix.length), 10));
            const moved = [];
            for (const k of sorted) {
                const ni = indexOf(parseInt(k.slice(prefix.length), 10));
                moved.push([ni == null ? null : `${prefix}${ni}`, get(k)]);
            }
            return moved;
        };
        for (const d of (this.project.distros || [])) {
            const store = d && d.multiNumbers;
            if (!store || typeof store !== 'object') continue;
            const moved = remap(Object.keys(store), k => store[k]);
            if (!moved.length) continue;
            for (const k of Object.keys(store)) if (k.startsWith(prefix)) delete store[k];
            for (const [nk, v] of moved) {
                if (nk && store[nk] === undefined) store[nk] = v;
            }
            if (!Object.keys(store).length) delete d.multiNumbers;
            this._multiHoldsDirty = true;
        }
        const base = this._multiBaseline;
        if (base && base.size) {
            const moved = remap([...base.keys()], k => base.get(k));
            for (const k of [...base.keys()]) if (k.startsWith(prefix)) base.delete(k);
            for (const [nk, v] of moved) {
                if (nk && !base.has(nk)) base.set(nk, v);
            }
        }
    }

    // One multi keeps a number it was printing although its index moved
    // in a way the re-key cannot follow (the remainder of a multi a drop
    // cut through, app-power takeSocaOnto): held from here like any other,
    // and written onto the distro by the commit that records the gesture.
    _holdMultiNumber(layer, idx, distroId, number) {
        if (!layer || !distroId || !this.project) return;
        const n = parseInt(number, 10);
        if (!(Number.isFinite(n) && n >= 1)) return;
        const key = this._multiHoldKey(layer.id, idx);
        for (const d of (this.project.distros || [])) {
            if (d && d.multiNumbers && d.multiNumbers[key] !== undefined) {
                delete d.multiNumbers[key];
                if (!Object.keys(d.multiNumbers).length) delete d.multiNumbers;
                this._multiHoldsDirty = true;
            }
        }
        if (this._multiBaseline) this._multiBaseline.set(key, { distroId, number: n });
        this._circuitTailCache = null;
    }

    // Clear the held numbers on one distro (every distro with none named):
    // its auto multis deal again in layer order, the one way the ruling
    // lets numbers move. A LOCKED screen's numbers stay as they print - its
    // multis are written into the store first, so the deal goes around them.
    // Returns whether the distro's store held anything to clear.
    _releaseMultiNumbers(distroId) {
        if (!this.project) return false;
        const now = this._multiNumberMap();
        const locked = new Set(((this.project.layers) || [])
            .filter(l => l && this._layerLocked(l)).map(l => String(l.id)));
        let any = false;
        for (const d of (this.project.distros || [])) {
            if (!d || (distroId && d.id !== distroId)) continue;
            const keep = {};
            for (const [key, m] of now) {
                if (m.pinned || m.distroId !== d.id) continue;
                if (locked.has(key.slice(0, key.lastIndexOf(':')))) keep[key] = m.number;
            }
            if (d.multiNumbers) any = true;
            if (Object.keys(keep).length) d.multiNumbers = keep;
            else delete d.multiNumbers;
            this._multiHoldsDirty = true;
        }
        const base = this._multiBaseline;
        if (base) {
            for (const [key, m] of [...base]) {
                if (!distroId || m.distroId === distroId) base.delete(key);
            }
        }
        this._circuitTailCache = null;
        return any;
    }

    // THE ONE PLACE A CIRCUIT'S LABEL IS DECIDED. The canvas bubbles, the soca
    // panel, the splitter rows, the distro feeds list, the label editor and
    // every export come through here, so a rule added here reaches all of them
    // at once - and a second path anywhere else would print one thing on
    // screen and another on the PDF.
    getPowerCircuitLabel(layer, circuitNum) {
        const overrides = layer.powerLabelOverrides || {};
        // THE USER'S TEXT, AND IT WINS OUTRIGHT. Nothing below ever rewrites
        // a label somebody typed - drawings already issued keep printing what
        // they were issued with.
        if (overrides && overrides[circuitNum]) return overrides[circuitNum];
        const nm = this._powerNaming(layer);
        const tpl = nm.tpl;
        const slot = nm.slots.get(parseInt(circuitNum, 10));
        // The multi's name, then the tail it lands on. The tail is the TRUE
        // PHYSICAL TAIL of the 6-way fan: identical to the sequence position
        // until phase balancing or a breaker offset moves the multi's circuits
        // onto other tails, at which point the wall reads S1-1, S1-2, S1-3,
        // S1-5, S1-6 - the occupied tails ascending in wall order, gaps where
        // a tail is skipped.
        if (slot && slot.name) {
            // A DIRECT output (1.5) is one circuit on its own connector: its
            // name is the circuit's name, with no tail to count - "SL5".
            // A multi of several circuits left on one (the rows changed
            // under it) keeps its tails, so its circuits never read as
            // one; the strip says to move it.
            const did = (layer.powerSocaDistro || {})[slot.multi];
            const rec = nm.socas.get(slot.multi);
            if (did && typeof this._isDirectBox === 'function'
                    && !(rec && rec.circuits.length > 1)
                    && this._isDirectBox(did, slot.number)) {
                return `${slot.name}${tpl.suffix}`;
            }
            return `${slot.name}${tpl.sep}${slot.tail}${tpl.suffix}`;
        }
        // A template with no multi number in it has no multi to name: it
        // prints the circuit's number - a shared custom circuit counted once
        // (powerCircuitDisplayNum), the number auto prints for the same wall.
        if (!tpl.ok) return tpl.raw.replace('#', this.powerCircuitDisplayNum(layer, circuitNum));
        // A cleared circuit not drawn yet (app-clear-runs.js) is named by the
        // place it holds: the multi and the tail it had.
        const held = typeof this._clearedHeldLabel === 'function'
            ? this._clearedHeldLabel(layer, circuitNum, nm, tpl) : null;
        if (held) return held;
        // A circuit the plan does not hold: the number the custom badge is
        // drawing under before its first cabinet lands, an editor row past
        // the drawn circuits. It is named by WHERE IT WILL LAND - the multi
        // and the tail the index above hands it the moment it holds a
        // cabinet - and never by arithmetic on the raw number. The two used
        // to disagree the moment the drawn numbers had a gap in them (a
        // cleared circuit, a skipped number, a splitter merge): the plan
        // names a circuit by its position on the fan, so with 2 empty the
        // drawn 13 lands on ordinal 12 and reads S2-6, while floor((13-1)/6)
        // said S3-1. The badge printed the arithmetic and the bubble printed
        // the plan (user, 2026-09-03: "it would say 3-1 and do 2-6. 2-6 was
        // actually correct. then it would go to 3-2 and i'd be drawing
        // 3-1"). One authority, one answer, before and after the click.
        const p = this._predictedCircuitSlot(layer, nm, circuitNum);
        return `${p.name}${tpl.sep}${p.tail}${tpl.suffix}`;
    }

    // Where circuit `circuitNum` WOULD land if it were drawn now: the multi
    // and physical tail the naming index will give it once it holds a
    // cabinet. Its ordinal is its place among the plan's circuit numbers
    // (with no gap that is the number itself), its multi the split-aware
    // segment that ordinal falls in, and its tail the box's lowest free tail
    // dealt in wall order with the tails already occupied - so a contiguous
    // 1..12 predicts 13 as S3-1, and 1,3..12 predicts 13 as S2-6, exactly
    // what the drawn circuit reads. A multi the plan does not have yet takes
    // the next number in its bucket and the same name ladder _namingFor
    // walks (hand-typed, distro-derived, template), so the label is the
    // label the wall prints, not a guess at it.
    //
    // A gap a Clear Circuit left on a custom screen, where no multi on a
    // distro holds its tail, is no place: the circuits after it close up
    // over it (2026-10-22), so the place it would take is the next
    // circuit's. Named there, it read the same as that circuit (Clear
    // Circuit on S1-2 of four: the badge read S1-2 beside circuit 3's
    // S1-2). The owner, 2026-11-04: "If they have not been attached to a
    // multi, they cannot be the same number." Such a gap is named as the
    // next circuit after the last drawn one (S1-4 there), a name no other
    // circuit holds. The active circuit stays on the gap (Next and Prev
    // step from it, 2026-10-22); a cabinet drawn on it seats it back in
    // its place, and the circuits after it move up a name again.
    _predictedCircuitSlot(layer, nm, circuitNum) {
        const n = Math.max(1, parseInt(circuitNum, 10) || 1);
        const drawn = [...nm.slots.keys()];
        const ordinal = this._customGapIsNoPlace(layer, n)
            ? drawn.length + 1
            : drawn.filter(k => k < n).length + 1;
        const segs = this._socaSegments(layer, drawn.length + 1);
        const seg = segs.find(s => ordinal >= s.start && ordinal <= s.end)
            || segs[segs.length - 1];
        const idx = seg.index;
        const at = ordinal - seg.start + 1;
        const rec = nm.socas.get(idx);
        if (rec) {
            // The box exists: the newcomer takes its lowest free tail, and
            // the box's tails are then read ascending in wall order - the
            // same rule socaCircuitPositions applies to a stored set.
            const have = (rec.positions || []).slice().sort((a, b) => a - b);
            // A plugged multi seats a newcomer between the tails either
            // side of it, so no circuit moves (_seatNewCustomCircuit).
            if (rec.distroId && this.usesCustomCircuits(layer)) {
                const lo = at >= 2 ? (have[at - 2] || 0) : 0;
                const hi = have[at - 1] || this.socaBoxSize(layer) + 1;
                for (let t = lo + 1; t < hi; t++) {
                    if (!have.includes(t)) return { name: rec.name, tail: t };
                }
            }
            let free = 1;
            while (have.includes(free)) free += 1;
            const tails = have.concat(free).sort((a, b) => a - b);
            return { name: rec.name, tail: tails[at - 1] || at };
        }
        // A multi the plan does not have yet, numbered the way _namingFor
        // will number it once it exists. On no distro that is the screen's
        // own template number for this multi index - per screen, so the
        // first box a screen opens is S1 whatever the rest of the show
        // prints. On a distro it is the lowest number no multi on that
        // distro holds - every number already dealt is held (ruling
        // 2026-10-16), so a gap a leaver left is filled first - and never
        // "the show's last number plus one". Its name comes off the same
        // ladder the drawn multis climb.
        const distroId = (layer.powerSocaDistro || {})[idx] || null;
        let number = nm.tpl.start + idx - 1;
        const predD = distroId ? this.getDistros().find(x => x.id === distroId) : null;
        const predFace = predD && typeof this.distroFace === 'function'
            ? this.distroFace(predD) : null;
        if (predFace) {
            // A face distro deals autos by _faceAutoNumber: every pin on it
            // and every auto it has already dealt are taken.
            const taken = new Set();
            for (const l of ((this.project && this.project.layers) || [])) {
                if ((l.type || 'screen') !== 'screen') continue;
                const entry = (this._circuitTailCache && this._circuitTailCache.get(l))
                    || (l === layer ? nm : null);
                if (!entry) continue;
                for (const r of entry.socas.values()) {
                    if (r.distroId === distroId) taken.add(r.number);
                }
            }
            number = this._faceAutoNumber(predD, predFace, layer, taken, null);
        } else if (distroId) {
            // Every multi already on the distro keeps its number (held or
            // pinned, _multiHeldNumbers), so the box this circuit opens
            // takes the lowest number none of them holds - the number the
            // naming pass deals it the moment it exists.
            const screens = ((this.project && this.project.layers) || [])
                .filter(l => (l.type || 'screen') === 'screen');
            const entryOf = (l) => (this._circuitTailCache && this._circuitTailCache.get(l))
                || (l === layer ? nm : null);
            const used = new Set();
            for (const l of screens.includes(layer) ? screens : [layer]) {
                const entry = entryOf(l);
                if (!entry) continue;
                for (const r of entry.socas.values()) {
                    if (r.distroId === distroId) used.add(r.number);
                }
            }
            number = 0;
            do { number += 1; } while (used.has(number));
        }
        const name = this._multiNameFor(layer, idx, number, distroId, nm.tpl);
        const pos = this.socaCircuitPositions(layer, idx, at);
        return { name, tail: pos[at - 1] || at };
    }

    // The six circuit colors a screen starts with: the Power tab's
    // "Circuit colors" preference, A to F, with the shipped color behind
    // any position the preference does not fill (app-preferences
    // getPreferenceCircuitColorList does the checking).
    getDefaultPowerCircuitColors() {
        const list = this.getPreferenceCircuitColorList();
        return { A: list[0], B: list[1], C: list[2], D: list[3], E: list[4], F: list[5] };
    }

    normalizeHexColor(value, fallback = '#FF0000') {
        const raw = String(value || '').trim();
        if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toUpperCase();
        if (/^[0-9a-fA-F]{6}$/.test(raw)) return `#${raw.toUpperCase()}`;
        return fallback;
    }

    // `app_version` on a project is the build that last wrote it (the
    // server stamps every POST /api/project and every new project;
    // serializeProjectForFile stamps the file). Parsed to [major, minor,
    // patch]; null for a project that carries none - every file saved
    // before the stamp existed (1.3.0) - or one that is not a version.
    parseAppVersion(value) {
        const m = /^\s*v?(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(value == null ? '' : value));
        return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : null;
    }

    // Was `project` last written by a build older than `version`, or by
    // one that did not stamp at all? The gate for a migration that
    // rewrites what an OLD build stored: a file this build (or a newer
    // one) wrote holds what the user chose, and is never migrated.
    projectPredatesVersion(version, project = this.project) {
        const saved = this.parseAppVersion(project && project.app_version);
        if (!saved) return true;
        const bar = this.parseAppVersion(version);
        for (let i = 0; i < 3; i += 1) {
            if (saved[i] !== bar[i]) return saved[i] < bar[i];
        }
        return false;
    }

    normalizePowerCircuitColors(colors, project = this.project) {
        // A screen that EXISTS: a letter it does not have, an entry that is
        // not a color, and the old default green all fill from the
        // SHIPPED set - never from the Preferences default, which is for a
        // NEW screen only (initializeLayerDefaults takes
        // getDefaultPowerCircuitColors). Reading the preference here made
        // every load repaint a circuit the user never chose a color for,
        // on every screen in the file, whenever the preference changed.
        // `project` is the one the map belongs to - the current project,
        // or the one being opened - and only its app_version is read.
        const shipped = this.getShippedCircuitColorList();
        const defaults = {
            A: shipped[0], B: shipped[1], C: shipped[2],
            D: shipped[3], E: shipped[4], F: shipped[5]
        };
        const next = { ...defaults };
        if (colors && typeof colors === 'object') {
            Object.keys(defaults).forEach(letter => {
                if (colors[letter]) {
                    next[letter] = this.normalizeHexColor(colors[letter], defaults[letter]);
                }
            });
        }
        // The old default green in D (#79FC4C) migrates to the shipped
        // green ONLY for a project written by a build older than 1.3.0 -
        // or one that carries no app_version at all, which is every file
        // saved before the stamp existed (projectPredatesVersion). A
        // project this build or a newer one wrote holds what the user
        // chose: a preset or a copy carrying the whole old set on purpose
        // looked exactly like an untouched old file, and was repainted on
        // the next open (2026-09-22). Within an old file, the migration
        // runs only when the stored map is, letter for letter, the set
        // that shipped alongside it - A #BC382F, B #CC6B30, C #D2E94D,
        // D #79FC4C, E #2145DC, F #7414F5 (compared upper case, so a
        // lower-case file still counts): a screen nobody colored,
        // carrying the old defaults whole. Any letter that differs, or is
        // missing, means a hand has been on this map and the green stays.
        // And a green that equals the Preferences default for D was
        // CHOSEN - the preference is how a new screen gets it - so it
        // stays whatever the other five hold. Until 2026-09-22 every
        // #79FC4C in D migrated, so a preference set to the old green on
        // purpose was repainted on every reload. The preference is read
        // here for that one guard only; nothing fills from it.
        if (!this.projectPredatesVersion(OLD_GREEN_MIGRATED_IN, project)) {
            return next;
        }
        const oldShipped = { A: '#BC382F', B: '#CC6B30', C: '#D2E94D',
                             D: '#79FC4C', E: '#2145DC', F: '#7414F5' };
        const stored = (colors && typeof colors === 'object') ? colors : {};
        const wholeOldSet = Object.keys(oldShipped).every(letter =>
            this.normalizeHexColor(stored[letter], '') === oldShipped[letter]);
        const chosenD = this.getPreferenceCircuitColorList()[3] === oldShipped.D;
        if (wholeOldSet && !chosenD) {
            next.D = defaults.D;
        }
        return next;
    }

    getPowerCircuitLetter(circuitNum) {
        let n = Math.max(1, parseInt(circuitNum, 10) || 1);
        let out = '';
        while (n > 0) {
            n -= 1;
            out = String.fromCharCode(65 + (n % 26)) + out;
            n = Math.floor(n / 26);
        }
        return out;
    }

    // The number the user reads for circuit `circuitNum`. An automatic
    // circuit's number already counts each circuit once. A custom screen
    // numbers RUNS - a shared circuit is several drawn numbers, one per leg,
    // under its first leg's - so each leg past the first, of every share
    // before this circuit, comes off: a custom wall of 3fers reads 1, 2, 3
    // like auto, not 1, 4, 7. With no shares this is the drawn number
    // itself, gaps a clear left included, exactly as before. Cached for the
    // render burst (every frame asks for every circuit's color).
    powerCircuitDisplayNum(layer, circuitNum) {
        const num = parseInt(circuitNum, 10);
        if (!layer || !Number.isFinite(num) || !this.usesCustomCircuits(layer)) return circuitNum;
        if (!this._displayNumCache) {
            this._displayNumCache = new Map();
            Promise.resolve().then(() => { this._displayNumCache = null; });
        }
        let folded = this._displayNumCache.get(layer);
        if (!folded) {
            const paths = layer.powerCustomPaths || {};
            const drawn = Object.keys(paths).map(n => parseInt(n, 10))
                .filter(n => Number.isFinite(n) && (paths[n] || []).length > 0);
            folded = this.appliedSplitterGroups(layer, drawn).merge
                .flatMap(g => g.slice(1)).sort((x, y) => x - y);
            this._displayNumCache.set(layer, folded);
        }
        return num - folded.filter(n => n < num).length;
    }

    getPowerCircuitColor(layer, circuitNum) {
        const colors = this.normalizePowerCircuitColors(layer && layer.powerCircuitColors);
        const n = Math.max(1, parseInt(this.powerCircuitDisplayNum(layer, circuitNum), 10) || 1);
        const slots = ['A', 'B', 'C', 'D', 'E', 'F'];
        const slotKey = slots[(n - 1) % slots.length];
        return colors[slotKey] || '#BC382F';
    }

    // Keep the caret where the user put it across an editor rebuild.
    //
    // Editing a label and pressing Tab fires the input's `change` handler,
    // which PUTs to the server. The browser moves focus to the NEXT input
    // immediately; the rebuild (`list.innerHTML = ''`) only happens a
    // round-trip later, when the response - or the socket `layer_updated`
    // echo - lands. By then the field the user is typing in is the one the
    // rebuild destroys, so focus falls to <body> and the next keystroke goes
    // nowhere. Pressing Tab again appears to work only because an unedited
    // field fires no `change` and nothing rebuilds.
    //
    // Capture the focused field's stable key plus its caret, then restore in
    // a microtask: that runs after the synchronous rebuild whichever return
    // path the builder takes, and does not care which of the two triggers
    // fired.
    // The text being typed into a keyed field and not yet committed: input
    // events record it, the field's change (its commit) drops it. Captured
    // on the document ahead of the field's own handlers, so a commit that
    // restates its panel synchronously is never mistaken for a draft.
    _trackEditorDrafts() {
        if (this._editorDraftsTracked || typeof document === 'undefined') return;
        this._editorDraftsTracked = true;
        const keyOf = (t) => (t && t.dataset ? t.dataset.lrdField : null);
        document.addEventListener('input', (e) => {
            const t = e.target;
            const key = keyOf(t);
            if (!key || t.tagName === 'SELECT' || t.type === 'checkbox'
                    || t.type === 'radio' || typeof t.value !== 'string') return;
            this._editorDraft = { key, value: t.value };
        }, true);
        document.addEventListener('change', (e) => {
            if (this._editorDraft && keyOf(e.target) === this._editorDraft.key) {
                this._editorDraft = null;
            }
        }, true);
    }

    // Does this field keep what it shows while its panel is brought up to
    // date? Only one being typed in does. A dropdown or a checkbox has no
    // half-typed state, and keeps the focus after its pick: left alone for
    // that, it went on showing the pick after an undo took it back (Max
    // splitter read 2fer with 3fer stored), and picking it again did
    // nothing. A number stepped with its arrows is stored at each step, so
    // it is held only with typing not yet committed. A field with no key
    // of its own has no record of that and is held while it has the focus.
    _fieldHeldForTyping(el) {
        if (!el || typeof document === 'undefined' || el !== document.activeElement) return false;
        if (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio') return false;
        const key = el.dataset ? el.dataset.lrdField : null;
        if (!key) return true;
        return !!(this._editorDraft && this._editorDraft.key === key);
    }

    _preserveEditorFocus() {
        const active = document.activeElement;
        const key = active && active.dataset ? active.dataset.lrdField : null;
        if (!key) return;
        // Text typed and not committed rides the wipe with the focus: a
        // rebuild nobody asked for (the page's own late layer_updated echo
        // restating the tray, a peer's edit) must not snap a half-typed
        // name back to the stored one under the person typing it.
        const draftRec = this._editorDraft;
        const draft = (draftRec && draftRec.key === key
            && draftRec.value === active.value) ? active.value : null;
        let start = null;
        let end = null;
        try {
            start = active.selectionStart;
            end = active.selectionEnd;
        } catch (_) {
            // Not every input type exposes a selection (number, color, ...).
            start = null;
            end = null;
        }
        Promise.resolve().then(() => {
            const el = document.querySelector(`[data-lrd-field="${key}"]`);
            // Gone - the port/circuit count shrank out from under it. Leave
            // focus alone rather than throwing.
            if (!el || el === document.activeElement) return;
            // A collapsed section swallows focus() silently (the field is
            // display:none), so the restore opens the section first - the
            // stated rule for any programmatic focus into a folded section.
            if (typeof this._expandSectionsFor === 'function') {
                this._expandSectionsFor(el);
            }
            // Unless the field took newer typing since (its own input event
            // replaced the draft) - that is the text now.
            if (draft !== null && this._editorDraft === draftRec && el.value !== draft) {
                el.value = draft;
            }
            try {
                el.focus();
            } catch (_) {
                return;
            }
            if (start === null || typeof el.setSelectionRange !== 'function') return;
            try {
                el.setSelectionRange(start, end);
            } catch (_) { /* selection unsupported on this element */ }
        });
    }

    // The synchronous sibling of the round-trip delay _preserveEditorFocus()
    // was written for.
    //
    // The label editors above only rebuild when the PUT response (or socket
    // echo) lands, so by the time their wipe runs the Tab gesture is over and
    // document.activeElement IS the field the user landed in - the helper can
    // see it and put it back. Several editors in this suite (the Port List
    // name cells, the patch rail, the distro panel, the soca runs) restate
    // their DOM synchronously inside the field's own `change` handler
    // instead. That runs MID-gesture: the browser has already chosen the next
    // tab stop but not focused it yet, so the wipe destroys a target no
    // capture can know about and focus falls to <body>.
    //
    // So those sites push the restate one macrotask out. The gesture then
    // completes onto the real element, and the rebuild that follows goes
    // through _preserveEditorFocus() exactly like every round-trip rebuild
    // does. Model writes and undo snapshots stay in the handler - only the
    // DOM restatement moves.
    //
    // A tray drawn again after a rebuild was asked for already shows it,
    // so the rebuild lets the tray's render go (the rest of fn still runs):
    // the tray is up to 70 ms on a big wall, and a Power tab switch asked
    // for it four times, an undo four, a checkbox two (render coalescing,
    // 2026-12-19). `_rebuildAskedAt`, while set (_askRebuildsFrom), is the
    // tray draw the asks are counted from instead of now: a tab switch or
    // an undo draws the tray itself, after everything it asks for. An ask
    // made while updateUI is gating (_gateRebuildsThisTask) also lets the
    // render go when every step taken since the tray was drawn only
    // changed what the canvas shows (_dockShowsCurrentSteps).
    _rebuildAfterGesture(fn) {
        const asked = this._rebuildAskedAt != null ? this._rebuildAskedAt : (this._dockDraws || 0);
        const gated = !!this._rebuildGated;
        setTimeout(() => {
            const current = (this._dockDraws || 0) > asked
                || (gated && typeof this._dockShowsCurrentSteps === 'function' && this._dockShowsCurrentSteps());
            if (!current) {
                fn();
                return;
            }
            const was = this._dockRenderCurrent;
            this._dockRenderCurrent = true;
            try {
                fn();
            } finally {
                this._dockRenderCurrent = was;
            }
        }, 0);
    }

    // Runs fn with every rebuild it asks for counted from tray draw `at`
    // (see _rebuildAfterGesture): the caller draws the tray itself after
    // `at`, and changes nothing after that draw.
    _askRebuildsFrom(at, fn) {
        const was = this._rebuildAskedAt;
        this._rebuildAskedAt = was != null ? Math.min(was, at) : at;
        try {
            return fn();
        } finally {
            this._rebuildAskedAt = was;
        }
    }

    // updateUI's refresh, and whatever its caller does next in the same
    // breath, ask for rebuilds that are let go when only display settings
    // changed since the tray was drawn (_rebuildAfterGesture).
    _gateRebuildsThisTask() {
        if (this._rebuildGated) return;
        this._rebuildGated = true;
        queueMicrotask(() => { this._rebuildGated = false; });
    }

    // The per-port override editor died with the Signal sidebar. The
    // overrides themselves are untouched: the Fallback Labels block in
    // Data Settings bulk-applies and clears them, an assigned port renames
    // on its dock chip, and the canvas keeps drawing every stored
    // override. Kept as a no-op because every "labels may have moved" path
    // calls it.
    updatePortLabelEditor() {
    }


    // Same story on the power side: the per-circuit override edits on its
    // circuit chip in the dock (which every naming path already redraws),
    // and the Circuit Labels block in Power Settings bulk-applies and
    // clears. Kept as a no-op for its callers.
    updatePowerLabelEditor() {
    }


    updatePowerCircuitColorEditor() {
        if (!this.currentLayer) return;
        const section = document.getElementById('power-circuit-color-section');
        const list = document.getElementById('power-circuit-color-list');
        if (section) {
            section.style.display = this.currentLayer.powerColorCodedView ? 'block' : 'none';
        }
        if (!list) return;
        this._preserveEditorFocus();
        list.innerHTML = '';
        const colors = this.normalizePowerCircuitColors(this.currentLayer.powerCircuitColors);
        Object.keys(colors).forEach((letter, index) => {
            const row = document.createElement('div');
            row.style.display = 'grid';
            row.style.gridTemplateColumns = '20px 26px 1fr';
            row.style.gap = '6px';
            row.style.alignItems = 'center';

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.setAttribute('data-circuit-letter', letter);
            cb.dataset.lrdField = `power-circuit-color-${letter}`;

            const swatch = document.createElement('div');
            swatch.style.width = '20px';
            swatch.style.height = '20px';
            swatch.style.borderRadius = '4px';
            swatch.style.border = '1px solid #333';
            swatch.style.background = colors[letter];

            const text = document.createElement('div');
            text.style.fontSize = '12px';
            text.style.color = '#ccc';
            text.textContent = _t('Circuit {n}', { n: index + 1 });

            row.appendChild(cb);
            row.appendChild(swatch);
            row.appendChild(text);
            list.appendChild(row);
        });
    }
}

for (const k of Object.getOwnPropertyNames(_Naming.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Naming.prototype, k));
    }
}
