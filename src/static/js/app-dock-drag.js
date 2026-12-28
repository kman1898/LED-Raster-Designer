// app-dock-drag: the dock's pointer-based drag engine - reordering
// processors and distros within the tray, the arm/start/move/end lifecycle,
// hit-testing over the canvas, the drop plans and refusals for plugs and
// boxes, and every _dockDrop* that performs an assignment through the shared
// operations. Moved verbatim out of app-dock.js and attached to the
// prototype via the carrier class.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

class _DockDrag {
    // ── reorder by drag (2026-09-09) ─────────────────────────────────────
    //
    // "also being able to drag them around and reorder them would be nice
    // too". The things that reorder are the two the tray is a list OF: the
    // processors (data) and the distros (power). A card inside a processor
    // is not one of them - its slot is where the metal is - and a
    // designated backup rides with the main it backs, because a redundant
    // pair is one thing everywhere else too.

    // The reorderable items of the current view, in STORED order: the
    // tray's top-level cells on the data side (a cell is a processor wrap
    // or a pair wrapper), the distro units on the power side (which the
    // column deal spreads across cells, so the cells are not the list).
    _dockReorderItems() {
        const body = document.getElementById('hardware-dock-body');
        if (!body) return [];
        const mode = window.canvasRenderer ? window.canvasRenderer.viewMode : '';
        if (mode === 'power') {
            const byId = new Map(
                [...body.querySelectorAll('[data-lrd-distro]')]
                    .map(el => [el.dataset.lrdDistro, el]));
            return (typeof this.getDistros === 'function'
                ? this.getDistros() : [])
                .map(d => byId.get(d.id)).filter(Boolean);
        }
        return [...body.children].filter(el => el.classList
            && !el.classList.contains('hw-dock-drop-mark')
            && !el.classList.contains('hw-dock-note'));
    }

    // Which gap the cursor is nearest, as an insertion index: every item's
    // leading edge is a candidate, plus the trailing edge of the last. One
    // rule for both layouts (a wrapped grid of processors, stacked columns
    // of distros) - the nearest gap wins, so "drop it left of that one"
    // reads the same either way.
    _dockReorderIndex(ev) {
        const items = this._dockReorderItems();
        if (!items.length) return 0;
        let best = 0;
        let bestD = Infinity;
        const consider = (i, x, y) => {
            const d = Math.hypot(ev.clientX - x, ev.clientY - y);
            if (d < bestD) { bestD = d; best = i; }
        };
        items.forEach((el, i) => {
            const r = el.getBoundingClientRect();
            consider(i, r.left, r.top + r.height / 2);
        });
        const last = items[items.length - 1].getBoundingClientRect();
        consider(items.length, last.right, last.top + last.height / 2);
        return best;
    }

    // The 3px accent bar in the gap the drop would land in.
    _dockMarkReorder(index) {
        const body = document.getElementById('hardware-dock-body');
        if (!body) return;
        const items = this._dockReorderItems();
        let mark = body.querySelector(':scope > .hw-dock-drop-mark');
        if (!items.length) {
            if (mark) mark.remove();
            return;
        }
        if (!mark) {
            mark = document.createElement('div');
            mark.className = 'hw-dock-drop-mark';
            body.appendChild(mark);
        }
        const after = index >= items.length;
        const el = items[after ? items.length - 1 : index];
        mark.style.top = `${el.offsetTop}px`;
        mark.style.height = `${el.offsetHeight}px`;
        mark.style.left = `${after
            ? el.offsetLeft + el.offsetWidth + 3 : el.offsetLeft - 6}px`;
        mark.dataset.lrdIndex = String(index);
    }

    _dockClearReorderMark() {
        const body = document.getElementById('hardware-dock-body');
        const mark = body && body.querySelector(':scope > .hw-dock-drop-mark');
        if (mark) mark.remove();
    }

    // The processor ids a top-level cell holds, in the order it holds them
    // - one for a lone processor, main then backup for a pair.
    _dockCellProcIds(cell) {
        return [...cell.querySelectorAll('[data-hwdock^="processor-"]')]
            .map(el => el.dataset.hwdock.slice('processor-'.length));
    }

    // Move a processor (with its pair, if it is in one) to a cell index.
    // The stored order is the one thing that changes: the tray, the pull
    // list's hardware order and the binder's 'data' screen order all read
    // it, so one PUT moves the lot. ONE 'Reorder Processors' entry.
    _dockReorderProcessors(procId, index) {
        const groups = this._dockReorderItems()
            .map(cell => this._dockCellProcIds(cell))
            .filter(g => g.length);
        const gi = groups.findIndex(g => g.includes(procId));
        if (gi < 0) return null;
        const before = [].concat(...groups);
        const moving = groups[gi];
        const rest = groups.filter((_, i) => i !== gi);
        const to = Math.max(0, Math.min(rest.length,
                                        index > gi ? index - 1 : index));
        rest.splice(to, 0, moving);
        const ids = [].concat(...rest);
        if (ids.length === before.length
                && ids.every((id, i) => id === before[i])) return null;
        return this._processorRequest('/api/processors/order', 'PUT',
                                      { ids }, 'Reorder Processors');
    }

    // The distros live on the project, so their order rides the project's
    // own push and the project-wide snapshot - the same path every other
    // distro edit takes. ONE 'Reorder Distros' entry.
    _dockReorderDistros(distroId, index) {
        const list = this.getDistros();
        const from = list.findIndex(d => d.id === distroId);
        if (from < 0) return;
        const next = list.slice();
        const [moved] = next.splice(from, 1);
        const to = Math.max(0, Math.min(next.length,
                                        index > from ? index - 1 : index));
        next.splice(to, 0, moved);
        if (next.every((d, i) => d.id === list[i].id)) return;
        this.project.distros = next;
        this._circuitTailCache = null;
        this._persistDistros();
        this.saveState('Reorder Distros');
        this.renderHardwareDock();
        if (window.canvasRenderer) window.canvasRenderer.render();
    }

    // A distro's header bar dropped on a Service card puts the distro on
    // that service (owner, 2026-10-20) - refused, saying why, when the
    // systems differ. ONE 'Put Distro on Service' entry.
    _dockDropOnService(payload, target) {
        const d = this.getDistros().find(x => x.id === payload.distroId);
        const s = this.serviceById(target.serviceId);
        if (!d || !s) return;
        const cur = this.distroService(d);
        if (cur && cur.id === s.id) {
            this._dockSay(_t('{distro} is already on {service}.', { distro: this.distroLabel(d), service: s.name || s.id }));
            return;
        }
        if (this.setDistroService(d.id, s.id)) {
            this._dockSay(_t('{distro} is on {service}.', { distro: this.distroLabel(d), service: this.serviceLabel(s) }));
        }
        this.renderHardwareDock();
    }

    // ── the drag itself ───────────────────────────────────────────────────

