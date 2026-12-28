// app-dock-sweep: snake brackets and the tray sweep - the blue brackets
// placed under a snake's ports after layout, the press-and-drag sweep that
// gathers a run of port chips, and the snake context menu the sweep arms.
// Moved verbatim out of app-dock.js and attached to the prototype via the
// carrier class.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, isTypingTarget, escapeLayerOpen } from './helpers.js';

class _DockSweep {
    // ── the brackets ─────────────────────────────────────────────────────
    //
    // A snake reads as a blue bracket under its ports with a tag "SNAKE A
    // · 6 channel · 100'" (snake-mock.html, "How a snake reads"). Placed by
    // measurement after layout: one bracket per contiguous run of the
    // snake's chips in grid order, split again where the grid wraps a run
    // to the next row. An open chip is a full-width row of its own, so it
    // splits the run too, and its bracket sits under the editor, never over
    // it. EVERY bracket wears the tag: a snake whose ports are apart, with
    // other snakes between them, is read off each piece by itself. A grid
    // carrying a snake (or a sweep) opens its rows up to make room. The
    // sweep's ghost is the same bracket dashed, saying what the right-click
    // will make; a snake's piece it reaches over leaves the tag's place to
    // it while the sweep is held.
    //
    // A snake that CROSSES devices (2026-09-09) draws a bracket in every
    // unit it reaches: each spans that unit's members, and each tag says
    // the whole snake's channels with a small "↔" - the loom is one, and the
    // count on a bracket is never the half of it you happen to be looking
    // at.
    //
    // Part of the tray's layout pass (app-dock.js _dockLayOut), which runs
    // for every change that can move a chip. A grid whose brackets are
    // already right is left alone; answers whether any was not.
    _dockPlaceSnakeBrackets(body) {
        let moved = false;
        body.querySelectorAll('.hw-dock-grid[data-lrd-snake-owner]')
            .forEach(grid => {
                const draw = (want) => {
                    const sig = JSON.stringify(want);
                    if (sig === (grid._lrdBrackets || '[]')) return;
                    grid._lrdBrackets = sig;
                    moved = true;
                    grid.querySelectorAll(':scope > .hw-dock-snake')
                        .forEach(el => el.remove());
                    want.forEach(b => grid.appendChild(this._dockSnakeBracket(
                        grid.dataset.lrdSnakeOwner, b)));
                };
                const [kind, id] = grid.dataset.lrdSnakeOwner.split(':');
                const owner = this._dataCableOwner(kind, id);
                // The show's snakes that reach into THIS unit, each with
                // the sockets it holds here.
                const snakes = !owner ? [] : this.getShowSnakes()
                    .map(s => ({ snake: s,
                                 here: this.snakeMembersOn(s, owner) }))
                    .filter(s => s.here.length);
                const swept = this._traySweepSocketsOn(kind, id);
                const sweep = swept.length ? swept : null;
                const lane = snakes.length > 0 || !!sweep;
                if (grid.classList.contains('hw-dock-grid-snaked') !== lane) {
                    grid.classList.toggle('hw-dock-grid-snaked', lane);
                    moved = true;
                }
                // folded away: nothing to measure, placed when it unfolds
                if (!lane || !grid.offsetParent) { draw([]); return; }
                const tiles = [...grid.querySelectorAll(':scope > .lrd-tile')];
                const socketOf = (t) => parseInt(
                    (t.dataset.lrdTile || '').split('-').pop(), 10);
                const runsFor = (set) => {
                    const runs = [];
                    let cur = null;
                    tiles.forEach((t, i) => {
                        if (!set.has(socketOf(t))) { cur = null; return; }
                        if (cur && i === cur.last + 1
                                && t.offsetTop === cur.top) {
                            cur.last = i;
                            cur.tiles.push(t);
                        } else {
                            cur = { last: i, top: t.offsetTop, tiles: [t] };
                            runs.push(cur);
                        }
                    });
                    return runs;
                };
                const want = [];
                const place = (runs, texts, snake) => {
                    runs.forEach(run => {
                        const first = run.tiles[0];
                        const last = run.tiles[run.tiles.length - 1];
                        const width = last.offsetLeft + last.offsetWidth
                            - first.offsetLeft;
                        want.push({
                            snakeId: snake ? snake.id : null,
                            left: first.offsetLeft,
                            width,
                            top: first.offsetTop + first.offsetHeight + 2,
                            text: snake && sweep && run.tiles.some(
                                t => sweep.includes(socketOf(t)))
                                ? null : this._snakeTagFitting(texts, width),
                            whole: texts[0],
                        });
                    });
                };
                snakes.forEach(({ snake, here }) => place(
                    runsFor(new Set(here)), this._snakeTagTexts(snake), snake));
                if (sweep) {
                    const ways = (this._traySweep.members || []).length;
                    const across = ways > sweep.length ? ' ↔' : '';
                    place(runsFor(new Set(sweep)),
                          [`${this.snakeSizeText('', ways)}${across}`,
                           `${this.snakeSizeText('snake', ways)}${across}`,
                           this.snakeSizeText('snake', ways), `${ways}`], null);
                }
                draw(want);
            });
        return moved;
    }

