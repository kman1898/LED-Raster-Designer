// app-port-routing: the data-port routing engine for LEDRasterApp.
// calculatePortAssignments walks a screen's cabinets into per-port runs under
// the processor's published capacity, and the frame-rate helpers
// (publishedFrameRates, updateFrameRateOptions) keep the offered rates to the
// rows a figure is published for. Moved verbatim out of app-export-io.js and
// attached to the prototype via the carrier class.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, isVerticalFlowPattern, isZFlowPattern } from './helpers.js';

class _PortRouting {
    // Does this cabinet carry NO data? Hidden, or the legacy `blank` flag -
    // a file from before the UI moved blanking onto `hidden` can hold
    // blank: true with hidden: false. The owner's ruling: a blank does not
    // exist. It carries no pixels and takes no port, exactly like hidden;
    // the walk used to count one as load (90 such blanks turned a 3-port
    // screen into 6). Data side only - the shared traversal helpers keep
    // reading `hidden`, and calculatePortAssignments applies this on top.
    isPanelDataDark(panel) {
        return !!panel && (!!panel.hidden || !!panel.blank);
    }

    // The frame rates a processor actually PUBLISHES a per-port figure for.
    //
    // Intersection across bit depths, not union: a rate present at 8-bit but
    // missing at 12-bit would have no published figure the moment the user
    // changed bit depth, which is the thing this exists to prevent.
    // Rounded, because a published row answers every rate that rounds UP to
    // it in lookupPortCapacity - 23.976 reads the published 24 Hz row, 29.97
    // the 30, 59.94 the 60. Those three are
    // safe to offer: each is slightly SLOWER than the row it borrows, and
    // capacity rises as frame rate falls, so the published figure understates
    // them. Understating means more ports, never fewer.
    publishedFrameRates(processorType) {
        const table = this.portCapacityTables
            && this.portCapacityTables[processorType || 'novastar-armor'];
        if (!table) return null;
        const perDepth = Object.keys(table)
            .map(bd => new Set(Object.keys(table[bd] || {}).map(Number)))
            .filter(s => s.size > 0);
        if (perDepth.length === 0) return null;
        return perDepth.reduce((acc, s) => new Set([...acc].filter(r => s.has(r))));
    }

    // v0.11.0: the list is built from the processor's own published rows.
    //
    // It used to be a fixed list of 19 rates, narrowed only by "<= 120 for
    // Armor" - so a NovaStar screen could be set to 48, 72, 100, 150, 180, 192
    // or 200 Hz, none of which NovaStar publish a figure for. lookupPortCapacity
    // then INTERPOLATED between the neighboring rows, and because capacity
    // runs as 1/fps the straight line always sits ABOVE the curve: +11% at
    // 100 Hz, +8% at 72. Overstated capacity under-counts ports, which is the
    // direction that leaves a crew short on site. Brompton was never affected -
    // its table already covers every rate offered. (lookupPortCapacity no
    // longer interpolates at all: a rate a file still carries between two
    // rows gets the exact formula, or the published row above it.)
    //
    // A rate with no published figure is now simply not offerable.
    updateFrameRateOptions() {
        const frameRateSelect = document.getElementById('frame-rate');
        if (!frameRateSelect || !this.currentLayer) return;

        const processorType = this.currentLayer.processorType || 'novastar-armor';
        const currentFrameRate = this.currentLayer.frameRate || 60;

        const baseRates = [
            23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 72, 100, 120, 144, 150, 180, 192, 200, 240, 250
        ];

        const published = this.publishedFrameRates(processorType);
        // No table at all (an unknown processor) keeps every rate rather than
        // emptying the control and stranding the user.
        const allowedRates = published
            ? baseRates.filter(rate => published.has(Math.round(rate)))
            : baseRates;
        if (allowedRates.length === 0) allowedRates.push(currentFrameRate);

        frameRateSelect.innerHTML = '';
        allowedRates.forEach(rate => {
            const opt = document.createElement('option');
            opt.value = rate;
            opt.textContent = `${rate} Hz`;
            frameRateSelect.appendChild(opt);
        });

        if (allowedRates.includes(currentFrameRate)) {
            frameRateSelect.value = currentFrameRate;
            return;
        }

        // An existing project on a rate this processor does not publish - a
        // file saved before this list was narrowed, or a processor change.
        // Fall back to the highest published rate BELOW it.
        //
        // Down, not up, because this is not an approximation of the capacity
        // at the old rate - the processor cannot run that rate at all, so the
        // screen is genuinely running a slower one, and the published figure
        // for THAT rate is the true figure rather than a conservative stand-in.
        // A processor topping out at 60 asked for 72 or 120 lands on 60.
        //
        // It used to fall back to a flat 60 Hz regardless, which could jump a
        // 240 Hz screen down four rows and quadruple its pixels-per-port.
        const below = allowedRates.filter(r => r < currentFrameRate);
        const chosen = below.length ? Math.max(...below) : Math.min(...allowedRates);
        frameRateSelect.value = chosen;
        this.currentLayer.frameRate = chosen;
        // Never silent: a slower rate means MORE pixels per port and so FEWER
        // ports than the wall was planned with. The user has to see that the
        // number moved and why.
        if (typeof this._toast === 'function') {
            // Name the processor the way the user sees it in the control -
            // "NovaStar (Legacy)", not "novastar-armor".
            const procSelect = document.getElementById('processor-type');
            const procOpt = procSelect && Array.from(procSelect.options)
                .find(o => o.value === processorType);
            const procName = procOpt ? procOpt.textContent.trim() : processorType;
            this._toast(
                _t('{processor} has no published figure at {rate} Hz. '
                    + 'This screen is now {now} Hz, so check its port count.',
                   { processor: procName, rate: currentFrameRate, now: chosen }),
                false, 7000);
        }
        if (typeof sendClientLog === 'function') {
            sendClientLog('frame_rate_snapped_to_published', {
                layerId: this.currentLayer.id,
                processorType,
                from: currentFrameRate,
                to: chosen,
                direction: below.length ? 'down' : 'lowest-published',
            });
        }
    }
    
