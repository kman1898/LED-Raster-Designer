// app-capacity: the port capacity rules for LEDRasterApp - supported
// bit depths and frame rates per processor, the Low Latency profiles and
// their derates, minimum load width, the port capacity lookup table
// walk, the rectangle constraint, and the Low Latency / bit depth UI
// that reflects them.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, sendClientLogOnChange } from './helpers.js';

// floor(a / b) for non-negative safe integers, exactly. The float quotient
// is corrected by one either way, so a quotient that lands a hair under a
// whole number cannot lose a pixel to rounding.
function floorDiv(a, b) {
    let q = Math.floor(a / b);
    if (q * b > a) q -= 1;
    else if ((q + 1) * b <= a) q += 1;
    return q;
}

class _Capacity {
    // Get supported bit depths for a processor
    getSupportedBitDepths(processorType) {
        const table = this.portCapacityTables[processorType];
        if (!table) return [8, 10, 12];
        return Object.keys(table).map(Number).sort((a, b) => a - b);
    }
    
    // Get supported frame rates for a processor + bit depth
    getSupportedFrameRates(processorType, bitDepth) {
        const table = this.portCapacityTables[processorType];
        if (!table || !table[bitDepth]) return [];
        return Object.keys(table[bitDepth]).map(Number).sort((a, b) => a - b);
    }
    
    // v0.11.0: descriptor for a processor's Low Latency behavior, or null when
    // the processor has no entry (a stale value like the retired brompton-ull).
    getLowLatencyProfile(processorType) {
        return this.lowLatencyProfiles[processorType || 'novastar-armor'] || null;
    }

    // v0.11.0: true when the processor's Low Latency behavior is real but its
    // math has not shipped yet ('y-derate' / 'port-width' in pass 1). Callers
    // must SAY so rather than let the displayed capacity imply it is included.
    isLowLatencyCapacityPending(processorType) {
        const profile = this.getLowLatencyProfile(processorType);
        if (!profile || !profile.supported) return false;
        const kind = (profile.capacity && profile.capacity.kind) || 'none';
        return !this.lowLatencyImplementedKinds.includes(kind);
    }

    // v0.11.0: apply the processor's Low Latency capacity behavior on top of a
    // table lookup.
    //   'factor'      - Brompton publishes ULL as the normal column halved and
    //                   floored, so floor here too. Flooring also means we
    //                   never hand back MORE capacity than the manual does.
    //   'none'        - no pixels-per-port cost.
    //   'novastar-ll' - geometric: the table value IS the port's TOTAL, so it
    //                   comes back unchanged. The (1 - Y/H) derate needs each
    //                   port's position and is applied in
    //                   calculatePortAssignments instead.
    applyLowLatencyCapacity(capacity, processorType, lowLatency) {
        if (!lowLatency || !(capacity > 0)) return capacity;
        const profile = this.getLowLatencyProfile(processorType);
        if (!profile || !profile.supported) return capacity;
        const cap = profile.capacity || {};
        if (cap.kind === 'factor') return Math.floor(capacity * cap.factor);
        return capacity;
    }

    // v0.11.0: the geometric Low Latency rules for THIS layer, or null when
    // they do not apply (low latency off, or a processor family whose low
    // latency is a plain capacity change). Returns the descriptor's own
    // capacity block: { yDerate } - true on every NovaStar line, legacy and
    // COEX, per NovaStar's own answer.
    getLowLatencyGeometry(layer) {
        if (!layer || !layer.lowLatency) return null;
        if ((layer.type || 'screen') !== 'screen') return null;
        const profile = this.getLowLatencyProfile(layer.processorType || 'novastar-armor');
        if (!profile || !profile.supported) return null;
        const cap = profile.capacity || {};
        return cap.kind === 'novastar-ll' ? cap : null;
    }

    // v0.11.0: pixel-raster height of the layer's OWN canvas - the H in the
    // NovaStar (1 - Y/H) derate. Panel x/y are already canvas-relative (the
    // server builds them from offset_x/offset_y), so they compare directly
    // against this. Falls back to the pre-canvases project raster, then 0;
    // 0 means "unknown" and callers must not derate rather than guess.
    getLayerCanvasHeight(layer) {
        if (!layer) return 0;
        const canvases = (this.project && this.project.canvases) || [];
        const canvas = (Array.isArray(canvases) && layer.canvas_id)
            ? canvases.find(c => c && c.id === layer.canvas_id)
            : null;
        const height = canvas
            ? Number(canvas.raster_height) || 0
            : Number(this.project && this.project.raster_height) || 0;
        return height > 0 ? height : 0;
    }