    // What a snake's tag can say, the whole of it first: the size goes
    // where there is no room, then the length, then the mark of a snake
    // that crosses units. The name never does.
    _snakeTagTexts(snake) {
        const name = snake.name || _t('snake');
        const whole = this.snakeTagText(snake);
        const ft = whole.slice(this.snakeTagText(snake, false).length);
        const across = this.snakeSpansOwners(snake) ? ' ↔' : '';
        return [whole + across, name + ft + across, name + across, name];
    }

    // The fullest of `texts` a bracket this wide has room for. The last is
    // the answer when none fits; the tag's own ellipsis cuts that one
    // (style.css), so a tag never leaves its bracket and two never meet.
    _snakeTagFitting(texts, width) {
        const room = width - 4;     // inside the bracket's two side lines
        return texts.find(t => this._snakeTagWidth(t) <= room)
            || texts[texts.length - 1];
    }

    // How wide a tag saying `text` is drawn, measured once per text.
    _snakeTagWidth(text) {
        if (!this._snakeTagWidths) this._snakeTagWidths = new Map();
        let w = this._snakeTagWidths.get(text);
        if (w === undefined) {
            const tag = document.createElement('span');
            tag.className = 'hw-dock-snake-tag';
            tag.style.cssText = 'visibility:hidden;left:0;transform:none;max-width:none';
            tag.textContent = text;
            document.body.appendChild(tag);
            w = tag.getBoundingClientRect().width;
            tag.remove();
            this._snakeTagWidths.set(text, w);
        }
        return w;
    }

    // One bracket and its tag. No snake id is the sweep's ghost.
    _dockSnakeBracket(owner, { snakeId, left, width, top, text, whole }) {
        const el = document.createElement('div');
        el.className = 'hw-dock-snake' + (snakeId ? '' : ' hw-dock-snake-ghost');
        el.style.left = `${left}px`;
        el.style.width = `${width}px`;
        el.style.top = `${top}px`;
        if (snakeId) {
            el.dataset.lrdSnakeOwner = owner;
            el.dataset.lrdSnakeId = snakeId;
        }
        if (text === null) return el;
        const tag = document.createElement('span');
        tag.className = 'hw-dock-snake-tag';
        tag.textContent = text;
        tag.title = snakeId
            ? `${whole}. ${_t('Right-click to rename, set the home run or unsnake it.')}`
            : this._traySweepTip();
        el.appendChild(tag);
        return el;
    }

    // ── the sweep ────────────────────────────────────────────────────────
    //
    // Hold Alt and drag across the port chips: the chips light, a ghost
    // bracket says "N channel snake", and letting go opens the snake menu at
    // the pointer (owner, 2026-12-23: "open the snake menu when you let it
    // go of option drag") - the one a right-click on a lit chip, or a click
    // on the ghost bracket, opens. Alt+Enter forms the snake outright. The
    // selection is the CONTIGUOUS range between the anchor
    // chip and the hovered one, in the order the chips sit in the TRAY -
    // the canvas sweep's rule, on the tray's own set (_traySweep, never
    // the canvas's _sweepSelection). Since 2026-09-09 that order runs
    // across units: a sweep that starts on box A and ends on box B lights
    // both, because "Any sockets, any device" - the range is the chips
    // between the two, wherever they live. Escape or a click elsewhere
    // closes the menu and clears it in one step (hideContextMenu), and the
    // snake itself clears it.