    // Calculate port assignments for panels
    //
    // `opts` is for the "fewest ports" question (getLayerPortsMinimum) and
    // the Port order control: `pattern` walks the screen in that automatic
    // pattern instead of its own, `solo` walks THIS screen's cabinets alone,
    // with no group crossing and no per-run overrides, so the answer is what
    // the screen needs on its own under ideal circumstances, and `stats`
    // (an object) gets `split: true` when Organized cut a line. Every
    // ordinary caller passes nothing and gets exactly the walk it always had.
    calculatePortAssignments(layer, opts = null) {
        if (!layer || !Array.isArray(layer.panels)) return [];
        const solo = !!(opts && opts.solo);
        const finish = (assignments, plan) => (solo
            ? assignments : this._appendOverridePortItems(layer, assignments, plan));

        // v0.12: a screen group of matching panels routes as ONE BIGGER SCREEN,
        // so the walk below runs once over every member's cabinets instead of
        // once per member. `plan` is null for every ungrouped screen and every
        // group that may not cross, and then every line after this is the line
        // it always was. See getAutoRoutePlan (app-screen-info.js) for the rule.
        const plan = (!solo && typeof this.getAutoRoutePlan === 'function')
            ? this.getAutoRoutePlan(layer, 'data') : null;
        if (plan && !plan.isOwner) {
            // The wall's ports belong to the group's first member and are
            // counted there. A peer reporting its own figure as well would put
            // the same cable on the order sheet twice - the same reason a member
            // fully served by a peer's hand-drawn path reports zero. The one
            // exception is the member's own per-run OVERRIDES: a redrawn port
            // is a physical output on THIS member's processor, so it is
            // reported here, by the layer that owns it, and nowhere else.
            layer._capacityError = null;
            layer._lowLatencyDerate = null;
            layer._autoPortsRequired = 0;
            return finish([], plan);
        }

        const bitDepth = layer.bitDepth || 8;
        const frameRate = layer.frameRate || 60;
        const processorType = layer.processorType || 'novastar-armor';
        const mappingMode = layer.portMappingMode || 'organized';
        const portCapacity = this.calculatePortCapacity(
            bitDepth, frameRate, processorType, !!layer.lowLatency);
        // A custom screen walks the automatic pattern it remembers
        // (_portNumberPattern): 'custom' has no corner or direction, and
        // read as one it walked whole columns, so the automatic figure a
        // custom screen fell back on (getLayerPortsRequired) counted a
        // port a column on a wall whose pattern runs along the rows.
        const pattern = (opts && opts.pattern) || this._portNumberPattern(layer);
        const usesRectangle = this.usesRectangleConstraint(processorType);
        // v0.11.0: honor the layer's Port Mapping mode on EVERY processor.
        // Rectangle-constraint processors (NovaStar Armor) used to be forced
        // into Organized; they now support Max Capacity as well, and the
        // reserved-rectangle rule is enforced in both branches below.
        const isOrganized = mappingMode === 'organized';
        const isHorizontalFirst = pattern.includes('-h');
        const startsTop = pattern.startsWith('t');
        const startsLeft = pattern.includes('l-');
        const fullPanelPixels = this.getFullPanelPixels(layer);
        // v0.11.0: NovaStar Low Latency replaces the flow pattern's row/column
        // units with a per-cabinet fill under a per-port (1 - Y/H) derate, so
        // it gets its own branch below. It is the hardware's geometry, not the
        // user's, so BOTH Port Mapping modes end up in that branch. Null for
        // every other processor and whenever low latency is off, which is what
        // keeps normal mode byte-identical.
        const llGeometry = this.getLowLatencyGeometry(layer);
        // v0.11.0: NovaStar 5G's 128 px minimum Ethernet-port load width. 0 on
        // every other processor, which makes capacityForRect below a straight
        // pass-through and leaves their traversals byte-identical. See
        // novastarMinLoadWidth / minLoadWidthPortCapacity in app-screen-info.js
        // for the published wording and for why the scope is this one key.
        //
        // ALWAYS on 5G, low latency or not: NovaStar print the note under the
        // GENERAL capacity table, not in a low latency section, so the plain
        // reading is that it is a property of the port. To narrow it to low
        // latency only, this one line becomes
        //   const minLoadWidth = llGeometry ? this.novastarMinLoadWidth(processorType) : 0;
        const minLoadWidth = this.novastarMinLoadWidth(processorType);

        layer._capacityError = null;
        layer._lowLatencyDerate = null;
        layer._autoPortsRequired = 0;
        if (portCapacity <= 0 || fullPanelPixels <= 0) return [];

        // The wall's grid. With no plan these ARE the layer's own grid and its
        // own panel indices, so nothing below can tell the difference; with one
        // they are the position lattice's compacted rows and columns, which is
        // the only address that means the same thing on every member.
        const gridRows = plan ? plan.rows : layer.rows;
        const gridCols = plan ? plan.columns : layer.columns;
        const rowOfPanel = plan ? (p => plan.rowOf.get(p)) : (p => p.row);
        const colOfPanel = plan ? (p => plan.colOf.get(p)) : (p => p.col);
        const layerOfPanel = plan
            ? (() => {
                const owners = new Map();
                plan.ordered.forEach(c => owners.set(c.panel, c.layer));
                return p => owners.get(p) || layer;
            })()
            : (() => layer);
        // Per-run overrides: a cabinet on a hand-drawn override anywhere in
        // the path scope is already fed, so the automatic walk lays over
        // everything else and the overridden port numbers are skipped when the
        // walk's ports are numbered (see the assignment loop at the bottom).
        // The claim set is empty for every project without overrides, and
        // every list below is then byte-identical to what it always was.
        const claimed = (!solo && typeof this._overrideClaims === 'function')
            ? this._overrideClaims(layer, 'data') : new Set();
        const orderedByPattern = includeHidden => {
            const walked = plan
                ? plan.ordered
                    .filter(c => includeHidden || !this.isPanelDataDark(c.panel))
                    .map(c => c.panel)
                : this.getOrderedPanelsByPattern(layer, pattern, includeHidden);
            // getOrderedPanelsByPattern drops `hidden` only; a legacy blank
            // goes the same way here (and, like hidden, stays in the walk on
            // a rectangle processor, where the branch skips it).
            const ordered = includeHidden
                ? walked : walked.filter(p => !this.isPanelDataDark(p));
            return claimed.size === 0 ? ordered : ordered.filter(p => !claimed.has(p));
        };

        const orderedForCapacity = orderedByPattern(usesRectangle);
        if (orderedForCapacity.length === 0) {
            return finish([], plan);
        }
        // The same cabinets a row (or a column) at a time, in the walk's own
        // order: gathered once, where every line of the walk used to look
        // through the whole wall for its own.
        const lineCabinets = new Map();
        orderedForCapacity.forEach(p => {
            const idx = isHorizontalFirst ? rowOfPanel(p) : colOfPanel(p);
            const line = lineCabinets.get(idx);
            if (line) line.push(p); else lineCabinets.set(idx, [p]);
        });
        const cabinetsOfLine = (idx) => lineCabinets.get(idx) || [];

        const ports = [];

        // Rectangle-constraint processors (NovaStar Armor / 1G) reserve the
        // pixel rectangle that encloses every visible cabinet in the port, so
        // a port's load is that rect's area rather than a pixel sum. Shared by
        // the Max Capacity and Low Latency branches below.
        //
        // The rect never charges less than the cabinets' own pixels (QA,
        // 1.6.0): two grouped screens that overlap in Pixel Map (a duplicate
        // keeps its offset) put cabinets on the same pixels, and the rect of
        // the overlap held 48 cabinets' worth on one port. `area` carries
        // the sum, and rectArea is the larger of the two. Cabinets that do
        // not overlap always sum to no more than their rect, so no other
        // wall reads differently.
        const panelRect = (panel) => {
            const x1 = Number(panel.x) || 0;
            const y1 = Number(panel.y) || 0;
            const w = Number(panel.width) || 0;
            const h = Number(panel.height) || 0;
            return {
                minX: x1,
                minY: y1,
                maxX: x1 + w,
                maxY: y1 + h,
                area: w * h,
                count: 1
            };
        };
        const unionRect = (rect, panel) => {
            if (rect.count === 0) return panelRect(panel);
            const r = panelRect(panel);
            return {
                minX: Math.min(rect.minX, r.minX),
                minY: Math.min(rect.minY, r.minY),
                maxX: Math.max(rect.maxX, r.maxX),
                maxY: Math.max(rect.maxY, r.maxY),
                area: (rect.area || 0) + r.area,
                count: rect.count + 1
            };
        };
        const rectArea = (rect) => (rect.count === 0 ? 0
            : Math.max((rect.maxX - rect.minX) * (rect.maxY - rect.minY), rect.area || 0));
        const emptyRect = () => ({ minX: 0, minY: 0, maxX: 0, maxY: 0, area: 0, count: 0 });

        // v0.11.0: `base` less the NovaStar 5G narrow-port penalty, measured
        // from the bounding box of the port's VISIBLE cabinets - the port's own
        // load width and load height. A no-op wherever minLoadWidth is 0, i.e.
        // everywhere but 5G, so the other processors never see this at all.
        // Note this is separate bookkeeping from the Armor `rect`: Armor uses
        // its rectangle to measure LOAD, 5G uses its box to measure the LIMIT.
        const capacityForRect = (base, rect) => ((minLoadWidth > 0 && rect && rect.count > 0)
            ? this.minLoadWidthPortCapacity(
                base, processorType, rect.maxX - rect.minX, rect.maxY - rect.minY)
            : base);

        if (llGeometry) {
            // v0.11.0: NovaStar Low Latency.
            //   - there is NO port-width cap. NovaStar answered us directly:
            //     the 512 px single-port loading width printed in the NovaPro
            //     UHD Jr, MCTRL4K and MCTRL660 Pro manuals has been REMOVED in
            //     current firmware and those manuals are wrong and are being
            //     revised. Do not re-add the cap from the manual text;
            //   - what low latency does require, on EVERY NovaStar product,
            //     legacy and COEX alike (llGeometry.yDerate is now true for
            //     all three), is top alignment and the vertical cabinet
            //     formula: ports load as vertical runs of cabinets starting at
            //     the top of the canvas, and a port whose topmost cabinet sits
            //     at Y keeps only (1 - Y / canvasHeight) of the table figure.
            //     A top-aligned port - Y = 0, which is what a correctly built
            //     layout gives - costs nothing; the derate IS the price of a
            //     port that starts lower down;
            //   - the traversal stays the USER'S flow pattern, run over the
            //     whole screen exactly as normal mode runs it. With the width
            //     cap gone a port is bounded by capacity and by that derate and
            //     by nothing else, so there is no band sub-grid left to walk:
            //     all eight patterns order the cabinets here the same way they
            //     do without low latency. A vertical-first pattern keeps every
            //     port on the top row and pays nothing; a horizontal-first one
            //     starts its later ports further down and is derated for it,
            //     which is the vertical-loading requirement pricing itself in
            //     rather than the app overriding the user's choice.
            // Load accounting is unchanged per processor: Armor still pays for
            // its reserved rectangle, the COEX entries still pay a pixel sum.
            const canvasHeight = llGeometry.yDerate ? this.getLayerCanvasHeight(layer) : 0;
            if (llGeometry.yDerate && !(canvasHeight > 0)) {
                // No canvas height means no honest derate. Run at factor 1 and
                // say why once per layer - a guessed H would silently move the
                // port count, and dividing by 0 would poison every capacity.
                this._llNoCanvasHeightLogged = this._llNoCanvasHeightLogged || new Set();
                if (!this._llNoCanvasHeightLogged.has(layer.id)) {
                    this._llNoCanvasHeightLogged.add(layer.id);
                    sendClientLog('low_latency_no_canvas_height', {
                        layerId: layer.id, canvasId: layer.canvas_id || null, processorType
                    });
                }
            }
            // Capacity of a port whose topmost visible cabinet sits at `minY`.
            const capacityAtY = (minY) => (llGeometry.yDerate
                ? this.lowLatencyPortCapacity(portCapacity, minY, canvasHeight)
                : portCapacity);
            // v0.11.0: the limit a port is actually judged against. ORDER OF
            // OPERATIONS: the table value, then the (1 - Y/H) derate, THEN the
            // 5G narrow-port penalty subtracted from what is left. Doing it the
            // other way round - penalty first, derate second - would scale the
            // penalty by (1 - Y/H) and land on a different, larger capacity, so
            // this ordering is a decision and not an accident.
            const portLimit = (minY, bounds) => capacityForRect(capacityAtY(minY), bounds);
            const raiseCapacityError = (unitType, unitCount) => {
                layer._capacityError = {
                    isHorizontalFirst,
                    cols: gridCols,
                    rows: gridRows,
                    panelsPerPort: Math.floor(portCapacity / fullPanelPixels),
                    portCapacity,
                    panelPixels: fullPanelPixels,
                    unitType,
                    unitCount
                };
            };

            // The cabinets in the layer's own flow order - the SAME walk normal
            // mode uses, over the whole screen. Zero-area and hidden cabinets
            // drop out so a port's load is only what actually lights up.
            const llPanels = orderedByPattern(false)
                .filter(p => this.getPanelPixelArea(p) > 0);
            if (llPanels.length === 0) {
                return finish([], plan);
            }

            let current = null;
            llPanels.forEach(panel => {
                if (layer._capacityError) return;
                const area = this.getPanelPixelArea(panel);
                const y = Number(panel.y) || 0;
                const soloRect = usesRectangle ? panelRect(panel) : null;
                const soloLoad = usesRectangle ? rectArea(soloRect) : area;
                const soloBounds = minLoadWidth > 0 ? panelRect(panel) : null;
                if (current) {
                    // Adding a cabinet can only pull the port's top edge
                    // UP, so re-derate against the candidate Y.
                    const candMinY = Math.min(current.minY, y);
                    const candRect = usesRectangle ? unionRect(current.rect, panel) : null;
                    const candLoad = usesRectangle ? rectArea(candRect) : (current.load + area);
                    // v0.11.0: on 5G the LIMIT moves as well as the load - a
                    // cabinet that widens the port shrinks the narrow-port
                    // penalty (or removes it), one that only makes the port
                    // taller deepens it. So the limit is re-evaluated against
                    // the CANDIDATE box, not the running one. This cannot
                    // oscillate: the walk is a single forward pass that
                    // consumes one cabinet per iteration and never revisits a
                    // port it has closed, and a cabinet that fails the solo
                    // test below raises a hard error instead of being retried.
                    const candBounds = minLoadWidth > 0 ? unionRect(current.bounds, panel) : null;
                    if (candLoad <= portLimit(candMinY, candBounds)) {
                        current.panels.push(panel);
                        current.load = candLoad;
                        current.minY = candMinY;
                        current.rect = candRect;
                        current.bounds = candBounds;
                        return;
                    }
                    ports.push(current);
                    current = null;
                }
                // Only now, opening a fresh port, is a lone cabinet judged
                // at its OWN Y - which is the Y that port would start at.
                // Testing this BEFORE trying the running port would fail a
                // cabinet low on the canvas that fits perfectly well on a
                // port opened higher up. Reaching here means it cannot be
                // placed at all, so it is a hard error the same as in the
                // Organized and Max Capacity branches, not a bad map.
                if (soloLoad > portLimit(y, soloBounds)) {
                    raiseCapacityError('panel', 1);
                    // A cabinet that fits a port at the top of the canvas
                    // but not this low down: Low Latency's derate is the
                    // reason, and the error says so (QA, 1.6.0: it read
                    // as a cabinet too big for any port).
                    if (llGeometry.yDerate && soloLoad <= capacityForRect(portCapacity, soloBounds)) {
                        layer._capacityError.lowLatency = true;
                        layer._capacityError.portCapacityHere = Math.floor(portLimit(y, soloBounds));
                    }
                    return;
                }
                current = {
                    panels: [panel], load: soloLoad, minY: y,
                    rect: soloRect, bounds: soloBounds
                };
            });
            if (current && !layer._capacityError) ports.push(current);

            if (layer._capacityError) return [];

            // Record the derate so the UI can explain a port count that moved
            // because the screen sits lower on the canvas, not because of a bug.
            if (llGeometry.yDerate && canvasHeight > 0) {
                const derated = ports.filter(p => p.minY > 0);
                if (derated.length > 0) {
                    layer._lowLatencyDerate = {
                        deratedPorts: derated.length,
                        totalPorts: ports.length,
                        canvasHeight,
                        worstCapacity: Math.min(...derated.map(p => capacityAtY(p.minY))),
                        portCapacity
                    };
                }
            }
        } else if (isOrganized) {
            const unitIndices = isHorizontalFirst
                ? [...Array(gridRows).keys()].map(i => (startsTop ? i : (gridRows - 1 - i)))
                : [...Array(gridCols).keys()].map(i => (startsLeft ? i : (gridCols - 1 - i)));

            // Rectangle-constraint processors (NovaStar Armor / 1G) reserve a
            // pixel rectangle that encloses every visible cabinet in the port.
            // We compute that rect from each panel's actual x/y/width/height
            // (so half-tiles contribute their reduced footprint instead of the
            // full cell). See calcBoundingRectLoad below.
            const calcBoundingRectLoad = (unitIdxList) => {
                if (!usesRectangle) {
                    // Non-rectangle processors: sum actual pixel areas
                    return unitIdxList.reduce((total, idx) => {
                        const panels = cabinetsOfLine(idx);
                        return total + panels.reduce((sum, p) => sum + this.getPanelPixelArea(p), 0);
                    }, 0);
                }
                // Rectangle constraint (NovaStar Armor / 1G): the processor reserves
                // a pixel rectangle that encloses every visible cabinet in the port.
                // Compute that bounding rect from each panel's actual x/y/width/height
                // so half-tiles correctly contribute their reduced footprint instead
                // of the full cabinet cell.
                let minX = Infinity, maxX = -Infinity;
                let minY = Infinity, maxY = -Infinity;
                let hasVisible = false;
                let own = 0;
                unitIdxList.forEach(idx => {
                    const visible = cabinetsOfLine(idx).filter(p => !this.isPanelDataDark(p));
                    visible.forEach(p => {
                        hasVisible = true;
                        const x1 = Number(p.x) || 0;
                        const y1 = Number(p.y) || 0;
                        const x2 = x1 + (Number(p.width) || 0);
                        const y2 = y1 + (Number(p.height) || 0);
                        own += (x2 - x1) * (y2 - y1);
                        if (x1 < minX) minX = x1;
                        if (y1 < minY) minY = y1;
                        if (x2 > maxX) maxX = x2;
                        if (y2 > maxY) maxY = y2;
                    });
                });
                if (!hasVisible) return 0;
                // never less than the cabinets' own pixels (rectArea above)
                return Math.max((maxX - minX) * (maxY - minY), own);
            };

            // v0.11.0: bounding box of the VISIBLE cabinets in a unit list -
            // the port's load width and load height for the NovaStar 5G
            // narrow-port penalty. Built only when that penalty is live, so
            // every other processor keeps its old single-figure limit.
            const capacityForUnits = (unitIdxList) => {
                if (!(minLoadWidth > 0)) return portCapacity;
                let bounds = emptyRect();
                unitIdxList.forEach(idx => {
                    orderedForCapacity
                        .filter(p => (isHorizontalFirst ? rowOfPanel(p) === idx : colOfPanel(p) === idx) && !this.isPanelDataDark(p))
                        .forEach(p => { bounds = unionRect(bounds, p); });
                });
                return capacityForRect(portCapacity, bounds);
            };

            // v1.6.0: cut ONE line that no port can carry whole into ports
            // along its length. The line is read from the pattern's start
            // side (tl-h left to right, tr-h right to left, tl-v top down),
            // the way every Organized port starts (getOrganizedPanelsForUnits
            // runs a port's first line from the start side, snake or Z) and
            // the way the custom Apply Pattern fill cuts a long line
            // (_chunkPicksByCapacity): each of these ports is a new cable,
            // and a new cable comes from the side the pattern starts on (the
            // owner, 2026-09-04: "the cables typically come from the same
            // side"). The cuts therefore line up down the wall, which is what
            // lets the Port order switch number them as stacks.
            // Every capacity rule is the walk's own: the Armor / 1G reserved
            // rectangle of the visible cabinets, the 5G narrow-port penalty
            // read for that rectangle, a half tile at its own size, and
            // hidden or blank cabinets skipped. Null when one cabinet alone
            // is over a port, which stays a capacity error.
            const splitUnit = (unitIdx, linePos) => {
                const along = isHorizontalFirst ? colOfPanel : rowOfPanel;
                const forward = isHorizontalFirst ? startsLeft : startsTop;
                const cells = orderedForCapacity
                    .filter(p => (isHorizontalFirst ? rowOfPanel(p) === unitIdx : colOfPanel(p) === unitIdx)
                        && !this.isPanelDataDark(p) && this.getPanelPixelArea(p) > 0)
                    .sort((a, b) => (forward ? along(a) - along(b) : along(b) - along(a)));
                const segments = [];
                let seg = null;
                for (const panel of cells) {
                    const area = this.getPanelPixelArea(panel);
                    if (seg) {
                        const candRect = unionRect(seg.rect, panel);
                        const candLoad = usesRectangle ? rectArea(candRect) : seg.load + area;
                        if (candLoad <= capacityForRect(portCapacity, candRect)) {
                            seg.panels.push(panel);
                            seg.rect = candRect;
                            seg.load = candLoad;
                            continue;
                        }
                        segments.push(seg);
                        seg = null;
                    }
                    const soloRect = panelRect(panel);
                    const soloLoad = usesRectangle ? rectArea(soloRect) : area;
                    if (soloLoad > capacityForRect(portCapacity, soloRect)) return null;
                    // `pos`: where the run's first cabinet sits along the
                    // line, counted from the start side, so the Port
                    // numbers switch can put a run cut differently from
                    // the lines around it under the right stack.
                    seg = { panels: [panel], rect: soloRect, load: soloLoad, unitIndices: [unitIdx],
                            split: { line: linePos, seg: segments.length,
                                     pos: forward ? along(panel) : -along(panel) } };
                }
                if (seg) segments.push(seg);
                return segments;
            };

            let current = { unitIndices: [], load: 0 };

            unitIndices.forEach((unitIdx, linePos) => {
                if (layer._capacityError) return;
                const unitPanelsAll = cabinetsOfLine(unitIdx);
                if (unitPanelsAll.length === 0) return;
                // Skip rows/columns with no visible panels
                const visibleInUnit = unitPanelsAll.filter(p => !this.isPanelDataDark(p));
                if (visibleInUnit.length === 0) return;

                // Check if this single unit exceeds port capacity. For
                // rectangle-constraint processors, use the pixel-extent of the
                // visible panels in the unit (so half-tiles count as half).
                const singleUnitLoad = usesRectangle
                    ? (() => {
                        const visible = unitPanelsAll.filter(p => !this.isPanelDataDark(p));
                        if (visible.length === 0) return 0;
                        let mnX = Infinity, mxX = -Infinity, mnY = Infinity, mxY = -Infinity;
                        visible.forEach(p => {
                            const x1 = Number(p.x) || 0, y1 = Number(p.y) || 0;
                            const x2 = x1 + (Number(p.width) || 0);
                            const y2 = y1 + (Number(p.height) || 0);
                            if (x1 < mnX) mnX = x1; if (y1 < mnY) mnY = y1;
                            if (x2 > mxX) mxX = x2; if (y2 > mxY) mxY = y2;
                        });
                        return (mxX - mnX) * (mxY - mnY);
                    })()
                    : unitPanelsAll.reduce((sum, p) => sum + this.getPanelPixelArea(p), 0);
                // v0.11.0: judged against the capacity THIS unit has - on 5G a
                // single narrow column is penalized in its own right, so the
                // unpenalized table figure would let an over-filled unit past.
                //
                // v1.6.0: a row (or column) too long for one port is SPLIT,
                // not refused. The owner's ruling, 2026-11-01, on a 90-wide
                // Armor wall that carries 8 cabinets a port: "i should be able
                // to do 8 panels and then start a new port". The port in hand
                // closes first, then the line is cut along its length into
                // ports of as many whole cabinets as fit, and the last takes
                // the remainder. No port snakes on from mid-line onto the
                // next line; the remainders alone stack, below the walk
                // (_stackLineLeftovers, the owner's ruling of 2026-11-04).
                // Rows that fit are untouched, so every wall whose rows fit
                // maps exactly as it did.
                if (singleUnitLoad > capacityForUnits([unitIdx])) {
                    if (current.unitIndices.length > 0) {
                        current.load = calcBoundingRectLoad(current.unitIndices);
                        ports.push(current);
                    }
                    current = { unitIndices: [], load: 0 };
                    const segments = splitUnit(unitIdx, linePos);
                    if (!segments) {
                        // One cabinet bigger than a port: no cut can help.
                        layer._capacityError = {
                            isHorizontalFirst,
                            cols: gridCols,
                            rows: gridRows,
                            panelsPerPort: Math.floor(portCapacity / fullPanelPixels),
                            portCapacity,
                            panelPixels: fullPanelPixels,
                            unitType: 'panel',
                            unitCount: 1
                        };
                        return;
                    }
                    segments.forEach(s => ports.push(s));
                    return;
                }

                // Calculate what the bounding rect load would be if we add this unit
                const candidateIndices = [...current.unitIndices, unitIdx];
                const candidateLoad = calcBoundingRectLoad(candidateIndices);

                // v0.11.0: adding a unit moves the 5G limit as well as the
                // load - a second column widens the port and can lift the
                // narrow-port penalty, another row deepens it - so the limit is
                // re-read for the CANDIDATE set. Every other processor gets
                // plain portCapacity back out of capacityForUnits.
                if (current.unitIndices.length > 0 && candidateLoad > capacityForUnits(candidateIndices)) {
                    // Adding this unit would exceed capacity, start new port
                    current.load = calcBoundingRectLoad(current.unitIndices);
                    ports.push(current);
                    current = { unitIndices: [unitIdx], load: singleUnitLoad };
                } else {
                    current.unitIndices.push(unitIdx);
                    current.load = candidateLoad;
                }
            });

            if (layer._capacityError) return [];
            if (current.load > 0 || current.unitIndices.length > 0) ports.push(current);
            // v1.6.0: the leftover at the end of each cut line stacks with
            // the leftovers of the lines after it (the owner's ruling,
            // 2026-11-04: fill the ports "as much as possible per the
            // math"). _stackLineLeftovers holds the rule; the capacity test
            // is this walk's own.
            const snakes = !isZFlowPattern(pattern);
            this._stackLineLeftovers(ports, {
                cellsOf: run => run.panels,
                alongOf: isHorizontalFirst ? colOfPanel : rowOfPanel,
                join: (acc, next, n) => {
                    let rect = acc.rect;
                    next.panels.forEach(p => { rect = unionRect(rect, p); });
                    const load = usesRectangle ? rectArea(rect) : acc.load + next.load;
                    if (load > capacityForRect(portCapacity, rect)) return null;
                    // One cable through the block: each line after the
                    // first runs back on a snake, from the start side on a Z.
                    const back = snakes && n % 2 === 1;
                    return {
                        panels: acc.panels.concat(back ? next.panels.slice().reverse() : next.panels),
                        rect, load,
                        unitIndices: acc.unitIndices.concat(next.unitIndices),
                        split: acc.split,
                    };
                },
            });
            // `opts.stats.split` tells the Port order control whether it
            // has anything to number (updatePortNumberOrderControl).
            if (opts && opts.stats) opts.stats.split = ports.some(p => !!p.split);
            // The Port order switch (portNumberOrder): the ports cut from
            // long lines keep their cabinets and only change NUMBER.
            if (this.portNumbersStack(layer, isHorizontalFirst)) {
                const stacked = this._stackSplitRuns(ports, p => p.split || null);
                ports.splice(0, ports.length, ...stacked);
            }
        } else if (usesRectangle) {
            // v0.11.0: Max Capacity for rectangle-constraint processors
            // (NovaStar Armor). The port's load is the pixel RECTANGLE the
            // processor reserves around every visible cabinet in the port, not
            // a plain pixel sum, so we carry a running bounding rect and grow
            // it one cabinet at a time. A plain sum would under-count the
            // reserved area and emit a map that over-fills the port.
            //
            // Hidden/blank cabinets: the traversal includes them here (line
            // above passes includeHidden = usesRectangle) because they sit
            // physically inside the reserved rectangle. They are skipped
            // outright -- never added to the port's panel list, and never
            // allowed to expand the rect on their own. A hidden cabinet that
            // falls geometrically INSIDE the rect of the visible cabinets is
            // already paid for by that rect, which is the real hardware
            // behavior; adding its area separately would double-count it.
            // panelRect / unionRect / rectArea are hoisted above the branch
            // chain - the Low Latency branch needs the same rectangle rule.
            let current = { panels: [], load: 0 };
            let currentRect = { minX: 0, minY: 0, maxX: 0, maxY: 0, count: 0 };

            orderedForCapacity.forEach(panel => {
                if (layer._capacityError) return;
                if (this.isPanelDataDark(panel)) return;
                const panelLoad = this.getPanelPixelArea(panel);
                if (panelLoad <= 0) return;

                // One cabinet that cannot fit in an empty port is a hard
                // error, not a port we can split further. Surface it the same
                // way the Organized branch does instead of looping forever or
                // silently emitting an over-filled map.
                const soloLoad = rectArea(panelRect(panel));
                if (soloLoad > portCapacity) {
                    layer._capacityError = {
                        isHorizontalFirst,
                        cols: gridCols,
                        rows: gridRows,
                        panelsPerPort: Math.floor(portCapacity / fullPanelPixels),
                        portCapacity,
                        panelPixels: fullPanelPixels,
                        unitType: 'panel',
                        unitCount: 1
                    };
                    return;
                }

                const candidateRect = unionRect(currentRect, panel);
                const candidateLoad = rectArea(candidateRect);

                if (current.panels.length > 0 && candidateLoad > portCapacity) {
                    // Adding this cabinet would push the reserved rectangle
                    // past the port limit, close the port and start a new one.
                    current.load = rectArea(currentRect);
                    ports.push(current);
                    currentRect = panelRect(panel);
                    current = { panels: [panel], load: soloLoad };
                } else {
                    current.panels.push(panel);
                    currentRect = candidateRect;
                    current.load = candidateLoad;
                }
            });

            if (layer._capacityError) return [];
            if (current.panels.length > 0) ports.push(current);
        } else {
            let current = { panels: [], load: 0 };
            // v0.11.0: the port's bounding box, carried alongside the running
            // pixel sum purely so the NovaStar 5G narrow-port penalty can read
            // the port's load width and height. Stays null on every other
            // processor and capacityForRect then hands back portCapacity, so
            // this branch is byte-identical for them.
            let currentBounds = minLoadWidth > 0 ? emptyRect() : null;
            orderedForCapacity.forEach(panel => {
                if (layer._capacityError) return;
                const panelLoad = this.getPanelPixelArea(panel);
                if (panelLoad <= 0) return;
                // Adding a cabinet can widen the port and shrink the penalty,
                // or only heighten it and deepen the penalty, so the limit is
                // re-read for the candidate box. One forward pass, one cabinet
                // per iteration: it cannot oscillate.
                const candidateBounds = currentBounds ? unionRect(currentBounds, panel) : null;
                if (current.load > 0
                        && current.load + panelLoad > capacityForRect(portCapacity, candidateBounds)) {
                    ports.push(current);
                    current = { panels: [], load: 0 };
                    currentBounds = minLoadWidth > 0 ? emptyRect() : null;
                }
                // A cabinet that does not fit on an empty port cannot be
                // split any further, so raise the same hard error the
                // Organized, Low Latency and Armor branches do rather than
                // emit an over-filled map. This used to run on 5G alone (for
                // its narrow-port penalty), so on COEX 1G, Brompton and
                // HELIOS a cabinet bigger than a port went onto a port of its
                // own and read as an ordinary count: Brompton 12-bit 240 Hz
                // (87,500 px) with 256 x 512 cabinets showed 8 ports at 150%.
                // capacityForRect is plain portCapacity off 5G.
                if (current.load === 0
                        && panelLoad > capacityForRect(portCapacity, panelRect(panel))) {
                    layer._capacityError = {
                        isHorizontalFirst,
                        cols: gridCols,
                        rows: gridRows,
                        panelsPerPort: Math.floor(portCapacity / fullPanelPixels),
                        portCapacity,
                        panelPixels: fullPanelPixels,
                        unitType: 'panel',
                        unitCount: 1
                    };
                    return;
                }
                if (!this.isPanelDataDark(panel)) current.panels.push(panel);
                if (currentBounds) currentBounds = unionRect(currentBounds, panel);
                current.load += panelLoad;
            });
            if (layer._capacityError) return [];
            if (current.load > 0 || current.panels.length > 0) ports.push(current);
        }

        const assignments = [];
        layer._autoPortsRequired = ports.length;
        // Per-run overrides reserve their numbers: the walk's ports take
        // 1, 2, 3... skipping every overridden number, so a port whose
        // cabinets the walk never touched keeps the number it always had and
        // nothing reshuffles beyond the cabinets the user actually took.
        // (and the numbers a Clear Ports holds, app-clear-runs.js)
        const reserved = (!solo && typeof this.getOverrideNums === 'function'
            && !this.isCustomFlow(layer))
            ? this._reservedRunNums(layer, 'data') : [];
        let nextPortNum = 1;
        const takePortNum = () => {
            while (reserved.includes(nextPortNum)) nextPortNum++;
            return nextPortNum++;
        };
        // the wall's cabinets by row and column, built once for every port
        let lookup = null;
        ports.forEach((port) => {
            // v0.11.0: only the Organized branch stores row/column indices;
            // the Low Latency branch carries its own ordered panel list.
            // The Organized list is re-derived from the grid here, so the
            // override claims are dropped from it the same way the capacity
            // walk dropped them above. A port cut from a line too long for
            // one port (splitUnit) carries its own ordered panels instead.
            const portPanels = ((isOrganized && !llGeometry && !port.panels)
                ? this.getOrganizedPanelsForUnits(layer, pattern, isHorizontalFirst, port.unitIndices || [], false, plan,
                    lookup || (lookup = this._organizedPanelLookup(layer, plan)))
                : (port.panels || []))
                .filter(p => !this.isPanelDataDark(p))
                .filter(p => claimed.size === 0 || !claimed.has(p));
            const portNum = takePortNum();
            let pixelIndex = 0;
            portPanels.forEach((panel, panelIdx) => {
                const item = {
                    panel,
                    port: portNum,
                    isPortStart: panelIdx === 0,
                    pixelIndex
                };
                // Which SCREEN this cabinet is on, and ONLY on a crossing group
                // - the item shape of every ungrouped screen is untouched. It is
                // the id rather than the layer because an assignment list is
                // read, logged and compared all over the app, and it is the only
                // way the renderer can put a crossing port's arrow on the peer's
                // cabinet instead of the owner's at the same row and column.
                if (plan) item.layerId = layerOfPanel(panel).id;
                assignments.push(item);
                pixelIndex += this.getPanelPixelArea(panel);
            });
        });
        return finish(assignments, plan);
    }