    // v0.11.0: capacity of one NovaStar Low Latency port, given the topmost
    // canvas Y of its visible cabinets. Every NovaStar line calls this now -
    // top alignment is a requirement of the mode itself, not a COEX extra.
    // `total` is the plain table lookup at the current bit depth and frame
    // rate - never a fixed constant, so the derate tracks 8/10/12-bit and the
    // frame rate like everything else.
    // Y = 0 (a top-aligned port, which is what a correctly built layout gives)
    // returns `total` untouched. An unknown canvas height derates NOTHING.
    //
    // Computed as floor((H - Y) x total / H), in integers. The obvious
    // floor((1 - Y/H) x total) loses a pixel whenever 1 - Y/H is not exact in
    // floating point: H 720, Y 576 on 1,649,305 is exactly 329,861, and the
    // float form gave 329,860.
    lowLatencyPortCapacity(total, minY, canvasHeight) {
        if (!(total > 0)) return 0;
        if (!(canvasHeight > 0)) return total;
        const y = Number(minY) || 0;
        if (y <= 0) return total;
        if (y >= canvasHeight) return 0;
        const rest = canvasHeight - y;
        if (Number.isInteger(total) && Number.isInteger(rest)
                && Number.isInteger(canvasHeight)
                && Number.isSafeInteger(rest * total)) {
            return floorDiv(rest * total, canvasHeight);
        }
        // A fractional position (not something the app builds) keeps the
        // same order of operations, multiply before divide.
        return Math.floor((rest * total) / canvasHeight);
    }

    // v0.11.0: NovaStar 5G's minimum Ethernet-port load width, in pixels, or 0
    // for every other processor - which is to say "this rule does not exist
    // there", not "the threshold happens to be zero".
    //
    // PROVENANCE, so nobody widens this later: NovaStar publish the note under
    // the "Ethernet Port Load Capacity" table on their 5G page (XA50 Pro /
    // CA50E receiving cards) and NOWHERE else -
    //   "The load capacity of a single Ethernet port can only achieve its
    //    maximum when the load width is 128 pixels or more. If the load width
    //    is less than that, the load capacity will be reduced accordingly,
    //    calculated as (128 - load width) x load height."
    // It is deliberately NOT applied to novastar-armor, novastar-coex-1g,
    // brompton, megapixel-1g or megapixel-2.5g. The owner has rejected
    // extending it to those lines, including on a "it is the conservative
    // direction" argument: the rule is not published for them, and inventing
    // it would under-report their capacity and add ports to a live show for no
    // reason. Change the processor key here only against a published source.
    novastarMinLoadWidth(processorType) {
        return processorType === 'novastar-5g' ? 128 : 0;
    }

    // v0.11.0: `capacity` less the 5G minimum-load-width penalty, for a port
    // whose VISIBLE cabinets span `width` x `height` pixels.
    //
    // "load width" is the ETHERNET PORT'S load width - the horizontal pixel
    // extent of the cabinets carried on that port - not one cabinet's width.
    // A port carrying two 60 x 120 cabinets side by side is 120 px wide, so
    // 120 < 128 and it IS penalized.
    //
    // Physically the controller reserves a band at least 128 px wide: a port
    // filling only 120 px of it wastes (128 - 120) x height, and the usable
    // capacity drops by exactly that wasted area. Same "reserved area" idea as
    // the Armor bounding-rectangle rule. Clamped at 0 - a port narrow and tall
    // enough to eat the whole figure carries nothing, not a negative.
    minLoadWidthPortCapacity(capacity, processorType, width, height) {
        const minWidth = this.novastarMinLoadWidth(processorType);
        if (!(minWidth > 0) || !(capacity > 0)) return capacity;
        const w = Number(width) || 0;
        const h = Number(height) || 0;
        if (!(w > 0) || !(h > 0) || w >= minWidth) return capacity;
        return Math.max(0, capacity - ((minWidth - w) * h));
    }