    _traySweepHas(owner, socket) {
        const sw = this._traySweep;
        const n = parseInt(socket, 10);
        return !!(sw && (sw.members || []).some(
            m => m.kind === owner.kind && m.id === owner.id
                && m.socket === n));
    }

    // The lit sockets on one unit - what its bracket spans.
    _traySweepSocketsOn(kind, id) {
        const sw = this._traySweep;
        return ((sw && sw.members) || [])
            .filter(m => m.kind === kind && m.id === id)
            .map(m => m.socket);
    }

    _traySweepOwnerOf(el) {
        const grid = el && el.closest
            ? el.closest('.hw-dock-grid[data-lrd-snake-owner]') : null;
        if (!grid || this._trayOwnBackupGrid(grid)) return null;
        const [kind, id] = grid.dataset.lrdSnakeOwner.split(':');
        return { kind, id, grid };
    }

    // The row of a box that backs up its OWN outputs: a snake holds the main
    // output, so these sockets ride none of their own (the cable sheet's
    // rule, boxSheetPorts' cableKey) - no sweep and no snake entry on them.
    _trayOwnBackupGrid(grid) {
        const far = grid.closest('[data-lrd-loop-far]');
        const tile = far && grid.querySelector(':scope > .lrd-tile');
        const found = tile && this._dockFindCvt(far.dataset.lrdLoopFar);
        if (!found) return false;
        return this._isOwnBackupPort(found.cvt,
            parseInt((tile.dataset.lrdTile || '').split('-').pop(), 10));
    }

    // True for a socket of a box's backup row that backs up the box's own.
    _isOwnBackupPort(box, n) {
        return this.boxSheetPorts(box).some(p => p.cableKey && p.number === n);
    }

    // Every port chip in the tray, in the order they sit - the line a
    // sweep's range is taken along. Read at sweep start, so the tray's
    // rebuilds during the drag cannot renumber it under the mouse.
    _traySweepOrder() {
        const host = document.getElementById('hardware-dock-body');
        const out = [];
        if (!host) return out;
        host.querySelectorAll('.hw-dock-grid[data-lrd-snake-owner]')
            .forEach(grid => {
                if (this._trayOwnBackupGrid(grid)) return;
                const [kind, id] = grid.dataset.lrdSnakeOwner.split(':');
                grid.querySelectorAll(':scope > .lrd-tile').forEach(t => {
                    const socket = parseInt(
                        (t.dataset.lrdTile || '').split('-').pop(), 10);
                    if (Number.isFinite(socket)) out.push({ kind, id, socket });
                });
            });
        return out;
    }

    _traySweepIndex(order, member) {
        return order.findIndex(m => m.kind === member.kind
            && m.id === member.id && m.socket === member.socket);
    }

    _traySweepStart(e, payload, el) {
        const at = this._traySweepOwnerOf(el);
        if (!at) return;
        const anchor = { kind: at.kind, id: at.id,
                         socket: parseInt(payload.port, 10) };
        this.hideContextMenu();
        this._traySweepClear(false);
        this._traySweep = {
            anchor, members: [anchor], order: this._traySweepOrder(),
        };
        this._traySweepPaint();
        const move = (ev) => this._traySweepExtend(ev.clientX, ev.clientY);
        const up = (ev) => {
            document.removeEventListener('mousemove', move);
            document.removeEventListener('mouseup', up);
            this._traySwallowClick();
            this._traySweepExtend(ev.clientX, ev.clientY);
            this._traySweepMenu(ev.clientX, ev.clientY);
        };
        document.addEventListener('mousemove', move);
        document.addEventListener('mouseup', up);
        this._traySweepArmKeys();
    }

    // A press on a chip still synthesizes a click on its face when it is let
    // go, and that click would open an editor nobody asked for: swallow
    // exactly that one (the drag's own trick), lifted on the next macrotask.
    _traySwallowClick() {
        const swallow = (e) => {
            e.stopPropagation();
            e.preventDefault();
        };
        document.addEventListener('click', swallow, true);
        setTimeout(() => {
            document.removeEventListener('click', swallow, true);
        }, 0);
    }