    // The Port order switch (the owner's ruling, 2026-11-01). Organized
    // cuts a row too long for one port into runs of whole cabinets along it,
    // and the switch decides only how those runs are NUMBERED:
    //   Across  along each row first: port 1 is row 1's first run, port 2
    //           its next, and the next row starts after the last of them;
    //   Down    down the stacks: port 1 is row 1's first run, port 2 row 2's
    //           first, and when the stack ends the next one starts back at
    //           the first row.
    // For a vertical-first pattern the lines are columns and the same two
    // words keep their meaning on the wall: Down numbers down each column
    // first, Across numbers along the top band of runs first and then goes
    // back to the start side for the next band (the owner: "Yes, both
    // ways"). Either way the pattern's start corner decides where the first
    // line and the first run are, so a bottom-start pattern stacks up from
    // the bottom and a right-start one steps its stacks right to left.
    //
    // A screen that has never been switched (no portNumberOrder, every show
    // from before the switch) numbers along its lines, the way the walk
    // always has: that reads Across on a horizontal-first pattern and Down
    // on a vertical-first one. `isHorizontalFirst` says which; left out, the
    // screen's own pattern decides (a custom screen reads as horizontal).
    // Nothing moves with Max Capacity, Low Latency or a wall whose lines fit.
    portNumberOrderOf(layer, isHorizontalFirst = null) {
        const saved = layer && layer.portNumberOrder;
        if (saved === 'down' || saved === 'across') return saved;
        const horizontal = isHorizontalFirst === null
            ? !isVerticalFlowPattern(this._portNumberPattern(layer))
            : !!isHorizontalFirst;
        return horizontal ? 'across' : 'down';
    }