    // Calculate port capacity: the published table, or the formula behind it
    // for a rate between two rows (see lookupPortCapacity).
    // v0.11.0: `lowLatency` layers the processor's Low Latency behavior on
    // top of the raw lookup. Split in two so pass 2, which needs per-port
    // geometry, has a seam that does not disturb the table lookup.
    calculatePortCapacity(bitDepth, frameRate, processorType, lowLatency = false) {
        const capacity = this.lookupPortCapacity(bitDepth, frameRate, processorType);
        return this.applyLowLatencyCapacity(capacity, processorType, lowLatency);
    }

    // The exact formula figure for a processor whose table is formula-derived
    // (portCapacityFormulas), at a WHOLE frame rate, or null when the
    // processor has no formula. Integer arithmetic throughout, floored.
    formulaPortCapacity(processorType, bitDepth, wholeRate) {
        const formula = this.portCapacityFormulas
            && this.portCapacityFormulas[processorType];
        if (!formula) return null;
        const budget = formula.budget && formula.budget[bitDepth];
        const perPixel = formula.perPixel && formula.perPixel[bitDepth];
        if (!(budget > 0) || !(perPixel > 0) || !(wholeRate > 0)) return null;
        return floorDiv(budget, perPixel * wholeRate);
    }

    // Raw manufacturer-table lookup, before any Low Latency behavior.
    //
    // A rate with a published row reads that row. A rate BETWEEN two rows is
    // never interpolated: capacity runs as 1 / frame rate, so a straight line
    // between two rows always sits above the curve and overstates capacity
    // (Armor 8-bit 72 Hz read 593,749 that way against a true 549,768). It
    // is answered one of two ways instead:
    //   - formula-derived tables (portCapacityFormulas: Armor, COEX 1G,
    //     Brompton and its retired ULL half) - the exact floored formula at
    //     the rate rounded UP to a whole Hz. Rounding up is the conservative
    //     side, and it is what puts 23.976 / 29.97 / 59.94 on the published
    //     24 / 30 / 60 rows exactly as before.
    //   - published-only tables (NovaStar 5G, Megapixel HELIOS) - the nearest
    //     published row AT OR ABOVE the rate. A faster rate is less capacity,
    //     so that row understates the truth: more ports, never fewer.
    lookupPortCapacity(bitDepth, frameRate, processorType) {
        processorType = processorType || 'novastar-armor';
        const table = this.portCapacityTables[processorType];
        
        if (!table) return 0;
        
        // Find closest bit depth
        const availableBitDepths = Object.keys(table).map(Number);
        let useBitDepth = bitDepth;
        if (!table[bitDepth]) {
            // Find closest available bit depth (prefer higher for safety)
            useBitDepth = availableBitDepths.reduce((best, bd) => 
                Math.abs(bd - bitDepth) < Math.abs(best - bitDepth) ? bd : best
            );
        }
        
        const fpsTable = table[useBitDepth];
        if (!fpsTable) return 0;

        const rate = Number(frameRate);
        const fpsList = Object.keys(fpsTable).map(Number).sort((a, b) => a - b);
        if (!(rate > 0) || fpsList.length === 0) return 0;
        
        // Below the table: clamp UP to the lowest published row. Capacity runs
        // as 1/frame rate, so the lowest published row is LESS capacity than a
        // slower frame rate really has - the conservative direction, more
        // ports than needed and never fewer. It is also the only way 23.976 Hz
        // (offered in the frame rate list, below every table's 24 Hz first
        // row) has an answer at all, and the tables round it to 24 anyway.
        // Nothing is extrapolated below the table, formula or not.
        if (rate <= fpsList[0]) return fpsTable[fpsList[0]];
        // ABOVE the table: no capacity. DANGEROUS as it stood - this clamped
        // to the LAST row, so novastar-armor (no row past 120 Hz) answered a
        // 240 Hz question with its 120 Hz figure: double the real capacity and
        // therefore half the ports. The group settings dialog can produce
        // exactly that state, because processor, bit depth and frame rate are
        // picked independently of one another.
        //
        // Nothing is extrapolated to replace it, not even where a formula
        // exists: the last row is the fastest rate the manufacturer documents
        // the product at, and a formula only fills the gaps BETWEEN its rows.
        // So a frame rate past the end of the table has no answer - and 0 is
        // the value the UI already treats as "no capacity": Pixels/Port
        // renders "N/A", Panels/Port renders ERROR, Ports Required renders
        // ERROR, and calculatePortAssignments returns no assignment rather
        // than a plausible map. Loud and empty beats quiet and wrong. Use
        // getSupportedFrameRates to see what a processor actually publishes.
        if (rate > fpsList[fpsList.length - 1]) return 0;

        // Formula-derived: the published row when there is one (every row is
        // the formula exactly), else the formula itself, at the rate rounded
        // up to a whole Hz.
        const wholeRate = Math.ceil(rate);
        if (this.portCapacityFormulas && this.portCapacityFormulas[processorType]) {
            if (fpsTable[wholeRate]) return fpsTable[wholeRate];
            const derived = this.formulaPortCapacity(processorType, useBitDepth, wholeRate);
            return derived === null ? 0 : derived;
        }

        // Published-only: the nearest published row at or above the rate.
        const atOrAbove = fpsList.find(fps => fps >= rate);
        return atOrAbove === undefined ? 0 : fpsTable[atOrAbove];
    }
    