    // The snake menu for the lit ports, shown at (x, y): on a lit chip or
    // the ghost bracket as a right-click there, and anywhere else (the hand
    // ran past the ports) read from the lit ports, so nothing under the
    // pointer puts entries of its own on it.
    _traySweepMenu(x, y) {
        const body = document.getElementById('hardware-dock-body');
        if (!this._traySweep || !body) return;
        const lit = '.hw-dock-chip-sel [data-hwdock^="port-"], .hw-dock-snake-ghost';
        const on = (at) => {
            const el = document.elementFromPoint(at.x, at.y);
            return !!(el && el.closest && el.closest(lit));
        };
        const middle = (el) => {
            const r = el.getBoundingClientRect();
            return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        };
        if (on({ x, y })) {
            this.showContextMenu(x, y);
            return;
        }
        const at = [...body.querySelectorAll(lit)].map(middle).find(on);
        if (at) this.showContextMenu(at.x, at.y, { x, y });
    }

    // The key that snakes the lit ports, as this computer prints it.
    // '' where the action has no key.
    _traySweepKeyText() {
        if (typeof this.controlKeyText !== 'function') return 'Alt+Enter';
        return this.controlKeys('snakePorts').length ? this.controlKeyText('snakePorts') : '';
    }

    _traySweepTip() {
        const key = this._traySweepKeyText();
        return key ? _t('Click to snake the lit ports, or press {key}.', { key })
            : _t('Click to snake the lit ports.');
    }

    _traySweepExtend(clientX, clientY) {
        const sw = this._traySweep;
        if (!sw) return;
        const el = document.elementFromPoint(clientX, clientY);
        const chip = el && el.closest ? el.closest('[data-hwdock^="port-"]') : null;
        if (!chip) return;
        const payload = this._dockChipPayload(chip);
        const at = this._traySweepOwnerOf(chip);
        if (!payload || !at) return;
        const ai = this._traySweepIndex(sw.order, sw.anchor);
        const ci = this._traySweepIndex(sw.order, {
            kind: at.kind, id: at.id, socket: parseInt(payload.port, 10) });
        if (ai < 0 || ci < 0) return;
        const lo = Math.min(ai, ci);
        const hi = Math.max(ai, ci);
        const next = sw.order.slice(lo, hi + 1);
        const same = next.length === sw.members.length
            && next.every((m, i) => m.kind === sw.members[i].kind
                && m.id === sw.members[i].id
                && m.socket === sw.members[i].socket);
        if (same) return;
        sw.members = next;
        this._traySweepPaint();
    }

    // Light the gathered chips in place and re-place the brackets, without
    // rebuilding the tray under the moving mouse.
    _traySweepPaint() {
        const body = document.getElementById('hardware-dock-body');
        if (!body) return;
        const sw = this._traySweep;
        body.querySelectorAll('.hw-dock-chip-sel')
            .forEach(t => t.classList.remove('hw-dock-chip-sel'));
        if (sw && sw.members.length) {
            // Every unit the range reaches lights its own share of it.
            body.querySelectorAll('.hw-dock-grid[data-lrd-snake-owner]')
                .forEach(grid => {
                    const [kind, id] = grid.dataset.lrdSnakeOwner.split(':');
                    const lit = new Set(this._traySweepSocketsOn(kind, id));
                    if (!lit.size) return;
                    grid.querySelectorAll(':scope > .lrd-tile').forEach(t => {
                        const n = parseInt(
                            (t.dataset.lrdTile || '').split('-').pop(), 10);
                        if (lit.has(n)) t.classList.add('hw-dock-chip-sel');
                    });
                });
        }
        this._dockLayOut(body);
    }

    _traySweepClear(paint = true) {
        if (!this._traySweep) return;
        this._traySweep = null;
        this._traySweepDisarmKeys();
        if (paint) this._traySweepPaint();
    }