    // The automatic pattern the Port order switch is read against: the
    // screen's own, or on a custom screen the one it remembers.
    _portNumberPattern(layer) {
        const own = (layer && layer.flowPattern) || 'tl-h';
        if (own !== 'custom') return own;
        const last = layer && layer.lastFlowPattern;
        return (last && last !== 'custom') ? last : 'tl-h';
    }

    // True when the runs cut from long lines are to be renumbered stack by
    // stack, i.e. when the switch points ACROSS the lines rather than along
    // them: Down on a horizontal-first pattern, Across on a vertical one.
    portNumbersStack(layer, isHorizontalFirst) {
        if (!layer || ((layer.portMappingMode || 'organized') !== 'organized')) return false;
        const order = this.portNumberOrderOf(layer, isHorizontalFirst);
        return isHorizontalFirst ? order === 'down' : order === 'across';
    }

    // Reorder `runs` (in flow order) so that, inside every unbroken stretch
    // of runs cut from consecutive long lines, the first run of each line
    // comes first, then the second run of each, and so on. `infoOf(run)`
    // gives { line, seg, pos } for a cut run and null for any other; a run
    // that is not cut ends the stretch, so whole-line ports keep their
    // places. Stable, and a pure permutation: every run comes back exactly
    // once.
    //
    // A line cut differently from the stacks (the owner's ruling,
    // 2026-11-02, on a wall whose bottom row of half-height cabinets runs
    // 17 a port under rows of 8): "the first column should be 1 through 5.
    // then the next column should start at 6-9 then 10-13 with 14 being
    // next under 13 and one over to the right". Each stack numbers its own
    // lines, and a run from a line cut another way joins the stack its
    // FIRST cabinet sits under, in line order, so a differently cut bottom
    // row comes after the stack's rows and a top row before them
    // (_splitRunStacks). Where every line cuts the same, the stacks are the
    // runs' own places along the line, the numbering it always had.
    // "Power will be the same" (the owner, 2026-11-02): the Circuit order
    // switch stacks Organized power's cut circuits through this too
    // (calculatePowerAssignments stackOrder), and "columns always supersede
    // row": a run numbers inside the stack its first cabinet sits under.
    _stackSplitRuns(runs, infoOf) {
        const out = [];
        let block = [];
        const flush = () => {
            const stacks = this._splitRunStacks(block.map(x => x.info));
            block.forEach((x, i) => { x.stack = stacks[i]; });
            block.sort((a, b) => (a.stack - b.stack) || (a.info.line - b.info.line)
                || (a.info.seg - b.info.seg) || (a.at - b.at));
            block.forEach(x => out.push(x.run));
            block = [];
        };
        runs.forEach((run, at) => {
            const info = infoOf(run);
            if (info) {
                block.push({ run, info, at });
                return;
            }
            flush();
            out.push(run);
        });
        flush();
        return out;
    }