    // Check if processor uses rectangle-based port assignment (NovaStar Armor only)
    usesRectangleConstraint(processorType) {
        return processorType === 'novastar-armor';
    }
    
    // v0.11.0: keep the Low Latency checkbox and its note in step with the
    // selected layer's processor. The note is the descriptor's own text; when
    // the behavior is a pass-2 geometric one the note says the constraint is
    // NOT in the figures, so nobody reads an unchanged Pixels/Port as proof
    // that low latency has been accounted for.
    //
    // Three things sit in this area and they each say ONE thing, once:
    //   #low-latency-note        - beside the checkbox, what turning Low
    //                              Latency ON would cost. Shown only while it
    //                              is OFF, because once it is on the rules list
    //                              says the same thing properly and at length.
    //   #low-latency-rules       - under the readout, the rules in force for
    //                              this processor. Shown only while ON.
    //   #low-latency-derate-note - under the rules, what the derate is costing
    //                              THIS screen right now. Shown only when a
    //                              port is actually being derated.
    // Two of the three can be on screen at a time and they never overlap.
    updateLowLatencyUI() {
        const checkbox = document.getElementById('low-latency');
        const note = document.getElementById('low-latency-note');
        // The derate note below the figures is re-stated by
        // updatePortCapacityDisplay once the ports are known; clear it here so
        // it cannot survive that function's early returns on a stale layer.
        this.setLowLatencyDerateNote(null);
        // Same reason: a stale layer's rules must not outlive it.
        this.setLowLatencyRules(null);
        if (!checkbox && !note) return;

        const layer = this.currentLayer;
        const isScreen = !!layer && (layer.type || 'screen') === 'screen';
        const processorType = (isScreen && layer.processorType) || 'novastar-armor';
        const profile = isScreen ? this.getLowLatencyProfile(processorType) : null;
        const supported = !!(profile && profile.supported);
        const enabled = !!(isScreen && layer.lowLatency && supported);

        if (checkbox) {
            checkbox.checked = !!(isScreen && layer.lowLatency);
            checkbox.disabled = !supported;
        }
        if (note) {
            // v0.11.0: stand down once the rules list is up. This note used to
            // show in both states, which put a short version of the rules
            // directly above the long version and read as two half-answers.
            // (the profiles' own texts are marked where they are written:
            // app-core.js lowLatencyProfiles)
            let text = (supported && !enabled && profile.note) ? _t(profile.note) : '';
            if (text && this.isLowLatencyCapacityPending(processorType)) {
                text += ` ${_t('Not applied to the figures below yet.')}`;
            }
            note.textContent = text;
            // v0.11.0: the receiving-card list is a tooltip - too long for the
            // note itself, and the MRV328/MRV336 trap is already in the note.
            // Set in both states: the rules list carries the same tooltip on
            // its own card line, and this one is what the checkbox row offers.
            note.title = supported && profile.cards ? _t(profile.cards) : '';
        }
        if (enabled) this.setLowLatencyRules(profile);
    }