    _traySweepArmKeys() {
        if (this._traySweepKeyHandler) return;
        this._traySweepKeyHandler = (e) => {
            if (!this._traySweep) return;
            // helpers.js isTypingTarget - the one typing guard every
            // shortcut shares (this was an inline INPUT/TEXTAREA/SELECT
            // copy that counted a focused checkbox as typing, 2026-09-23).
            const typing = isTypingTarget(document.activeElement);
            if (e.key === 'Escape') {
                if (escapeLayerOpen(e)) return;
                e.preventDefault();
                e.stopPropagation();
                this._traySweepClear();
                return;
            }
            // Snake The Lit Ports: the person's key (Preferences >
            // Controls), shipped as Alt+Enter.
            if (!typing && typeof this.controlMatches === 'function' && this.controlMatches(e, 'snakePorts')) {
                e.preventDefault();
                e.stopPropagation();
                this._traySweepSnake();
            }
        };
        // A plain press anywhere but on the menu or the ghost bracket closes
        // the menu and drops the selection. On a port chip, lit or not, that
        // is all it does: it opens no editor and drags nothing. (On a Mac
        // Ctrl+press is a right-click, and its menu follows.)
        this._traySweepDownHandler = (e) => {
            if (!this._traySweep || e.button !== 0 || e.altKey
                    || this._isMacRightClick(e)) return;
            const t = e.target;
            if (t && t.closest && t.closest('#context-menu, .hw-dock-snake-ghost')) return;
            this.hideContextMenu();
            this._traySweepClear();
            if (t && t.closest && t.closest('[data-hwdock^="port-"]')) {
                e.stopPropagation();
                document.addEventListener('mouseup', () => this._traySwallowClick(),
                                          { capture: true, once: true });
            }
        };
        // A click on the ghost bracket or its tag is the menu again, and
        // goes no further: the page's own click would close it.
        this._traySweepClickHandler = (e) => {
            if (!this._traySweep || !e.target.closest
                    || !e.target.closest('.hw-dock-snake-ghost')) return;
            e.preventDefault();
            e.stopPropagation();
            this._traySweepMenu(e.clientX, e.clientY);
        };
        document.addEventListener('keydown', this._traySweepKeyHandler, true);
        document.addEventListener('mousedown', this._traySweepDownHandler, true);
        document.addEventListener('click', this._traySweepClickHandler, true);
    }

    _traySweepDisarmKeys() {
        if (this._traySweepKeyHandler) {
            document.removeEventListener('keydown', this._traySweepKeyHandler, true);
            this._traySweepKeyHandler = null;
        }
        if (this._traySweepDownHandler) {
            document.removeEventListener('mousedown', this._traySweepDownHandler, true);
            this._traySweepDownHandler = null;
        }
        if (this._traySweepClickHandler) {
            document.removeEventListener('click', this._traySweepClickHandler, true);
            this._traySweepClickHandler = null;
        }
    }

    // Form the snake from the parked selection: ONE 'Snake Ports' entry;
    // resolves to the new snake's id.
    _traySweepSnake() {
        const sw = this._traySweep;
        if (!sw || !sw.members.length) return Promise.resolve(null);
        const members = sw.members.slice();
        this._traySweepClear();
        this.hideContextMenu();
        if (this._snakeMakeRefused(members)) return Promise.resolve(null);
        sendClientLog('data_snake_ports', {
            owners: [...new Set(members.map(m => m.id))],
            sockets: members.map(m => m.socket),
        });
        return this.snakePorts(members).then(id => {
            if (window.canvasRenderer) window.canvasRenderer.render();
            return id;
        });
    }

    // Open the owner's sheet and land focus on one of its fields (a
    // snake's ft or name) - the prompt-free "Set home run…" / "Rename".
    _dataCableFocusField(owner, key) {
        this._setDataCableSheetOpen(owner, true);
        this.renderHardwareDock();
        const el = document.querySelector(`[data-lrd-field="${key}"]`);
        if (!el) return;
        this._dockRevealSections(el);
        el.focus();
        if (typeof el.select === 'function') el.select();
    }

    // The context menu's snake entries (_snakeMenuAt). A menu for anything
    // but the lit ports lets them go: theirs is the one it takes the place of.
    _prepareSnakeMenu(x, y) {
        const menu = this._snakeMenuAt(x, y);
        if (this._traySweep && !(menu && menu.scope === 'selection')) this._traySweepClear();
        return menu;
    }