    // The stack each cut run belongs to, for one stretch of cut lines
    // (`infos` in flow order, each { line, seg, pos }, `pos` where the run's
    // first cabinet sits along the line, counted from the start side).
    // A line's CUT is the spacing of its run starts, measured from its own
    // first run. The stacks are the cut most lines share (the finer cut on
    // a tie, then the first line's). A line IN STEP with it, its starts
    // spaced the same wherever both have a run, numbers its runs by place
    // (stack `seg`): a line that lost cabinets at either end to a taken-over
    // port, or has a run more, is in step, so every wall whose lines cut
    // alike numbers exactly as it always has. A run of a line cut another
    // way (a row of half-height cabinets 17 a port under rows of 8) is in
    // the stack its first cabinet sits under: the last stack starting at
    // or before it on the wall. Without positions every run's stack is its
    // `seg`. scr_project.py split_run_stacks is the same rule.
    //
    // `_numberRunsByPlace` (set only for the length of one reading, by
    // _followOldStackNumbering) gives the numbering builds before 1.6.0
    // beta 4 had: every run's stack is its place along its line.
    _splitRunStacks(infos) {
        if (this._numberRunsByPlace) return infos.map(i => i.seg);
        if (infos.length === 0 || !infos.every(i => Number.isFinite(i.pos))) return infos.map(i => i.seg);
        const byLine = new Map();
        infos.forEach(i => {
            if (!byLine.has(i.line)) byLine.set(i.line, []);
            byLine.get(i.line).push(i);
        });
        const cuts = [];
        byLine.forEach((list, line) => {
            const starts = list.slice().sort((a, b) => a.seg - b.seg).map(i => i.pos);
            const rel = starts.map(p => p - starts[0]);
            cuts.push({ line, starts, rel, key: rel.join(',') });
        });
        const tally = new Map();
        cuts.forEach(c => {
            if (!tally.has(c.key)) tally.set(c.key, { first: c, lines: 0 });
            tally.get(c.key).lines += 1;
        });
        let ref = null;
        tally.forEach(t => {
            if (!ref || t.lines > ref.lines
                    || (t.lines === ref.lines && t.first.rel.length > ref.first.rel.length)) ref = t;
        });
        const refRel = ref.first.rel;
        const inStep = cuts.filter(c => c.rel.every((p, k) => k >= refRel.length || p === refRel[k]));
        const stepped = new Set(inStep.map(c => c.line));
        // The stacks' starts on the wall: the reference line's, carried on
        // by the longest line in step with it.
        const longest = inStep.reduce((a, c) => (c.rel.length > a.rel.length ? c : a), ref.first);
        const stackStarts = longest.rel.map(r => ref.first.starts[0] + r);
        return infos.map(i => {
            if (stepped.has(i.line)) return i.seg;
            let stack = 0;
            stackStarts.forEach((start, k) => { if (start <= i.pos) stack = k; });
            return stack;
        });
    }