    // v0.11.0: list the Low Latency rules in force for the selected layer's
    // processor, directly under the Pixels/Port readout - the one figure that
    // cannot show them. That figure is the flat table lookup for the whole
    // layer, so it carries neither the per-port (1 - Y/H) derate nor the 5G
    // narrow-port penalty, and on its own it can disagree with the per-port
    // percentages on the canvas. This list is what reconciles the two.
    //
    // `profile` is the lowLatencyProfiles entry, or null to clear (Low Latency
    // off, no layer, an image layer, or a stale processor with no entry).
    //
    // DISPLAY ONLY. Every rule here is already in the math - see
    // applyLowLatencyCapacity ('factor' / 'none'), lowLatencyPortCapacity
    // ((1 - Y/H)) and minLoadWidthPortCapacity (the 128 px penalty). The 128 px
    // rule appears only on the entry whose novastarMinLoadWidth is non-zero, so
    // the UI's scope is the math's scope rather than a rule invented for the
    // other lines.
    setLowLatencyRules(profile) {
        const el = document.getElementById('low-latency-rules');
        if (!el) return;
        const rules = (profile && Array.isArray(profile.rules)) ? profile.rules : [];
        el.textContent = '';
        if (rules.length === 0) {
            el.style.display = 'none';
            return;
        }
        rules.forEach(rule => {
            const item = document.createElement('li');
            item.textContent = rule && rule.text ? _t(rule.text) : '';
            if (rule && rule.tip) item.title = _t(rule.tip);
            el.appendChild(item);
        });
        el.style.display = '';
    }

    // v0.11.0: say WHY a Low Latency port count moved. Pixels/Port is the
    // port's TOTAL; a NovaStar port that does not start at canvas Y=0 keeps
    // only (1 - Y/H) of it, so without this line nudging a screen down the
    // canvas would silently change Ports Required and read as a bug. `derate`
    // is layer._lowLatencyDerate - null whenever nothing was derated, and then
    // the line is cleared.
    setLowLatencyDerateNote(derate) {
        const el = document.getElementById('low-latency-derate-note');
        if (!el) return;
        if (!derate || !(derate.deratedPorts > 0)) {
            el.textContent = '';
            el.style.display = 'none';
            return;
        }
        el.textContent = _tn('Low Latency: {n} of {total} port starts below the top of the {height} px '
                + 'canvas, so capacity there drops to as little as {low} px, from {full} px.',
            'Low Latency: {n} of {total} ports start below the top of the {height} px '
                + 'canvas, so capacity there drops to as little as {low} px, from {full} px.',
            derate.deratedPorts, {
                total: derate.totalPorts,
                height: derate.canvasHeight.toLocaleString('en-US'),
                low: derate.worstCapacity.toLocaleString('en-US'),
                full: derate.portCapacity.toLocaleString('en-US'),
            });
        el.style.display = '';
    }

    // The log's line for a screen's port figures (updatePortCapacityDisplay):
    // pixels a port carries, cabinets a port, ports needed, and why a figure
    // is what it is - no published figure for the rate, a Low Latency
    // derate down the canvas, a capacity error. Written when they change
    // for that screen, never per draw (2026-11-19 logging audit, phase 3).
    _logPortCapacity(layer, f) {
        if (!layer || layer.id == null || !f) return;
        const why = [];
        if (!(f.portCapacity > 0)) {
            const rates = this.getSupportedFrameRates(f.processorType, f.bitDepth);
            why.push(rates.length && f.frameRate > rates[rates.length - 1]
                ? `no published figure at ${f.frameRate} Hz ${f.bitDepth}-bit (published: ${rates.join(', ')} Hz)`
                : 'no capacity figure for this processor and setting');
        } else if (f.panelsPerPort < 1) {
            why.push('one cabinet is more pixels than a port carries');
        }
        const derate = layer._lowLatencyDerate;
        if (derate && derate.deratedPorts > 0) {
            why.push(`Low Latency: ${derate.deratedPorts} of ${derate.totalPorts} ports start below the top `
                + `of the ${derate.canvasHeight} px canvas, as little as ${derate.worstCapacity} px a port`);
        } else if (layer.lowLatency && this.isLowLatencyCapacityPending(f.processorType)) {
            why.push('Low Latency on, its capacity rule for this processor is not counted yet');
        }
        const error = f.error ? String(f.error.message || f.error).slice(0, 160) : null;
        if (error) why.push(error);
        const sig = [f.processorType, f.bitDepth, f.frameRate, !!layer.lowLatency, f.portCapacity,
                     f.panelsPerPort, f.ports, why];
        // A screen first seen with nothing to explain says nothing; a
        // change after that, or a first look at a problem, is said.
        sendClientLogOnChange(`capacity:${layer.id}`, sig, 'capacity_figured', (first) => (first && !why.length ? null : {
            id: layer.id, name: layer.name, processor: f.processorType, bitDepth: f.bitDepth,
            frameRate: f.frameRate, lowLatency: !!layer.lowLatency, pixelsPerPort: f.portCapacity,
            panelsPerPort: f.panelsPerPort, ports: f.ports, ...(why.length ? { why } : {}),
        }), {
            area: 'data',
            level: why.length && (!(f.portCapacity > 0) || f.panelsPerPort < 1 || error) ? 'warn' : 'info',
            msg: `Port capacity: ${layer.name} (#${layer.id}) ${f.processorType} ${f.bitDepth}-bit `
                + `${f.frameRate} Hz${layer.lowLatency ? ' Low Latency' : ''}: `
                + `${f.portCapacity > 0 ? `${f.portCapacity} px a port, ${f.panelsPerPort} cabinets a port` : 'no figure'}, `
                + `${f.ports} ports${why.length ? ` (${why.join('; ')})` : ''}`,
            fold: `capacity:${layer.id}`,
        });
    }