    // Armed on a lit chip or the ghost bracket (the sweep's selection), on a
    // snake's tag, or on a chip - each entry names its own deal and runs
    // through the model's one-PUT writes. Null everywhere else.
    _snakeMenuAt(x, y) {
        const el = document.elementFromPoint(x, y);
        if (!el || !el.closest || !el.closest('#hardware-dock')) return null;
        const bracket = el.closest('.hw-dock-snake[data-lrd-snake-id]');
        const sw = this._traySweep;
        // The ghost bracket speaks for the lit chips.
        const ghost = sw && el.closest('.hw-dock-snake-ghost');
        const chip = ghost
            ? [...document.querySelectorAll('.hw-dock-chip-sel [data-hwdock^="port-"]')]
                .find(c => this._traySweepOwnerOf(c))
            : el.closest('[data-hwdock^="port-"]');
        const entries = [];
        // "Add to snake" (owner, 2026-12-21: "Pick a snake per port, like
        // TAC"): a list of the show's other snakes, each as the port's
        // picker reads it ("SNAKE D · 2 channel · CVT 3"). Null where there
        // is no other snake to add to.
        let join = null;
        const joinList = (label, title, others, run) => {
            if (!others.length) return null;
            return {
                label, title,
                entries: others.map(c => ({
                    label: c.text,
                    title,
                    run: () => {
                        this._traySweepClear();
                        run(c.id).then(() => {
                            if (window.canvasRenderer) window.canvasRenderer.render();
                        });
                    },
                })),
            };
        };
        const snakeEntries = (owner, snake) => {
            const name = snake.name || _t('snake');
            const across = this.snakeSpansOwners(snake)
                ? ` ${this.unitText(this.showUnitWord(), {
                    card: _tk('It crosses cards or boxes; one edit reaches all of it.'),
                    processor: _tk('It crosses processors or boxes; one edit reaches all of it.'),
                    both: _tk('It crosses cards, processors or boxes; one edit reaches all of it.'),
                })}` : '';
            entries.push({
                label: _t('Rename {name}', { name }),
                title: _t('Open the sheet on the snake’s name.') + across,
                run: () => this._dataCableFocusField(owner,
                    `data-snake-name-${owner.id}-${snake.id}`),
            });
            entries.push({
                label: _t('Set home run of {name}…', { name }),
                title: _t('Open the sheet on the snake’s length.') + across,
                run: () => this._dataCableFocusField(owner,
                    `data-snake-ft-${owner.id}-${snake.id}`),
            });
            entries.push({
                label: _t('Unsnake {name}', { name }),
                title: _t('Take every port out of {name}, wherever it sits; '
                    + 'the ports stay where they are. One undo step.', { name }),
                run: () => {
                    this._traySweepClear();
                    if (this._snakeLoosenRefused(null, snake.id)) return;
                    sendClientLog('data_loosen_snake',
                                  { owner: owner.id, snake: snake.id });
                    this.loosenPorts(null, snake.id).then(() => {
                        if (window.canvasRenderer) window.canvasRenderer.render();
                    });
                },
            });
            // The whole snake joins another: its channels become that
            // snake's, under its name and home run, and this one goes.
            join = joinList(_t('Add {name} to snake', { name }),
                _t('Every channel of {name} joins the snake picked, which keeps '
                    + 'its name and home run. One undo step.', { name }),
                this.snakeChoices(snake.id),
                (into) => this.combineSnakes(snake.id, into));
        };
        if (bracket) {
            const [kind, id] = bracket.dataset.lrdSnakeOwner.split(':');
            const owner = this._dataCableOwner(kind, id);
            const snake = owner
                && this.getShowSnake(bracket.dataset.lrdSnakeId);
            if (!snake) return null;
            snakeEntries(owner, snake);
            return { entries, join };
        }
        if (!chip) return null;
        const at = this._traySweepOwnerOf(chip);
        const payload = this._dockChipPayload(chip);
        if (!at || !payload) return null;
        const owner = this._dataCableOwner(at.kind, at.id);
        if (!owner) return null;
        const socket = parseInt(payload.port, 10);
        // The lit range, whole - it can reach across units now, so the
        // menu speaks for every chip in it, not for this grid's share. One
        // lit port is a port: its menu is the one below.
        const lit = this._traySweepHas(owner, socket)
            ? (sw.members || []).slice() : null;
        if (lit && lit.length > 1) {
            const n = lit.length;
            const inside = lit.map(m => {
                const at2 = this._dataCableOwner(m.kind, m.id);
                return at2 ? this.dataPortSnake(at2, m.socket) : null;
            });
            const oneSnake = inside[0] && inside.every(
                s => s && s.id === inside[0].id);
            const whole = oneSnake
                && (inside[0].members || []).length === n;
            const across = new Set(lit.map(m => `${m.kind}:${m.id}`)).size > 1;
            if (!whole) {
                const key = this._traySweepKeyText();
                entries.push({
                    label: _t('Snake these {n}', { n }),
                    shortcut: key,
                    title: !across ? _t('Form one snake of the {n} lit ports - one name, one home run. One undo step.', { n })
                        : this.unitText(this.showUnitWord(), {
                            card: _tk('Form one snake of the {n} lit ports, across the cards and boxes they sit on'
                                + ' - one name, one home run. One undo step.'),
                            processor: _tk('Form one snake of the {n} lit ports, across the processors and boxes they sit on'
                                + ' - one name, one home run. One undo step.'),
                            both: _tk('Form one snake of the {n} lit ports, across the cards, processors and boxes they sit on'
                                + ' - one name, one home run. One undo step.'),
                        }, { n }),
                    run: () => this._traySweepSnake(),
                });
            }
            entries.push({
                label: _t('Set home run…'),
                title: whole
                    ? _t('Open the sheet on the snake’s length.')
                    : _t('Snake the lit ports, then open the sheet on the '
                        + 'new snake’s length.'),
                run: () => {
                    if (whole) {
                        this._traySweepClear(false);
                        this._dataCableFocusField(owner,
                            `data-snake-ft-${owner.id}-${inside[0].id}`);
                        return;
                    }
                    this._traySweepSnake().then(id => {
                        if (!id) return;
                        this._dataCableFocusField(owner,
                            `data-snake-ft-${owner.id}-${id}`);
                    });
                },
            });
            if (inside.some(Boolean)) {
                entries.push({
                    label: _t('Unsnake these {n}', { n }),
                    title: _t('Take the lit ports out of their snakes; the '
                        + 'ports stay where they are. One undo step.'),
                    run: () => {
                        this._traySweepClear();
                        this.loosenPorts(lit).then(() => {
                            if (window.canvasRenderer) window.canvasRenderer.render();
                        });
                    },
                });
            }
            // The lit ports join a snake as its channels: every snake but
            // the one that already holds all of them.
            join = joinList(_t('Add these {n} to snake', { n }),
                _t('The lit ports join the snake picked, with its name and home '
                    + 'run. One undo step.'),
                this.snakeChoices(oneSnake ? inside[0].id : null),
                (into) => this.addPortsToSnake(lit, into));
            return { entries, join, scope: 'selection' };
        }
        const snake = this.dataPortSnake(owner, socket);
        if (snake) snakeEntries(owner, snake);
        return { entries, join, scope: lit ? 'selection' : null,
                 port: this._portSnakeList(owner, socket, payload.title, snake) };
    }