    // The leftovers stack (the owner's ruling, 2026-11-04, on an 84-wide
    // COEX wall at 8 cabinets a port: Organized fills its ports "as much as
    // possible per the math"). Organized cuts a line too long for one port
    // into runs of whole cabinets from the start side, and the last run of
    // each cut line is what is left over (4 cabinets of 84 at 8 a port).
    // Where the next line's leftover sits in the same columns (rows, on a
    // vertical pattern) the two are one port when the port carries both,
    // and so on down the lines for as many as it carries: 4 wide stacks two
    // lines, 2 wide four, 3 wide two. The stacked port is a clean rectangle
    // of whole lines' ends, one cable through it (`join` reads the lines
    // back and forth on a snake); a full run never takes part and no run
    // snakes on from mid-line. A half-height line stacks only where the
    // port's own test passes for it (pixels, or the Armor / 1G rectangle),
    // and only with a leftover in exactly the same columns.
    //
    // `runs` in flow order, a cut run carrying `split` { line, seg, pos };
    // `cellsOf(run)` its cabinets, `alongOf(cell)` where one sits along its
    // line, `join(acc, next, n)` the run of `acc` with line `n` of the
    // stack (`next`) added, or null when the port cannot carry it. The
    // stacked run keeps the top line's `split`, so the Port order switch
    // numbers it by its first cabinet. Edits `runs` in place; the count of
    // runs folded into others. The automatic walk and the custom Apply
    // Pattern fill both stack here, so the two cannot drift apart;
    // scr_project.py stack_line_leftovers is the same rule.
    //
    // `_leftoversUnstacked` (set only for the length of one reading, by
    // _leftoverMoves and _followOldStackNumbering) gives the walk builds
    // before 1.6.0 beta 6 had: every leftover is a port of its own.
    _stackLineLeftovers(runs, { cellsOf, alongOf, join }) {
        if (this._leftoversUnstacked) return 0;
        const cuts = new Map();
        const last = new Map();
        runs.forEach((run, i) => {
            const info = run && run.split;
            if (!info) return;
            cuts.set(info.line, (cuts.get(info.line) || 0) + 1);
            last.set(info.line, i);
        });
        const lines = [...last.keys()].filter(l => cuts.get(l) > 1).sort((a, b) => a - b);
        const span = run => cellsOf(run).map(alongOf).sort((a, b) => a - b).join(',');
        const folded = new Set();
        for (let k = 0; k < lines.length;) {
            const at = last.get(lines[k]);
            const want = span(runs[at]);
            let acc = runs[at];
            let n = 1;
            while (k + n < lines.length && lines[k + n] === lines[k] + n) {
                const nextAt = last.get(lines[k + n]);
                if (span(runs[nextAt]) !== want) break;
                const joined = join(acc, runs[nextAt], n);
                if (!joined) break;
                acc = joined;
                folded.add(nextAt);
                n += 1;
            }
            runs[at] = acc;
            k += n;
        }
        if (folded.size) {
            const kept = runs.filter((_, i) => !folded.has(i));
            runs.splice(0, runs.length, ...kept);
        }
        return folded.size;
    }