    // The bit depths the selected screen's processor takes. This draws the
    // list and nothing else: a screen is never changed by being looked at.
    updateBitDepthOptions() {
        const layer = this.currentLayer;
        if (!layer) return;
        this._processingOptions('bit-depth', this.getSupportedBitDepths(layer.processorType || 'novastar-armor'),
            layer.bitDepth || 8, n => _t('{n}-bit', { n }), n => _t('{n}-bit (not supported)', { n }));
    }

    // A select of bit depths or frame rates, on the screen's own value. A
    // value the processor does not take (a show saved that way) is shown as
    // what it is, and cannot be picked again once left.
    _processingOptions(id, offered, current, text, textOff) {
        const select = document.getElementById(id);
        if (!select) return;
        select.innerHTML = '';
        const add = (value, label, off) => {
            const opt = document.createElement('option');
            opt.value = value;
            opt.textContent = label;
            opt.disabled = off;
            select.appendChild(opt);
        };
        if (!offered.includes(current)) add(current, textOff(current), true);
        offered.forEach(value => add(value, text(value), false));
        select.value = current;
    }

    // The processor was chosen for these screens: a bit depth or a frame rate
    // it does not take moves to one it does, as part of the same step.
    //
    // The rate falls to the next published one DOWN: the processor cannot run
    // the faster one at all, so the screen is really running a slower one and
    // the published figure for THAT rate is the true figure. Never silent: a
    // slower rate means more pixels a port, so fewer ports than were planned.
    // Returns the screens whose rate moved, for _sayRateMoved.
    settleProcessing(layers) {
        const moved = [];
        (layers || []).forEach(layer => {
            if (!layer || (layer.type || 'screen') !== 'screen') return;
            const processorType = layer.processorType || 'novastar-armor';
            const depths = this.getSupportedBitDepths(processorType);
            if (!depths.includes(layer.bitDepth || 8)) layer.bitDepth = depths[0];
            const rates = this.getSelectableFrameRates(processorType);
            const from = layer.frameRate || 60;
            if (rates.includes(from)) return;
            const below = rates.filter(r => r < from);
            layer.frameRate = below.length ? Math.max(...below) : Math.min(...rates);
            moved.push({ layer, processorType, from, to: layer.frameRate });
            sendClientLog('frame_rate_snapped_to_published', {
                layerId: layer.id, processorType, from, to: layer.frameRate,
                direction: below.length ? 'down' : 'lowest-published',
            });
        });
        return moved;
    }

    // Said once, for the selected screen when it is one of them.
    _sayRateMoved(moved) {
        if (!moved || !moved.length) return;
        const say = moved.find(m => m.layer === this.currentLayer) || moved[0];
        // Name the processor the way the user sees it in the control -
        // "NovaStar (Legacy)", not "novastar-armor".
        const procSelect = document.getElementById('processor-type');
        const procOpt = procSelect && Array.from(procSelect.options).find(o => o.value === say.processorType);
        this._toast(
            _t('{processor} has no published figure at {rate} Hz. '
                + 'This screen is now {now} Hz, so check its port count.',
               { processor: procOpt ? procOpt.textContent.trim() : say.processorType, rate: say.from, now: say.to }),
            false, 7000);
    }
}

for (const k of Object.getOwnPropertyNames(_Capacity.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Capacity.prototype, k));
    }
}