    // The port's own Snake list on its right-click (owner, 2026-12-23: "I
    // like adding it to the right click as well"): the choices of the cable
    // sheet's picker, through the same pick - every snake of the show, New
    // snake, and None where it is in one. The row names the port and, in a
    // snake, says "only", beside the rows that act on the whole snake.
    _portSnakeList(owner, socket, title, snake) {
        const pick = (choice) => () => {
            this._traySweepClear();
            this.pickPortSnake(owner, socket, choice).then(() => {
                if (window.canvasRenderer) window.canvasRenderer.render();
            });
        };
        const entries = this.snakeChoices().map(c => ({
            label: c.text,
            checked: !!snake && c.id === snake.id,
            title: snake && c.id === snake.id ? _t('{port} rides this snake.', { port: title })
                : _t('{port} joins this snake, with its name and home run. One undo step.', { port: title }),
            run: pick(c.id),
        }));
        entries.push({
            label: _t('New snake'), divider: entries.length > 0, run: pick('new'),
            title: _t('Start a snake with {port} alone. One undo step.', { port: title }),
        });
        if (snake) {
            entries.push({
                label: _t('None'), run: pick(''),
                title: _t('Take {port} out of {snake}. One undo step.', { port: title, snake: snake.name || _t('its snake') }),
            });
        }
        return {
            label: snake ? _t('Move only {port} to snake', { port: title }) : _t('Add {name} to snake', { name: title }),
            title: snake
                ? _t('Move this one port; the rest of {snake} stays as it is.', { snake: snake.name || _t('its snake') })
                : _t('Pick the snake this port rides, or start a new one.'),
            entries,
        };
    }
}

for (const k of Object.getOwnPropertyNames(_DockSweep.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_DockSweep.prototype, k));
    }
}