    // Fold this layer's overridden ports into an automatic assignment, in the
    // item shape every consumer already reads. `_autoPortsRequired` becomes
    // the highest port number in use - the number-skip can leave gaps, and a
    // processor has to have output 11 for a run labeled P11, so the highest
    // number is the honest requirement (the same highest-drawn convention
    // whole-screen custom has always reported). A no-op returning the
    // assignment untouched for every layer without overrides.
    _appendOverridePortItems(layer, assignments, plan) {
        // Gate on the RESERVED numbers, not just the drawn paths: an override
        // whose path is empty still reserves its number and shifts the walk's
        // numbering, so the highest-in-use figure has to be recomputed for it
        // too - ports.length would report one port short across the gap.
        const reserves = (typeof this.getOverrideNums === 'function'
            && !this.isCustomFlow(layer))
            ? this._reservedRunNums(layer, 'data') : [];
        if (reserves.length === 0) return assignments;
        const overrides = this._ownOverrideRuns(layer, 'data');
        overrides.forEach(o => {
            let pixelIndex = 0;
            o.hits.forEach((hit, i) => {
                const item = {
                    panel: hit.panel,
                    port: o.num,
                    isPortStart: i === 0,
                    pixelIndex
                };
                if (plan || hit.layer.id !== layer.id) item.layerId = hit.layer.id;
                assignments.push(item);
                pixelIndex += this.getPanelPixelArea(hit.panel);
            });
        });
        layer._autoPortsRequired = assignments.reduce(
            (max, x) => Math.max(max, (x && x.port) || 0), 0);
        // Ascending port order, the shape the pure walk has always produced -
        // a consumer walking the list to find "the first port" must not find
        // an override parked at the end. The sort is stable, so cabinets
        // within a port keep their feed order.
        assignments.sort((a, b) => a.port - b.port);
        return assignments;
    }
}

for (const k of Object.getOwnPropertyNames(_PortRouting.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_PortRouting.prototype, k));
    }
}