    _dockWireDraggable(el, payload, key) {
        el.dataset.hwdock = key;
        // The payload rides on the element too, so a right-click can know
        // what chip it landed on (_prepareClearMenu reads it back) without
        // re-deriving card ids and spans from the key string.
        el.dataset.hwdockPayload = JSON.stringify(payload);
        // A real tab stop, like the panel tiles' faces: the dock must stay
        // reachable by keyboard even though the drag gesture itself has no
        // keyboard equivalent yet.
        el.tabIndex = 0;
        el.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            // On a Mac Ctrl+press is a right-click: its menu opens, and it
            // starts no drag and no sweep. The click some browsers still
            // send after it would open the chip and close that menu.
            if (this._isMacRightClick(e)) {
                const swallow = (ce) => {
                    if (ce.type === 'click') {
                        ce.stopPropagation();
                        ce.preventDefault();
                    }
                    document.removeEventListener('click', swallow, true);
                    document.removeEventListener('mousedown', swallow, true);
                };
                document.addEventListener('click', swallow, true);
                document.addEventListener('mousedown', swallow, true);
                return;
            }
            // The headers carry live controls now - the inline name field,
            // the gear, Balance - and a press on one is that control's
            // gesture, not a drag pickup: preventDefault here would eat the
            // click that focuses the input or opens the popover.
            if (e.target !== el && e.target.closest
                    && e.target.closest('input, select, button, textarea')) {
                return;
            }
            e.preventDefault();
            // Alt+press on a port chip ARMS the tray sweep - the gesture
            // the canvas 2fer taught, transposed ("B to form it",
            // 2026-09-06) - never a drag: dragging is placement, and a
            // snake moves nothing, it only names the run the ports share.
            if (e.altKey && payload.type === 'port') {
                this._traySweepStart(e, payload, el);
                return;
            }
            this._dockArmDrag(e, payload, el);
        });
    }

    _dockArmDrag(e, payload, el) {
        const startX = e.clientX;
        const startY = e.clientY;
        let live = false;
        const move = (ev) => {
            if (!live) {
                // A 4px threshold keeps a plain click from twitching into a
                // drag - same latitude every drag on the canvas gives. It is
                // also the whole click-vs-open split for the openable port
                // chips: press-and-move past 4px is the drag, press released
                // inside it is the click that opens the editor.
                if (Math.abs(ev.clientX - startX) < 4
                        && Math.abs(ev.clientY - startY) < 4) return;
                live = true;
                this._dockStartDrag(payload, el);
            }
            this._dockMoveDrag(ev);
        };
        // Escape mid-drag cancels: the chip goes home, no drop, nothing
        // said - the same way out every canvas gesture offers.
        const key = (ke) => {
            if (ke.key !== 'Escape') return;
            document.removeEventListener('mousemove', move);
            document.removeEventListener('mouseup', up);
            document.removeEventListener('keydown', key, true);
            if (live) {
                this._dockDropTarget = null;
                this._dockEndDrag(ke);
            }
        };
        const up = (ev) => {
            document.removeEventListener('mousemove', move);
            document.removeEventListener('mouseup', up);
            document.removeEventListener('keydown', key, true);
            if (live) {
                // A drag that ends back over its own chip still synthesizes
                // a click after mouseup, and on an openable port chip that
                // click would open the editor the drop never asked for.
                // Swallow exactly that one click - the guard lifts on the
                // next macrotask, after the browser has dispatched (or
                // skipped) the click for THIS gesture, so the next real
                // click opens as normal.
                const swallow = (ce) => {
                    ce.stopPropagation();
                    ce.preventDefault();
                };
                document.addEventListener('click', swallow, true);
                setTimeout(() => {
                    document.removeEventListener('click', swallow, true);
                }, 0);
                this._dockEndDrag(ev);
            }
        };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
        document.addEventListener('keydown', key, true);
    }

    _dockStartDrag(payload, el) {
        this._dockDrag = {
            payload,
            // The data view's run geometry, frozen at pickup: which panel
            // belongs to which port of which screen. The power side reads
            // the renderer's own retained circuit maps live instead.
            dataMap: (window.canvasRenderer
                && window.canvasRenderer.viewMode === 'data-flow')
                ? this._dockBuildDataMap() : null,
        };
        this._dockDropTarget = null;
        const ghost = document.createElement('div');
        ghost.id = 'hw-dock-ghost';
        ghost.textContent = payload.title || payload.type;
        if (payload.type === 'plug'
                || (payload.type === 'slot' && payload.output)) {
            // The chip itself rides the cursor - the connector is the
            // thing being carried, so the ghost wears its face. A typed
            // spare box is that plug with a number on it.
            const t = this.getDistroOutputTypes()
                .find(x => x.id === payload.output);
            if (t) {
                ghost.textContent = '';
                ghost.classList.add('hw-dock-ghost-plug');
                const chip = this._plugChip(t, true);
                if (payload.type === 'slot') {
                    chip.querySelector('b').textContent =
                        `${payload.title} · ${t.name}`;
                }
                ghost.appendChild(chip);
            }
        }
        document.body.appendChild(ghost);
        this._dockDrag.ghost = ghost;
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
        if (el && el.classList) el.classList.add('hw-dock-dragging');
        this._dockDrag.source = el;
        sendClientLog('dock_drag_started', { payload });
    }

    _dockMoveDrag(ev) {
        const drag = this._dockDrag;
        if (!drag) return;
        drag.ghost.style.left = `${ev.clientX + 14}px`;
        drag.ghost.style.top = `${ev.clientY + 10}px`;
        const target = this._dockHitTest(ev, drag);
        const changed = JSON.stringify(target)
            !== JSON.stringify(this._dockDropTarget);
        this._dockDropTarget = target;
        const dock = document.getElementById('hardware-dock');
        if (dock) {
            dock.classList.toggle('hw-dock-drop-target',
                !!(target && target.kind === 'dock'));
        }
        if (target && target.kind === 'reorder') {
            this._dockMarkReorder(target.index);
        } else {
            this._dockClearReorderMark();
        }
        if (drag.payload.type === 'distro' && typeof this._dockMarkServiceDrop === 'function') {
            this._dockMarkServiceDrop(target, drag.payload);
        }
        if (drag.payload.type === 'plug' || drag.payload.type === 'port'
                || drag.payload.output
                || this._dockDropUnit(drag.payload)) {
            this._dockPlugPill(drag, ev, target);
        }
        if (changed && window.canvasRenderer) {
            // One paint per target change, not per mousemove: the highlight
            // only moves when the run under the cursor does.
            window.canvasRenderer.render();
        }
    }

    _dockEndDrag(ev) {
        const drag = this._dockDrag;
        const target = this._dockDropTarget;
        this._dockDrag = null;
        this._dockDropTarget = null;
        if (drag) {
            if (drag.ghost) drag.ghost.remove();
            if (drag.pill) drag.pill.remove();
            if (drag.source && drag.source.classList) {
                drag.source.classList.remove('hw-dock-dragging');
            }
        }
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        this._dockClearReorderMark();
        if (typeof this._dockMarkServiceDrop === 'function') this._dockMarkServiceDrop(null);
        const dock = document.getElementById('hardware-dock');
        if (dock) dock.classList.remove('hw-dock-drop-target');
        if (window.canvasRenderer) window.canvasRenderer.render();
        if (drag && target) this._dockPerformDrop(drag.payload, target);
    }

    // What is under the cursor, in the drop matrix's terms. Returns one of
    //   { kind: 'dock' }
    //   { kind: 'run', layerId, num, socaIndex? }   (single-item drags)
    //   { kind: 'screen', layerId, nums?, upTo? }   (whole-unit drags)
    // or null. Whole-unit drags land on the owner screen of the panel they
    // are over; on the data tab a card, box or processor drag also keeps
    // the port under the cursor (`upTo`), because its reach is "the first
    // unplaced port up to that one" (_dockDataTakePlan).
    _dockHitTest(ev, drag) {
        const dock = document.getElementById('hardware-dock');
        if (dock && !dock.classList.contains('view-hidden')) {
            const r = dock.getBoundingClientRect();
            if (ev.clientX >= r.left && ev.clientX <= r.right
                    && ev.clientY >= r.top && ev.clientY <= r.bottom) {
                const t = drag.payload.type;
                // A processor's or a distro's own header dragged ALONG the
                // tray is a reorder: the gap it is nearest is the place it
                // lands (2026-09-09). Anything else keeps the tray's one
                // meaning - a chip dropped back on the dock is a clear.
                if (t === 'processor' || t === 'distro') {
                    const body = document.getElementById('hardware-dock-body');
                    const br = body && body.getBoundingClientRect();
                    if (br && ev.clientX >= br.left && ev.clientX <= br.right
                            && ev.clientY >= br.top && ev.clientY <= br.bottom) {
                        // A distro over a Service card goes ON that
                        // service (2026-10-20, app-services.js) - the card
                        // is not a gap to reorder into.
                        const sid = t === 'distro' && typeof this._dockServiceAt === 'function'
                            ? this._dockServiceAt(ev) : null;
                        if (sid) return { kind: 'service', serviceId: sid };
                        return { kind: 'reorder',
                                 index: this._dockReorderIndex(ev) };
                    }
                    return null;
                }
                return (t === 'port' || t === 'slot' || t === 'tail')
                    ? { kind: 'dock' } : null;
            }
        }
        const renderer = window.canvasRenderer;
        if (!renderer || !renderer.canvas) return null;
        const rect = renderer.canvas.getBoundingClientRect();
        if (ev.clientX < rect.left || ev.clientX > rect.right
                || ev.clientY < rect.top || ev.clientY > rect.bottom) {
            return null;
        }
        // The same client-to-world walk every canvas gesture does, mirror
        // included - a drop in the mirrored rear view must land on the panel
        // the cursor is over, not its reflection.
        const worldY = ((ev.clientY - rect.top) - renderer.panY)
            / renderer.zoom;
        const worldX = renderer._unmirrorWorldX(
            ((ev.clientX - rect.left) - renderer.panX) / renderer.zoom,
            worldY);
        const hit = renderer.getPanelAt(worldX, worldY);
        const whole = drag.payload.type !== 'port'
            && drag.payload.type !== 'slot'
            && drag.payload.type !== 'tail';

        if (renderer.viewMode === 'data-flow') {
            if (hit && drag.dataMap && drag.dataMap.has(hit.panel)) {
                const run = drag.dataMap.get(hit.panel);
                if (whole) {
                    return this._dockDataScreenTarget(drag, run.ownerId,
                                                      run.portNum);
                }
                const target = { kind: 'run', layerId: run.ownerId,
                                 num: run.portNum };
                const why = this._dockPortDropRefusal(drag.payload, run.ownerId);
                if (why) target.pill = { ok: false, message: why };
                return target;
            }
            if (whole) {
                // Any layer under the cursor is a target, screen or not: the
                // drop matrix refuses non-screens with a reason, which tells
                // the user more than a drop that silently does nothing.
                const layer = renderer.getLayerAt(worldX, worldY);
                if (layer) {
                    return this._dockDataScreenTarget(drag, layer.id, null);
                }
            }
            return null;
        }
        if (renderer.viewMode === 'power') {
            if (hit) {
                const layer = (this.project.layers || [])
                    .find(l => l.id === hit.layerId);
                const circuit = layer
                    ? renderer._powerCircuitForPanel(layer, hit.panel) : null;
                if (circuit) {
                    if (whole) {
                        return this._dockScreenTarget(circuit.owner, drag);
                    }
                    const slot = this._powerNaming(circuit.owner)
                        .slots.get(circuit.circuitNum);
                    if (slot) {
                        const target = {
                            kind: 'run', layerId: circuit.owner.id,
                            num: circuit.circuitNum, socaIndex: slot.multi,
                        };
                        // The drop's true reach rides on the target so the
                        // underlay can light everything the release will
                        // touch - the data tab's rule, where a port drop
                        // lights exactly the run it takes. A slot takes
                        // the box cell's circuits from its FIRST up to
                        // the hovered one, as many as the box has room
                        // for (user, 2026-09-05: "start at the 1st
                        // circuit regardless of naming. should just be
                        // in order") - the drop's own resolution
                        // (_socaTakePlan), so what lights is what lands,
                        // and nothing where the drop would refuse; a tail
                        // pip takes the hovered circuit alone.
                        if (drag.payload.type === 'slot'
                                && drag.payload.output) {
                            // A typed spare box: the plug gate first (a
                            // mismatch lights nothing and reddens the
                            // pill with the fix), then the same anchored
                            // take - the drop's own resolution.
                            const ordinal = this.screenCircuits(circuit.owner)
                                .findIndex(c => c.num === circuit.circuitNum)
                                + 1;
                            const plan = this._boxPlanFor(
                                drag, circuit.owner, ordinal);
                            target.nums = plan.ok ? plan.nums.slice() : [];
                            target.plug = plan.ok
                                ? { ok: true, socaIndex: plan.socaIndex,
                                    number: plan.number,
                                    boxName: plan.boxName, badge: plan.badge,
                                    glyph: plan.glyph, text: plan.text,
                                    warn: plan.warn }
                                : { ok: false, glyph: plan.glyph,
                                    message: plan.message };
                        } else if (drag.payload.type === 'slot') {
                            const ordinal = this.screenCircuits(circuit.owner)
                                .findIndex(c => c.num === circuit.circuitNum)
                                + 1;
                            const plan = this._socaTakePlan(
                                circuit.owner, ordinal,
                                drag.payload.distroId, drag.payload.number);
                            target.nums = plan.ok ? plan.nums.slice() : [];
                        } else if (drag.payload.type === 'tail') {
                            target.nums = [circuit.circuitNum];
                        }
                        return target;
                    }
                }
            }
            if (whole) {
                // Any layer under the cursor is a target, screen or not: the
                // drop matrix refuses non-screens with a reason, which tells
                // the user more than a drop that silently does nothing.
                const layer = renderer.getLayerAt(worldX, worldY);
                if (layer) return this._dockScreenTarget(layer, drag);
            }
            return null;
        }
        return null;
    }

    // The card, box or processor a whole-unit DATA drag acts through - the
    // payload itself for a card or a box, the first card that has ports for
    // a processor (the tooltip's promise, and the only sense a whole
    // processor can land on a wall in). Null for every other payload.
    _dockDropUnit(payload) {
        if (!payload) return null;
        if (payload.type === 'card' || payload.type === 'box') return payload;
        if (payload.type !== 'processor') return null;
        const proc = (this._processorsResolved || [])
            .find(p => p.id === payload.processorId);
        const slot = ((proc && proc.slots) || []).find(s => s && s.card);
        if (!slot) return null;
        return { type: 'card', cardId: slot.card.id,
                 title: (typeof this.cardShortName === 'function'
                     && this.cardShortName(proc, slot.card))
                     || (typeof this.cardTypedName === 'function'
                         ? this.cardTypedName(proc, slot.card) : slot.card.name)
                     || slot.card.deviceName };
    }

    // A screen target on the data tab for a card, box or processor drag,
    // carrying the drop's true reach: the screen's UNPLACED ports from its
    // first up to the port under the cursor, as many as the unit has free
    // sockets - the Power tab's "first unplaced to the cursor", by owner
    // ruling (2026-09-24). What lights is what lands; `upTo` is the port
    // the release sends so the server takes exactly that.
    _dockDataScreenTarget(drag, layerId, num) {
        const target = { kind: 'screen', layerId };
        const unit = this._dockDropUnit(drag.payload);
        if (!unit) return target;
        // The SECOND screen of a card in Copy mode becomes the first one's
        // copy (owner, 2026-11-01 - app-mirror-screens.js _copyDropPlan):
        // the whole screen lights, and the pill says whose copy it is.
        const copy = typeof this._copyDropPlan === 'function'
            ? this._copyDropPlan(unit, layerId) : null;
        if (copy) {
            target.nums = copy.ok ? copy.nums.slice() : [];
            target.pill = copy.ok ? { ok: true, text: copy.text }
                : { ok: false, message: copy.message };
            return target;
        }
        // A pill never says ok for a drop the release refuses (owner,
        // 2026-11-04): a locked screen and a mirror screen take no ports
        // of their own, and the release refuses both (_dockDropCardOrBox).
        const refusal = this._dockDataGateRefusal(layerId);
        if (refusal) {
            target.nums = [];
            target.pill = { ok: false, message: refusal };
            return target;
        }
        const plan = this._dockDataTakePlan(unit, layerId, num);
        target.nums = plan.nums.slice();
        if (num != null) target.upTo = num;
        target.pill = plan.ok
            ? { ok: true, text: plan.text }
            : (plan.message ? { ok: false, message: plan.message } : null);
        return target;
    }

    // A box on a copy OPT set to Backup delivers the same sockets as the
    // primary it backs up, so its drop is the primary's. On a screen already
    // on those sockets there is nothing to land: its backup already rides
    // on this box, and that is what is said (not "clear it first"). The
    // ports it backs up are the card's resolution's (backsUpPorts): another
    // box's, or the unit's own, where the primary has no box to name. A box
    // that backs up nothing (a plain box on OPT 3 of an MX40 Pro in 40-port
    // mode) has none, and neither does a screen with a port it does not
    // cover. Null in every other case.
    _dockBackupBoxCovers(unit, scr) {
        if (!unit || unit.type !== 'box' || !scr) return null;
        const found = typeof this._dockFindCard === 'function'
            ? this._dockFindCard(unit.cardId) : null;
        const card = found && found.card;
        const box = card && (card.cvts || []).find(b => b.id === unit.boxId);
        if (!box) return null;
        const ports = (scr.ports || []).filter(p => p.cardId);
        if (!ports.length || ports.some(p => p.cardId !== unit.cardId)) return null;
        const says = (primary) => _t('{screen} is on {unit}, so its backup already rides on {box}.',
            { screen: scr.name, unit: primary, box: box.displayTitle });
        const backed = new Map((box.backsUpPorts || [])
            .map(m => [Number(m.number), m]));
        if (ports.every(p => backed.has(Number(p.port)))) {
            const titles = [...new Set(ports.map(p => {
                const main = backed.get(Number(p.port)).boxId;
                const hit = main && (card.cvts || []).find(b => b.id === main);
                return hit ? hit.displayTitle : this.cardShortName(found.proc, card)
                    || this.cardTypedName(found.proc, card) || card.unitTitle
                    || card.deviceName;
            }))];
            return says(titles.reduce((a, b) => _t('{first} and {second}', { first: a, second: b })));
        }
        const primary = box.backupOf
            && (card.cvts || []).find(b => b.id === box.backupOf);
        const numbers = new Set(box.portNumbers || []);
        if (!primary || !ports.every(p => numbers.has(Number(p.port)))) return null;
        return says(primary.displayTitle);
    }

    // Why one port chip dropped on a screen's run is refused, or null: the
    // screen's own gate, or a mirror socket, which carries a copy and takes
    // no port by hand (the server's place_port refuses it too). Null leaves
    // the chip's drop to the placement, which may ask about a shared socket.
    _dockPortDropRefusal(payload, layerId) {
        const gate = this._dockDataGateRefusal(layerId);
        if (gate) return gate;
        if (!payload || payload.type !== 'port') return null;
        const found = typeof this._dockFindCard === 'function'
            ? this._dockFindCard(payload.cardId) : null;
        const card = found && found.card;
        const port = card && (card.ports || [])
            .find(p => Number(p.number) === Number(payload.port));
        if (!port || !port.mirrorOf) return null;
        const box = (card.cvts || []).find(b => b.id === port.cvtId);
        const number = port.localNumber || port.number;
        return box && box.displayTitle
            ? _t('Port {number} of {box} carries a copy. Drag {box} onto the screen that should be the mirror.',
                { number, box: box.displayTitle })
            : _t('Port {number} of its box carries a copy. Drag its box onto the screen that should be the mirror.', { number });
    }

    // Why a whole-unit data drop on this screen is refused before any port
    // is counted, or null: the screen is locked (the locked-screens rule),
    // or it mirrors another screen, whose ports follow the source's and
    // are never placed on their own. The words the release says.
    _dockDataGateRefusal(layerId) {
        const layer = ((this.project && this.project.layers) || [])
            .find(l => String(l.id) === String(layerId));
        if (!layer) return null;
        if (typeof this._layerLocked === 'function' && this._layerLocked(layer)) {
            const names = typeof this._lockedErrorNames === 'function'
                ? this._lockedErrorNames([layer]) : [layer.name];
            const one = names.length <= 1;
            return one ? _t('{name} is locked. Unlock it to change it.', { name: names[0] || layer.name })
                : _t('{names} are locked. Unlock them to change them.', { names: _tList(names) });
        }
        if (typeof this.mirrorSourceOf === 'function' && this.mirrorSourceOf(layer)
                && typeof this._mirrorErrorText === 'function') {
            return this._mirrorErrorText(layer);
        }
        return null;
    }

    // The ONE resolution the preview and the release read for a whole-unit
    // data drop (preview == result, the 2026-08-31 rule): which of the
    // screen's ports land, and what the pill says.
    //
    // Ports already on ANY processor are never counted and never touched
    // ("We should not be able to highlight anything that is already added
    // to a processor"): the take is the unplaced ports up to the hovered
    // one, capped at the unit's free sockets - a card's free count as the
    // server summarized it, a box's free sockets inside its own span. No
    // hovered port (a drop on the screen's blank ground) asks for every
    // unplaced port. A screen with nothing unplaced takes nothing: "if the
    // whole card is already set then it cant be set again. it would need to
    // be cleared."
    //
    // Returns { ok: true, nums, take, wanted, free, text } or
    // { ok: false, nums: [], message } - `message` null where the server
    // owns the sentence (the platform wall), so the pill stays quiet and
    // the release lets the server refuse in its own words.
    _dockDataTakePlan(unit, layerId, upTo) {
        const res = this._assignment || {};
        const scr = (res.screens || [])
            .find(s => s.layerId === String(layerId));
        if (!scr) {
            return { ok: false, nums: [], message: _t('That screen needs no ports.') };
        }
        if (unit.type === 'box' && unit.beyondTrunks) {
            return { ok: false, nums: [],
                     message: this.unitText(this.unitWordForCard(unit.cardId), {
                         card: _tk('{box} has no trunk on its card, so its ports are not delivered, so nothing can land on them.'),
                         processor: _tk('{box} has no trunk on its processor, so its ports are not delivered, so nothing can land on them.'),
                         other: _tk('{box} has no trunk on its {unit}, so its ports are not delivered, so nothing can land on them.'),
                     }, { box: unit.title }) };
        }
        const card = (res.cards || []).find(c => c.cardId === unit.cardId);
        if (card && card.platforms && scr.platform
                && !card.platforms.includes(scr.platform)) {
            return { ok: false, nums: [], platform: true, message: null };
        }
        const unplaced = (scr.unplaced || []).map(i => i + 1);
        if (!unplaced.length) {
            const backed = this._dockBackupBoxCovers(unit, scr);
            if (backed) return { ok: false, nums: [], message: backed };
            return { ok: false, nums: [],
                     message: _t('Every port of {screen} is already on a '
                        + 'processor. Clear it first.', { screen: scr.name }) };
        }
        const wanted = upTo == null
            ? unplaced : unplaced.filter(n => n <= upTo);
        if (!wanted.length) {
            return { ok: false, nums: [],
                     message: _t('Port {port} of {screen} is already on a '
                        + 'processor', { port: upTo, screen: scr.name }) };
        }
        let free = null;
        if (unit.type === 'box') {
            // A socket held by its role is not free to a fill: a mirror
            // socket carries the copy of a primary, a backup socket a
            // main's return (the server's place_overflow skips both).
            const found = typeof this._dockFindCard === 'function'
                ? this._dockFindCard(unit.cardId) : null;
            const roleHeld = new Set(((found && found.card && found.card.ports) || [])
                .filter(p => p.mirrorOf || p.backsUp).map(p => Number(p.number)));
            free = 0;
            for (let n = unit.first; n <= unit.last; n++) {
                if (roleHeld.has(n)) continue;
                if (!this._portOccupants(unit.cardId, n).length) free++;
            }
        } else if (card && card.free != null) {
            free = card.free;
        }
        if (free === 0) {
            return { ok: false, nums: [],
                     message: _t('{unit} has no free ports', { unit: unit.title }) };
        }
        const nums = free == null ? wanted.slice() : wanted.slice(0, free);
        const text = nums.length === wanted.length
            ? _tn('{n} port', '{n} ports', nums.length)
            : _t('{n} of {total} ports', { n: nums.length, total: wanted.length });
        return { ok: true, nums, take: nums.length, wanted: wanted.length,
                 free, text };
    }

    // A screen-wide power target, carrying the drop's true reach for a
    // DISTRO drag: the release feeds only the screen's unassigned multis,
    // so those multis' circuits are what the preview lights - a screen with
    // nothing unassigned lights nothing, which is exactly what the drop
    // would do. Every other whole-unit drag really is screen-wide and
    // carries no `nums`.
    _dockScreenTarget(layer, drag) {
        const target = { kind: 'screen', layerId: layer.id };
        if (drag.payload.type === 'distro'
                && (layer.type || 'screen') === 'screen') {
            // The drop's own gate, per multi (all or nothing, as the drop
            // is): where _dockDropDistro would refuse, nothing lights -
            // the chip path's rule.
            const unassigned = this.getSocaPlan(layer).filter(s => !s.distroId);
            const refused = unassigned.some(
                s => !!this._distroDropRefusal(drag.payload, layer, s));
            target.nums = refused ? []
                : unassigned.flatMap(s => s.legs.map(g => g.circuit));
        }
        if (drag.payload.type === 'plug') {
            // A plug lights EXACTLY the circuits its drop would feed - the
            // drop's own resolution, read once per screen per drag - and
            // nothing at all where the drop would be refused. The pill and
            // the pending bracket read the same record off the target.
            const plan = this._plugPlanFor(drag, layer);
            target.nums = plan.ok ? plan.nums.slice() : [];
            target.plug = plan.ok
                ? { ok: true, socaIndex: plan.socaIndex, number: plan.number,
                    boxName: plan.boxName, badge: plan.badge,
                    glyph: plan.glyph, text: plan.text, warn: plan.warn }
                : { ok: false, glyph: plan.glyph, message: plan.message };
        }
        return target;
    }

    // ── plug drops: one box of one connector type ─────────────────────────
    //
    // The ONE resolution both the preview and the release read, so what
    // lights under the cursor is exactly what the drop assigns (user
    // ruling, 2026-08-31: preview == result). The box is the screen's next
    // unassigned multi in plan order - the split-aware segmentation, so a
    // split-off remainder is its own next box - and its number is what the
    // distro's own sequence would deal it, found by asking the naming
    // index with the assignment tried on (and taken straight back off).
    // Returns
    //   { ok: true, socaIndex, nums, number, boxName, amps, text, badge,
    //     glyph, warn }             - warn: the LEGS-past-rating sentence
    //   { ok: false, message, glyph }
    _plugDropPlan(payload, layer) {
        const gate = this._plugGate(payload, layer, { mix: true, at: null });
        if (!gate.ok) return gate;
        // Another kind of source than the circuits it would take (owner,
        // 2026-11-11): allowed, and those circuits and the ones after are
        // laid again for it (app-power-sources.js).
        if (gate.mixed) {
            const mixed = this.sourceDropPlan(payload, layer, gate, null);
            if (mixed) return mixed;
        }
        if (gate.faceRow) return this._facePlugDropPlan(payload, layer, gate);
        const { d, type, glyph } = gate;
        const plan = this.getSocaPlan(layer);
        const s = plan.find(x => !x.distroId);
        if (!s) {
            return { ok: false, glyph,
                     message: plan.length
                        ? _t('Every multi on {screen} already has a '
                            + 'distro. Drag a slot onto a circuit to move '
                            + 'one, or drag it back onto the tray to '
                            + 'unassign it.', { screen: layer.name })
                        : _t('{screen} has no circuits to feed.', { screen: layer.name }) };
        }
        // Dry run: the number this box would get, and where the distro's
        // legs would land with it on - read off the real naming index and
        // the real roll-up with the assignment tried on, then put back
        // exactly as found. The cache is dropped on both sides so no
        // frame reads the trial.
        const map = layer.powerSocaDistro || (layer.powerSocaDistro = {});
        const had = Object.prototype.hasOwnProperty.call(map, s.soca);
        const prev = map[s.soca];
        map[s.soca] = d.id;
        this._circuitTailCache = null;
        let number = null;
        let name = null;
        let warn = null;
        try {
            const rec = this._powerNaming(layer).socas.get(s.soca);
            number = rec ? rec.number : null;
            // The box's name as the wall will print it (the naming index's
            // own derivation - "PD1" - or a hand name), so the pending
            // bracket and the committed one read the same.
            name = rec ? rec.name : null;
            const load = (this.getDistroLoads() || [])
                .find(l => l.id === d.id);
            // Read against the main's continuous limit (2026-10-18: 80%
            // of the rating on a US system unless its main is 100% rated)
            // - the same `over` the header and the strip wear.
            if (load && load.ratingA > 0 && load.over) {
                const lim = `${+load.limitA.toFixed(1)} A`;
                warn = load.legs
                    ? _t('{distro} legs to {amps} A of {limit}', { distro: this.distroLabel(d), amps: load.amps.toFixed(0), limit: lim })
                    : _t('{distro} to {amps} A of {limit}', { distro: this.distroLabel(d), amps: load.amps.toFixed(0), limit: lim });
            }
        } finally {
            if (had) map[s.soca] = prev; else delete map[s.soca];
            this._circuitTailCache = null;
        }
        const nums = s.legs.map(g => g.circuit);
        const boxName = name
            || `${this.distroLabel(d)}${number != null ? ` ${number}` : ''}`;
        return {
            ok: true, glyph, socaIndex: s.soca, nums, number, boxName,
            amps: s.amps, badge: type.badge, warn,
            text: this._dropLandsText(boxName, nums, s.amps),
        };
    }

    // "SL 3 → circuits 7–12 · 81 A": where a box lands.
    _dropLandsText(box, nums, amps) {
        return _tn('{box} → circuit {list} · {amps} A', '{box} → circuits {list} · {amps} A', nums.length,
            { box, list: this._fmtTails(nums), amps: Math.round(amps) });
    }

    // The gate every plug-shaped drop passes first - the OUTPUTS chip and
    // the typed spare box alike (ONE rule, so preview == drop for both):
    // the output and distro still exist, the layer draws power, the type
    // feeds the screen's VOLTAGE (2026-09-22: a Multi 208 feeds 208V
    // screens, a Multi 120 feeds 110V / 120V screens - True1 and powerCON
    // breakouts exist at both, so the connector alone no longer decides)
    // and the connector matches the screen's effective breakout. The
    // screen always has one (getPowerBreakout defaults a 110V / 120V
    // screen to the preference or Edison, everything else to True1), so
    // the match is always against something real; a mismatch names the
    // screen and the fix and never re-types the screen. The voltage is
    // checked first: a 120V Edison screen refused by a Multi 208 is
    // refused for its voltage, not sent to change a breakout that would
    // not help. Returns { ok: true, d, type, glyph } or the refusal
    // { ok: false, glyph, message }.
    // `opts.mix` (the drops): an output of another kind than the circuits
    // it would take is not refused - the gate passes it with `mixed`, and
    // the drop feeds those circuits as another source (owner, 2026-11-11,
    // app-power-sources.js). `opts.at` is the circuit dropped on (null: the
    // screen's first unfed multi), whose source the output is matched to.
    _plugGate(payload, layer, opts = null) {
        const mix = !!(opts && opts.mix) && !!layer && (layer.type || 'screen') === 'screen'
            && typeof this.sourceForOutput === 'function';
        const atSpec = mix ? (() => {
            const k = this._sourceDropStart(layer, opts.at);
            return k != null ? this.powerSpecAt(layer, k) : this.ownPowerSpec(layer);
        })() : null;
        const d = this.getDistros().find(x => x.id === payload.distroId);
        // A distro with a FACE (1.5): the payload names one of its rows
        // ('face:r2'), or - from the right-click menu, which asks by the
        // screen's own multi type - the first multi row that feeds it.
        // The OUTPUTS chip is one per connector TYPE and names every row
        // of that type (`group`): the first row with an output free deals,
        // so the chip hands out the type's next free output whichever row
        // it sits on; with none free, the first row says so.
        const face = d ? this.distroFace(d) : null;
        if (face) {
            let faceRow = this._faceRowFor(d, payload.output);
            if (Array.isArray(payload.group) && payload.group.length > 1) {
                const rows = payload.group.map(o => this._faceRowFor(d, o)).filter(Boolean);
                faceRow = rows.find(info => this.faceRowFreeBoxes(d, info).length)
                    || rows[0] || null;
            }
            if (!faceRow && layer) {
                const fits = face.rows.map(r => face.rowInfo.get(r.id))
                    .filter(info => info.conn.kind === 'multi' && !info.row.pairedWith);
                faceRow = fits.find(info =>
                    this.faceBoxEligible(d, info.boxes[0], layer, atSpec).ok) || null;
                if (!faceRow) {
                    const why = fits.length
                        ? this.faceBoxEligible(d, fits[0].boxes[0], layer).why
                        : _t('{distro} has no multi outputs. Drag one of its '
                            + 'outputs onto a circuit', { distro: this.distroLabel(d) });
                    return { ok: false, glyph: 'soca', message: why };
                }
            }
            if (!faceRow) {
                return { ok: false, glyph: 'soca', message: _t('That output no longer exists.') };
            }
            const type = this.faceBoxType(d, faceRow.boxes[0]);
            if (!layer || (layer.type || 'screen') !== 'screen') {
                return { ok: false, glyph: type.glyph,
                         message: layer && layer.name ? _t('{screen} draws no power.', { screen: layer.name })
                             : _t('That screen draws no power.') };
            }
            const el = this.faceBoxEligible(d, faceRow.boxes[0], layer, atSpec);
            // a screen at a voltage the distro's system does not give is
            // set right first, whatever kind of source is dragged
            const sysFirst = mix ? this.distroVoltageRefusal(d, layer, atSpec.volts) : null;
            if (sysFirst) return { ok: false, glyph: type.glyph, message: sysFirst };
            if (!el.ok && mix && el.mixable) {
                return { ok: true, d, type, glyph: type.glyph, faceRow, mixed: true };
            }
            if (!el.ok) return { ok: false, glyph: type.glyph, message: el.why };
            return { ok: true, d, type, glyph: type.glyph, faceRow };
        }
        const type = this.getDistroOutputTypes()
            .find(t => t.id === payload.output);
        const glyph = type ? type.glyph : 'soca';
        if (!d || !type) {
            return { ok: false, glyph, message: _t('That output no longer exists.') };
        }
        if (!layer || (layer.type || 'screen') !== 'screen') {
            return { ok: false, glyph,
                     message: layer && layer.name ? _t('{screen} draws no power.', { screen: layer.name })
                         : _t('That screen draws no power.') };
        }
        // The distro's SYSTEM first (1.5, bug fix 4): a screen whose voltage
        // is neither its line-to-neutral nor its line-to-line figure has no
        // circuit on it to run from.
        if (mix) {
            // The distro's system first, as always: circuits at a voltage
            // it does not give are set right before anything lands. Then
            // matched to the source of the circuits it would take; another
            // kind passes as `mixed` (its own voltage is checked against
            // the system where the source is made).
            const sysAt = this.distroVoltageRefusal(d, layer, atSpec.volts);
            if (sysAt) return { ok: false, glyph, message: sysAt };
            const feeds = this._outputFeedsVoltage(type, atSpec.volts)
                && type.breakouts.includes(atSpec.breakout.id);
            if (!feeds) return { ok: true, d, type, glyph, mixed: true };
            return { ok: true, d, type, glyph };
        }
        const sysMsg = this.distroVoltageRefusal(d, layer);
        if (sysMsg) return { ok: false, glyph, message: sysMsg };
        const voltsMsg = this._voltageMismatchMessage(type, layer);
        if (voltsMsg) return { ok: false, glyph, message: voltsMsg };
        const l620 = this._l620Refusal(layer, null);
        if (l620) return { ok: false, glyph, message: `${l620}.` };
        const bt = this.getPowerBreakout(layer);
        if (!type.breakouts.includes(bt.id)) {
            return { ok: false, glyph,
                     message: _t('{screen} is set to '
                        + '{breakout}. Change its '
                        + 'breakout first.', { screen: layer.name, breakout: this._breakoutShortName(bt) }) };
        }
        return { ok: true, d, type, glyph };
    }

    // A face row's chip dropped on a screen (1.5): the row's first output
    // nobody holds - nor its pair (ruling 7) - takes the screen's next
    // unassigned multi (a multi row) or its next unassigned circuit (a
    // direct row, one circuit per output), PINNED to that output so the
    // number is the connector that was dragged. Same return shape as the
    // plug plan; `face` tells the release which way to land it.
    _facePlugDropPlan(payload, layer, gate) {
        const { d, type, glyph, faceRow } = gate;
        const direct = faceRow.conn.kind === 'direct';
        const box = this.faceRowFreeBoxes(d, faceRow)[0];
        if (!box) {
            return { ok: false, glyph,
                     message: _t('Every {output} on {distro} is in use.', { output: type.name, distro: this.distroLabel(d) }) };
        }
        const plan = this.getSocaPlan(layer);
        const s = plan.find(x => !x.distroId);
        if (!s) {
            return { ok: false, glyph,
                     message: plan.length
                        ? _t('Every circuit on {screen} already has a distro. Drag '
                            + 'one back onto the tray to free it.', { screen: layer.name })
                        : _t('{screen} has no circuits to feed.', { screen: layer.name }) };
        }
        const nums = direct ? [s.legs[0].circuit] : s.legs.map(g => g.circuit);
        const amps = direct ? (s.legs[0].amps || 0) : s.amps;
        const boxName = this.distroBoxName(d, box.number);
        return {
            ok: true, glyph, face: true, direct,
            socaIndex: (!direct || s.legs.length === 1) ? s.soca : null,
            nums, number: box.number, boxName, amps, badge: type.badge, warn: null,
            text: this._dropLandsText(boxName, nums, amps),
        };
    }

    // The release of a face plan: a multi lands whole and pinned; a direct
    // output takes its one circuit through the take rule (a cut either
    // side of it where it was part of a multi), pinned. One entry.
    _faceDropPlug(payload, layer, plan) {
        // A locked screen stays unchanged until unlocked, and says so
        // (owner, 2026-10-16).
        if (this._layerLocked(layer)) {
            this._showLockedError([layer]);
            return;
        }
        if (plan.direct) {
            const ordinal = this.screenCircuits(layer)
                .findIndex(c => c.num === plan.nums[0]) + 1;
            const r = this.takeSocaOnto(layer, ordinal, payload.distroId,
                                        plan.number, 'Assign Multi Distro');
            if (!r.ok) {
                // a locked screen it would repack is named by the lock's
                // own error already
                if (r.locked) return;
                this._dockSay(this._takeRefusalText(
                    payload, r, this.getPowerCircuitLabel(layer, plan.nums[0]), layer));
                return;
            }
        } else {
            // A locked screen the assignment would repack (one grouped
            // with this screen) refuses the whole drop before the pin or
            // the entry (owner, 2026-10-22).
            if (this._assignRepacksLocked(layer, [[plan.socaIndex, payload.distroId]])) return;
            // One gesture under the shared-box lock: either setter refused
            // for a locked screen sharing the box refuses the drop whole
            // (_lockedPowerTrial).
            const shared = this._lockedPowerTrial();
            const touched = new Set();
            this.setSocaDistro(layer, plan.socaIndex, payload.distroId, false)
                .forEach(l => touched.add(l));
            this.setSocaNumber(layer, plan.socaIndex, plan.number, false)
                .forEach(l => touched.add(l));
            if (shared()) return;
            this.updateLayers([...touched], true, 'Assign Multi Distro');
        }
        this._restateNaming();
    }

    // A typed spare box dropped on a specific circuit: the plug gate, then
    // the anchored take (_socaTakePlan, the 2026-09-05 rule - the box
    // takes its cell's circuits from the FIRST up to the dropped one, as
    // many as it has free). The pill and the underlay read this; the
    // release runs it again and takes exactly this. `socaIndex` names the
    // multi for the pending bracket only when the take is that whole
    // multi - a partial take has no committed shape to preview yet.
    // Returns the plug plan's shape: { ok, glyph, socaIndex, nums, number,
    // boxName, amps, badge, warn, text } or { ok: false, glyph, message }.
    _boxDropPlan(payload, layer, ordinal) {
        const gate = this._plugGate(payload, layer, { mix: true, at: ordinal });
        if (!gate.ok) return gate;
        if (gate.mixed) {
            const mixed = this.sourceDropPlan(payload, layer, gate, ordinal);
            if (mixed) return mixed;
        }
        const { d, type, glyph } = gate;
        const plan = this._socaTakePlan(layer, ordinal, payload.distroId,
                                        payload.number);
        if (!plan.ok) {
            const c = this.screenCircuits(layer)[ordinal - 1];
            const label = c ? this.getPowerCircuitLabel(layer, c.num) : '';
            return { ok: false, glyph,
                     message: this._takeRefusalText(payload, plan, label, layer) };
        }
        const nums = plan.nums;
        const amps = this.getSocaPlan(layer)
            .flatMap(s => s.legs)
            .filter(g => nums.includes(g.circuit))
            .reduce((t, g) => t + (g.amps || 0), 0);
        const boxName = this.distroBoxName(d, plan.number);
        const whole = plan.seg && plan.spanStart === plan.seg.start
            && plan.spanEnd === plan.seg.end;
        return {
            ok: true, glyph, socaIndex: whole ? plan.seg.index : null,
            nums, number: plan.number, boxName, amps, badge: type.badge,
            warn: null,
            text: this._dropLandsText(boxName, nums, amps),
        };
    }

    // The take's refusals in one voice, for the pill and the strip alike.
    _takeRefusalText(payload, r, label, layer) {
        if (r.why === 'paired' && r.busy && r.busy.length) {
            // A paired connector whose circuits are already patched
            // through its pair (1.5, ruling 7).
            return _t('{box} shares its circuits with {circuit} '
                + '(paired). A circuit can be patched to either connector, not both.', { box: payload.title, circuit: r.busy[0].label });
        }
        if (r.why === 'other-box') {
            // A circuit on another box is somebody's feed: the drop never
            // pulls it off. Clear it first. The holder is named - "SR1" -
            // not called a box or a breakout.
            const rec = layer && r.seg && typeof this._powerNaming === 'function'
                ? this._powerNaming(layer).socas.get(r.seg.index) : null;
            const about = { box: payload.title, circuit: label, other: rec && rec.name };
            return about.other
                ? _t('{circuit} is already on {other}. Clear it first; {box} never takes a circuit that is already fed.', about)
                : _t('{circuit} is already on another distro. Clear it first; {box} never takes a circuit that is already fed.', about);
        }
        // The place-overflow refusal, in circuits: a box with no free
        // circuit takes nothing, and no cut happens for nothing.
        const len = r.tailLen != null ? r.tailLen : r.remaining;
        const fed = typeof this.boxPowerTailsText === 'function' && payload.number != null
            ? this.boxPowerTailsText(payload.distroId, payload.number) : '';
        return _tn('{box} has no free circuits: the {n} circuit up to {circuit} stay where they are.',
            '{box} has no free circuits: the {n} circuits up to {circuit} stay where they are.', len,
            { box: payload.title, circuit: label }) + (fed ? ` ${fed}.` : '');
    }

    // The box plan per (screen, circuit), once per drag - the hit test
    // runs per mousemove and the state cannot change mid-drag.
    _boxPlanFor(drag, layer, ordinal) {
        if (!drag.plans) drag.plans = new Map();
        const key = `${layer.id}:${ordinal}`;
        if (!drag.plans.has(key)) {
            drag.plans.set(key, this._boxDropPlan(drag.payload, layer, ordinal));
        }
        return drag.plans.get(key);
    }

    // The plan for one screen, once per drag: the state cannot change
    // mid-drag, and the hit test runs per mousemove.
    _plugPlanFor(drag, layer) {
        if (!drag.plans) drag.plans = new Map();
        if (!drag.plans.has(layer.id)) {
            drag.plans.set(layer.id, this._plugDropPlan(drag.payload, layer));
        }
        return drag.plans.get(layer.id);
    }

    // The cursor pill of a plug drag: what the release will do ("SL 3 →
    // circuits 7–12 · 81 A"), amber when the box would push the distro's
    // legs past its rating (allowed, said), red with the reason where the
    // drop is refused. Hidden over nothing. A whole-unit DATA drag wears
    // the same pill with its count ("3 ports", "2 of 6 ports" where the
    // card runs out of free sockets) off the target's `pill` record.
    _dockPlugPill(drag, ev, target) {
        let pill = drag.pill;
        if (!pill) {
            pill = document.createElement('div');
            pill.id = 'hw-dock-pill';
            document.body.appendChild(pill);
            drag.pill = pill;
        }
        const p = target && (target.plug || target.pill);
        if (!p) {
            pill.style.display = 'none';
            return;
        }
        const key = JSON.stringify(p);
        if (drag.pillKey !== key) {
            drag.pillKey = key;
            pill.innerHTML = '';
            pill.className = p.ok
                ? (p.warn ? 'hw-dock-pill-warn' : '') : 'hw-dock-pill-bad';
            if (p.glyph) pill.appendChild(this.plugGlyph(p.glyph));
            const t = document.createElement('span');
            t.textContent = p.ok
                ? p.text + (p.warn ? `. ${p.warn}` : '') : p.message;
            pill.appendChild(t);
        }
        pill.style.display = '';
        const w = pill.offsetWidth;
        pill.style.left = `${Math.max(8, Math.min(ev.clientX + 16,
            window.innerWidth - w - 8))}px`;
        pill.style.top = `${Math.max(8, ev.clientY - 30)}px`;
    }

    // The release: the same resolution the preview showed, then the
    // existing setter, one 'Assign Multi Distro' entry - the distro drop's
    // own undo name, for one box instead of all of them. A refusal is said
    // on the strip and changes nothing.
    _dockDropPlug(payload, target) {
        if (!target || target.kind !== 'screen') return;
        const layer = (this.project.layers || [])
            .find(l => l.id === target.layerId);
        if (!layer) return;
        // A locked screen stays unchanged until unlocked, and says so - for
        // every kind of output (a face row, an old-distro soca), not only
        // the face path (_faceDropPlug keeps its own guard).
        if (this._lockedRefused(layer)) return;
        const plan = this._plugDropPlan(payload, layer);
        if (!plan.ok) {
            this._dockSay(plan.message);
            return;
        }
        // Onto a standard US distro that lays the circuits out again: asked
        // first, once for the gesture (_plug80Gate).
        if (!this._plug80Gate(layer, [[this._plugTrialIndex(layer, plan), payload.distroId,
                                       plan.face ? plan.number : null]],
                () => this._dockDropPlug(payload, target))) return;
        if (plan.mixed) {
            this.applySourceDrop(payload, layer, plan);
            return;
        }
        if (plan.face) return this._faceDropPlug(payload, layer, plan);
        // A locked screen the assignment would repack (one grouped with
        // this screen) refuses the drop before anything is stamped or
        // recorded (owner, 2026-10-22).
        if (this._assignRepacksLocked(layer, [[plan.socaIndex, payload.distroId]])) return;
        // A locked screen the assignment would move on a shared box
        // refuses the drop whole, the box type with it (_lockedPowerTrial).
        const shared = this._lockedPowerTrial();
        // The box this makes wears the type it was dragged as - stamped
        // before the assignment's entry, so the gesture stays one step.
        const typed = plan.number != null
            && this._stampBoxType(payload.distroId, plan.number, payload.output);
        const touched = this.setSocaDistro(layer, plan.socaIndex,
                                           payload.distroId, false);
        if (shared()) {
            if (typed) this._persistDistros();
            return;
        }
        this.updateLayers([...new Set(touched)], true, 'Assign Multi Distro');
        this._restateNaming();
        if (plan.warn) {
            this._dockSay(_t('{box} landed on {screen}: {warning}.',
                { box: plan.boxName, screen: layer.name, warning: plan.warn }));
        }
    }

    // The click path (user pick C-as-submenu, 2026-08-31): right-click a
    // screen in the power view - its cabinets on the canvas, or its
    // circuit chips in the tray - and "Add <type> from…" lists every
    // distro: the ones offering the screen's connector with their load,
    // the rest grayed with the reason. Picking one is the plug drop,
    // verbatim - same resolution, same setter, same undo entry. The type
    // is the screen's own: its effective breakout and its voltage decide
    // what it can take, so an L21-30 screen asks for an L21-30, a 120V
    // screen for a Soca 120 and a 208V True1 screen for a Soca 208. A
    // screen whose breakout no type names offers nothing here, exactly as
    // its drops would refuse.
    _prepareOutputsMenu(x, y) {
        const layer = this._outputsMenuLayer(x, y);
        if (!layer) return null;
        const distros = this.getDistros();
        if (!distros.length) return null;
        const type = this.outputTypeForBreakout(this.getPowerBreakout(layer),
                                                layer.powerVoltage);
        if (!type) return null;
        const loads = (typeof this.getDistroLoads === 'function'
            && this.getDistroLoads()) || [];
        const entries = distros.map(d => {
            const name = this.distroLabel(d);
            if (this.distroFace(d)) {
                // A face distro offers what its rows feed this screen.
                const gate = this._plugGate({ distroId: d.id, output: null }, layer);
                const load = loads.find(l => l.id === d.id);
                const fig = load && load.ratingA > 0
                    ? ` ${load.amps.toFixed(0)}/${+load.limitA.toFixed(1)} A` : '';
                if (!gate.ok) {
                    // A reason that already starts with the distro's name
                    // is not named twice ("DISTRO 3: DISTRO 3 has no multi
                    // outputs", QA 1.6.0-beta.4).
                    const said = String(gate.message || '').startsWith(name);
                    return { label: said ? gate.message : `${name}: ${gate.message}`,
                             disabled: true, title: gate.message };
                }
                const payload = { type: 'plug', distroId: d.id,
                                  output: `face:${gate.faceRow.row.id}`,
                                  title: `${name} · ${gate.type.name}` };
                const plan = this._plugDropPlan(payload, layer);
                return {
                    label: `${name}${fig}`, disabled: !plan.ok,
                    title: plan.ok ? `${plan.text}. ${_t('One undoable step.')}` : plan.message,
                    run: () => {
                        sendClientLog('dock_output_pick', { payload, layerId: layer.id });
                        this._dockDropPlug(payload, { kind: 'screen', layerId: layer.id });
                    },
                };
            }
            if (!this.distroOffers(d, type.id)) {
                return {
                    label: _t('{distro} does not offer {output}', { distro: name, output: type.name }),
                    disabled: true,
                    title: _t("Check {output} under {distro}'s ⚙ Outputs to "
                        + 'offer it.', { output: type.name, distro: name }),
                };
            }
            const load = loads.find(l => l.id === d.id);
            const fig = load && load.ratingA > 0
                ? ` ${load.amps.toFixed(0)}/${+load.limitA.toFixed(1)} A` : '';
            const payload = { type: 'plug', distroId: d.id, output: type.id,
                              title: `${name} · ${type.name}` };
            const plan = this._plugDropPlan(payload, layer);
            return {
                label: `${name}${fig}`,
                disabled: !plan.ok,
                title: plan.ok
                    ? `${plan.text}${plan.warn ? `. ${plan.warn}` : ''}. ${_t('One undoable step.')}`
                    : plan.message,
                run: () => {
                    sendClientLog('dock_output_pick',
                                  { payload, layerId: layer.id });
                    this._dockDropPlug(payload,
                                       { kind: 'screen', layerId: layer.id });
                },
            };
        });
        // The type said the way the tray's chips say it: on a show whose
        // distros are all faces the box chips read their connector
        // ("Socapex 208V"), and a header reading "Add Multi 208" beside
        // them named the same thing twice (QA 1.6.0-beta.4). Where the
        // face rows that feed this screen agree on one name, that is the
        // header; otherwise the type's own name.
        let word = type.name;
        if (distros.every(d => this.distroFace(d))) {
            const names = new Set();
            distros.forEach(d => {
                const gate = this._plugGate({ distroId: d.id, output: null }, layer);
                if (gate.ok && gate.type) names.add(gate.type.name);
            });
            if (names.size === 1) word = [...names][0];
        }
        return { label: _t('Add {output} from…', { output: word }), type: type.id, entries };
    }

    // The screen a right-click names, for the outputs submenu: a circuit
    // chip in the tray speaks for the screen holding that circuit; on the
    // canvas, in the power view, the circuit under the cursor names its
    // owner (a group peer's cabinet lands on the owner's run), and a
    // cabinet on no drawn circuit still names its screen.
    _outputsMenuLayer(x, y) {
        const el = document.elementFromPoint(x, y);
        if (el && el.closest && el.closest('[data-hwdock-payload]')) {
            const payload = this._dockChipPayload(el);
            if (!payload || payload.type !== 'tail') return null;
            const held = this._dockTailHolder(
                payload.distroId, parseInt(payload.number, 10), payload.tail);
            return held ? held.layer : null;
        }
        const renderer = window.canvasRenderer;
        if (!renderer || !renderer.canvas
                || renderer.viewMode !== 'power') return null;
        const rect = renderer.canvas.getBoundingClientRect();
        if (x < rect.left || x > rect.right
                || y < rect.top || y > rect.bottom) {
            return null;
        }
        const worldY = ((y - rect.top) - renderer.panY) / renderer.zoom;
        const worldX = renderer._unmirrorWorldX(
            ((x - rect.left) - renderer.panX) / renderer.zoom, worldY);
        const hit = renderer.getPanelAt(worldX, worldY);
        if (!hit) return null;
        const under = (this.project.layers || [])
            .find(l => l.id === hit.layerId);
        if (!under) return null;
        const circuit = renderer._powerCircuitForPanel(under, hit.panel);
        const layer = circuit ? circuit.owner : under;
        return (layer.type || 'screen') === 'screen' ? layer : null;
    }

    // Which panel belongs to which port of which screen, frozen at pickup.
    // The data view recomputes its runs every frame and retains nothing, so
    // the dock derives the same picture once per drag from the same single
    // implementation (calculatePortAssignments / the drawn custom paths) and
    // keys it by panel identity - group peers' cabinets arrive as the
    // owner's own items, so a drop on a peer lands on the owner's run.
    _dockBuildDataMap() {
        const map = new Map();
        for (const layer of (this.project.layers || [])) {
            if ((layer.type || 'screen') !== 'screen') continue;
            if (layer.visible === false) continue;
            if ((layer.flowPattern || 'tl-h') === 'custom'
                    && layer.customPortPaths) {
                // Each step resolved on the screen it names (its
                // `layerId`): a group routed as one screen keeps every
                // path on one member, stepping through the others, and a
                // row/col looked up on the owner alone put the peers'
                // cabinets on nobody's run (2026-09-30: a card dropped on
                // a peer said "That screen needs no ports").
                Object.keys(layer.customPortPaths).forEach(numStr => {
                    const num = parseInt(numStr, 10);
                    this.getResolvedPathPanels(
                        layer, layer.customPortPaths[numStr] || [], 'data')
                        .forEach(r => map.set(r.panel,
                                              { ownerId: layer.id, portNum: num }));
                });
                continue;
            }
            const items = typeof this.calculatePortAssignments === 'function'
                ? this.calculatePortAssignments(layer) : [];
            items.forEach(item => {
                if (item && item.panel && !item.panel.hidden) {
                    map.set(item.panel,
                            { ownerId: layer.id, portNum: item.port });
                }
            });
        }
        return map;
    }

    // ── the drop matrix ───────────────────────────────────────────────────

    _dockPerformDrop(payload, target) {
        sendClientLog('dock_drop', { payload, target });
        this._dockSayClear();
        if (target && target.kind === 'reorder') {
            if (payload.type === 'processor') {
                return this._dockReorderProcessors(payload.processorId,
                                                   target.index);
            }
            if (payload.type === 'distro') {
                return this._dockReorderDistros(payload.distroId,
                                                target.index);
            }
            return;
        }
        if (target && target.kind === 'service') {
            if (payload.type === 'distro') return this._dockDropOnService(payload, target);
            return;
        }
        // A processor dropped on a SCREEN assigns the way its first card
        // does - the tooltip's promise, and the only sense a whole
        // processor can land on a wall in. The same card the preview
        // planned for (_dockDropUnit).
        if (payload.type === 'processor') {
            const unit = this._dockDropUnit(payload);
            if (!unit) return;
            return this._dockDropCardOrBox(unit, target);
        }
        if (payload.type === 'port') return this._dockDropPort(payload, target);
        if (payload.type === 'card' || payload.type === 'box') {
            return this._dockDropCardOrBox(payload, target);
        }
        if (payload.type === 'slot') return this._dockDropSlot(payload, target);
        if (payload.type === 'tail') return this._dockDropTail(payload, target);
        if (payload.type === 'distro') {
            return this._dockDropDistro(payload, target);
        }
        if (payload.type === 'plug') return this._dockDropPlug(payload, target);
    }

    _dockDropPort(payload, target) {
        if (target.kind === 'run') {
            // Placing a port on a locked screen changes its data map.
            const runLayer = (this.project.layers || [])
                .find(l => String(l.id) === String(target.layerId));
            if (this._lockedRefused(runLayer)) return;
            // The same request, question and undo entry the panels' Place
            // buttons sent: this plugs in there.
            return this._placePort({
                layerId: String(target.layerId),
                index: target.num - 1,
                cardId: payload.cardId,
                port: payload.port,
            });
        }
        if (target.kind === 'dock') {
            const all = this._portOccupants(payload.cardId, payload.port);
            // A mirrored return is not a claim of its own: it follows the
            // main, so the release is refused HERE, pointed at the socket
            // where clearing actually lands.
            const claimants = all.filter(o => !o.role);
            if (!claimants.length) {
                const back = all.find(o => o.role === 'return');
                if (back) this._dockSay(this._returnFollowsNote(payload, back));
                return;
            }
            // A locked screen keeps its port: its claim stays, the rest are
            // released, and the locked screens are named.
            const layerOf = (o) => (this.project.layers || [])
                .find(l => String(l.id) === String(o.layerId));
            const lockedClaims = claimants.map(layerOf).filter(l => l && this._layerLocked(l));
            this._showLockedError(lockedClaims);
            const occupants = claimants.filter(o => { const l = layerOf(o); return !(l && this._layerLocked(l)); });
            if (!occupants.length) return;
            // Every claim on a socket is a pin - nothing lands any other
            // way - so every claimant is released, all in one request and
            // one history entry (_dockReleasePins): a single Ctrl+Z
            // empties the socket back to how it was.
            return this._dockReleasePins(
                occupants.map(o => ({ layerId: o.layerId,
                                      index: o.number - 1 })),
                'Release Port');
        }
    }

    // A card or box on a screen: the unplaced ports from the screen's first
    // up to the port under the cursor, as many as the unit has free - the
    // preview's own plan (_dockDataTakePlan), so what lit is what lands.
    // Nothing already on a processor moves; a screen with every port placed
    // is refused ("clear it first") - the whole-block move that used to
    // run here is gone by owner ruling (2026-09-24): Clear, then drop again,
    // is the gesture. The platform wall is the server's: its refusal comes
    // back in the server's own words.
    _dockDropCardOrBox(payload, target) {
        if (target.kind !== 'screen') return;
        const scr = ((this._assignment && this._assignment.screens) || [])
            .find(s => s.layerId === String(target.layerId));
        if (!scr) {
            this._dockSay(_t('That screen needs no ports.'));
            return;
        }
        // A card in Copy mode dropped on a SECOND screen makes it the copy
        // of the first (owner, 2026-11-01): it draws no path of its own -
        // the preview's own plan (_copyDropPlan), so what lit is what lands.
        const copy = typeof this._copyDropPlan === 'function'
            ? this._copyDropPlan(payload, scr.layerId) : null;
        if (copy) return this._dockDropMirror(target, copy);
        // The pill's other refusals, met again at the release: a locked
        // screen and a mirror screen take no ports of their own
        // (_dockDataGateRefusal - the gate _assignmentRequest holds).
        const layer = (this.project.layers || [])
            .find(l => String(l.id) === String(scr.layerId));
        if (layer && this._lockedRefused(layer)) return;
        if (layer && typeof this._mirrorRefused === 'function'
                && this._mirrorRefused(layer)) return;
        const upTo = target.upTo != null ? target.upTo : null;
        const plan = this._dockDataTakePlan(payload, scr.layerId, upTo);
        if (!plan.ok && plan.message) {
            this._dockSay(plan.message);
            return;
        }
        // ...and the box itself: a box on two 10-port OPTs is 1-8 and
        // 11-18, so the span alone would take in the unit's own 9 and 10.
        const window_ = payload.type === 'box'
            ? { firstPort: payload.first, lastPort: payload.last,
                boxId: payload.boxId } : {};
        return this._takeOffer(Object.assign({
            action: 'place-overflow', layerId: scr.layerId,
            cardId: payload.cardId,
            lastIndex: upTo != null ? upTo - 1 : undefined,
            fromDock: true,
        }, window_));
    }

    _dockDropSlot(payload, target) {
        if (target.kind === 'run') {
            const layer = (this.project.layers || [])
                .find(l => l.id === target.layerId);
            if (!layer) return;
            if (this._lockedRefused(layer)) return;
            // ONE rule for the whole-multi drop and the mid-multi drop
            // (user, 2026-09-04: "drag multi 2 onto 6 ports it only lets
            // me do 1 ... it should allow me to do up to 6"; 2026-09-05:
            // "i need it to start at 1-1 instead and increase to 1-6"):
            // the box takes its cell's circuits from the FIRST up to the
            // dropped one, as many as it has free - absorbing the
            // one-circuit leftovers a run of pip drops left behind,
            // skipping the head circuits already on another box, never
            // crossing the grid line. takeSocaOnto resegments, re-keys
            // and assigns in ONE history entry; the tray talks.
            const rec = this._powerNaming(layer).socas.get(target.socaIndex);
            const at = rec ? rec.circuits.indexOf(target.num) : -1;
            const ordinal = this.screenCircuits(layer)
                .findIndex(c => c.num === target.num) + 1;
            if (!rec || at < 0 || ordinal < 1) return;
            const label = this.getPowerCircuitLabel(layer, target.num);
            // Onto a standard US distro that lays the circuits out again:
            // asked first, once for the drop (_plug80Gate).
            const ask80 = () => this._plug80Gate(layer, [[rec.index, payload.distroId, payload.number]],
                () => this._dockDropSlot(payload, target));
            // A typed spare box of another kind than the circuit's source:
            // it feeds them as another source (owner, 2026-11-11), laying
            // the circuits from there again. One undo step.
            if (payload.output && typeof this.applySourceDrop === 'function') {
                const mixed = this._boxDropPlan(payload, layer, ordinal);
                if (mixed.ok && mixed.mixed) {
                    if (!ask80()) return;
                    this.applySourceDrop(payload, layer, mixed);
                    return;
                }
            }
            // The screen's voltage against the box (1.5, bug fix 4): a face
            // box by its row, any other by the distro's system - for an
            // occupied box too, whose drop is a join and carries no type.
            const refusal = this._dockPowerVoltageRefusal(
                payload.distroId, payload.number, layer, ordinal);
            if (refusal) {
                this._dockSay(refusal);
                return;
            }
            if (payload.output) {
                // A typed spare box: the plug gate and the take, exactly
                // as the preview resolved them (_boxDropPlan); a refusal
                // is said and changes nothing. The box wears its type
                // from the drop on - stamped before the take's own entry.
                const plan = this._boxDropPlan(payload, layer, ordinal);
                if (!plan.ok) {
                    this._dockSay(plan.message);
                    return;
                }
                // A locked screen the take would repack refuses the drop
                // before the box type is stamped (owner, 2026-10-22).
                if (this._takeRepacksLocked(layer, this._socaTakePlan(layer, ordinal,
                        payload.distroId, payload.number), payload.distroId)) return;
            }
            if (!ask80()) return;
            // A take refused for a locked screen sharing the box takes the
            // box type back with it (_lockedPowerTrial).
            const shared = this._lockedPowerTrial();
            const typed = !!payload.output && this._stampBoxType(
                payload.distroId, payload.number, payload.output);
            const r = this.takeSocaOnto(layer, ordinal, payload.distroId,
                                        payload.number, 'Assign Multi Distro');
            if (shared()) {
                if (typed) this._persistDistros();
                return;
            }
            if (!r.ok) {
                if (r.locked) return;
                this._dockSay(this._takeRefusalText(payload, r, label, layer));
                return;
            }
            if (r.took < r.tailLen) {
                // Take-what-fits, said out loud - the same convention
                // place-overflow follows with spare ports: the FIRST
                // circuits land, the rest wait.
                this._dockSay(_tn('{box} had {n} free circuit and took {took} of the {total} circuits up to {circuit}; '
                        + 'the rest stay as their own unassigned multi.',
                    '{box} had {n} free circuits and took {took} of the {total} circuits up to {circuit}; '
                        + 'the rest stay as their own unassigned multi.', r.free,
                    { box: payload.title, took: r.took, total: r.tailLen, circuit: label }));
            }
            this._restateNaming();
            return;
        }
        if (target.kind === 'dock') {
            const members = this._distroMultiNumbers(payload.distroId)
                .get(payload.number) || [];
            if (!members.length) return;
            // Clear every multi the chip names - the chip is the box, and
            // pulling the box off the wall pulls all its feeds. The SAME
            // clear the right-click of this very chip runs (_clearMultis):
            // one gesture, one 'Unplug Multi' entry, and the stored
            // programming is forgotten with the assignment - two gestures
            // wearing one history name must not keep different paperwork.
            this._clearMultis(
                members.map(m => ({ layerId: m.layerId, soca: m.soca })),
                'Unplug Multi');
        }
    }

    // A tail pip lands on ONE circuit: that circuit alone goes to this
    // box's tail N - the tray's finest grain, for the wall where no whole
    // multi is wanted. Composed entirely from the machinery the other drops
    // already run: the drop-implied split isolates the circuit where it is
    // not a multi of its own (one cut before it, one after the remainder),
    // the incumbents on the box freeze exactly as every join freezes them,
    // and the stored tail set [N] is how a one-circuit multi lands on pip N
    // under the wall-order rule - a set of one has nothing to reorder. ONE
    // history entry for the whole gesture, like the split-drop above.
    _dockDropTail(payload, target) {
        if (target.kind === 'dock') {
            // The drag-back: the chip is the circuit, and pulling it off
            // the wall takes that one circuit off its box - the SAME clear
            // the right-click of this very chip runs (_clearCircuitChip),
            // one gesture, one 'Unplug Circuit' entry. A free chip has
            // nothing to release.
            const held = this._dockTailHolder(
                payload.distroId, parseInt(payload.number, 10), payload.tail);
            if (!held) return;
            return this._clearCircuitChip(held.layer, held.rec.index,
                                          held.circuit);
        }
        if (target.kind !== 'run') return;
        const layer = (this.project.layers || [])
            .find(l => l.id === target.layerId);
        if (!layer) return;
        // A locked screen's circuits stay where they are - onto an
        // old-distro box or a face direct output alike.
        if (this._lockedRefused(layer)) return;
        const nm = this._powerNaming(layer);
        const slot = nm.slots.get(target.num);
        const rec = slot ? nm.socas.get(slot.multi) : null;
        if (!rec) return;
        const label = this.getPowerCircuitLabel(layer, target.num);
        const n = parseInt(payload.number, 10);
        const refusal = this._dockPowerVoltageRefusal(payload.distroId, n, layer);
        if (refusal) {
            this._dockSay(refusal);
            return;
        }
        const tailD = this.getDistros().find(x => x.id === payload.distroId);
        const tailBox = tailD ? this.faceBox(tailD, n) : null;
        if (tailBox) {
            if (payload.tail > tailBox.size) {
                this._dockSay(_tn('{box} has {n} circuit.', '{box} has {n} circuits.', tailBox.size, { box: payload.title }));
                return;
            }
            const tails = [Number(payload.tail)];
            if (this.boxPowerTailsOn(payload.distroId, n).has(tails[0])) {
                this._dockSay(`${this.boxPowerTailsText(payload.distroId, n, tails)}. `
                    + _t('Remove its power first, or drop on a free circuit.'));
                return;
            }
            const busy = this._facePairedHolders(tailD, n, payload.tail);
            if (busy.length) {
                this._dockSay(_t('{tail} is the same circuit as '
                    + '{circuit} (paired). A circuit can be patched to '
                    + 'either connector, not both.', { tail: payload.title, circuit: busy[0].label }));
                return;
            }
        }
        if (rec.pinned && rec.distroId === payload.distroId
                && rec.number === n && slot.tail === payload.tail) {
            // Already exactly there - a no-op said out loud, not a refusal.
            this._dockSay(_t('{circuit} is already on {tail}.', { circuit: label, tail: payload.title }));
            return;
        }
        // The pips' own occupancy convention: a tail a PINNED member holds
        // is taken (an auto at this number re-deals and defends nothing,
        // the rule every join follows). The dragged circuit's own seat is
        // not in its way - landing there is the no-op above.
        for (const m of (this._distroMultiNumbers(payload.distroId)
                .get(n) || [])) {
            if (!m.pinned) continue;
            const ml = (this.project.layers || [])
                .find(l => l.id === m.layerId);
            const mr = ml && this._powerNaming(ml).socas.get(m.soca);
            if (!mr || !Array.isArray(mr.positions)) continue;
            const i = mr.positions.indexOf(payload.tail);
            if (i < 0) continue;
            if (ml === layer && m.soca === rec.index
                    && mr.circuits[i] === target.num) continue;
            this._dockSay(_t('Circuit {tail} is held by {screen} '
                + '{circuit}. '
                + 'Clear it first, or drop on a free pip.', { tail: payload.tail, screen: ml.name, circuit: this.getPowerCircuitLabel(ml, mr.circuits[i]) }));
            return;
        }
        const at = rec.circuits.indexOf(target.num);
        if (at < 0) return;
        // Onto a standard US distro that lays the circuits out again:
        // asked first, once for the drop (_plug80Gate).
        if (!this._plug80Gate(layer, [[rec.index, payload.distroId, n]],
                () => this._dockDropTail(payload, target))) return;
        // A locked screen the move would repack - one grouped with this
        // screen, whose packing % the group shares - stays unchanged
        // (owner, 2026-10-22): the cuts and the assignment are tried and
        // put back, and the drop is refused whole when they move its %.
        if (this._repackRefused(() => {
            let i = rec.index;
            if (at > 0) {
                if (!this._splitSocaApply(layer, i, at)) return;
                i += 1;
            }
            if (rec.circuits.length - at > 1 && !this._splitSocaApply(layer, i, 1)) return;
            (layer.powerSocaDistro || (layer.powerSocaDistro = {}))[i] = payload.distroId;
        }, [layer])) return;
        // Leaving its box - for another distro, another box on this one,
        // or from no distro at all - the circuit leaves the old feed's
        // lengths behind (owner, 2026-10-17): its cable, and the home run
        // of the part that moves when that part carries the multi's
        // identity. A re-seat on the same box keeps both.
        const sameBox = !!rec.distroId && rec.distroId === payload.distroId
            && Number(rec.number) === n;
        const pullBefore = sameBox ? null : this._pullLiveRowKeys();
        // A locked screen on the box the circuit leaves or lands on keeps
        // its tails: refused whole when the move would deal them again,
        // the screen named (_lockedPowerTrial).
        const shared = this._lockedPowerTrial();
        const touched = new Set([layer]);
        let idx = rec.index;
        if (at > 0) {
            // Cut BEFORE the circuit: it becomes the head of the next part.
            const stamped = this._splitSocaApply(layer, idx, at);
            if (!stamped) return;
            stamped.forEach(l => touched.add(l));
            idx += 1;
        }
        if (rec.circuits.length - at > 1) {
            // Cut AFTER it: the remainder stays behind as its own multi
            // (unassigned, the split rule), and the moving part is exactly
            // the one circuit the pip was aimed at.
            const stamped = this._splitSocaApply(layer, idx, 1);
            if (!stamped) return;
            stamped.forEach(l => touched.add(l));
        }
        if (!sameBox) this._forgetFeedLengths(layer, idx, [target.num]);
        // The circuits after it were cut off as their own multi, unassigned
        // by the split rule - off the old box, so off its feed: their
        // cables go the same way.
        if (rec.distroId && rec.circuits.length - at > 1) {
            this._forgetFeedLengths(layer, null, rec.circuits.slice(at + 1));
        }
        this._materializeSocaBox(payload.distroId, n, layer, idx)
            .forEach(l => touched.add(l));
        (layer.powerSocaDistro || (layer.powerSocaDistro = {}))[idx]
            = payload.distroId;
        (layer.powerSocaNumber || (layer.powerSocaNumber = {}))[idx] = n;
        (layer.powerSocaPhasePos || (layer.powerSocaPhasePos = {}))[idx]
            = [payload.tail];
        this._circuitTailCache = null;
        if (shared()) return;
        this._dropPullEditsGoneWith(pullBefore);
        this.updateLayers([...touched], true, 'Assign Circuit');
        this._restateNaming();
    }

    _dockDropDistro(payload, target) {
        if (target.kind !== 'screen') return;
        const layer = (this.project.layers || [])
            .find(l => l.id === target.layerId);
        if (!layer) return;
        if (this._lockedRefused(layer)) return;
        if ((layer.type || 'screen') !== 'screen') {
            this._dockSay(layer.name ? _t('{screen} draws no power.', { screen: layer.name })
                : _t('That screen draws no power.'));
            return;
        }
        const plan = this.getSocaPlan(layer);
        const unassigned = plan.filter(s => !s.distroId);
        if (!unassigned.length) {
            this._dockSay(plan.length
                ? _t('Every multi on {screen} already has a distro. Drag a '
                    + 'slot onto a circuit to move one, or drag it back onto '
                    + 'the tray to unassign it.', { screen: layer.name })
                : _t('{screen} has no circuits to feed.', { screen: layer.name }));
            return;
        }
        // The plug gate, per multi the drop would feed (2026-09-22): a
        // whole-distro drag has no chip type, so each multi lands as the
        // type its screen's breakout AND voltage imply - exactly what
        // distroBoxType's rung 2 would read off the box afterwards - and
        // that type passes the same gate a single-output drag does, with
        // the same refusal on the strip. All or nothing: one multi the
        // distro would not feed refuses the whole drop and nothing
        // mutates. A screen whose breakout no output type names
        // is refused naming the breakout, as its chip drops are; a distro
        // whose explicit OUTPUTS list leaves the type out is refused the
        // way the right-click submenu grays it.
        for (const s of unassigned) {
            const refusal = this._distroDropRefusal(payload, layer, s);
            if (refusal) {
                this._dockSay(refusal);
                return;
            }
        }
        // Onto a standard US distro that lays the circuits out again:
        // asked first, once for the drop (_plug80Gate).
        if (!this._plug80Gate(layer, unassigned.map(s => [s.soca, payload.distroId]),
                () => this._dockDropDistro(payload, target))) return;
        // All or nothing for the lock too: a locked screen the drop would
        // repack (one grouped with this screen) refuses it whole (owner,
        // 2026-10-22).
        if (this._assignRepacksLocked(layer,
                unassigned.map(s => [s.soca, payload.distroId]))) return;
        // The existing per-multi assignment, once per unassigned multi, in
        // plan order - the numbers fall out of the distro's own sequence.
        // Undo audit: one drag, one entry. The handle's own tooltip calls
        // this one act ("its unassigned multis ALL land on this distro");
        // recorded per-multi it cost N Ctrl+Z presses through half-cabled
        // intermediate walls.
        // All or nothing for a locked screen sharing a box too: the drop
        // and its box types are put back whole when they would move its
        // circuits (_lockedPowerTrial).
        const shared = this._lockedPowerTrial();
        const touched = new Set();
        unassigned.forEach(s => {
            this.setSocaDistro(layer, s.soca, payload.distroId, false)
                .forEach(l => touched.add(l));
        });
        // The boxes this makes wear the type each multi landed as - the
        // type the gate above passed them on - stamped the way a chip
        // drop stamps its one box: before the assignment's entry, so the
        // gesture stays one undo step. The numbers are read off the
        // naming index now that the assignments are in.
        const landedType = this.distroFace(this.getDistros()
            .find(x => x.id === payload.distroId)) ? null
            : this.outputTypeForBreakout(this.getPowerBreakout(layer), layer.powerVoltage);
        let stamped = false;
        if (landedType) {
            this._circuitTailCache = null;
            const naming = this._powerNaming(layer);
            // Stamp every box, persist once: one POST for the gesture,
            // not one per multi the handle fed.
            unassigned.forEach(s => {
                const rec = naming.socas.get(s.soca);
                if (rec && rec.number != null) {
                    if (this._stampBoxType(payload.distroId, rec.number, landedType.id, false)) {
                        stamped = true;
                    }
                }
            });
        }
        if (shared()) return;
        if (stamped) this._persistDistros();
        this.updateLayers([...touched], true, 'Assign Multi Distro');
        this._restateNaming();
    }

    // Why a screen cannot land on box (distroId, number) at all, or null:
    // a face box by its row (voltage, stage pin at 208V, the multi's
    // breakout), any other by the distro's system (bug fix 4).
    // `ordinal`, where known: the circuit's own source is asked (a screen
    // fed from several kinds of source).
    _dockPowerVoltageRefusal(distroId, number, layer, ordinal = null) {
        const d = this.getDistros().find(x => x.id === distroId);
        if (!d || !layer) return null;
        const spec = ordinal != null && typeof this.powerSpecAt === 'function'
            && Array.isArray(layer.powerSources) && layer.powerSources.length
            ? this.powerSpecAt(layer, ordinal) : null;
        const box = this.faceBox(d, number);
        if (box) {
            const el = this.faceBoxEligible(d, box, layer, spec);
            return el.ok ? null : el.why;
        }
        return this.distroVoltageRefusal(d, layer, spec ? spec.volts : null);
    }

    // Why a whole-distro drop would refuse ONE of the screen's multis, or
    // null when the distro feeds it: the plug gate (_plugGate - the
    // output exists, the screen draws power, the type feeds the screen's
    // voltage and names its breakout) run for the output type the multi
    // would land as. `s` is the plan record of the multi (unused by the
    // gate today - every multi of one screen shares its breakout and
    // voltage - carried so a per-multi rule has its seat).
    _distroDropRefusal(payload, layer, s) {
        const d = this.getDistros().find(x => x.id === payload.distroId);
        if (!d) return _t('That distro no longer exists.');
        // A face distro (1.5) feeds a multi where one of its multi outputs
        // takes it - the auto numbering deals them; refused, with the
        // first reason, where none can.
        if (this.distroFace(d)) {
            const gate = this._plugGate({ distroId: d.id, output: null }, layer);
            return gate.ok ? null : gate.message;
        }
        const bt = this.getPowerBreakout(layer);
        const type = this.outputTypeForBreakout(bt, layer.powerVoltage);
        if (!type) {
            const l620 = this._l620Refusal(layer, null);
            if (l620) return `${l620}.`;
            return _t('{screen} is set to {breakout}. '
                + 'Change its breakout first.', { screen: layer.name, breakout: this._breakoutShortName(bt) });
        }
        if (!this.distroOffers(d, type.id)) {
            return _t('{distro} does not offer '
                + '{output}. Check {output} under its '
                + '⚙ Outputs first.', { distro: this.distroLabel(d), output: type.name });
        }
        const gate = this._plugGate({ distroId: d.id, output: type.id }, layer);
        return gate.ok ? null : gate.message;
    }
}

for (const k of Object.getOwnPropertyNames(_DockDrag.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_DockDrag.prototype, k));
    }
}
