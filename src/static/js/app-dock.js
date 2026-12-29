// app-dock: the hardware dock, a tray under the canvas that holds the view's
// hardware and makes DRAG the way assignments are made.
//
// The dock is the ONE hardware surface now - the Signal and Power middle
// sidebars retired into it. Its header bar carries the add controls and the
// attachment flag (red with a screen count while anything is unattached,
// green when everything hardware could hold is held - its rows open under
// the header on click, closed by default); a slim strip under the header
// carries the issues and warnings with their fix buttons inline; every
// section header carries
// its thing's NAME inline and a ⚙ opening its configuration popover
// (templates, modes, redundancy, electrical setup, removal - built by
// app-processors.js and app-power.js, anchored here). Each port chip
// carries the port's own editor folded inside it (the shared _wireTiles
// machinery): click or Enter opens the per-port Name and Return boxes, the
// port's Snake list, the manual backup pick and the occupancy detail in
// place, and drag still starts on press-and-move; an occupied circuit chip
// opens its label override the same way. Data view lays out every
// processor's cards, their breakout boxes and their port tiles; Power view
// lays out every distro as a section of multi sections, each multi holding
// its six tails as circuit chips in the same register - one grammar for
// both sides, because a circuit is dragged one at a time exactly as a port
// is. Every section (card, box, distro, multi) folds by the app's one
// section machinery, its header staying the whole-unit drag handle and
// carrying a glance readout while folded. Dragging a tile onto the canvas
// assigns through exactly the operations the panels used - place, pin,
// move-block, place-overflow, setSocaDistro, setSocaNumber - so the rules,
// the refusals, the conflict question and the undo entries are the same ones,
// arrived at by pointing instead of picking from a select.
//
// Drop semantics (the user's rule, verbatim shape):
//   - a single PORT tile lands on a specific port RUN: that screen-port is
//     placed on that processor port (conflicts come back as the existing
//     question, never a silent displacement);
//   - a single multi SLOT lands on a specific CIRCUIT run: that circuit's
//     multi takes that (distro, number) - landing on an occupied slot is the
//     existing join gesture, exactly as picking the number was. Landing on a
//     circuit that is NOT the first of its multi SPLITS the multi there
//     (the drop implies the boundary the sidebar's Split select used to ask
//     for): the circuits from there to the multi's end take the box, capped
//     at its free tails, one undo entry for split and assignment together;
//   - a whole CARD or BREAKOUT BOX lands on a screen: the screen's UNPLACED
//     ports, from the first up to the one under the cursor, fill onto it
//     (place-overflow with lastIndex), capped at its free sockets; placed
//     ports never light, and a screen with none unplaced refuses until it
//     is cleared (owner, 2026-09-24);
//   - a whole DISTRO lands anywhere on a screen: the screen's unassigned
//     multis take that distro, numbered automatically;
//   - an OCCUPIED port tile, multi slot or circuit chip dragged back onto the
//     dock releases that assignment (unpin / clear distro+number / take the
//     one circuit off its box), undoable like the rest.
//
// Right-click is the other way back: a drawn port run, a power circuit, a
// dock chip, a card, a box or a distro right-clicked gets a "Clear …" item on
// the app's context menu (_prepareClearMenu below arms it, showContextMenu
// draws it). Clearing runs the same release operations the drag-back runs -
// nothing is confirmed, because a clear is undoable and touches only the
// assignment, never a name or a template - and a clear that is impossible is
// offered disabled with the reason as its title, the drag-back rule spoken
// before the gesture instead of after.
//
// The drag is pointer-based, not HTML5 DnD: the canvas is not a drop zone the
// DnD model understands, page.mouse drives pointers natively in the tests,
// and the resize handles already set the document-level move/up + teardown
// pattern this follows. mouseup is bound on the document for the same reason
// canvas.js binds its own on window: a drag routinely ends over a sidebar.
import { LEDRasterApp } from './app-core.js';
import { DEFAULT_BREAKER } from './app-distro-systems.js';
import { sendClientLog, isTypingTarget, escapeCovered } from './helpers.js';

class _HardwareDock {

    // The tray grid's track: 440px is the width a 16-port card's chips wrap
    // well at, and the gap the CSS gap. Both live here because the column
    // deal (_dockRenderPower) and the CSS have to agree on the count.
    get _DOCK_COL() { return 440; }
    get _DOCK_GAP() { return 10; }
    // Past this many chips in ONE block (a breakout box's span, or the
    // card's loose ports - 2026-09-24, see _dockBuildCard) a unit asks for
    // two tracks - a fact of what is fitted, read off the drawn blocks and
    // nothing else.
    get _DOCK_WIDE_PORTS() { return 24; }

    initHardwareDock() {
        const dock = document.getElementById('hardware-dock');
        if (!dock) return;
        this._dockDrag = null;
        this._dockDropTarget = null;
        // The attachment flag's rows are VIEW state, and closed is the
        // feature: the dock stays quiet until the flag is asked. Session
        // only, never localStorage - a new load always starts folded.
        this._dockFlagOpen = false;
        // Fold and height are the sidebars' machinery transposed, not the
        // section machinery: initSidebarToggles (app-core.js) owns the
        // collapse - and settles the canvas after it - and theme.js's
        // PANELS row owns the drag-resize, so there is nothing to watch
        // here the way the old section fold needed watching.
        this._wireDockChrome();
        this._wireDockColumnRedeal();
        this._wireDockLayout();
        this.renderHardwareDock();
    }

    // How many TRACKS the tray grid holds - the same sum the CSS's
    // repeat(auto-fill, minmax(440px, 1fr)) does, so the columns
    // _dockRenderPower deals land one per track and none is ever left
    // empty or wrapped. Measured from the body's content box - to the
    // sub-pixel, the width the grid itself divides (clientWidth rounds,
    // and a tray a fraction of a pixel short of two tracks must count
    // one, as the grid does, or _dockMasonry would stamp a cell into a
    // column the grid does not have); unmeasurable (hidden tray, no
    // layout yet) falls back to the 3-across default and the first real
    // resize corrects it.
    _dockPickColCount() {
        const body = document.getElementById('hardware-dock-body');
        let w = 0;
        if (body && body.clientWidth > 0) {
            const cs = getComputedStyle(body);
            const borders = (parseFloat(cs.borderLeftWidth) || 0)
                + (parseFloat(cs.borderRightWidth) || 0);
            // a vertical scrollbar's gutter: whole pixels either way
            const bar = Math.max(0,
                body.offsetWidth - body.clientWidth - borders);
            w = body.getBoundingClientRect().width - borders - bar
                - (parseFloat(cs.paddingLeft) || 0)
                - (parseFloat(cs.paddingRight) || 0);
        }
        if (w <= 0) return 3;
        return Math.max(1,
            Math.floor((w + this._DOCK_GAP) / (this._DOCK_COL + this._DOCK_GAP)));
    }

    // A single-track tray cannot honor a two-track span (the browser
    // would invent a second column and push the tray sideways), so the
    // body wears the fact and the CSS suppresses the span. Stamped on
    // every render and on every resize, never on a content change.
    _dockStampTracks() {
        const body = document.getElementById('hardware-dock-body');
        if (!body) return;
        body.classList.toggle('hw-dock-one-col',
                              this._dockPickColCount() < 2);
    }

    // ── the columns stack on their own (2026-09-25) ──────────────────────
    //
    // "the large gap between processors on the left side": grid rows made
    // every row as tall as its tallest cell, so one expanded SX40 left a
    // hole under each short cell beside it. Each track is now a column that
    // stacks by itself (style.css, the note above #hardware-dock-body):
    // cell i sits in a FIXED column - i mod the track count in DOM order, a
    // two-track cell taking two slots and wrapping to the first column when
    // it would not fit - and its grid-row starts under the cells above it
    // in that column, spanning its measured height in the 1px rows the
    // .hw-dock-masonry class lays down. Only a height is ever measured, so
    // a cell growing pushes down the cells under it in its own column and
    // moves nothing sideways; which column a cell is in never depends on
    // any height. The DOM stays flat: every cell is still a direct child
    // of the body, the thing the reorder marker and the drag read.
    _dockMasonryCells(body) {
        return [...body.children].filter(el => el.classList
            && !el.classList.contains('hw-dock-drop-mark'));
    }

    // How many tracks to deal into: the tray's own track arithmetic
    // (_dockPickColCount, the same sum the CSS's auto-fill does and the
    // one the power deal and the one-track stamp already follow), NOT the
    // computed grid-template-columns. The resolved value lists IMPLICIT
    // tracks too, and a cell this very function stamped into a third
    // column makes one the moment the tray narrows to two - so the grid
    // would read back the count it is being asked to give up, and the
    // cells would never come back. 0 while the tray is not laid out
    // (hidden, folded, another view): nothing to measure.
    _dockMasonryTracks(body) {
        return body.clientWidth ? this._dockPickColCount() : 0;
    }

    _dockMasonry(bodyEl) {
        const body = bodyEl || document.getElementById('hardware-dock-body');
        if (!body) return;
        const cells = this._dockMasonryCells(body);
        this._dockMasonryWatch(body, cells);
        const n = this._dockMasonryTracks(body);
        if (!n) return;     // unmeasurable: the observer calls again on show
        // The one-track stamp follows the same count, now rather than
        // after the resize watcher's debounce, so the span rule and the
        // deal never disagree for a frame.
        this._dockStampTracks();
        if (n < 2) {
            // One track: the plain grid, exactly as it always was.
            body.classList.remove('hw-dock-masonry');
            cells.forEach(cell => {
                cell.style.removeProperty('grid-column');
                cell.style.removeProperty('grid-row');
            });
            return;
        }
        body.classList.add('hw-dock-masonry');
        // Columns first, from ORDER alone - then every width is final
        // before a single height is read.
        let slot = 0;
        const plan = cells.map(cell => {
            // A full-width row (the Power view's services strip) takes
            // every track and starts the deal again under it.
            const all = cell.classList.contains('hw-dock-span-all');
            const span = all ? n : (cell.classList.contains('hw-dock-span2') ? 2 : 1);
            if (all || slot + span > n) slot = 0;
            const col = slot;
            slot = (slot + span) % n;
            const gc = `${col + 1} / span ${span}`;
            if (cell.style.gridColumn !== gc) cell.style.gridColumn = gc;
            return { cell, col, span };
        });
        // Then the rows: under the taller of the columns the cell covers,
        // spanning its own height. align-items: start keeps that height
        // the content's whatever the span is, so the span cannot feed
        // back into itself.
        const gap = parseFloat(getComputedStyle(body).columnGap) || 0;
        const bottom = new Array(n).fill(null);
        plan.forEach(({ cell, col, span }) => {
            let top = 0;
            for (let k = col; k < col + span; k++) {
                if (bottom[k] != null) top = Math.max(top, bottom[k] + gap);
            }
            top = Math.ceil(top);
            const ccs = getComputedStyle(cell);
            const h = Math.max(1, Math.ceil(cell.getBoundingClientRect().height
                + (parseFloat(ccs.marginTop) || 0)
                + (parseFloat(ccs.marginBottom) || 0)));
            for (let k = col; k < col + span; k++) bottom[k] = top + h;
            const gr = `${top + 1} / span ${h}`;
            if (cell.style.gridRow !== gr) cell.style.gridRow = gr;
        });
    }

    // One ResizeObserver for the body (its width decides the track count)
    // and every cell (a height change re-stacks its column). Cells are
    // observed as they appear and let go as they leave; a rebuild
    // (renderHardwareDock) lays the tray out synchronously first, so the
    // observer only ever sees the cells it was already told about.
    //
    // The callback WRITES NOTHING (2026-09-25, the owner's log, beta.3 in
    // the Mac app: "ResizeObserver loop completed with undelivered
    // notifications" on a fold). A re-stack moves the column's bottom, the
    // body's scrollbar can come or go with it (theme.css draws a real 14px
    // one), and that re-sizes every cell in the same observation cycle -
    // WebKit reports that as a window error. So the callback only asks
    // for a pass on the next animation frame (one frame, coalesced), and
    // the changes the app can see coming - a rebuild, a section fold, a
    // chip's editor opening, a tray width on the move (_wireDockLayout) -
    // lay out synchronously where they happen, so each is painted already
    // re-stacked. What is left for the observer is the backstop.
    _dockMasonryWatch(body, cells) {
        if (typeof ResizeObserver !== 'function') return;
        if (!this._dockMasonryObs || this._dockMasonryBody !== body) {
            if (this._dockMasonryObs) this._dockMasonryObs.disconnect();
            this._dockMasonryObs = new ResizeObserver(
                () => this._dockMasonryLater(body));
            this._dockMasonryObs.observe(body);
            this._dockMasonryBody = body;
            this._dockMasonrySeen = new Set();
        }
        const now = new Set(cells);
        this._dockMasonrySeen.forEach(el => {
            if (!now.has(el)) this._dockMasonryObs.unobserve(el);
        });
        now.forEach(el => {
            if (!this._dockMasonrySeen.has(el)) this._dockMasonryObs.observe(el);
        });
        this._dockMasonrySeen = now;
    }

    // A pass on the next frame, however many observations asked for it.
    _dockMasonryLater(body) {
        if (this._dockMasonryRaf) return;
        this._dockMasonryRaf = requestAnimationFrame(() => {
            this._dockMasonryRaf = 0;
            this._dockLayOut(body);
        });
    }

    // A pass NOW, for a change made inside the tray outside a rebuild (a
    // section fold, a chip's editor): called from the gesture itself,
    // never from an observer, so it re-stacks in the frame the change is
    // painted in.
    _dockMasonryNow(el) {
        if (this._dockWiringFolds) return;
        const body = document.getElementById('hardware-dock-body');
        if (body && el && body.contains(el)) this._dockLayOut(body);
    }

    // The whole layout of the tray, the one pass everything asks for: the
    // columns stacked and every snake bracket under its ports. The two
    // feed each other - the brackets are measured off the chips a column's
    // width decides, a lane for them makes their unit taller, and a taller
    // stack can bring the scrollbar and narrow the chips again - so they
    // take turns until the brackets stand still (one turn where there is
    // no snake, two where one moved).
    _dockLayOut(body) {
        for (let turn = 0; turn < 4; turn++) {
            this._dockMasonry(body);
            if (!this._dockPlaceSnakeBrackets(body)) break;
        }
        this._dockLaidWidth = body.clientWidth;
    }

    // A pass if the tray's width is not the one it was laid out at.
    // Called wherever a width change is on its way to the screen: the
    // canvas's own re-measure (a sidebar being dragged, a layout settling,
    // app-core.js remeasureCanvas), the window's resize, and each frame of
    // a panel's fold.
    _dockFollowWidth() {
        const body = document.getElementById('hardware-dock-body');
        if (body && body.clientWidth
                && body.clientWidth !== this._dockLaidWidth) this._dockLayOut(body);
    }

    // The changes that reach the tray from outside its own gestures, each
    // met before the frame that shows it is painted. The ResizeObserver
    // above cannot do this: it may only ask for the NEXT frame.
    _wireDockLayout() {
        const body = document.getElementById('hardware-dock-body');
        if (!body || this._dockLayoutWired) return;
        this._dockLayoutWired = true;
        window.addEventListener('resize', () => this._dockFollowWidth());
        // A panel folding runs its width through a transition, and the
        // tray's width with it: followed frame by frame until it ends.
        const follow = () => {
            this._dockFollowWidth();
            this._dockFollowRaf = this._panelFoldsMoving().length
                ? requestAnimationFrame(follow) : 0;
        };
        document.addEventListener('transitionrun', (e) => {
            if (this._dockFollowRaf || !this._isPanelFold(e.target, e.propertyName)) return;
            this._dockFollowRaf = requestAnimationFrame(follow);
        });
        // A line that appears, goes or rewraps inside an open editor makes
        // its chip taller, and the brackets under it move. A mutation is
        // told of before the frame is painted, and the pass writes only
        // outside the editors, so it never sets itself off.
        new MutationObserver((changes) => {
            const inEditor = changes.some(({ target }) => {
                const el = target.nodeType === 1 ? target : target.parentElement;
                return el && el.isConnected && el.closest(
                    '.hw-dock-grid-snaked > .lrd-tile-open > .lrd-tile-body');
            });
            if (inEditor) this._dockLayOut(body);
        }).observe(body, {
            subtree: true, childList: true, characterData: true,
            attributes: true, attributeFilter: ['class', 'style', 'hidden'],
        });
    }

    // Re-deal the power columns when a tray RESIZE crosses a column-count
    // threshold (2026-08-30: a 920px body holds two 380px floors, not
    // three - the count must follow the width, and the width moves on
    // window resizes and sidebar drags that re-render nothing else).
    // Debounced, and a strict no-op while the count holds: a full
    // re-render on every pixel of a drag would fight the user
    // mid-gesture.
    _wireDockColumnRedeal() {
        const body = document.getElementById('hardware-dock-body');
        if (!body || typeof ResizeObserver !== 'function') return;
        if (this._dockColObserver) this._dockColObserver.disconnect();
        this._dockColObserver = new ResizeObserver(() => {
            clearTimeout(this._dockColRedealT);
            this._dockColRedealT = setTimeout(() => {
                const mode = window.canvasRenderer
                    ? window.canvasRenderer.viewMode : '';
                // The two-track span follows the tray's WIDTH, so it is
                // re-decided on a resize - never on a content change.
                this._dockStampTracks();
                if (mode !== 'power') return;
                if (this._dockColPick == null) return;
                if (this._dockPickColCount() !== this._dockColPick) {
                    this.renderHardwareDock();
                }
            }, 120);
        });
        this._dockColObserver.observe(body);
    }

    // The dock header's own controls, wired ONCE against the static markup:
    // with the middle sidebars retired the tray is the whole hardware
    // surface, so adding a processor, adding a distro and the attachment
    // flag live on its header bar. The chevron proxies the existing fold
    // toggle - one collapse mechanism, one stored state, just reachable
    // from inside the bar the eye is already on (the hanging tab stays as
    // the way back once the tray is folded to nothing).
    // Which unit the rebuild about to happen belongs to, by its stable
    // hwdock key: the thing the user last pressed inside the tray, or the
    // field focus is standing in. A press older than a few seconds is not
    // this rebuild's cause any more and anchors nothing.
    _dockAnchorKey() {
        const t = this._dockTouched;
        if (t && Date.now() - t.at < 5000) return t.key;
        const a = document.activeElement;
        if (!a || !a.closest || !a.closest('#hardware-dock-body')) return null;
        return this._dockUnitKeyOf(a);
    }

    // The hwdock key of what `el` sits in. In an open chip's editor that is
    // the chip, not the box around it: the box stays put while rows opening
    // up above the chip move the field out from under the pointer.
    _dockUnitKeyOf(el) {
        const editor = el.closest('.lrd-tile-body');
        const host = (editor && editor.parentElement.querySelector(
            ':scope > .lrd-tile-face[data-hwdock]')) || el.closest('[data-hwdock]');
        return host ? host.dataset.hwdock : null;
    }

    _wireDockChrome() {
        // Every press inside the tray remembers the unit it landed on, so
        // a rebuild the press causes - a sheet toggle, a fold, a chip
        // editor, a name commit - can put that unit back where it was.
        const trayBody = document.getElementById('hardware-dock-body');
        if (trayBody) {
            trayBody.addEventListener('mousedown', (e) => {
                const key = e.target && e.target.closest
                    ? this._dockUnitKeyOf(e.target) : null;
                this._dockTouched = key ? { key, at: Date.now() } : null;
            }, true);
        }
        const fold = document.getElementById('hw-dock-fold');
        if (fold) fold.addEventListener('click', () => {
            const toggle = document.getElementById('hardware-dock-toggle');
            if (toggle) toggle.click();
        });
        const addBtn = document.getElementById('processor-add-btn');
        const picker = document.getElementById('processor-add-device');
        if (addBtn && picker) addBtn.addEventListener('click', () => {
            if (!picker.value) return;
            sendClientLog('processor_add_clicked', { deviceId: picker.value });
            this._processorAddRequest('/api/processors', 'POST',
                                      { deviceId: picker.value },
                                      'Add Processor');
        });
        // The header's ≡ opens every processor's cable list, or closes
        // them all once every one is open (_setAllProcSheetsOpen).
        const allSheets = document.getElementById('hw-dock-proc-sheets');
        if (allSheets) allSheets.addEventListener('click', () => {
            if (allSheets.disabled) return;
            // a press on the header anchors no unit: every list moves
            this._dockTouched = null;
            this._setAllProcSheetsOpen(!this._allProcSheetsOpen());
        });
        // ...and the Power view's, every distro's (_setAllDistroListsOpen)
        const allLists = document.getElementById('hw-dock-distro-lists');
        if (allLists) allLists.addEventListener('click', () => {
            if (allLists.disabled) return;
            this._dockTouched = null;
            this._setAllDistroListsOpen(!this._allDistroListsOpen());
        });
        // The flag pill toggles its rows open and closed - view state, no
        // undo entry, no localStorage: only the session remembers, and only
        // until the next load. Opening or closing moves the canvas's bottom
        // edge, so the backing store settles the way the body render does.
        const flag = document.getElementById('hw-dock-flag');
        if (flag) flag.addEventListener('click', () => {
            this._dockFlagOpen = !this._dockFlagOpen;
            const dock = document.getElementById('hardware-dock');
            const before = dock ? dock.offsetHeight : 0;
            this._renderDockFlag(window.canvasRenderer
                ? window.canvasRenderer.viewMode : '');
            if (dock && dock.offsetHeight !== before
                    && typeof this.settleLayout === 'function') {
                this.settleLayout();
            }
        });
        const addDistro = document.getElementById('power-distro-add');
        if (addDistro) addDistro.addEventListener('click', () => {
            this.addDistro();
            this._restateNaming();
        });
        const addService = document.getElementById('power-service-add');
        if (addService) addService.addEventListener('click', () => {
            this.addService();
            this.renderHardwareDock();
        });
        // The gear popover's teardown gestures, the menu idiom: click-away
        // and Escape, bound once at the document. A press on the popover's
        // own anchor is the toggle's business, not a dismissal.
        document.addEventListener('mousedown', (e) => {
            if (!this._hwPopover) return;
            const pop = document.getElementById('hw-gear-popover');
            if (pop && pop.contains(e.target)) return;
            const anchor = e.target && e.target.closest
                && e.target.closest('[data-hwpop]');
            if (anchor && anchor.dataset.hwpop === this._hwPopover.id) return;
            // A grab of the tray's resize strip is a resize, not a
            // dismissal: the popover stays and follows its gear.
            if (e.target && e.target.closest
                    && e.target.closest('.lrd-resize-handle')) return;
            this._hwPopoverClose();
        });
        // Esc closes it unless a dialog or menu is drawn over it (helpers.js
        // escapeCovered): that closes first, the panel on the next Esc.
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || !this._hwPopover) return;
            if (escapeCovered(document.getElementById('hw-gear-popover'), e)) return;
            this._hwPopoverClose();
        });
        // The popover is placed against a window and a tray that both
        // change size under it: re-place on either, so it never sits half
        // off-screen after a resize or a dock drag.
        window.addEventListener('resize', () => this._hwPopoverReflow());
        const dockEl = document.getElementById('hardware-dock');
        if (dockEl && typeof ResizeObserver !== 'undefined') {
            try {
                new ResizeObserver(() => this._hwPopoverReflow())
                    .observe(dockEl);
            } catch (e) { /* no observer: resize alone re-places */ }
        }
    }

    // ── drawing ───────────────────────────────────────────────────────────

    // True when the tray as last drawn is what it would draw now: the same
    // view, no change waiting for its undo step, and every step taken since
    // the draw changed only canvas display settings - a label, a tag, a
    // border (app-history _stepOnlyChangedDisplay). The rebuilds updateUI
    // asks for are let go on it (app-naming _rebuildAfterGesture).
    _dockShowsCurrentSteps() {
        const at = this._dockDrawnAt;
        const mode = window.canvasRenderer ? window.canvasRenderer.viewMode : '';
        if (!at || !at.step || at.mode !== mode || !Array.isArray(this.history)) return false;
        if (this._saveStateTimer || (this._numberHold && this._numberHold.action)) return false;
        const from = this.history.indexOf(at.step);
        if (from < 0 || from >= this.historyIndex) return false;
        for (let i = from + 1; i <= this.historyIndex; i++) {
            if (!this._stepOnlyChangedDisplay(i)) return false;
        }
        return true;
    }

    renderHardwareDock() {
        // the Strands window reads the same show (app-strands.js)
        if (typeof this.strandsRefresh === 'function') this.strandsRefresh();
        // A rebuild asked for after a gesture whose tray has been drawn since
        // (app-naming _rebuildAfterGesture): what it would draw is on screen.
        if (this._dockRenderCurrent) return;
        const dock = document.getElementById('hardware-dock');
        const body = document.getElementById('hardware-dock-body');
        if (!dock || !body) return;
        const mode = window.canvasRenderer ? window.canvasRenderer.viewMode : '';
        // What this draw shows: the view and the undo step in force
        // (_dockShowsCurrentSteps).
        this._dockDraws = (this._dockDraws || 0) + 1;
        this._dockDrawnAt = {
            mode,
            step: Array.isArray(this.history) ? (this.history[this.historyIndex] || null) : null,
        };
        // The port chips carry per-port editors now, so a field mid-edit
        // rides the wipe by its data-lrd-field key - the same guard every
        // panel rebuild takes before its own innerHTML wipe.
        if (typeof this._preserveEditorFocus === 'function') {
            this._preserveEditorFocus();
        }
        // Remember which chip FACE held focus through the wipe, by its
        // stable key - the same reason the panels carry data-lrd-field.
        const focused = document.activeElement
            && document.activeElement.dataset
            && document.activeElement.dataset.hwdock;
        // An open strand pick is a chip swapped in place, so nothing in the
        // model says it is open: the wipe would put the chip back.
        this._fiberPickOpen = this._fiberPickOpenKey();
        const before = dock.offsetHeight;
        // The rebuild must not move the tray under the reader (2026-09-09:
        // "when i try and open the cable sheet it jumps the whole screen
        // around"). Two things ride the wipe: the scroll position itself,
        // and - when the rebuild came from a control ON a unit - that
        // unit's top in the VIEWPORT, so the thing the user just clicked
        // stays under the pointer even though the sheet above it grew.
        const scrollTop = body.scrollTop;
        const anchorKey = this._dockAnchorKey();
        const anchorEl = anchorKey && body.querySelector(
            `[data-hwdock="${CSS.escape(anchorKey)}"]`);
        const anchorTop = anchorEl
            ? anchorEl.getBoundingClientRect().top : null;
        body.innerHTML = '';
        this._dockStampTracks();
        if (mode === 'data-flow') {
            this._dockRenderData(body);
        } else if (mode === 'power') {
            this._dockRenderPower(body);
        }
        // The chips fold their editors inside them on BOTH sides now - the
        // port chips their name boxes, the occupied circuit chips their
        // label override - so the tile machinery wires them after every
        // wipe. Which chip is open rode the wipe on the app (_openTiles),
        // the way the fold state rides it in localStorage; a free circuit
        // chip has no editor and _wireTiles skips it.
        if (typeof this._wireTiles === 'function') this._wireTiles(body);
        // The header bar and the issues strip are per-view too: which add
        // cluster shows, what the strip warns about.
        this._renderDockChrome(mode);
        // Every hardware section - card, breakout box, distro, multi - folds
        // by the app's one section machinery, so "this card is done, get it
        // out of the way" is the same gesture folding a sidebar block is.
        // The wipe above threw the wired nodes away; wire the fresh ones and
        // the stored per-section state re-applies.
        if (typeof this._wireSectionCollapse === 'function') {
            // wiring re-applies every stored fold; the one pass below
            // stands for all of them (_dockMasonryNow stands down)
            this._dockWiringFolds = true;
            try {
                this._wireSectionCollapse(body);
            } finally {
                this._dockWiringFolds = false;
            }
        }
        // the cable sheets' columns line up box after box
        if (mode === 'data-flow') this._dockLineUpSheets(body);
        // Stack the columns and place the snake brackets now, after the
        // fold state above, which decides what is visible to measure, and
        // before anything below measures a cell: the anchor that keeps the
        // clicked unit under the pointer reads its final place, and nothing
        // is painted in a transient one. A bracket makes its unit taller,
        // so a stack that did not know of it left the column 30 px short
        // for a frame: a reveal measured in that frame put the box past the
        // tray's edge, and the anchor read it as drift and walked the
        // scroll back 30 px a rebuild.
        this._dockLayOut(body);
        this._fiberPickOpen = null;
        // Put the scroll back the way it was, then - if a unit anchored
        // this rebuild - slide it so that unit's top sits where it sat.
        body.scrollTop = scrollTop;
        if (anchorEl && anchorTop != null) {
            const again = body.querySelector(
                `[data-hwdock="${CSS.escape(anchorKey)}"]`);
            if (again) {
                const drift = again.getBoundingClientRect().top - anchorTop;
                if (Math.abs(drift) > 0.5) body.scrollTop = scrollTop + drift;
            }
        }
        if (focused) {
            const again = body.querySelector(
                `[data-hwdock="${CSS.escape(focused)}"]`);
            if (again) {
                // The chip the focus is coming back to may sit inside a
                // section the user folded - the restore doctrine: a thing
                // the app is programmatically focusing must be visible.
                // SECTIONS only, deliberately not _expandSectionsFor: that
                // helper also opens the closed TILE around a field, and a
                // chip FACE is visible on a closed tile - opening the
                // editor here would open a chip nobody clicked every time
                // Tab parks focus on a face through a rebuild.
                this._dockRevealSections(again);
                again.focus();
            }
        }
        // An open gear popover describes a header the wipe just replaced:
        // rebuild its content against the fresh state, or close it when its
        // anchor stopped existing (the card was removed, the view left).
        this._hwPopoverRefresh();
        // Content growing or shrinking the tray moves the canvas's bottom
        // edge; the backing store has to follow or a strip paints stale.
        if (dock.offsetHeight !== before
                && typeof this.settleLayout === 'function') {
            this.settleLayout();
        }
    }

    // The Add-processor picker's list: the catalog's processors cut to
    // the platforms the project's screens are on (_devicesForPlatforms),
    // so it moves with the screens - one added, a Processing setting
    // changed, a project loaded - and refills whenever the set it would
    // show differs from the set it shows (a same-sized list is no reason
    // to stand still). Called from the dock render and from updateUI,
    // because with nothing in the tray no resolve runs and no render
    // follows a Processing change. Only while nobody is standing in it:
    // rewriting a focused select would close it under the pointer. Units
    // already in the tray are untouched; this is the picker, not the tray.
    _refillProcessorPicker(mode) {
        const view = mode !== undefined ? mode
            : (window.canvasRenderer ? window.canvasRenderer.viewMode : '');
        if (view !== 'data-flow') return;
        const picker = document.getElementById('processor-add-device');
        if (!picker || !this._processorCatalog
                || picker === document.activeElement) return;
        if (typeof this._devicesForPlatforms !== 'function') return;
        const devices = this._devicesForPlatforms(
            this._processorDevices('processor'));
        const key = devices.map(d => d.id).join('\n');
        if (picker.dataset.lrdDevices === key) return;
        picker.dataset.lrdDevices = key;
        const keep = picker.value;
        this._fillDeviceSelect(picker, devices, keep, _t('Add a processor…'));
    }

    // ── the header bar, the attachment flag and the issues strip ─────────
    //
    // The dock's chrome: which add cluster the header shows, what the
    // attachment flag says, and what the strip under the header warns
    // about. The strip is the refuse-and-offer surface the retired Port
    // Numbering panel was - the data side re-hosts its issue rows
    // (app-port-assignment.js renderPortAssignmentPanel), and the power
    // side fills the same rows with the clash / overflow / same-name
    // warnings its sidebar tiles used to wear. The per-screen "not
    // attached" story is the FLAG's, not the strip's: one pill instead of
    // a wall of red rows, opened only when asked.
    _renderDockChrome(mode) {
        const dataCtl = document.getElementById('hw-dock-data-controls');
        const powerCtl = document.getElementById('hw-dock-power-controls');
        const strip = document.getElementById('hw-dock-issues');
        if (dataCtl) {
            dataCtl.classList.toggle('view-hidden', mode !== 'data-flow');
        }
        if (powerCtl) {
            powerCtl.classList.toggle('view-hidden', mode !== 'power');
        }
        if (mode === 'data-flow') {
            this._refillProcessorPicker(mode);
            this._renderProcSheetsAllButton();
            // The strip narrates the assignment; that render owns it.
            if (typeof this.renderPortAssignmentPanel === 'function') {
                this.renderPortAssignmentPanel();
            }
        } else {
            if (strip) {
                strip.innerHTML = '';
                if (mode === 'power') this._dockPowerStrip(strip);
            }
            if (mode === 'power') this._renderDistroListsAllButton();
        }
        // The flag reads both views' attachment (and hides itself anywhere
        // else), so it paints after whichever side just rendered.
        this._renderDockFlag(mode);
    }

    // The power view's warnings, as strip rows: collected during the body
    // render (the same computations the chips and headers drew from, never
    // a second derivation) plus the current screen's empty-plan reason.
    // Red rows are questions - a tail claimed twice, a box past its six
    // tails, a distro over its rating, a plan a power error emptied; amber
    // rows are conditions - two multis wearing one name on two numbers.
    _dockPowerStrip(strip) {
        (this._dockPowerWarnings || []).forEach(w => {
            const row = document.createElement('div');
            row.className = 'hw-dock-issue'
                + (w.mild ? ' hw-dock-issue-mild' : '');
            const msg = document.createElement('span');
            msg.className = 'hw-dock-issue-msg';
            msg.textContent = w.text;
            if (w.title) row.title = w.title;
            row.appendChild(msg);
            if (w.offer) {
                const btn = document.createElement('button');
                btn.className = 'btn';
                btn.style.padding = '4px 8px';
                btn.style.fontSize = '11px';
                btn.style.background = '#333';
                btn.textContent = w.offer.label;
                if (w.offer.title) btn.title = w.offer.title;
                btn.addEventListener('click', w.offer.run);
                row.appendChild(btn);
            }
            strip.appendChild(row);
        });
    }

    // ── the attachment flag ──────────────────────────────────────────────
    //
    // One pill on the header where per-screen "not attached" rows used to
    // stack: red with a SCREEN count while any screen has unattached ports
    // (Data) or circuits (Power), green once hardware exists and holds
    // everything, hidden while there is nothing to attach TO - no card
    // with a settled capacity, no distro - because no hardware is the
    // default state of a project, not a problem to nag about (the gate the
    // server's _overflow_issues keeps, read here off the same resolution).
    // Clicking the red pill opens one row per unattached screen directly
    // under the header; clicking a row centers the canvas on that screen.
    // Closed is the default and the point: the count is the always-on
    // part, and the screen-by-screen rows come out only when asked.

    // What the flag says, or null for hidden. Each side reads its own one
    // authority: the data side the server's assignment resolution
    // (per-screen unplaced/required - placement is never re-derived on the
    // client), the power side the soca plan (a multi with no distroId is
    // unattached; a screen with no circuits at all has nothing to attach
    // and does not count).
    _dockFlagState(mode) {
        if (mode === 'data-flow') {
            const res = this._assignment;
            if (!res || !res.configured
                    || !(res.cards || []).some(c => c.capacity)) {
                return null;
            }
            return {
                unit: 'ports',
                screens: (res.screens || [])
                    .filter(scr => (scr.unplaced || []).length)
                    .map(scr => ({
                        layerId: scr.layerId,
                        name: scr.name,
                        numbers: scr.unplaced.map(i => i + 1),
                        total: scr.required,
                    })),
            };
        }
        if (mode === 'power') {
            const distros = this.getDistros ? this.getDistros() : [];
            if (!distros.length) return null;
            const screens = [];
            for (const l of (this.project.layers || [])) {
                if ((l.type || 'screen') !== 'screen') continue;
                const plan = this.getSocaPlan(l);
                if (!plan.length) continue;
                const numbers = plan.filter(s => !s.distroId)
                    .flatMap(s => s.legs.map(g => g.circuit))
                    .sort((a, b) => a - b);
                if (!numbers.length) continue;
                screens.push({
                    layerId: l.id, name: l.name, numbers,
                    total: plan.reduce((n, s) => n + s.legs.length, 0),
                });
            }
            return { unit: 'circuits', screens };
        }
        return null;
    }

    _renderDockFlag(mode) {
        const flag = document.getElementById('hw-dock-flag');
        const rows = document.getElementById('hw-dock-attach');
        if (!flag || !rows) return;
        const state = this._dockFlagState(mode);
        rows.innerHTML = '';
        if (!state) {
            // Nothing to attach to: the flag has nothing to say. The open
            // state drops too, or rows left open over vanished hardware
            // would reopen unasked the moment hardware returns.
            flag.classList.add('view-hidden');
            this._dockFlagOpen = false;
            return;
        }
        flag.classList.remove('view-hidden');
        const n = state.screens.length;
        flag.classList.toggle('hw-dock-flag-ok', n === 0);
        flag.innerHTML = '';
        const mark = document.createElement('span');
        mark.textContent = n ? '⚑' : '✓';
        flag.appendChild(mark);
        const word = document.createElement('span');
        word.textContent = n ? _t('not all attached') : _t('all attached');
        flag.appendChild(word);
        const badge = document.createElement('span');
        badge.className = 'hw-dock-flag-n';
        badge.textContent = String(n);
        flag.appendChild(badge);
        const ports = state.unit === 'ports';
        flag.title = n
            ? (ports ? _tn('{n} screen with ports not attached. Click to list them; click a row to find its screen on the canvas.',
                           '{n} screens with ports not attached. Click to list them; click a row to find its screen on the canvas.', n)
                : _tn('{n} screen with circuits not attached. Click to list them; click a row to find its screen on the canvas.',
                      '{n} screens with circuits not attached. Click to list them; click a row to find its screen on the canvas.', n))
            : ports ? _t('Every screen\'s ports are attached.') : _t('Every screen\'s circuits are attached.');
        if (!n) {
            // Green closes the book: the look is finished, so the open
            // state drops rather than lying in wait to reopen the rows
            // unasked the next time something comes unattached.
            this._dockFlagOpen = false;
            return;
        }
        if (!this._dockFlagOpen) return;
        state.screens.forEach(scr => {
            rows.appendChild(this._dockBuildFlagRow(scr, state.unit));
        });
    }

    // One unattached screen as one row: bold name, the count, the numbers
    // as small chips - a long run elided to its first three and its last,
    // the way a hand would say it ("1 2 3 … 7"). The whole row is one
    // gesture: name or chip, the click centers the canvas on the screen
    // (per-port targeting can come later; today every chip's answer is
    // "over there").
    _dockBuildFlagRow(scr, unit) {
        const row = document.createElement('div');
        row.className = 'hw-dock-attach-row';
        const name = document.createElement('span');
        name.className = 'hw-dock-attach-name';
        name.textContent = scr.name;
        row.appendChild(name);
        const cnt = document.createElement('span');
        cnt.className = 'hw-dock-attach-cnt';
        const about = { name: scr.name, n: scr.numbers.length, total: scr.total };
        cnt.textContent = unit === 'ports' ? _t('{n} of {total} ports', about) : _t('{n} of {total} circuits', about);
        row.appendChild(cnt);
        const chips = document.createElement('span');
        chips.className = 'hw-dock-attach-chips';
        const shown = scr.numbers.length > 5
            ? [...scr.numbers.slice(0, 3), '…',
               scr.numbers[scr.numbers.length - 1]]
            : scr.numbers;
        shown.forEach(v => {
            const chip = document.createElement('span');
            chip.className = 'hw-dock-attach-chip';
            chip.textContent = String(v);
            chips.appendChild(chip);
        });
        row.appendChild(chips);
        row.title = unit === 'ports'
            ? _t('{name}: {n} of {total} ports not attached. Click to center the canvas on it.', about)
            : _t('{name}: {n} of {total} circuits not attached. Click to center the canvas on it.', about);
        row.addEventListener('click', () => {
            this.centerCanvasOnLayer(scr.layerId);
        });
        return row;
    }

    // Pan (never zoom) so the layer's bounds sit centered in the viewport,
    // then pulse it - the flag rows' answer to "which one is that". View
    // state through and through: the pan is the pan the hand makes, so it
    // earns no undo entry, exactly as dragging the canvas earns none. The
    // walk is zoomActual's own (active-view bounds plus the layer's canvas
    // workspace offset) minus its zoom math - one coordinate pipeline, not
    // a second one.
    centerCanvasOnLayer(layerId) {
        const r = window.canvasRenderer;
        const layer = (this.project.layers || [])
            .find(l => String(l.id) === String(layerId));
        if (!r || !layer) return;
        const bounds = r.getLayerBoundsInActiveView(layer);
        const ws = r._layerCanvasOffset(layer);
        const cx = bounds.x + ws.wx + bounds.width / 2;
        const cy = bounds.y + ws.wy + bounds.height / 2;
        r.panX = r.canvas.width / 2 - cx * r.zoom;
        r.panY = r.canvas.height / 2 - cy * r.zoom;
        r.pulseLayer(layer.id);
    }

    // ── the gear popover ─────────────────────────────────────────────────
    //
    // One popover for every header's ⚙, following the app's menu idiom:
    // positioned at the gear (above it - the dock sits at the window's
    // bottom), closed by click-away or Escape (_wireDockChrome), refreshed
    // in place across the dock's wholesale rebuilds so an open panel never
    // narrates stale state. The content builders live with their owners
    // (app-processors.js for the device tree, app-power.js for distros);
    // their fields carry data-lrd-field keys, so the focus machinery treats
    // a popover field exactly like a panel field.
    _hwPopoverToggle(anchor, id, build) {
        if (this._hwPopover && this._hwPopover.id === id) {
            this._hwPopoverClose();
            return;
        }
        // A fresh open starts at its gear; a position the reader dragged
        // it to (`pos`) lives on this record, so it lasts while the panel
        // is open - through every refresh - and ends with it.
        this._hwPopover = { id, build };
        this._hwPopoverRender(anchor);
    }

    _hwPopoverRender(anchor, hold = false) {
        let pop = document.getElementById('hw-gear-popover');
        if (!pop) {
            pop = document.createElement('div');
            pop.id = 'hw-gear-popover';
            document.body.appendChild(pop);
        }
        const content = this._hwPopover && this._hwPopover.build();
        if (!content) {
            this._hwPopoverClose();
            return;
        }
        // A rebuild while open keeps the reader's place in a long body.
        const oldBody = pop.querySelector('.hw-pop-body');
        const keepScroll = oldBody ? oldBody.scrollTop : 0;
        // Three parts: a title bar that holds still (the panel's handle -
        // drag it to move the panel, × to close it), the fields scrolling
        // in a body, and the destructive action in a footer pinned to the
        // popover's bottom edge, visible no matter how long the body runs
        // or how short the window is - a Remove that only exists below a
        // scroll nobody knows about is a Remove that does not exist. The
        // builders keep putting the heading first and the button last as
        // they always have; the shell lifts them out.
        pop.innerHTML = '';
        const frame = document.createElement('div');
        frame.className = 'hw-pop-frame';
        const heading = content.firstElementChild
            && content.firstElementChild.classList.contains('hw-pop-heading')
            ? content.firstElementChild : null;
        if (heading) frame.appendChild(this._hwPopoverHead(heading));
        const scroller = document.createElement('div');
        scroller.className = 'hw-pop-scroll';
        content.classList.add('hw-pop-body');
        scroller.appendChild(content);
        frame.appendChild(scroller);
        const remove = Array.from(content.children)
            .find(el => el.classList.contains('hw-pop-remove'));
        if (remove) {
            const foot = document.createElement('div');
            foot.className = 'hw-pop-foot';
            foot.appendChild(remove);
            frame.appendChild(foot);
        }
        pop.appendChild(frame);
        content.addEventListener('scroll', () => this._hwPopoverFade());
        pop.style.display = 'block';
        this._hwPopoverPlace(anchor, hold);
        content.scrollTop = keepScroll;
        this._hwPopoverFade();
    }

    // The builder's heading becomes the title bar: its text in a title
    // that wraps rather than clips, a × that closes the panel the way the
    // gear does (a real button, so Tab reaches it and Enter or Space
    // presses it; Escape still closes from anywhere), and the bar itself
    // the handle a press-and-move drags the panel by.
    _hwPopoverHead(heading) {
        heading.classList.add('hw-pop-head');
        const title = document.createElement('span');
        title.className = 'hw-pop-title';
        while (heading.firstChild) title.appendChild(heading.firstChild);
        heading.appendChild(title);
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'modal-close hw-pop-close';
        close.textContent = '×';
        close.title = _t('Close');
        close.setAttribute('aria-label', _t('Close'));
        close.addEventListener('click', () => {
            const id = this._hwPopover && this._hwPopover.id;
            this._hwPopoverClose();
            // Keyboard users land back on the gear that opened the panel.
            const gear = id && document.querySelector(
                `[data-hwpop="${CSS.escape(id)}"]`);
            if (gear && typeof gear.focus === 'function') gear.focus();
        });
        // Enter and Space press it here, before the canvas's document-wide
        // Space (the pan key) can swallow the button's own activation.
        close.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            e.stopPropagation();
            close.click();
        });
        heading.appendChild(close);
        heading.addEventListener('pointerdown',
                                 (e) => this._hwPopoverDragArm(e, heading));
        return heading;
    }

    // The title bar's drag: press, then move past 4px (the latitude every
    // drag in the app gives a click) and the panel follows the pointer.
    // Never from a control in the bar - the ×, or any field a builder puts
    // there. The panel stays inside the window the whole way (_hwPopover-
    // Place clamps the dragged spot like the anchored one), and the click
    // that ends a drag is swallowed so nothing under the pointer reads it
    // as a click-away or a press.
    _hwPopoverDragArm(e, head) {
        if (e.button !== 0 || !this._hwPopover) return;
        if (e.target && e.target.closest && e.target.closest(
            'button, input, select, textarea, a, [contenteditable="true"]')) return;
        const pop = document.getElementById('hw-gear-popover');
        if (!pop || !head.contains(e.target)) return;
        const rec = this._hwPopover;
        const startX = e.clientX, startY = e.clientY;
        const r = pop.getBoundingClientRect();
        let live = false;
        const move = (ev) => {
            if (this._hwPopover !== rec) { end(); return; }
            if (!live) {
                if (Math.abs(ev.clientX - startX) < 4
                        && Math.abs(ev.clientY - startY) < 4) return;
                live = true;
                pop.classList.add('hw-pop-dragging');
            }
            ev.preventDefault();
            rec.pos = { x: r.left + ev.clientX - startX,
                        y: r.top + ev.clientY - startY };
            this._hwPopoverPlace(null);
            this._hwPopoverFade();
        };
        const swallow = (ev) => {
            ev.stopPropagation();
            ev.preventDefault();
        };
        const end = () => {
            window.removeEventListener('pointermove', move, true);
            window.removeEventListener('pointerup', end, true);
            window.removeEventListener('pointercancel', end, true);
            pop.classList.remove('hw-pop-dragging');
            if (!live) return;
            window.addEventListener('click', swallow, { capture: true, once: true });
            setTimeout(() => window.removeEventListener('click', swallow, true), 0);
        };
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', end, true);
        window.addEventListener('pointercancel', end, true);
    }

    // Placement: measure at natural height, then open on whichever side of
    // the gear has the room - above when it fits there (the tray hugs the
    // window's bottom edge, so that is the usual answer), below when only
    // below fits, else the roomier side with the body clamped to it. A
    // panel the reader has dragged (`pos`) goes where it was put instead,
    // with the room below that spot as its height. Either way the clamp
    // lands on the frame, so the title bar and the footer keep their full
    // height and only the body gives way, and the panel is held inside the
    // window with a margin: as wide as its natural width allows, narrower
    // (the fields wrap, never clip) when the window is narrower than that.
    // Re-run on resize and dock drags: a popover placed for one window
    // must not end up half off another.
    //
    // `hold`: a refresh of the panel's own content (a mode picked, a
    // field committed) keeps its top-left corner where it already is
    // (`at`, the last spot placed), so a body that grows or shrinks under
    // a click never moves the panel out from under the pointer; only a
    // fresh open, a resize or a dock drag places it off the gear again.
    _hwPopoverPlace(anchor, hold = false) {
        const pop = document.getElementById('hw-gear-popover');
        const frame = pop && pop.querySelector('.hw-pop-frame');
        const rec = this._hwPopover;
        const pos = (rec && rec.pos) || (hold && rec && rec.at) || null;
        if (!pop || !frame || (!anchor && !pos)) return;
        const margin = 8, gap = 6;
        const vw = Math.min(window.innerWidth,
            document.documentElement.clientWidth || window.innerWidth);
        const vh = window.innerHeight;
        pop.style.visibility = 'hidden';
        pop.style.maxWidth = `${Math.max(0, vw - 2 * margin)}px`;
        frame.style.maxHeight = '';
        const natural = pop.getBoundingClientRect().height;
        const chrome = pop.offsetHeight - frame.offsetHeight;  // borders
        // A panel against an edge still gets a usable height: the floor
        // lets it overlap the gear rather than shrink to a sliver, and the
        // viewport clamp below keeps it on screen.
        const floor = Math.min(160, vh - 2 * margin);
        let x, y, room, ar = null, above = false;
        if (pos) {
            y = Math.max(margin, Math.min(pos.y,
                vh - margin - Math.min(natural, floor)));
            room = vh - margin - y;
            x = pos.x;
        } else {
            ar = anchor.getBoundingClientRect();
            const roomAbove = ar.top - gap - margin;
            const roomBelow = vh - ar.bottom - gap - margin;
            if (natural <= roomAbove) above = true;
            else if (natural <= roomBelow) above = false;
            else above = roomAbove >= roomBelow;
            // never more than the window holds: a gear left below or above
            // the window by a resize the tray has not caught up with yet
            // would otherwise leave the panel its whole natural height
            room = Math.min(Math.max(above ? roomAbove : roomBelow, floor), vh - 2 * margin);
            x = ar.left;
        }
        frame.style.maxHeight = `${Math.max(0, Math.round(room - chrome))}px`;
        const pr = pop.getBoundingClientRect();
        if (ar) y = above ? ar.top - gap - pr.height : ar.bottom + gap;
        x = Math.max(margin, Math.min(x, vw - pr.width - margin));
        y = Math.max(margin, Math.min(y, vh - pr.height - margin));
        // A dragged spot is kept as placed, so a window that grows again
        // leaves the panel where the reader last saw it.
        if (rec && rec.pos) { rec.pos.x = x; rec.pos.y = y; }
        if (rec) rec.at = { x, y };
        pop.style.left = `${Math.round(x)}px`;
        pop.style.top = `${Math.round(y)}px`;
        pop.style.visibility = 'visible';
    }

    // The bottom fade says "there is more" only while there is: on while
    // the body has content below its fold, off once the reader reaches it.
    _hwPopoverFade() {
        const pop = document.getElementById('hw-gear-popover');
        const body = pop && pop.querySelector('.hw-pop-body');
        if (!pop || !body) return;
        pop.classList.toggle('hw-pop-scrolls',
                             body.scrollHeight > body.clientHeight + 1);
        pop.classList.toggle('hw-pop-more',
            body.scrollHeight - body.clientHeight - body.scrollTop > 2);
    }

    // Reflow in place - no rebuild, so focus and scroll survive. An anchor
    // that has left layout (the tray folded, the view left) takes the
    // popover with it, the way a removed anchor does on refresh.
    _hwPopoverReflow() {
        if (!this._hwPopover) return;
        const anchor = document.querySelector(
            `[data-hwpop="${CSS.escape(this._hwPopover.id)}"]`);
        const r = anchor && anchor.getBoundingClientRect();
        if (!r || (r.width === 0 && r.height === 0)) {
            this._hwPopoverClose();
            return;
        }
        // A panel the reader dragged keeps its spot (re-clamped to the new
        // window); an undragged one follows its gear.
        this._hwPopoverPlace(anchor);
        this._hwPopoverFade();
    }

    _hwPopoverClose() {
        this._hwPopover = null;
        const pop = document.getElementById('hw-gear-popover');
        if (pop) pop.style.display = 'none';
    }

    // A box being typed in holds the rebuild. Every dock render rebuilds
    // an open popover, and several of them land a beat after the gesture
    // that asked for them (the restate's own deferred render, the nested
    // one it schedules, a reply). One landing between the click that
    // selects a box's text and the first key typed swapped in a fresh box
    // with the focus but not the selection, so "150" typed over a selected
    // "100" saved 100150. While a text or number box in the popover has
    // the focus the popover stays as it is, and the rebuild runs once the
    // box commits (change) or lets go of the focus. `force` rebuilds
    // regardless: a restored show, which no box may keep out.
    _hwPopoverRefresh(force = false) {
        if (!this._hwPopover) return;
        const pop = document.getElementById('hw-gear-popover');
        const active = document.activeElement;
        if (!force && pop && active && pop.contains(active)
                && this._hwPopoverTyping(active)) {
            this._hwPopoverHold(active);
            return;
        }
        this._hwPopoverHeldRefresh = false;
        const anchor = document.querySelector(
            `[data-hwpop="${CSS.escape(this._hwPopover.id)}"]`);
        if (!anchor) {
            // Whatever the popover described stopped existing (removed, or
            // the view left) - a panel over a ghost closes.
            this._hwPopoverClose();
            return;
        }
        this._hwPopoverRender(anchor, true);
    }

    // A box the reader types into: a text-like input or a textarea that
    // takes typing. A select is not held: a pick commits at once and the
    // popover shows what it set (a cam input sets the rating).
    _hwPopoverTyping(el) {
        if (!el || el.tagName === 'SELECT' || el.readOnly || el.disabled) return false;
        return isTypingTarget(el);
    }

    // Hold the popover's rebuild on `el` until it commits or lets go, then
    // run it once, a macrotask on, after the change handler's own write
    // and the Enter rule's release. Focus that moved on to another box in
    // the popover (Tab) holds again there; a box still focused after its
    // commit (the number arrows) is rebuilt with its focus kept.
    //
    // A commit that went to the server (a processor's IP, a name) is
    // rebuilt only once its reply is in. Rebuilt before, the box was
    // drawn from the tree the edit had not reached yet: a bad subnet that
    // keeps the caret (the Enter rule leaves a red box open) came back
    // blank and unmarked, and every render after it waited on the box
    // still being typed in, so the server held 255.0.255.0 and the box
    // showed nothing (CI, 2026-11-17).
    _hwPopoverHold(el) {
        this._hwPopoverHeldRefresh = true;
        if (this._hwPopoverHeldOn === el) return;
        this._hwPopoverHeldOn = el;
        const release = (e) => {
            // The window losing focus is not the box letting go: the box
            // is still the page's focused element, typing and all.
            if (e.type === 'focusout' && document.activeElement === el) return;
            el.removeEventListener('change', release);
            el.removeEventListener('focusout', release);
            if (this._hwPopoverHeldOn === el) this._hwPopoverHeldOn = null;
            const run = () => {
                if (!this._hwPopoverHeldRefresh) return;
                this._hwPopoverHeldRefresh = false;
                if (typeof this._preserveEditorFocus === 'function') {
                    this._preserveEditorFocus();
                }
                this._hwPopoverRefresh(document.activeElement === el);
            };
            setTimeout(() => {
                const out = e.type === 'change' && this._hwPopoverRequestsOut;
                if (!out || !out.size) {
                    run();
                    return;
                }
                // The reply's own render holds again on the box while it
                // has the focus; this runs that held rebuild with the
                // reply folded in.
                Promise.all([...out]).then(() => setTimeout(run, 0));
            }, 0);
        };
        el.addEventListener('change', release);
        el.addEventListener('focusout', release);
    }

    // A request to the server still on its way (_processorRequest), until
    // it has been answered and its reply applied, or has failed.
    _hwPopoverRequestOut(promise) {
        if (!promise || typeof promise.then !== 'function') return promise;
        if (!this._hwPopoverRequestsOut) this._hwPopoverRequestsOut = new Set();
        const out = this._hwPopoverRequestsOut;
        const done = () => out.delete(tracked);
        const tracked = promise.then(done, done);
        out.add(tracked);
        return promise;
    }

    _dockNote(host, text) {
        const note = document.createElement('div');
        note.className = 'hw-dock-note';
        note.textContent = text;
        host.appendChild(note);
    }

    // One resolved card off the fresh tree, for the gear builds: a popover
    // rebuilt after a round-trip must describe the state that came back,
    // never the closure's stale snapshot.
    _dockFindCard(cardId) {
        for (const proc of this._processorsResolved || []) {
            for (const slot of proc.slots || []) {
                if (slot.card && slot.card.id === cardId) {
                    return { proc, card: slot.card };
                }
            }
        }
        return null;
    }

    _dockFindCvt(cvtId) {
        for (const proc of this._processorsResolved || []) {
            for (const slot of proc.slots || []) {
                const card = slot.card;
                if (!card) continue;
                const cvt = (card.cvts || []).find(c => c.id === cvtId);
                if (cvt) return { proc, card, cvt };
            }
        }
        return null;
    }

    _dockRenderData(host) {
        const procs = this._processorsResolved || [];
        if (!procs.length) {
            this._dockNote(host,
                _t('No processors. Pick a model in the header above, press '
                + 'Add, and its ports appear here to drag onto screens.'));
            return;
        }
        const procEls = new Map();
        const unitsByCard = new Map();
        procs.forEach(proc => {
            const wrap = document.createElement('div');
            wrap.className = 'hw-dock-proc';
            // The processor's own strip: the NAME leads, edited inline,
            // then the model in the secondary color, then the
            // machine-level configuration (redundancy, slots, remove)
            // behind its ⚙ (owner, 2026-09-25, option 2 "Framed unit":
            // "make the different processors more obvious" - the wrap is
            // one accent-framed panel, style/theme.css .hw-dock-proc, and
            // what a processor is CALLED is the first thing it says).
            const title = document.createElement('div');
            title.className = 'hw-dock-proc-name';
            const grip = document.createElement('span');
            grip.className = 'hw-dock-grip';
            grip.textContent = '⋮⋮';
            title.appendChild(grip);
            const model = document.createElement('span');
            model.className = 'hw-dock-proc-model';
            model.textContent = proc.deviceName;
            // A one-box unit has ONE name slot, and this is it (ruling,
            // 2026-09-24): its fixed card's strip below carries no name
            // field. A chassis's cards each take a name of their own.
            const oneBox = proc.form !== 'chassis';
            title.appendChild(this._dockHeadName({
                value: proc.name,
                placeholder: _t('unnamed'),
                key: `processor-name-${proc.id}`,
                title: oneBox
                    ? _t('Name this processor. Its ports read the name: name it SR and they read SR-1, SR-2.')
                    : this.unitText(this.unitWordFor(proc), {
                        card: _tk('Name this processor. A card\'s ports take the nearest name above them.'),
                        processor: _tk('Name this processor. A processor\'s ports take the nearest name above them.'),
                        other: _tk('Name this processor. A {unit}\'s ports take the nearest name above them.'),
                    }),
                onCommit: (val) => this._processorRequest(
                    `/api/processors/${proc.id}`, 'PUT', { name: val },
                    'Rename Processor'),
            }));
            title.appendChild(model);
            const procPills = [this._dockRedundancyPill(proc, null),
                               this._dockBackupProcPill(proc),
                               // its IP once one is typed (app-network.js)
                               typeof this._dockIpPill === 'function' ? this._dockIpPill(proc) : null,
                               this._dockAddUnitButton(proc)].filter(Boolean);
            // The processor's ≡: one cable list of every box on it, and its
            // own ports, folded or open (_dockProcSheetSections).
            const sheetSections = this._dockProcSheetSections(proc);
            if (sheetSections.length) {
                procPills.push(this._dockBuildProcCableSheetButton(proc));
            }
            this._dockHeadAugment(title, {
                controls: procPills,
                gear: {
                    id: `proc-${proc.id}`,
                    title: _t('Configure this processor: redundancy, backup, '
                        + 'IP addresses, slots, remove.'),
                    build: () => {
                        const p = (this._processorsResolved || [])
                            .find(x => x.id === proc.id);
                        return p ? this._buildProcGearContent(p) : null;
                    },
                },
            });
            // The processor's strip is a DRAG HANDLE (2026-09-09: "also
            // being able to drag them around and reorder them would be
            // nice too"): along the tray it reorders the processors, onto
            // a screen it assigns the way its first card does. Wired after
            // the augment so the name field and the ⚙ are already in it -
            // _dockWireDraggable's guard leaves a press on either alone.
            title.title = _t('Drag onto a screen to assign its ports; drag '
                + 'along the tray to reorder.');
            this._dockWireDraggable(title, {
                type: 'processor', processorId: proc.id,
                title: proc.name || proc.deviceName,
            }, `processor-${proc.id}`);
            wrap.appendChild(title);
            // A show already past this processor's canvas (an old file, an
            // edit made before the rule): never changed, flagged here in
            // the red the tray's other errors wear - the server's sentence
            // (port_assignment.canvas_spans).
            const span = ((this._assignment && this._assignment.canvas) || {})[proc.id];
            if (span && !span.fits && span.message) {
                const warn = document.createElement('div');
                warn.className = 'hw-dock-proc-canvas';
                warn.dataset.lrdField = `processor-canvas-${proc.id}`;
                warn.style.fontSize = '11px';
                warn.style.color = '#d05a52';
                warn.style.lineHeight = '1.4';
                warn.style.margin = '2px 6px 4px';
                warn.textContent = _tError(span, '', 'message');
                wrap.appendChild(warn);
            }
            // ...open, it stands under the processor's strip, above its
            // cards, outside every fold
            if (sheetSections.length
                    && this._dataCableSheetOpen({ kind: 'proc', id: proc.id })) {
                wrap.appendChild(this._dockBuildProcCableSheet(proc, sheetSections));
            }
            (proc.slots || []).forEach(slot => {
                if (!slot.card) return;
                const unit = this._dockBuildCard(proc, slot.card);
                unitsByCard.set(slot.card.id, unit);
                wrap.appendChild(unit);
            });
            procEls.set(proc.id, wrap);
            host.appendChild(wrap);
        });
        // The pair-presentation rule the panel follows, at the tray's two
        // levels: a designated backup UNIT nests whole - name strip and
        // all - under its main's block, and a backup card inside the same
        // chassis nests under the card it mirrors. The chips inside keep
        // their own keys and drags either way.
        procs.forEach(proc => {
            (proc.slots || []).forEach(slot => {
                const card = slot.card;
                if (card && card.backupFor
                        && card.backupFor.processorId === proc.id) {
                    this._nestBackupUnder(
                        unitsByCard.get(card.backupFor.cardId),
                        unitsByCard.get(card.id));
                }
            });
            const mainId = this._backupUnitMainId(proc);
            if (mainId) {
                this._nestBackupUnder(procEls.get(mainId),
                                      procEls.get(proc.id));
            }
        });
        this._dockApplySpans(host);
    }

    // The two-track span, decided by PORT COUNT alone: a cell holding a
    // unit whose largest block of chips is more than 24 (its loose ports,
    // or one breakout box's span - 2026-09-24, so an SX40's 10-port XDs
    // never span) takes two of the tray's tracks, so its chips still wrap
    // into a readable block. A fact of what is fitted - no sheet, fold,
    // name or pairing ever changes it - and the CSS drops it on a
    // one-track tray.
    _dockApplySpans(host) {
        [...host.children].forEach(cell => {
            if (!cell.classList) return;
            const marked = cell.matches('[data-lrd-ports]')
                ? [cell] : [...cell.querySelectorAll('[data-lrd-ports]')];
            cell.classList.toggle('hw-dock-span2', marked.some(
                u => Number(u.dataset.lrdPorts) > this._DOCK_WIDE_PORTS));
        });
    }

    // Whether every socket a box delivers copies a primary socket (the
    // resolved port's mirrorOf): a box set to Mirror, or a box on a copy
    // OPT of a card in Copy mode. Its drop makes a mirror screen.
    _dockBoxIsMirror(card, cvt) {
        const mine = ((card && card.ports) || []).filter(p => p.cvtId === cvt.id);
        return mine.length > 0 && mine.every(p => p.mirrorOf);
    }

    _dockBuildCard(proc, card) {
        const unit = document.createElement('div');
        unit.className = 'hw-dock-unit';

        // Primaries placed over the sockets that can carry a primary: the
        // backups that ride along on their own are left out (owner,
        // 2026-11-04: "the backups are automatic, so we don't need to
        // count the backups" - an SX40 looped A to B, C to D reads 18/20,
        // not 36/40). trayPrimaryCount; the binder keeps socketsTaken.
        const count = this.trayPrimaryCount(card);
        // A unit consumed as a 1:1 backup wears the tag its box-level
        // cousin wears - dragging it is pointless (every port is refused as
        // a return end) but hiding it would hide where the returns land.
        const cardTag = card.backupFor
            ? ` (${_t('backs up {main}', { main: card.backupFor.title })})` : '';
        // A one-box unit's card IS the unit: it has no name of its own
        // (the processor strip holds the unit's one name slot), so its
        // header carries no name field and its drag wears the unit's name.
        const unitFace = this.cardIsUnitFace(proc, card);
        // What this unit is called - "card" only on a card-based processor
        // (unitWordFor): an SX40's or an S8's is the processor itself.
        const word = this.unitWordFor(proc, card);
        const Word = this.unitWordTitle(word);
        // A card that is a unit of its own leads with its title - "QD 1"
        // for the QD-S on OUT 1 (owner, 2026-09-28) - the name its boxes
        // wear ("QD 1 A"). A card on a card-based processor reads by its
        // slot, "Card 2" (owner, 2026-10-29: "Card 1, 2, 3 etc instead of
        // H_16"); the model is in its ⚙ and on the binder's Cards table,
        // and the name typed on it is in the field beside.
        // ONE NAME PER CARD (beta.4 QA): a card somebody named goes by that
        // name everywhere, so its header reads the slot it sits in - "Slot
        // 2", the gear rows' word - never "Card 2" beside a field reading
        // "Card 3".
        const slotTitle = this._dockSlotTitle(proc, card);
        const model = slotTitle || (card.unitTitle
            ? `${card.unitTitle} · ${card.deviceName}` : card.deviceName);
        const head = this._dockBuildHandle(
            {
                type: 'card', cardId: card.id,
                title: (this.cardShortName(proc, card)
                        || this.cardTypedName(proc, card) || card.unitTitle
                        || card.deviceName)
                    + cardTag,
            },
            `card-${card.id}`,
            model + cardTag,
            '',
            (this.procIsCardBased(proc)
                ? _t('Drag the whole card onto a screen: its unplaced ports fill in '
                    + 'order up to the port under your cursor. Cards keep their slot '
                    + 'order. Drag the processor’s line to reorder.')
                : this.unitText(word, {
                    card: _tk('Drag the whole card onto a screen: its unplaced ports fill in '
                        + 'order up to the port under your cursor.'),
                    processor: _tk('Drag the whole processor onto a screen: its unplaced ports fill in '
                        + 'order up to the port under your cursor.'),
                    other: _tk('Drag the whole {unit} onto a screen: its unplaced ports fill in '
                        + 'order up to the port under your cursor.'),
                }))
                // In a copy mode, the second drag makes a mirror screen
                // (owner, 2026-11-01 - app-mirror-screens.js).
                + (card.copyTrunks === 'mirror' || card.copyTrunks === 'per-box'
                    ? ` ${_t('Then drag it onto a matching second screen to make '
                        + 'that screen a copy of the first, fed from the copy '
                        + 'outputs.')}`
                    : ''),
            // The header's glance: how full the card is, the retired
            // panel's per-card usage foot worn as n/N and a fill line - so
            // a card folded away because it is done reads as done (a
            // green-full line) without opening it. Counts from the
            // assignment summary's taken sockets - never re-derived.
            count && count.of
                ? { frac: count.taken / count.of,
                    over: count.taken > count.of,
                    text: `${count.taken}/${count.of}`,
                    title: this.trayCountTitle(count) }
                : null);
        // The card's NAME edits inline where it reads; everything else the
        // panel's card block carried lives behind the ⚙. The redundancy
        // pill between them is a readout, not an editor.
        const cardPill = this._dockRedundancyPill(proc, card);
        // The ports draw grouped the way they arrive (below): each box its
        // own strip, the rest directly under the card. The card's cable
        // sheet (2026-09-06) covers THAT rest - its own face's sockets -
        // so the ≡ only appears where the card has loose ports to sheet.
        // A box-fed unit (an SX40, a HELIOS Standard - card.boxFed) never
        // has any: the server lists no port outside its boxes, so with a
        // box removed its trunk simply draws empty, and the card's ⚙ is
        // where a box goes back on.
        const cvts = card.cvts || [];
        // The ports no box DELIVERS (cvtId): a backup box on a copy OPT
        // carrying the unit's own port again does not take it off the card.
        const loose = (card.ports || []).filter(p => !p.cvtId);
        // The fact the tray's two-track span is decided by: the size of
        // the LARGEST block of chips this card draws - each breakout box
        // is one block (its own span of ports, below), and the loose ports
        // no box delivers are one more. Owner, 2026-09-24: "10 ports isn't
        // more than 24 on a SX40" / "keep the rule but fix the SX40" / "and
        // other processors". Summing the card's ports put an SX40 with four
        // XDs (40 listed) at two tracks beside a two-XD SX40 (20) at one,
        // though both draw nothing but 10-chip blocks. So a card with no
        // boxes is judged by its ports exactly as before (a 40-socket H
        // card still spans), a card whose sockets all sit in boxes of 24
        // or fewer takes one track, and a box-fed unit (SX40, HELIOS -
        // card.boxFed), which lists no loose ports, is its largest box.
        // Still a fact of what is FITTED, never of a sheet, fold or name.
        unit.dataset.lrdPorts = String(Math.max(
            loose.length,
            ...cvts.map(cvt => (cvt.ports || []).length)));
        const cardOwner = { kind: 'card', id: card.id, procId: proc.id,
                            cardId: card.id, rec: card };
        // The folded card's second glance: the boxes hanging off it, by
        // model - "4 × XD" (owner, 2026-09-26: "the tray when
        // minimized it shows how many boxes are connected too"). Open, the
        // strips below already show them, so the CSS draws it folded only.
        const boxCount = this._dockBoxCountText(cvts);
        if (boxCount) {
            const tally = document.createElement('span');
            tally.className = 'hw-dock-boxcount';
            tally.textContent = boxCount;
            head.insertBefore(tally, head.querySelector('.hw-dock-unit-info'));
        }
        const cardControls = cardPill ? [cardPill] : [];
        // "+ Box" (2026-09-26, the owner's options 1 and 2 together): a
        // breakout box goes on from the card row itself, not only from the
        // card's ⚙ - only while a box still fits a free trunk.
        const boxFits = typeof this._cardBoxFits === 'function' ? this._cardBoxFits(card) : [];
        if (boxFits.length) cardControls.push(this._dockAddBoxButton(proc, card));
        // A card cabled to its processor on links of its own (a QD-S's IN 1
        // and IN 2 - card.linkHost) has a ≡ for them even with no loose
        // port: its sheet is its Fiber section and nothing else.
        if (loose.length || card.linkHost) {
            cardControls.push(this._dockBuildDataCableSheetButton(cardOwner));
        }
        this._dockHeadAugment(head, {
            controls: cardControls,
            name: unitFace ? null : {
                value: card.name,
                placeholder: proc.name || _t('unnamed'),
                key: `processor-card-name-${card.id}`,
                title: this.unitText(word, {
                    card: _tk('Name this card. Its ports read the name: name it SR and they read SR-1, SR-2.'),
                    processor: _tk('Name this processor. Its ports read the name: name it SR and they read SR-1, SR-2.'),
                    other: _tk('Name this {unit}. Its ports read the name: name it SR and they read SR-1, SR-2.'),
                }),
                onCommit: (val) => this._processorRequest(
                    `/api/processors/${proc.id}/cards/${card.id}`, 'PUT',
                    { name: val }, `Rename ${Word}`),
            },
            gear: {
                id: `card-${card.id}`,
                title: this.unitText(word, {
                    card: _tk('Configure this card: templates, mode, breakout boxes, remove. '
                        + 'Redundancy is set behind the processor\'s \u2699.'),
                    processor: _tk('Configure this processor: templates, mode, breakout boxes, remove. '
                        + 'Redundancy is set behind the processor\'s \u2699.'),
                    other: _tk('Configure this {unit}: templates, mode, breakout boxes, remove. '
                        + 'Redundancy is set behind the processor\'s \u2699.'),
                }),
                build: () => {
                    const found = this._dockFindCard(card.id);
                    return found ? this._buildCardGearContent(found.proc,
                                                              found.card)
                        : null;
                },
            },
        });
        unit.appendChild(head);
        // The card's sheet rides between the header and the foldable body
        // (the power box's rule, 2026-09-06): a folded card shows the
        // sheet it was asked for, and the fold - the user's - never moves
        // for it. The loose grid the sheet stands in for stays inside the
        // fold.
        const cardSheetUp = !!loose.length && this._dataCableSheetOpen(cardOwner);
        // The unit's own ports backed up on a copy OPT (drawn below as loop
        // rows): which row of each backup box carries its ≡ is settled
        // here, before the sheet, since a folded card's sheet lists those
        // backup rows too (_dockSheetPorts) - folded, the card's ≡ is the
        // only way to them.
        const layout = this._dockCardLayout(card);
        const ownRows = layout.own;
        let cardFolded = false;
        try {
            cardFolded = localStorage.getItem(
                `ledRasterPanelCollapsed_hwdock-card-${card.id}`) === '1';
        } catch (_) { /* no storage */ }
        const ownSheetOut = cardSheetUp && cardFolded
            && ownRows.some(s => !s.cont);
        if (cardSheetUp) {
            unit.classList.add('hw-dock-sheet-up');
            unit.appendChild(this._dockBuildDataCableSheet(cardOwner, ownSheetOut
                ? this._dockSheetPorts(proc, card, null, ownRows, loose) : loose));
            // a flip of the fold redraws, so the backup rows come and go
            if (ownRows.some(s => !s.cont)) {
                new MutationObserver((_, obs) => {
                    if (unit.classList.contains('lrd-sec-collapsed') === cardFolded) return;
                    obs.disconnect();
                    if (unit.isConnected) this.renderHardwareDock();
                }).observe(unit, { attributes: true, attributeFilter: ['class'] });
            }
        } else if (card.linkHost && this._dataCableSheetOpen(cardOwner)) {
            // A link-host card's sheet: its Fiber section alone, above
            // its boxes (which keep drawing - the sheet names no port).
            const sheet = document.createElement('div');
            sheet.className = 'hw-dock-cablesheet hw-dock-cablesheet-data';
            sheet.dataset.lrdCableSheet = `card:${card.id}`;
            sheet.appendChild(this._dockBuildBoxFiberSection(cardOwner));
            unit.classList.add('hw-dock-sheet-up');
            unit.appendChild(sheet);
        }
        // Everything under the header folds as one body - the section
        // machinery's shape, transposed onto the tray's card unit.
        const unitBody = this._dockSectionBody(unit, head,
                                               `hwdock-card-${card.id}`);

        // The ports draw grouped the way they arrive: each breakout box gets
        // its own draggable strip holding its span of the card's ports, and
        // ports no box delivers stay directly under the card. A copy/backup
        // box lists the SAME card ports again - dragging it lands on the same
        // sockets as dragging its primary, because they are the same sockets.
        if (loose.length && !cardSheetUp) {
            unitBody.appendChild(
                this._dockBuildPortGrid(proc, card, loose, '', cardOwner));
        }
        // THE UNIT'S OWN PORTS BACKED UP ON A COPY OPT (owner, 2026-11-02:
        // "you could use 16 ports on processor and then opt 3/4 for 16
        // ports of backup/copy"): the backup box's sockets behind them are
        // their loop end, drawn as loop rows right under the unit's own
        // ports, each socket numbered with the port it backs up.
        // (Their rows' `cont` was settled above, in _dockCardLayout.)
        if (ownRows.length) {
            const own = document.createElement('div');
            own.className = 'hw-dock-loop-own';
            own.dataset.lrdLoopOwn = card.id;
            ownRows.forEach(s => {
                own.appendChild(this._dockBuildBox(proc, card, s.box,
                    { far: true, ports: s.ports, cont: s.cont ? card.id : null,
                      sheetOut: ownSheetOut }));
            });
            unitBody.appendChild(own);
        }
        // The loop strips and the lone boxes, in the card's order
        // (_dockCardLayout: which box draws where).
        layout.strips.forEach(({ box: cvt, slices }) => {
            unitBody.appendChild(slices.length
                ? this._dockBuildLoopPair(proc, card, cvt, slices)
                : this._dockBuildBox(proc, card, cvt));
        });
        // EVERY BOX IS ON THE TRAY. A box none of the strips above drew -
        // one delivering no socket, a backup bound to a box that is itself
        // a backup (a file saved before beta.5, beta.4 QA) - draws on its
        // own, so it can be seen and its ⚙ can remove it.
        layout.strays.forEach(cvt => {
            unitBody.appendChild(this._dockBuildBox(proc, card, cvt));
        });
        // ...and the empty slot after the last box: where the next one goes
        if (boxFits.length) unitBody.appendChild(this._dockAddBoxSlot(proc, card, boxFits));
        return unit;
    }

    // WHICH BOX DRAWS WHERE on a card, in the tray's order - the one
    // reading the card's strips (_dockBuildCard) and the processor's cable
    // list (_dockProcSheetSections) both take, so the two never disagree:
    //   `loose`: the ports no box delivers (cvtId);
    //   `own`: the loop rows backing those up on a copy OPT [{ box, ports,
    //     cont }] (only where the card has loose ports);
    //   `strips`: [{ box, slices }] - a loop strip where `slices` has rows,
    //     else a lone box;
    //   `strays`: the boxes none of those draws with a ⚙ of its own.
    // A slice's `cont`: the same backup box's row after its first, its
    // name only (its ≡, ⚙ and sheet are on the first).
    _dockCardLayout(card) {
        const cvts = card.cvts || [];
        const loose = (card.ports || []).filter(p => !p.cvtId);
        const shared = new Set();
        const own = !loose.length ? [] : this.boxLoopSlices(null, cvts).map(s => {
            // a straddling box has its own row: here it is its name only
            const cont = shared.has(s.box.id) || this.boxStraddles(s.box);
            shared.add(s.box.id);
            return { ...s, cont };
        });
        // A LOOP pair - an SX40's XD on trunk B (or D), the far end of the
        // A-to-B (C-to-D) loop, or a NovaStar same-card `backupOf` box -
        // draws as ONE strip holding both boxes (owner, 2026-09-25, "option
        // 2"): the far box is not a thing of its own on the tray, it is
        // where its near box's strings come home. Keyed by the NEAR box;
        // the far one is drawn inside its near box's strip, wherever the
        // card lists it.
        const byId = new Map(cvts.map(c => [c.id, c]));
        const farOf = new Map();
        cvts.forEach(c => {
            const near = c.backupOf && byId.get(c.backupOf);
            if (near && near !== c && !farOf.has(near.id)
                    && (c.ports || []).length && (near.ports || []).length) {
                farOf.set(near.id, c);
            }
        });
        const fars = new Set([...farOf.values()].map(c => c.id));
        // A BACKUP BOUND PORT BY PORT (owner, 2026-11-02) - a CVT4K-S on
        // OPT 5-6 behind two CVT10s, two CVT10s behind one CVT4K-S - is
        // a loop end too, split by the primary it backs up: each primary's
        // strip ends in a row per backup box holding the sockets that back
        // ITS ports, numbered with the ports they back up. A backup box
        // behind two primaries rows in both strips; its name, ≡ and ⚙
        // ride the first, the second reads its name only (`cont`).
        // A box STRADDLING a main OPT and its copy OPT (a CVT4K-S on OPT
        // 1-2 of a VX1000, owner 2026-11-02) is a primary with a loop of
        // its own: its strip's far row is its own sockets 9-16, backing up
        // its 1-8 - or, across a UHD Jr's OPT 2-3, the box on OPT 1.
        const mixed = cvts.filter(c => !fars.has(c.id) && c.copyRole === 'backup'
            && this.boxLoopMixed(c));
        const backers = cvts.filter(c => mixed.includes(c) || this.boxStraddles(c));
        const strips = [];
        cvts.forEach(cvt => {
            if (!(cvt.ports || []).length || fars.has(cvt.id)
                    || mixed.includes(cvt)) return;
            const slices = (farOf.has(cvt.id)
                ? [{ box: farOf.get(cvt.id), ports: this.boxLoopPorts(farOf.get(cvt.id), cvt.id) }] : [])
                .concat(this.boxLoopSlices(cvt, backers).map(s => {
                    const cont = shared.has(s.box.id) || this.boxStraddles(s.box);
                    shared.add(s.box.id);
                    return { ...s, mixed: true, cont };
                }));
            strips.push({ box: cvt, slices });
        });
        const drawn = new Set(strips.map(s => s.box.id));
        own.concat(...strips.map(s => s.slices)).forEach(s => {
            if (!s.cont) drawn.add(s.box.id);
        });
        return { loose, own, strips, strays: cvts.filter(c => !drawn.has(c.id)) };
    }

    // The card row's "+ Box": a click lists the boxes that fit, and a pick
    // puts one on - one request, one history entry, as the ⚙'s picker.
    _dockAddBoxButton(proc, card) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hw-dock-addbox';
        btn.textContent = _t('+ Box');
        btn.title = this._dockAddBoxTip(this.unitWordFor(proc, card));
        btn.dataset.lrdField = `dock-addbox-${card.id}`;
        btn.dataset.hwpop = `addbox-${card.id}`;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this._hwPopoverToggle(btn, `addbox-${card.id}`,
                                  () => this._dockAddBoxMenu(card.id));
        });
        return btn;
    }

    // "+ QD-S" on an SQ200's strip: a unit whose slots are its named
    // outputs (OUT 1, OUT 2 - the catalog's slot names) and that takes one
    // kind of card fits the next one from its own row, the way "+ Box" puts
    // a box on a card - into the lowest empty output, one request, one
    // history entry. Nothing once every output is full, and nothing on a
    // chassis whose slots carry no names (the H series picks by slot).
    _dockAddUnitButton(proc) {
        const empty = (proc.slots || []).find(s => s.name && !s.card);
        if (!empty || proc.form !== 'chassis') return null;
        const device = this._processorDevice(proc.deviceId);
        const accepts = (device && device.accepts) || [];
        const kinds = this._processorDevices('card')
            .filter(d => accepts.includes(d.family));
        if (kinds.length !== 1) return null;
        const kind = kinds[0];
        const word = kind.shortName || kind.name;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hw-dock-addbox hw-dock-addunit';
        btn.textContent = `+ ${word}`;
        btn.title = _t('Add a {model} on {output}.', { model: kind.name, output: empty.name });
        btn.dataset.lrdField = `dock-addunit-${proc.id}`;
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            this._processorAddRequest(
                `/api/processors/${proc.id}/slots/${empty.index}`, 'PUT',
                { deviceId: kind.id }, `Add ${word}`);
        });
        return btn;
    }

    // The dashed row under a card's boxes: one fitting model adds on a
    // click; several open the same list as "+ Box". It says how many trunks
    // are free rather than which one the box takes - the server lays a box
    // on the next free trunk, and a sheet only ever repeats the server.
    _dockAddBoxSlot(proc, card, fits) {
        const slot = document.createElement('button');
        slot.type = 'button';
        slot.className = 'hw-dock-addslot';
        slot.dataset.lrdField = `dock-addslot-${card.id}`;
        slot.dataset.hwpop = `addslot-${card.id}`;
        const plus = document.createElement('span');
        plus.className = 'hw-dock-addslot-plus';
        plus.textContent = '+';
        slot.appendChild(plus);
        const text = document.createElement('span');
        text.textContent = fits.length === 1
            ? _t('Add a {model}', { model: fits[0].name }) : _t('Add a breakout box');
        slot.appendChild(text);
        const free = document.createElement('span');
        free.className = 'hw-dock-addslot-free';
        free.textContent = this._dockTrunksFreeText(card);
        slot.appendChild(free);
        const word = this.unitWordFor(proc, card);
        slot.title = fits.length === 1
            ? this.unitText(word, { card: _tk('Add a {model} to this card.'), processor: _tk('Add a {model} to this processor.'),
                                    other: _tk('Add a {model} to this {unit}.') }, { model: fits[0].name })
            : this._dockAddBoxTip(word);
        slot.addEventListener('click', (e) => {
            e.stopPropagation();
            if (fits.length === 1 && !this._dockCopyPlacements(card, fits).length) {
                this._dockAddBox(card.id, fits[0].id, fits[0].addInputs);
                return;
            }
            this._hwPopoverToggle(slot, `addslot-${card.id}`,
                                  () => this._dockAddBoxMenu(card.id));
        });
        return slot;
    }

    _dockAddBoxTip(word) {
        return this.unitText(word, { card: _tk('Add a breakout box to this card.'), processor: _tk('Add a breakout box to this processor.'),
                                     other: _tk('Add a breakout box to this {unit}.') });
    }

    // The slot a card sits in, for its header: "Card 2", or "Slot 2" beside
    // a name somebody typed; '' on a processor without cards.
    _dockSlotTitle(proc, card) {
        const title = this.cardSlotTitle(proc, card);
        if (!title || !this.cardTypedName(proc, card)) return title;
        const slot = proc.slots.find(s => s && s.card && s.card.id === card.id);
        return _t('Slot {n}', { n: (slot.index || 0) + 1 });
    }

    // A sentence with "a {type}" or "an {type}" in it, by the name's sound
    // in English (_aAn). `texts` are marked with _tk where they are written.
    _dockAnText(name, texts, values) {
        return _t(this._aAn(name) === 'an' ? texts.an : texts.a, values);
    }

    _dockTrunksFreeText(card) {
        return _t('{n} of {total} trunks free', { n: card.trunksFree, total: card.trunks });
    }

    // The list both open: the fitting models, read fresh from the card
    // (the tray may have moved on since the button was drawn).
    _dockAddBoxMenu(cardId) {
        const found = this._dockFindCard(cardId);
        const fits = found ? this._cardBoxFits(found.card) : [];
        if (!fits.length) return null;
        const wrap = document.createElement('div');
        wrap.className = 'hw-dock-addbox-menu';
        const cap = document.createElement('div');
        cap.className = 'hw-dock-addbox-cap';
        cap.textContent = this._dockTrunksFreeText(found.card);
        wrap.appendChild(cap);
        fits.forEach(d => {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'btn hw-dock-addbox-item';
            item.textContent = d.name;
            // A box whose next place is a copy OPT says so: "CVT4K-S on
            // OPT 3-4", the OPTs that copy CVT4K-S A-B's (boxCopyLanding).
            const landing = typeof this.boxCopyLanding === 'function'
                ? this.boxCopyLanding(found.card, d.addInputs || d.defaultInputs || d.trunksIn || 1) : null;
            if (landing && !landing.pair) {
                item.textContent = _t('{model} on {output}', { model: d.name, output: landing.title });
                const name = landing.primary ? (landing.primary.displayTitle
                    || landing.primary.name || landing.primary.deviceName) : '';
                item.title = name
                    ? _t('Goes on {output}, which copies {main} ({box}).', { output: landing.title, main: landing.copies, box: name })
                    : _t('Goes on {output}, which copies {main}.', { output: landing.title, main: landing.copies });
            }
            item.dataset.lrdField = `dock-addbox-${cardId}-${d.pickKey || d.id}`;
            item.addEventListener('click',
                () => this._dockAddBox(cardId, d.id, d.addInputs));
            wrap.appendChild(item);
        });
        // ...and each straight onto a free copy OPT (copyTrunksOpen), its
        // primary OPT left to the unit's own ports (owner, 2026-11-02: "you
        // could use 16 ports on processor and then opt 3/4 for 16 ports of
        // backup/copy").
        this._dockCopyPlacements(found.card, fits).forEach(c => {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'btn hw-dock-addbox-item';
            item.textContent = _t('{model} on {output}', { model: c.fit.name, output: c.title });
            item.title = c.copies
                ? _t('Put a {model} on {output}, the copy of {main}: it backs up or mirrors what {main} carries, '
                    + 'the unit\'s own ports where no box is on it.', { model: c.fit.name, output: c.title, main: c.copies })
                : _t('Put a {model} on {output}, the copy of its primary: it backs up or mirrors what its primary carries, '
                    + 'the unit\'s own ports where no box is on it.', { model: c.fit.name, output: c.title });
            item.dataset.lrdField = `dock-addbox-${cardId}-${c.fit.pickKey || c.fit.id}-opt${c.trunk}`;
            item.addEventListener('click',
                () => this._dockAddBox(cardId, c.fit.id, c.inputs, c.trunk));
            wrap.appendChild(item);
        });
        return wrap;
    }

    // THE TRUNK THE NEXT BOX GOES ON, the way the server lays a box
    // (resolve_card: the lowest free run of `takes` trunks), 0-based, or
    // null where no run is free. Read off the boxes as resolved, so a
    // held trunk reads where it is.
    _cardNextTrunk(card, takes = 1) {
        const trunks = (card && card.trunks) || 0;
        const taken = new Set();
        ((card && card.cvts) || []).forEach(b => {
            if (this.boxPastTrunks(b) || !Number.isInteger(b.trunkIndex)) return;
            for (let k = 0; k < (b.trunksIn || 1); k++) taken.add(b.trunkIndex + k);
        });
        for (let t = 0; t + takes <= trunks; t++) {
            if ([...Array(takes).keys()].every(k => !taken.has(t + k))) return t;
        }
        return null;
    }

    // Where each fitting box may go straight onto a free copy OPT: the
    // first run of free copy OPTs it takes in full, else - a box with one
    // documented input - one of them on its own: [{ fit, trunk, inputs,
    // title, copies }]. None on a card offering no copy OPT.
    _dockCopyPlacements(card, fits) {
        const open = (card && card.copyTrunksOpen) || [];
        if (!open.length) return [];
        const titles = card.trunkTitles || [];
        const span = (t, n) => {
            const a = titles[t] || `${t + 1}`;
            const m = /^(.*?)(\d+)$/.exec(titles[t + n - 1] || '');
            return n > 1 && m && a.startsWith(m[1]) ? `${a}-${m[2]}` : a;
        };
        // the OPTs a box on copy OPT `t` copies, all of them: "OPT 1-2"
        // for a box on OPT 3-4, never just the first
        const copies = (t, n = 1) => {
            const hit = (card.copyTrunkList || []).find(c => c.trunkIndex === t);
            return hit ? span(hit.copiesTrunk, n) : '';
        };
        const out = [];
        const seen = new Set();
        (fits || []).forEach(fit => {
            if (seen.has(fit.id)) return;
            const full = fit.addInputs || fit.defaultInputs || fit.trunksIn || 1;
            const t = open.find(s => [...Array(full).keys()].every(k => open.includes(s + k)));
            // NOT THE SAME BOX TWICE (owner, 2026-12-01: "the options it
            // is giving me for backing up CVT's to each other makes no
            // sense"). Where the plain pick already lands on that copy OPT
            // (a CVT4K-S on OPT 1-2, the next one going on OPT 3-4) the
            // list said "CVT4K-S" and "CVT4K-S on OPT 3-4" for one and the
            // same box; the plain pick is that box, and asks Mirror or
            // Backup itself.
            if (t !== undefined && this._cardNextTrunk(card, full) === t) {
                seen.add(fit.id);
                return;
            }
            if (t !== undefined) {
                seen.add(fit.id);
                out.push({ fit, trunk: t, inputs: fit.addInputs || null,
                           title: span(t, full), copies: copies(t, full) });
            } else if (fit.singleInput && full > 1) {
                seen.add(fit.id);
                out.push({ fit: Object.assign({}, fit, {
                               name: `${fit.name.replace(/ \(1 .*\)$/, '')} (1 ${this._dockInputWord(fit)})` }),
                           trunk: open[0], inputs: 1, title: span(open[0], 1),
                           copies: copies(open[0]) });
            }
        });
        return out;
    }

    // `inputs` rides a fit that goes on short of its nameplate - a CVT4K-S
    // on the one OPT left (_cardBoxFits' addInputs); absent is all of them.
    // `trunk`: the copy OPT the box goes straight onto (_dockCopyPlacements).
    _dockAddBox(cardId, deviceId, inputs, trunk = null) {
        const found = this._dockFindCard(cardId);
        if (!found) return;
        if (typeof this._hwPopoverClose === 'function') this._hwPopoverClose();
        // the ⚙'s picker keeps the last pick per card; this is the same pick
        (this._procCvtPick = this._procCvtPick || {})[cardId] =
            inputs ? `${deviceId}:${inputs}` : deviceId;
        const body = this._boxFitBody({ id: deviceId, addInputs: inputs });
        if (trunk != null) body.trunk = trunk;
        // A box landing on a copy OPT of a card that picks per box asks
        // Mirror or Backup first (app-mirror-screens.js addBoxWithRole).
        this.addBoxWithRole(found.proc, found.card, body,
            'Add Breakout Box', trunk != null);
    }

    // AN ADD THAT BRINGS A CARD WITH NO PORTS OPENS ITS BOX PICKER (owner,
    // 2026-10-04: "you cannot show it as having 32 or 40/80 with backup
    // without having CVT's so when you add that maybe we throw up a dialog
    // asking you to add them?" - and "Yes, same dialog" for the SX40 and
    // HELIOS). A box-fed card (card.boxFed: the fiber-only cards, an SX40,
    // a HELIOS Standard) has no port outside a box, so the add is followed
    // by the same list "+ Box" opens, on the new card. A pick puts one box
    // on; closing it leaves the card with no ports. Only the add gestures
    // call this - the Add-processor button, a slot's card pick, "+ QD-S" -
    // so a load, an undo or a redo never opens anything.
    _processorAddRequest(url, method, body, action) {
        const before = new Set();
        (this._processorsResolved || []).forEach(p => (p.slots || [])
            .forEach(s => { if (s.card) before.add(s.card.id); }));
        return this._processorRequest(url, method, body, action)
            .then(() => this._dockOfferBoxPicker(before));
    }

    // The new card the picker opens on: one the add brought (not in
    // `before`), box-fed, with no box yet (a stocked SX40 arrives with its
    // four XDs and opens nothing) and at least one box that fits.
    _dockOfferBoxPicker(before) {
        for (const proc of this._processorsResolved || []) {
            for (const slot of proc.slots || []) {
                const card = slot.card;
                if (!card || before.has(card.id) || !card.boxFed
                        || (card.cvts || []).length
                        || !this._cardBoxFits(card).length) continue;
                const btn = document.querySelector(
                    `[data-lrd-field="dock-addbox-${CSS.escape(card.id)}"]`);
                if (!btn) return;
                btn.scrollIntoView({ block: 'nearest' });
                const r = btn.getBoundingClientRect();
                if (r.width === 0 && r.height === 0) return;  // tray folded
                this._hwPopover = { id: `addbox-${card.id}`,
                                    build: () => this._dockAddBoxMenu(card.id) };
                this._hwPopoverRender(btn);
                return;
            }
        }
    }

    // "4 × XD", or "2 × CVT10 · 1 × CVT4K-S" on a mixed card, in
    // the order the card lists them; '' with no boxes.
    _dockBoxCountText(cvts) {
        const byModel = new Map();
        (cvts || []).forEach(c => {
            const model = c.deviceName || _t('box');
            byModel.set(model, (byModel.get(model) || 0) + 1);
        });
        return [...byModel].map(([model, n]) => `${n} × ${model}`)
            .join(' · ');
    }

    // What a box is called where it is named in running text - its hand
    // name, else its resolved title (trunk letter included) - and the
    // same with the model taken off the front, for a header that already
    // prints the model: "XD  A ↔ B", never "XD  XD A ↔ XD B".
    _dockBoxLabel(cvt, bare) {
        if (cvt.name) return cvt.name;
        const title = cvt.displayTitle || cvt.deviceName || _t('box');
        const model = cvt.deviceName || '';
        if (bare && model && title.startsWith(`${model} `)) {
            return title.slice(model.length + 1);
        }
        return title;
    }

    // One breakout box: its header (the box's drag handle, its name, its
    // count, its ≡ and ⚙), its cable sheet when open, its chips. On its
    // own it is a foldable section of the card - `row` makes it one ROW of
    // a loop pair's strip instead (_dockBuildLoopPair): no model text and
    // no fold of its own (the strip folds the pair), `row.far` adds the
    // "· loop end" beside its name. Everything else - the drag, the
    // counts, the sheet, the gear, the keys - is the same box either way.
    // `row.ports`: the sockets the row holds where it is not the whole box
    // (a port-by-port backup's sockets behind one primary, numbered with
    // the ports they back up - boxLoopPorts); `row.cont`: the same backup
    // box's row in a second primary's strip, its name with no field, ≡,
    // ⚙ or sheet of its own (they are on its first row).
    _dockBuildBox(proc, card, cvt, row = null) {
        const shown = (row && row.ports) || this.boxMainPorts(cvt);
        const nums = shown.map(p => p.number);
        const box = document.createElement('div');
        box.className = 'hw-dock-box';
        if (row) {
            box.classList.add('hw-dock-loop-row');
            if (row.far) box.classList.add('hw-dock-loop-far');
        }
        // The span reads in the BOX's own numbers - 1-10 on every XD,
        // whichever trunk it hangs on - because that is what is
        // silkscreened on its face (the 2026-08-27 ruling: "B is 1-10
        // and D is 1-10"). The card-wide first/last ride the payload
        // below untouched; they are the server's window keys, not a
        // number anyone reads off metal.
        // ...except a port-by-port backup's row, whose sockets read their
        // silkscreen on the chips: its header names the ports they back
        // up by the PRIMARY box's own numbers (loopOf.local) - the strip's
        // box, the row sits in - never the card-wide key no face prints
        // (a CVT10 behind a CVT4K-S's 9-14: chips 1-6, "ports 9-14").
        const locals = shown.map(
            p => (p.loopOf ? (p.loopOf.local || p.number) : (p.localNumber || p.number)));
        // "ports 1-10", "port 1" for one, nothing for a box delivering none
        const spanText = locals.length ? this._dockPortSpanText(locals) : '';
        // "(backup)" is the backup PROCESSOR's word now (2026-09-25): a
        // loop's far box says what it is on its row ("· loop end"), and
        // only a copy box still wears a tag.
        // ...and a box on a copy OPT feeding a mirror screen says so: its
        // sockets carry the mirror's runs, not the primary's again. A box
        // bound as another's backup (backupOf - a NovaStar Backup-mode
        // OPT 3-4) is a loop's far end, which its strip already says.
        const tag = cvt.copyRole === 'mirror' ? ` (${_t('mirror')})`
            : (cvt.duplicateOf && !cvt.backupOf && !this.boxLoopMixed(cvt)
                ? ` (${_t('copy')})` : '');
        // Four boxes all reading "XD" are four sections nobody
        // can tell apart, so an unnamed box on a trunked card wears its
        // trunk letter - "XD A" - the letters the pairing rule
        // itself is written in ("A backs up to B"). A hand-named box is
        // already told apart by its name. The name comes RESOLVED
        // (displayTitle) since every box numbers its own sockets from 1
        // and the server's refusals must call a box exactly what this
        // section header calls it - one implementation of the letter.
        const boxTitle = (cvt.displayTitle
            || cvt.name || cvt.deviceName) + tag;
        // The folded box's glance is occupancy in sockets - "8/10" and
        // a fill line - because "this box is done" is a count of taken
        // sockets: its primaries over the sockets that can carry one, the
        // count the card's glance reads (trayPrimaryCount, owner
        // 2026-11-04). A box that only carries backups that ride along on
        // their own (an SX40's XD B, a copy OPT box set to Backup) has no
        // primary socket and draws no count; its loop strip's header and
        // its primary's row say how full the loop is. A far row backing
        // up one primary box counts the sockets it holds (`row.ports`).
        const boxCount = this.trayPrimaryCount(card, cvt,
            row && row.far && row.ports ? row.ports : undefined);
        const boxWhere = row && !row.far ? row.where : '';
        const boxHead = this._dockBuildHandle(
            {
                type: 'box', cardId: card.id, boxId: cvt.id,
                first: Math.min(...nums), last: Math.max(...nums),
                title: boxTitle,
                beyondTrunks: this.boxPastTrunks(cvt),
            },
            row && row.cont ? `box-${cvt.id}-${row.cont}` : `box-${cvt.id}`,
            // a loop row's strip header already prints the model; a
            // continued row prints the box's name, having no field for it
            row ? (row.cont ? this._dockBoxLabel(cvt) : '') : cvt.deviceName + tag,
            spanText,
            // A box whose sockets all copy a primary's (a box set to
            // Mirror, or on a copy OPT of a card in Copy mode) makes a
            // mirror when dropped (app-mirror-screens _mirrorBoxDropPlan).
            this._dockBoxIsMirror(card, cvt)
                ? _t('Drag this box onto the screen that should copy the screen '
                    + 'on the box it copies. That screen becomes the mirror, '
                    + 'and its run lands on this box.')
                : _t('Drag the whole box onto a screen: the screen\'s ports fill '
                    + 'onto this box\'s sockets in order from the first '
                    + 'unassigned.'),
            boxCount && boxCount.of
                ? { frac: boxCount.taken / boxCount.of, over: false,
                    text: `${boxCount.taken}/${boxCount.of}`,
                    title: this.trayCountTitle(boxCount, boxWhere) }
                : null);
        // The box's name edits inline; unnamed, the placeholder speaks
        // the RESOLVED title (trunk letter included), so "XD A"
        // still reads on the header the server's refusals name.
        const boxOwner = { kind: 'cvt', id: cvt.id, procId: proc.id,
                           cardId: card.id, rec: cvt };
        if (!(row && row.cont)) this._dockHeadAugment(boxHead, {
            // The box's ≡: its cable sheet, for the sockets it
            // delivers (2026-09-06).
            controls: [this._dockBuildDataCableSheetButton(boxOwner)],
            name: {
                value: cvt.name,
                placeholder: cvt.displayTitle || _t('unnamed'),
                key: `processor-cvt-name-${cvt.id}`,
                title: this.unitText(this.unitWordFor(proc, card), {
                    card: _tk('Name this box. Its sockets read the name the way a card\'s ports read the card\'s.'),
                    processor: _tk('Name this box. Its sockets read the name the way a processor\'s ports read the processor\'s.'),
                    other: _tk('Name this box. Its sockets read the name the way a {unit}\'s ports read the {unit}\'s.'),
                }),
                onCommit: (val) => this._processorRequest(
                    `/api/processors/${proc.id}/cvts/${cvt.id}`, 'PUT',
                    { name: val }, 'Rename Breakout Box'),
            },
            gear: {
                id: `box-${cvt.id}`,
                title: _t('Configure this box: templates, facts, remove.'),
                build: () => {
                    const found = this._dockFindCvt(cvt.id);
                    return found ? this._buildBoxGearContent(
                        found.proc, found.card, found.cvt) : null;
                },
            },
        });
        // Its fiber's mode, where the catalog states one (owner,
        // 2026-11-04: "it should show Multi mode or single mode depending
        // on which is selected"): "Single mode" / "Multimode" beside the
        // model, on every row of the box but a continued one.
        if (!(row && row.cont)) this._dockPlaceBoxModeTag(boxHead, cvt);
        // The box's ports no backup covers (owner, 2026-11-03): said on
        // its header, where its ports are (boxUnbackedText).
        const unbacked = !(row && (row.far || row.cont))
            ? this.boxUnbackedText(cvt) : '';
        if (unbacked) {
            const note = document.createElement('span');
            note.className = 'hw-dock-unbacked';
            note.dataset.lrdField = `box-unbacked-${cvt.id}`;
            note.style.color = '#c8a04a';
            note.textContent = unbacked;
            note.title = _t('This box has more ports than its backup carries: {ports}.', { ports: unbacked });
            boxHead.appendChild(note);
        }
        if (row && row.far) {
            const end = document.createElement('span');
            end.className = 'hw-dock-loop-end';
            end.textContent = `· ${_t('backup')}`;
            const field = boxHead.querySelector('.hw-dock-name, .hw-dock-unit-name');
            if (field) field.after(end);
        }
        box.appendChild(boxHead);
        // The box's sheet sits outside its fold too (same rule). A loop
        // row has no fold of its own: its sheet stands where its chips
        // would, inside the strip, beside the ≡ that opened it.
        // `row.sheetOut`: the folded strip draws this sheet under its own
        // header instead (_dockBuildLoopPair), so it shows while folded.
        // A port-by-port backup's sheet lists all its sockets, each by the
        // port it backs up (boxLoopPorts).
        const boxSheetUp = !(row && row.cont) && this._dataCableSheetOpen(boxOwner);
        if (boxSheetUp && !(row && row.sheetOut)) {
            box.classList.add('hw-dock-sheet-up');
            box.appendChild(this._dockBuildDataCableSheet(
                boxOwner, this.boxSheetPorts(cvt)));
        }
        const boxBody = row ? box
            : this._dockSectionBody(box, boxHead, `hwdock-box-${cvt.id}`);
        if (!boxSheetUp) {
            // A loop end's sockets carry returns, and read as backups
            // (gold), whatever numbers they share with their primary.
            boxBody.appendChild(this._dockBuildPortGrid(
                proc, card, shown, boxTitle, boxOwner,
                { loopEnd: !!(row && row.far) }));
        }
        if (row && row.far) box.dataset.lrdLoopFar = cvt.id;
        return box;
    }

    // A box's fiber mode as a header tag - "Single mode" or "Multimode"
    // (app-fiber.js fiberModeWord) - set right after the model text, or
    // after the name where a row prints no model; nothing for a box whose
    // catalog entry states no mode (none is inferred). A loop's strip passes
    // all its boxes: where they differ the tag says each box's own, as the
    // sheet under it does.
    _dockPlaceBoxModeTag(head, box, loop = [box]) {
        const mode = typeof this.boxFiberMode === 'function' ? this.boxFiberMode(box) : null;
        const words = typeof this.fiberModesText === 'function'
            ? this.fiberModesText(loop, b => this._dockBoxLabel(b)) : '';
        if (!words) return null;
        const tag = document.createElement('span');
        tag.className = 'hw-dock-fiber-mode';
        tag.dataset.lrdField = `box-fiber-mode-${box.id}`;
        tag.textContent = words;
        if (mode && words === this.fiberModeWord(mode)) {
            tag.dataset.fiberMode = mode;
            const about = { box: box.deviceName || _t('This box') };
            tag.title = mode === 'single'
                ? _t('{box} is a single mode box: its fiber is single mode. Single mode and multimode never share a fiber cable.', about)
                : _t('{box} is a multimode box: its fiber is multimode. Single mode and multimode never share a fiber cable.', about);
        } else {
            tag.dataset.fiberMode = 'mixed';
            tag.title = _t('Each box of this pair takes its own fiber. Single mode and multimode '
                + 'never share a fiber cable.');
        }
        const after = head.querySelector('.hw-dock-unit-name, .hw-dock-name');
        if (after) after.after(tag);
        else head.insertBefore(tag, head.querySelector(
            '.hw-dock-unit-use, .hw-dock-headbar, .hw-dock-unit-info') || null);
        return tag;
    }

    // A port-by-port backup socket's hover: the port it backs up
    // (boxLoopPorts' `loopOf`), by that box's own number - "the backup of
    // port 1 on CVT10 B" - or the unit's own port.
    _dockLoopSocketText(card, port) {
        return `, ${_t('the backup of {main}', { main: this._dockLoopBackedName(card, port) })}`;
    }

    // The port a port-by-port backup socket backs up, as words: "port 1 on
    // CVT10 B", "own port 17".
    _dockLoopBackedName(card, port) {
        const lo = port.loopOf;
        const main = lo.boxId ? ((card && card.cvts) || []).find(b => b.id === lo.boxId) : null;
        if (!lo.boxId) return _t('own port {n}', { n: lo.local });
        return main ? _t('port {n} on {box}', { n: lo.local, box: this._dockBoxLabel(main) }) : _t('port {n}', { n: lo.local });
    }

    // A loop pair as ONE strip (owner, 2026-09-25, "option 2"). The header
    // names both boxes - "XD  ISR A ↔ ISR B" - with a small gold
    // "loop" tag in the redundancy pill's family and the pair's count, so
    // folded it still says both are there (the far box used to vanish
    // under the near one's fold). Open, two labeled rows of chips: the
    // near box, then the far one marked "· loop end", each row still its
    // own box - its own drag handle, name, count, ≡ and ⚙. The strip
    // folds as one, under the near box's fold key; its header drags the
    // near box, the way grabbing the old near header did.
    // `slices`: the far rows, [{ box, ports, mixed, cont }] - one for a
    // one-to-one pair, and a row per backup box behind a primary backed
    // up port by port, holding just the sockets that back this primary.
    _dockBuildLoopPair(proc, card, near, slices) {
        const strip = document.createElement('div');
        strip.className = 'hw-dock-loop';
        const nums = this.boxMainPorts(near).map(p => p.number);
        const range = (ports) => this.fiberStrandRangeText(ports.map(p => p.localNumber));
        const farNames = this._dockAndText(slices.map(s => (s.box === near
            ? _t('its own sockets {range}', { range: range(s.ports) }) : this._dockBoxLabel(s.box))));
        // The strip counts PRIMARIES over the sockets that can carry one,
        // one box's worth (owner, 2026-11-04: "we're drawing in the
        // primaries and the backups are automatic, so we don't need to
        // count the backups"): nine primaries on a looped XD pair read
        // 9/10, never 18/20. The near box counts whole; each far row
        // counts only the sockets it holds that are not automatic backups
        // (none, on every loop the app draws today) - a box's own back
        // sockets (`self`) are the near box's already.
        // The strip's model: the near box's, else the first far box's (a
        // box with no device name of its own), else just "Box".
        const farBox = (slices.find(s => s.box && s.box !== near) || {}).box;
        const model = near.deviceName || (farBox && farBox.deviceName) || _t('Box');
        const counts = [this.trayPrimaryCount(card, near)]
            .concat(slices.filter(s => s.box !== near)
                .map(s => this.trayPrimaryCount(card, s.box, s.ports)))
            .filter(c => c && c.of != null);
        const taken = counts.reduce((t, c) => t + c.taken, 0);
        const of = counts.reduce((t, c) => t + c.of, 0);
        const head = this._dockBuildHandle(
            {
                type: 'box', cardId: card.id, boxId: near.id,
                first: Math.min(...nums), last: Math.max(...nums),
                title: near.displayTitle || near.name || near.deviceName,
                beyondTrunks: this.boxPastTrunks(near),
            },
            `loop-${near.id}`,
            model,
            '',
            _tn('{backup} backs up {main}. Drag this header onto a screen to fill {main}; its returns come home on {backup}.',
                '{backup} back up {main}. Drag this header onto a screen to fill {main}; its returns come home on {backup}.',
                slices.length, { backup: farNames, main: this._dockBoxLabel(near) }),
            of ? { frac: taken / of, over: false, text: `${taken}/${of}`,
                   title: this.trayCountTitle({ taken, of }, farNames) }
                : null);
        const names = document.createElement('span');
        names.className = 'hw-dock-loop-names';
        names.textContent = this._dockLoopNames(near, slices);
        const tag = document.createElement('span');
        tag.className = 'hw-dock-redpill hw-dock-looptag';
        tag.textContent = _t('backup');
        tag.title = slices.some(s => s.mixed)
            ? _tn('{backup} backs up {main}: each socket in its row carries the return of the port it is numbered with on {main}.',
                  '{backup} back up {main}: each socket in its row carries the return of the port it is numbered with on {main}.',
                  slices.length, { backup: farNames, main: this._dockBoxLabel(near) })
            : _t('{backup} backs up {main}: each of its sockets carries the return of the same socket on {main}.',
                 { backup: farNames, main: this._dockBoxLabel(near) });
        const before = head.querySelector(
            '.hw-dock-unit-use, .hw-dock-headbar, .hw-dock-unit-info');
        head.insertBefore(names, before || null);
        head.insertBefore(tag, before || null);
        // the strip prints the near box's model, so the mode stands there:
        // the loop's one mode, or each box's where they differ, since the
        // folded strip is all that shows
        this._dockPlaceBoxModeTag(head, near, [near, ...slices.map(s => s.box)
            .filter(b => b && b !== near)]);
        // Folded, the rows' ≡ and ⚙ are out of reach, so the header
        // carries them (owner, 2026-11-02): ONE pair, the near box's, since
        // a loop is one thing ("if backups then just the primary since
        // they are grouped"). CSS shows them only while folded, so an open
        // strip never doubles them.
        const nearOwner = { kind: 'cvt', id: near.id, procId: proc.id,
                            cardId: card.id, rec: near };
        head.appendChild(this._dockFoldedBoxControls(nearOwner));
        strip.appendChild(head);
        // The near box's sheet, asked for while folded, stands under the
        // strip's header (outside the fold), the way a lone box's sheet
        // does; open, it stands in its row as before. A flip of the fold
        // redraws so the sheet moves with it.
        const foldKey = `ledRasterPanelCollapsed_hwdock-box-${near.id}`;
        let folded = false;
        try { folded = localStorage.getItem(foldKey) === '1'; } catch (_) { /* no storage */ }
        // Folded, that one ≡ is the only way to the backup rows too, so its
        // sheet lists them under the primary's (owner, 2026-11-04: "it only
        // shows the primary"): the same rows the open strip's own ≡ list.
        const sheetOut = folded && this._dataCableSheetOpen(nearOwner);
        if (sheetOut) {
            strip.appendChild(this._dockBuildDataCableSheet(
                nearOwner, this._dockSheetPorts(proc, card, near, slices,
                                                this.boxSheetPorts(near))));
        }
        if (this._dataCableSheetOpen(nearOwner)) {
            new MutationObserver((_, obs) => {
                if (strip.classList.contains('lrd-sec-collapsed') === folded) return;
                obs.disconnect();
                if (strip.isConnected) this.renderHardwareDock();
            }).observe(strip, { attributes: true, attributeFilter: ['class'] });
        }
        const body = this._dockSectionBody(strip, head,
                                           `hwdock-box-${near.id}`);
        body.appendChild(this._dockBuildBox(proc, card, near,
                                            { far: false, sheetOut, where: farNames }));
        // ...where the folded sheet carries their rows, the hidden rows draw
        // no second sheet of their own
        slices.forEach(s => body.appendChild(this._dockBuildBox(proc, card, s.box,
            { far: true, ports: s.ports, cont: s.cont ? near.id : null, sheetOut })));
        return strip;
    }

    // A loop strip's two ends as its header names them: "A ↔ B", the
    // model left to the header. A box looping onto its OWN sockets (a
    // straddling box - its inputs across a main OPT and its copy) is
    // named once, by its sockets: "A-B 1-8 ↔ 9-16", never "A-B ↔ A-B".
    _dockLoopNames(near, slices) {
        const range = (ports) => this.fiberStrandRangeText(ports.map(p => p.localNumber));
        const self = slices.some(s => s.box === near);
        const a = this._dockBoxLabel(near, true)
            + (self ? ` ${range(this.boxMainPorts(near))}` : '');
        const b = slices.map(s => (s.box === near ? range(s.ports)
            : this._dockBoxLabel(s.box, true))).join(', ');
        return `${a} ↔ ${b}`;
    }

    // THE ROWS A FOLDED SECTION'S ONE ≡ LISTS: its primary's (`primary`:
    // boxSheetPorts of the strip's near box, or a card's loose ports),
    // then, for each backup row in it that has a ≡ of its own when open
    // (a loop's far box, a port-by-port backup's first row - never a
    // `cont` row, whose ≡ is elsewhere, nor the near box's own loop,
    // already in boxSheetPorts), that box's own sheet rows, under its
    // name. A row of another box carries `sheetOwner`, so its keys, checkboxes
    // and stored entry are that box's, exactly as on its own sheet.
    _dockSheetPorts(proc, card, near, slices, primary) {
        const out = [...(primary || [])];
        const seen = new Set(near ? [near.id] : []);
        (slices || []).forEach(s => {
            if (s.cont || seen.has(s.box.id)) return;
            seen.add(s.box.id);
            const owner = { kind: 'cvt', id: s.box.id, procId: proc.id,
                            cardId: card.id, rec: s.box };
            const caption = `${this._dockBoxLabel(s.box)} · ${_t('backup')}`;
            this.boxSheetPorts(s.box).forEach((p, i) => out.push({
                ...p, sheetOwner: owner, sheetCaption: i ? null : caption }));
        });
        return out;
    }

    // THE PROCESSOR'S CABLE LIST (owner, 2026-11-04: "when the whole
    // processor is collapsed we should have an extension drop down that
    // opens all boxes connected in the same way"). Its sections, in the
    // tray's order (_dockCardLayout): each card's own ports, each loop
    // strip, each lone box - [{ owner, heading, ports }], `ports` being
    // what that section's own ≡ lists with the section folded
    // (_dockSheetPorts), primaries and backups both, and `heading` the
    // section as the tray names it ("XD A ↔ B").
    _dockProcSheetSections(proc) {
        const out = [];
        (proc.slots || []).forEach(slot => {
            const card = slot.card;
            if (!card) return;
            const layout = this._dockCardLayout(card);
            const at = (kind, rec) => ({ kind, id: rec.id, procId: proc.id,
                                         cardId: card.id, rec });
            if (layout.loose.length) {
                out.push({
                    owner: at('card', card),
                    heading: this._dockCardSheetHeading(proc, card),
                    ports: this._dockSheetPorts(proc, card, null, layout.own,
                                                layout.loose),
                });
            }
            layout.strips.forEach(({ box, slices }) => out.push({
                owner: at('cvt', box),
                heading: slices.length
                    ? `${box.deviceName} ${this._dockLoopNames(box, slices)}`
                    : this._dockBoxLabel(box),
                ports: this._dockSheetPorts(proc, card, box, slices,
                                            this.boxSheetPorts(box)),
            }));
            layout.strays.forEach(box => out.push({
                owner: at('cvt', box),
                heading: this._dockBoxLabel(box),
                ports: this.boxSheetPorts(box),
            }));
        });
        return out;
    }

    // A card's section in the processor's list, named as its tray header
    // reads: its slot or model ("Card 2", "VX1000"), then its typed name.
    _dockCardSheetHeading(proc, card) {
        const typed = this.cardTypedName(proc, card);
        const slot = this._dockSlotTitle(proc, card);
        const model = slot || (card.unitTitle
            ? `${card.unitTitle} · ${card.deviceName}` : card.deviceName);
        const tag = card.backupFor ? ` (${_t('backs up {main}', { main: card.backupFor.title })})` : '';
        return [model + tag, typed].filter(Boolean).join(' ');
    }

    // The processor's ≡: the box ≡'s own button (same look, same flip,
    // remembered per processor the same way), under a class of its own so
    // nothing reading "the first box or card ≡" in the tray finds it.
    _dockBuildProcCableSheetButton(proc) {
        const btn = this._dockBuildDataCableSheetButton({ kind: 'proc', id: proc.id });
        btn.classList.replace('hw-dock-cablebtn-data', 'hw-dock-cablebtn-proc');
        btn.title = btn.classList.contains('hw-dock-cablebtn-on')
            ? _t('Cable list of every box on this processor. Click to close it.')
            : _t('Cable list of every box on this processor, primaries and '
                + 'backups, folded or open. Click to open it.');
        return btn;
    }

    // EVERY PROCESSOR'S ≡ AT ONCE (owner, 2026-11-24: "Having another one
    // of those buttons at the very top for all of hardware to expand all
    // of them would be nice"). The tray header's ≡ acts on the processors
    // that have a ≡ of their own (a cable list to show), and writes each
    // one's own key (_setDataCableSheetOpen, kind 'proc'), so a click here
    // is exactly a click on each processor's ≡ and each one agrees after.
    // It reads pressed in while every list is open, and then closes them;
    // otherwise it opens the ones still closed.
    _procSheetOwners() {
        return (this._processorsResolved || [])
            .filter(p => this._dockProcSheetSections(p).length)
            .map(p => ({ kind: 'proc', id: p.id }));
    }

    _allProcSheetsOpen() {
        const owners = this._procSheetOwners();
        return owners.length > 0
            && owners.every(o => this._dataCableSheetOpen(o));
    }

    _setAllProcSheetsOpen(open) {
        const owners = this._procSheetOwners();
        owners.forEach(o => this._setDataCableSheetOpen(o, open));
        sendClientLog('processor_cable_lists_all', {
            open, processors: owners.map(o => o.id),
        });
        this.renderHardwareDock();
    }

    _renderProcSheetsAllButton() {
        const btn = document.getElementById('hw-dock-proc-sheets');
        if (!btn) return;
        const any = this._procSheetOwners().length > 0;
        const open = any && this._allProcSheetsOpen();
        // never hidden, so nothing on the header shifts as processors
        // come and go; with no list to open it is simply off
        btn.disabled = !any;
        btn.classList.toggle('hw-dock-cablebtn-on', open);
        btn.setAttribute('aria-pressed', String(open));
        btn.setAttribute('aria-label', open
            ? _t('Close every processor\'s cable list')
            : _t('Open every processor\'s cable list'));
        btn.dataset.tooltip = !any
            ? _t('Cable lists, Opens every processor\'s cable list at once. '
                + 'Add a breakout box or cable a port and there is one to open.')
            : open
                ? _t('Cable lists, Every processor\'s cable list is open. Click to '
                    + 'close them all. Each processor\'s own ≡ still opens or closes one.')
                : _t('Cable lists, Open every processor\'s cable list at once: snakes, '
                    + 'home runs and fiber of every box. Each processor\'s own ≡ still '
                    + 'opens or closes one.');
    }

    // The list itself: each section under its heading, built by the box
    // sheet's own builder (_dockBuildDataCableSheet) from the same rows,
    // so the two cannot drift; a length typed here is the same stored
    // entry the box's own sheet types. Every data-lrd-* key in it is
    // prefixed with the processor's, so a field has ONE key on the page
    // while the box's own sheet is open too (focus restore and the guides
    // find a field by its key).
    _dockBuildProcCableSheet(proc, sections) {
        const wrap = document.createElement('div');
        wrap.className = 'hw-dock-proc-sheet';
        wrap.dataset.lrdProcSheet = proc.id;
        const ns = `proclist-${proc.id}-`;
        sections.forEach(s => {
            const sec = document.createElement('div');
            sec.className = 'hw-dock-proc-sheet-sec';
            const head = document.createElement('div');
            head.className = 'hw-dock-proc-sheet-head';
            head.textContent = s.heading;
            sec.appendChild(head);
            const sheet = this._dockBuildDataCableSheet(s.owner, s.ports);
            [sheet, ...sheet.querySelectorAll('*')].forEach(el => {
                Object.keys(el.dataset || {}).forEach(k => {
                    if (/^lrd[A-Z]/.test(k)) el.dataset[k] = ns + el.dataset[k];
                });
            });
            sec.dataset.lrdProcSheetSec = `${s.owner.kind}:${s.owner.id}`;
            sec.appendChild(sheet);
            wrap.appendChild(sec);
        });
        return wrap;
    }

    // A folded strip's header controls: the box's own ≡ and ⚙, the same
    // handlers as on its row, under ids of their own so the popover and
    // the focus restore never find the row's hidden twins.
    _dockFoldedBoxControls(owner) {
        const wrap = document.createElement('span');
        wrap.className = 'hw-dock-foldctl';
        const sheet = this._dockBuildDataCableSheetButton(owner);
        sheet.dataset.lrdField = `data-cable-sheet-fold-${owner.id}`;
        this._dockHeadAugment(wrap, {
            controls: [sheet],
            gear: {
                id: `boxfold-${owner.id}`,
                title: _t('Configure this box: templates, facts, remove.'),
                build: () => {
                    const found = this._dockFindCvt(owner.id);
                    return found ? this._buildBoxGearContent(
                        found.proc, found.card, found.cvt) : null;
                },
            },
        });
        return wrap;
    }

    // Turn a dock unit into one of the app's foldable sections: the header
    // becomes the section head (arrow, double-click, per-id persistence -
    // app-core's _wireSectionCollapse owns the behavior) and everything
    // that follows lives in the returned body. The header keeps being the
    // unit's DRAG handle: _dockArmDrag's 4px threshold already splits a
    // click from a drag, so the arrow's click folds and press-and-move past
    // the threshold still drags the folded unit's whole scope.
    _dockSectionBody(container, head, secId) {
        head.classList.add('lrd-sec-head');
        head.dataset.lrdSec = secId;
        const body = document.createElement('div');
        body.className = 'lrd-sec-body';
        container.appendChild(body);
        return body;
    }

    // Expand every folded section (and a pair's folded main) above `el` -
    // the section half of _expandSectionsFor, without its open-the-tile
    // half: a chip face is already visible on a CLOSED tile, so a face
    // restore must never open the editor nobody asked for.
    _dockRevealSections(el) {
        for (let n = el && el.parentElement; n; n = n.parentElement) {
            if (!n.classList) continue;
            // Only a fold that hides `el` (its body): a header control or
            // a cable sheet is visible on a folded unit, and unfolding
            // for it would overwrite the user's fold.
            if (n.classList.contains('lrd-sec-collapsed')
                    && this._sectionFoldHides(n, el)) {
                this._setSectionCollapsed(n, false);
            }
            if (n.classList.contains('lrd-red-pair')) {
                const main = n.firstElementChild;
                if (main && main.classList
                        && main.classList.contains('lrd-sec-collapsed')
                        && !main.contains(el)) {
                    this._setSectionCollapsed(main, false);
                }
            }
        }
    }

    // The trunk letter lives on the resolved box now (displayTitle, from
    // resolve_card): the server's refusals name boxes too, and two spellings
    // of "XD A" would drift. Nothing here letters anything.

    // `boxTitle` names the breakout box a grid belongs to, where it belongs
    // to one - the disambiguator now that every box numbers its own sockets
    // from 1 (two boxes both have a "3", and the box name is how they are
    // told apart).
    // `opts.loopEnd`: the grid is a loop's far row (a backup box's
    // sockets), each socket the return end of the port it backs up.
    _dockBuildPortGrid(proc, card, ports, boxTitle, owner, opts = {}) {
        const grid = document.createElement('div');
        grid.className = 'lrd-tile-grid hw-dock-grid';
        // The grid names the record whose snakes bracket its chips
        // (_dockPlaceSnakeBrackets) and whose sockets an Alt-sweep may
        // gather - one owner per grid, so a sweep never crosses records.
        if (owner) grid.dataset.lrdSnakeOwner = `${owner.kind}:${owner.id}`;
        ports.forEach(port => {
            grid.appendChild(this._dockBuildPortTile(proc, card, port,
                                                     boxTitle, owner, opts));
        });
        return grid;
    }

    // One port as one dense cell of its grid: number, the resolved label
    // (the assignment's answer, never re-derived here), occupant, and the
    // occupied/clash ground. The chip is both the drag handle AND the
    // port's editor - the dock is the one place ports appear, so the
    // editing the panel's tiles carried lives here now: click or Enter
    // (no movement) opens the editor IN the tile through the shared
    // _wireTiles machinery, press-and-move drags. The editor is hidden,
    // never detached (style.css .lrd-tile-body), so every field keeps
    // answering the focus-restore lookup from inside a closed chip.
    _dockBuildPortTile(proc, card, port, boxTitle, owner, opts = {}) {
        const tile = document.createElement('div');
        tile.className = 'lrd-tile hw-dock-tile';
        // A LOOP END'S SOCKET IS A RETURN (owner, 2026-12-01: "the text
        // isnt yellow on the backup"). A backup box on a copy OPT (a
        // NovaStar CVT set to Backup) shares its primary's port numbers,
        // so the occupant it reads is the primary's own screen port; on
        // this row it is that port's return, said the way an SX40's XD B
        // says it: gold, "P1 return". A socket that is a return by role
        // (backsUp) already reads so.
        const loopEnd = !!(opts.loopEnd && !port.backsUp);
        // Mid-sweep (or with a sweep parked), the gathered chips light the
        // canvas Alt-sweep's way (.sel of snake-mock.html).
        if (owner && this._traySweepHas(owner, port.number)) {
            tile.classList.add('hw-dock-chip-sel');
        }
        // The tile machinery's keys, so the open editor comes back by id
        // through the tray's wholesale rebuilds - one open editor per card.
        // Keyed by the card-wide number ON PURPOSE: two boxes both display
        // a "3" now, and a key that repeated would restore the wrong chip.
        tile.dataset.lrdTile = `port-${card.id}-${port.number}`;
        tile.dataset.lrdTileBox = `card-${card.id}`;
        const occupants = this._portOccupants(card.id, port.number);
        if (occupants.length > 1) tile.classList.add('lrd-tile-clash');
        else if (occupants.length) tile.classList.add('lrd-tile-occupied');

        // What the chip's face SAYS is the socket's own silkscreen - the
        // box's 1..N behind a box (the 2026-08-27 ruling), the card's
        // number elsewhere. The card-wide ordinal stays in the keys and
        // payloads above and below, where the server does its arithmetic.
        const spoken = port.localNumber || port.number;
        const face = document.createElement('div');
        face.className = 'lrd-tile-face';
        const top = document.createElement('div');
        top.className = 'lrd-tile-line';
        const num = document.createElement('span');
        num.style.color = port.beyondCeiling ? '#d05a52' : 'var(--ps-faint, #969696)';
        num.textContent = String(spoken);
        top.appendChild(num);
        if (port.label) {
            const label = document.createElement('span');
            label.style.color = port.labelSource === 'manual'
                ? '#e0c98a' : 'var(--ps-text, #f0f0f0)';
            top.appendChild(document.createTextNode(' '));
            label.textContent = port.label;
            top.appendChild(label);
        }
        face.appendChild(top);
        const who = document.createElement('div');
        who.className = 'lrd-tile-line';
        // A loop's far socket whose near socket carries nothing is FREE,
        // and reads it (owner, 2026-09-25: B-9 and B-10 read "backs…"
        // beside an A-9 and A-10 that read "free"). Its role is still
        // there - nothing else may land on it - and the hover and the
        // open editor still say whose return end it is; the face just
        // stops shouting about a return nobody is sending.
        const bu = port.backsUp;
        const idleLoopEnd = !!(bu && !occupants.length && owner
            && owner.kind === 'cvt' && owner.rec && owner.rec.backupOf
            && bu.cardId === card.id
            && !this._portOccupants(bu.cardId, bu.port).length);
        if (!occupants.length) {
            if (port.backsUp && !idleLoopEnd) {
                // Claimed by role: this socket is another main's return end.
                // Same gold as the backup boxes, because it is the same job.
                // The class puts the role's gold rim on the socket geometry
                // (theme.css .lrd-tile-gold) beside the gold text.
                tile.classList.add('lrd-tile-gold');
                // The bare-number fallback speaks the main's LOCAL number -
                // the one beside its socket - with its box's name in front,
                // because every box counts from 1 and "port 1" alone could
                // be this very box's own first socket.
                who.style.color = '#c8a04a';
                const bu = port.backsUp;
                who.textContent = _t('backs up {main}', { main: bu.label
                    || this._dockPortWords(bu.localPort || bu.port, bu.boxTitle) });
            } else {
                who.style.color = '#6a6a6a';
                who.textContent = _t('free');
            }
        } else if (occupants.length > 1) {
            who.style.color = '#d05a52';
            who.textContent = _t('clash');
        } else if (occupants[0].role === 'return' || loopEnd) {
            // Derived occupancy: the socket carries this screen-port's
            // return, following its main - the role's gold, because the
            // claim is the role's, and only the main can clear it. A loop
            // end's socket is the same job (loopEnd above).
            tile.classList.add('lrd-tile-gold');
            tile.dataset.lrdReturn = '1';
            who.style.color = '#c8a04a';
            who.textContent = _t('{port} return', { port: `${occupants[0].name} P${occupants[0].number}` });
        } else {
            who.style.color = 'var(--ps-dim, #c0c0c0)';
            who.textContent = occupants[0].name;
        }
        face.appendChild(who);
        // A loose socket with its own home run wears its LENGTH small at
        // the END of its occupant line, in the data cable's blue ("SL -
        // MAIN · 10'" - snake-mock.html's chip corner, 2026-09-06); the
        // connector reads on the sheet and the map, where there is room. A
        // snaked socket wears only its EXTENSION there ("+25'"), when it
        // has one: the bracket under it says what it rides. The length is
        // IN FLOW (2026-09-07: "adding the extensions on data ... you cant
        // read them" - an absolute corner sat OVER "SL - MAIN"): the line
        // turns flex, the occupant's text ellipsizes, the length never
        // shortens (style.css .lrd-tile-line-cable). A chip with no length
        // keeps the plain line.
        const own = owner ? this._dataPortCableOn(owner, port.number) : null;
        const cornerText = !own ? null
            : own.kind === 'cable' ? this.cableText(own.ft, '', 'data')
            : own.ext != null ? `+${this.cableText(own.ext, '', 'data')}` : null;
        if (cornerText) {
            const text = document.createElement('span');
            text.className = 'lrd-tile-text';
            text.textContent = who.textContent;
            who.textContent = '';
            who.classList.add('lrd-tile-line-cable');
            who.appendChild(text);
            const corner = document.createElement('span');
            corner.className = 'hw-dock-chip-cable hw-dock-chip-cable-data';
            corner.textContent = cornerText;
            corner.title = own.text;
            who.appendChild(corner);
        }
        tile.appendChild(face);

        const backing = port.backsUp ? port.backsUp.label
            || _t('port {n} on {box}', { n: port.backsUp.localPort || port.backsUp.port,
                                         box: port.backsUp.boxTitle || port.backsUp.cardTitle }) : '';
        const state = occupants.length
            ? occupants.map(o => (o.role === 'return' || loopEnd
                ? _t('{port} return', { port: `${o.name} P${o.number}` }) : `${o.name} P${o.number}`)).join(', ')
            : idleLoopEnd ? _t('free, the backup of {main}, which carries nothing yet', { main: backing })
                : port.backsUp ? _t('backs up {main}', { main: backing }) : _t('free');
        face.title = _t('Port {n}', { n: spoken })
            + (port.label ? `, ${port.label}` : '')
            + `: ${state}`
            + (port.loopOf ? this._dockLoopSocketText(card, port) : '')
            + (port.beyondCeiling ? `, ${this.unitText(this.unitWordFor(proc, card), {
                card: _tk('beyond this card’s ceiling'), processor: _tk('beyond this processor’s ceiling'),
                other: _tk('beyond this {unit}’s ceiling') })}` : '')
            + '. '
            + (port.backsUp
                ? _t('Click to edit. A backup port is that port\'s return end, so nothing else can land on it.')
                : occupants.some(o => !o.role)
                    ? _t('Click to edit; drag onto a port run to place it there; drag back onto this tray to release it.')
                    : _t('Click to edit; drag onto a port run to place it there.'));

        // How full the socket is, worn twice (ground meter + bottom bar),
        // scored by the canvas badge's own authority - see _dockPortFill.
        this._dockChipFill(face, this._dockPortFill(card.id, port.number));

        // The ghost's fallback names the surface the socket is ON - the box
        // where there is one, since its local number only means something
        // beside the box's name. `port` in the payload stays the card-wide
        // socket: it is what the place/pin API runs on.
        this._dockWireDraggable(face, {
            type: 'port', cardId: card.id, port: port.number,
            title: port.label
                || this._dockPortWords(spoken, boxTitle || this.cardShortName(proc, card) || card.name || card.deviceName),
        }, `port-${card.id}-${port.number}`);

        // A box's backups of its own outputs ride no snake of their own.
        const ownBackup = !!(opts.loopEnd && owner && owner.kind === 'cvt'
            && this._isOwnBackupPort(owner.rec, port.number));
        const editor = this._buildPortRow(proc, card, port,
            { loopEnd, snakeOwner: ownBackup ? null : owner });
        editor.classList.add('lrd-tile-body');
        tile.appendChild(editor);

        if (this._tileOpenId(tile.dataset.lrdTileBox)
                === tile.dataset.lrdTile) {
            tile.classList.add('lrd-tile-open');
        }
        return tile;
    }

    // One of a port editor's two name boxes, captioned the way the soca
    // rows' fields are: an unlabeled box beside another unlabeled box reads
    // as noise, and these two hold different ends of the same cable. The
    // resolved label sits in the placeholder, so an empty box still reads
    // as what that end is actually called. (Moved here whole from the
    // Processors panel when the dock became the one port surface - the
    // data-lrd-field keys came with it, and they exist nowhere else.)
    _buildPortNameField(caption, fieldKey, value, placeholder, manual,
                        titles, onCommit) {
        const cell = document.createElement('div');
        cell.style.flex = '1 1 70px';
        cell.style.minWidth = '0';
        const cap = document.createElement('label');
        cap.style.display = 'block';
        cap.style.fontSize = '10px';
        cap.style.color = 'var(--ps-dim, #c0c0c0)';
        cap.textContent = caption;
        cell.appendChild(cap);

        const input = document.createElement('input');
        input.type = 'text';
        input.value = value || '';
        input.placeholder = placeholder || _t('unnamed');
        input.title = manual ? titles.named : titles.unnamed;
        input.dataset.lrdField = fieldKey;
        input.style.padding = '0 3px';
        input.style.background = 'transparent';
        input.style.border = '1px solid transparent';
        input.style.borderRadius = '3px';
        input.style.color = manual ? '#e0c98a' : '#ccc';
        input.style.fontFamily = 'monospace';
        input.style.fontSize = '11px';
        input.style.width = '100%';
        input.style.minWidth = '0';
        input.style.boxSizing = 'border-box';
        input.addEventListener('focus', () => {
            input.style.borderColor = '#3a3a3a';
            input.style.background = '#0d0d0d';
        });
        input.addEventListener('blur', () => {
            input.style.borderColor = 'transparent';
            input.style.background = 'transparent';
        });
        input.addEventListener('change', () => onCommit(input.value.trim()));
        cell.appendChild(input);
        return cell;
    }

    // The open port's Snake list, beside its Name and Return (owner,
    // 2026-12-23): the cable sheet's own picker under a key of its own,
    // because a port can be open while a sheet lists it.
    _buildPortSnakeField(owner, socket) {
        const cell = document.createElement('div');
        cell.className = 'hw-dock-port-snake';
        const cap = document.createElement('label');
        cap.textContent = _t('Snake');
        cell.appendChild(cap);
        cell.appendChild(this._dockBuildSnakePicker(owner, socket,
            this.dataPortSnake(owner, socket),
            () => { if (window.canvasRenderer) window.canvasRenderer.render(); }));
        cell.querySelector('select').dataset.lrdField = `port-snake-pick-${owner.id}-${socket}`;
        return cell;
    }

    // The open chip's editor: the two name boxes on a wrapping line, then
    // the occupancy detail. Naming and reading only - putting a screen ON
    // the socket stays the chip's own drag, so no set/place control ever
    // grows here: one gesture, one set of rules.
    // `opts.loopEnd`: the chip is a loop end's socket (_dockBuildPortTile).
    // `opts.snakeOwner`: the record whose snakes the port can ride, if any.
    _buildPortRow(proc, card, port, opts = {}) {
        const wrap = document.createElement('div');
        const row = document.createElement('div');
        // The names are inputs rather than text because a port is a socket
        // someone has to be able to call what the house already calls it,
        // and since the processor beats a screen's own override for an
        // assigned port, these boxes are the ONLY place left to do it.
        // Making it a mode to find would strand every port that needs one.
        row.style.display = 'flex';
        row.style.flexWrap = 'wrap';
        row.style.gap = '4px';
        row.style.alignItems = 'center';
        row.style.fontSize = '11px';
        row.style.fontFamily = 'monospace';
        row.style.marginBottom = '2px';

        const rename = (body, action) => this._processorRequest(
            `/api/processors/${proc.id}/cards/${card.id}/ports/${port.number}`,
            'PUT', body, action);
        // The port of a locked screen keeps its names and its backup
        // (_portEditRefused); the name it has already is no attempt.
        const me = this.snakeMember(opts.snakeOwner || { kind: 'card', id: card.id }, port.number);
        const renameEnd = (val, stored, what, body, action) => {
            if (!this._snakeMembersLockedBy([me]).length) {
                rename(body, action);
            } else if (val !== ((stored || {})[String(port.number)] || '')) {
                this._portEditRefused([me], `${what} ${this._snakeMemberWords(me)}`);
            }
        };

        // Two ends of one socket, named side by side. The fields share a
        // wrapping line of their own: two 70px boxes fit abreast in a chip
        // opened across its grid row and stack where a narrow unit squeezes
        // them, exactly as the soca rows' captioned fields do.
        const names = document.createElement('div');
        names.style.display = 'flex';
        names.style.flexWrap = 'wrap';
        names.style.gap = '4px';
        names.style.margin = '0 0 4px 0';
        names.appendChild(this._buildPortNameField(
            _t('Name'),
            `processor-port-name-${card.id}-${port.number}`,
            (card.portNames || {})[String(port.number)],
            // No name anywhere upstream means no processor-derived label at
            // all, and the screen's own template is still the thing doing
            // the work - which is what "unnamed" has always meant here.
            port.label,
            port.labelSource === 'manual',
            {
                named: this.unitText(this.unitWordFor(proc, card), {
                    card: _tk('Named by hand. Clear the box to go back to the card’s template.'),
                    processor: _tk('Named by hand. Clear the box to go back to the processor’s template.'),
                    other: _tk('Named by hand. Clear the box to go back to the {unit}’s template.'),
                }),
                unnamed: this.unitText(this.unitWordFor(proc, card), {
                    card: _tk('Name this port. It beats the card’s template for this port only.'),
                    processor: _tk('Name this port. It beats the processor’s template for this port only.'),
                    other: _tk('Name this port. It beats the {unit}’s template for this port only.'),
                }),
            },
            (val) => renameEnd(val, card.portNames, 'Naming',
                               { name: val }, 'Rename Processor Port')));
        names.appendChild(this._buildPortNameField(
            _tc('Return', 'backup port'),
            `processor-port-return-${card.id}-${port.number}`,
            (card.returnPortNames || {})[String(port.number)],
            port.returnLabel,
            port.returnLabelSource === 'manual',
            {
                named: _t('Named by hand. Clear the box to go back to the '
                    + 'name derived from the primary (R1-1 for P1-1).'),
                unnamed: _t('Name this port’s redundancy run. Left blank it is '
                    + 'derived from the primary: its leading P becomes R '
                    + '(R1-1 for P1-1), any other name takes an R after it.'),
            },
            (val) => renameEnd(val, card.returnPortNames, 'Naming the return of',
                               { returnName: val }, 'Rename Processor Port Return')));
        if (opts.snakeOwner) {
            names.appendChild(this._buildPortSnakeField(opts.snakeOwner, port.number));
        }

        const who = document.createElement('div');
        // the one elastic cell of its line, same shape as the assignment rows
        who.style.flex = '1 1 60px';
        who.style.minWidth = '0';
        who.style.overflow = 'hidden';
        who.style.textOverflow = 'ellipsis';
        who.style.whiteSpace = 'nowrap';
        const occupants = this._portOccupants(card.id, port.number);
        if (!occupants.length) {
            // A port with nothing on it says so. The chip face says it too,
            // but the open editor must not go silent where the face spoke.
            who.style.color = '#4a4a4a';
            who.textContent = _t('free');
            who.title = _t('No screen is on this port.');
        } else {
            const loopEnd = !!(opts.loopEnd && !port.backsUp);
            const parts = occupants.map(o => (o.role === 'return' || loopEnd
                ? _t('{port} return', { port: `${o.name} P${o.number}` }) : `${o.name} P${o.number}`));
            const derived = occupants.length === 1
                && (occupants[0].role === 'return' || loopEnd);
            who.style.color = occupants.length > 1 ? '#d05a52'
                : (derived ? '#c8a04a' : 'var(--ps-dim, #c0c0c0)');
            who.textContent = parts.join(', ')
                + (occupants.length > 1 ? ` (${_t('clash')})` : '');
            who.title = occupants.length > 1
                ? _t('{ports} both claim this port. Nothing has been renumbered. Move one of them with the buttons at the top of the Hardware tray.',
                     { ports: this._dockAndText(parts) })
                : (derived
                    ? _t('{name} port {n}\'s return end. It follows the main and clears with it.',
                         { name: occupants[0].name, n: occupants[0].number })
                    : _t('{name}, its port {n}', { name: occupants[0].name, n: occupants[0].number }));
        }
        row.appendChild(who);
        wrap.appendChild(names);
        // Where the port plugs in, where it has a choice (the MX40 Pro and
        // the H_16xRJ45+2xfiber: the card's own RJ45 or the box on the OPT
        // that carries it - app-mirror-screens.js).
        const plug = typeof this._buildPortPlugStrip === 'function'
            ? this._buildPortPlugStrip(proc, card, port) : null;
        if (plug) wrap.appendChild(plug);
        // A mirror socket says which primary it copies.
        if (port.mirrorOf) {
            const copy = document.createElement('div');
            copy.style.fontSize = '11px';
            copy.style.color = '#c8a04a';
            copy.style.margin = '0 0 4px 0';
            const primary = (card.ports || []).find(p => p.number === port.mirrorOf);
            copy.textContent = _t('Copies {main} for a mirror screen.', { main: primary && primary.label
                ? primary.label : _t('port {n}', { n: primary ? primary.localNumber : port.mirrorOf }) });
            wrap.appendChild(copy);
        }

        // The port's place in the redundancy mapping, stated where its
        // labels are edited. A consumed port says whose return it carries; a
        // backed main says which physical socket its return comes back on -
        // the same socket its Return placeholder is already named after.
        if (port.backsUp) {
            const role = document.createElement('div');
            role.style.fontSize = '11px';
            role.style.color = '#c8a04a';
            role.style.margin = '0 0 4px 0';
            role.textContent = _t('Backs up {main}. This socket carries its return.', { main: port.backsUp.label
                || _t('port {n} on {box}', { n: port.backsUp.localPort || port.backsUp.port,
                                             box: port.backsUp.boxTitle || port.backsUp.cardTitle }) });
            wrap.appendChild(role);
        } else if (port.backedBy) {
            const back = document.createElement('div');
            back.style.fontSize = '11px';
            back.style.color = 'var(--ps-dim, #c0c0c0)';
            back.style.margin = '0 0 4px 0';
            back.textContent = _t('Return comes back on {backup}.', { backup: port.backedBy.label
                || _t('port {n} on {box}', { n: port.backedBy.localPort || port.backedBy.port,
                                             box: port.backedBy.boxTitle || port.backedBy.cardTitle }) });
            wrap.appendChild(back);
        }

        // Manual mode's per-port pick: which socket backs THIS one. Sparse
        // by design - a blank port number clears the pick and the main
        // simply has no backup, because manual is explicit.
        const shape = card.redundancyShape;
        if (shape && !shape.forced && shape.mode === 'manual'
                && !card.backupFor && !port.backsUp) {
            const picked = (card.backupPorts || {})[String(port.number)] || null;
            const pick = document.createElement('div');
            pick.style.display = 'flex';
            pick.style.gap = '4px';
            pick.style.alignItems = 'center';
            pick.style.margin = '0 0 4px 0';
            const cap = document.createElement('span');
            cap.style.fontSize = '10px';
            cap.style.color = 'var(--ps-dim, #c0c0c0)';
            cap.textContent = _t('Backed by');
            pick.appendChild(cap);

            const cardSel = document.createElement('select');
            cardSel.dataset.lrdField =
                `processor-port-backup-card-${card.id}-${port.number}`;
            cardSel.style.flex = '1';
            cardSel.style.minWidth = '0';
            const own = document.createElement('option');
            own.value = card.id;
            // a card on a card-based processor by its name, else "Card 2"
            own.textContent = this.cardShortName(proc, card)
                || card.name || proc.name || card.deviceName;
            cardSel.appendChild(own);
            this._otherCards(card.id).forEach(({ proc: p, card: c }) => {
                const opt = document.createElement('option');
                opt.value = c.id;
                opt.textContent = this.cardShortName(p, c)
                    || c.name || p.name || c.deviceName;
                if (picked && picked.cardId === c.id) opt.selected = true;
                cardSel.appendChild(opt);
            });

            const portBox = document.createElement('input');
            portBox.type = 'number';
            portBox.min = '1';
            portBox.dataset.lrdField =
                `processor-port-backup-port-${card.id}-${port.number}`;
            portBox.style.width = '52px';
            portBox.placeholder = _t('port');
            portBox.value = picked ? String(picked.port) : '';
            portBox.title = _t('The port whose socket carries this one’s '
                + 'return. Blank means no backup.');

            // Through the same PUT the name boxes use - one route, one rule
            // about what a port edit is.
            const commit = () => {
                const value = parseInt(portBox.value, 10);
                const body = portBox.value.trim() === '' || !(value >= 1)
                    ? { backup: null }
                    : { backup: { cardId: cardSel.value, port: value } };
                // a locked screen's port keeps its backup, and its socket
                // is not taken as the backup of another
                const both = body.backup
                    ? [me, this.snakeMember({ kind: 'card', id: cardSel.value }, value)] : [me];
                if (this._portEditRefused(both, `The backup of ${this._snakeMemberWords(me)}`)) return;
                rename(body, 'Change Port Backup');
            };
            cardSel.addEventListener('change', commit);
            portBox.addEventListener('change', commit);
            pick.appendChild(cardSel);
            pick.appendChild(portBox);
            wrap.appendChild(pick);
        }

        wrap.appendChild(row);
        return wrap;
    }

    _dockRenderPower(host) {
        // A gone distro's sheets and folds go with it (_forgetDistroViews).
        if (typeof this._forgetDistroViews === 'function') this._forgetDistroViews();
        // The strip's warnings are collected DURING this render, from the
        // exact figures the chips and headers draw - a second derivation
        // could disagree with the surfaces it warns about.
        // (_renderDockChrome paints them after the body.)
        this._dockPowerWarnings = [];
        // A breaker larger than what it feeds (owner, 2026-11-11): read once
        // per render (breakerOverChecks), a red strip line each - never an
        // offer, never dismissed - and the circuit chips and distro headers
        // below wear OVER from the same reading.
        this._dockBreakerOver = typeof this.breakerOverChecks === 'function'
            ? this.breakerOverChecks() : [];
        this._dockBreakerOverKeys = new Set(this._dockBreakerOver.flatMap(g => g.keys));
        // A Soca two-fer's pair past its breaker's limit (app-soca-twofer.js):
        // read once, the chips and the distro headers wear OVER from it and
        // the distro's checks say it on the strip.
        this._dockTwoferOver = typeof this.twoferOverChecks === 'function'
            ? this.twoferOverChecks() : [];
        for (const text of this.breakerOverLines(this._dockBreakerOver)) {
            this._dockPowerWarnings.push({ text, breaker: true });
        }
        // A daisy chain of breakout boxes past its TRUE1 thru's rating
        // (units, and the XD's amps), and a box that
        // lost its power when its panel stopped starting or ending a run
        // (app-box-power.js): gold, warned, never refused.
        if (typeof this.boxPowerChainChecks === 'function') {
            for (const w of this.boxPowerChainChecks()) {
                this._dockPowerWarnings.push({ text: w.text, mild: true, boxChain: true });
            }
        }
        if (typeof this.boxPowerLost === 'function') {
            for (const x of this.boxPowerLost()) {
                this._dockPowerWarnings.push({ text: x.text, mild: true, boxLost: true });
            }
        }
        // Stamped before ANY early return, so the resize watcher always
        // compares against the pick this render actually saw.
        this._dockColPick = this._dockPickColCount();
        // A plan a POWER ERROR emptied gets the error told where the multis
        // would be - the story the retired soca panel used to tell. Every
        // legitimately-empty state stays silent (_socaPlanEmptyReason).
        const cur = this.currentLayer;
        if (cur && (cur.type || 'screen') === 'screen'
                && typeof this._socaPlanEmptyReason === 'function'
                && !(this.getSocaPlan(cur) || []).length) {
            const why = this._socaPlanEmptyReason(cur);
            if (why) {
                this._dockPowerWarnings.push({
                    text: _t('No circuits on {name}: {reason}', { name: cur.name, reason: why }),
                });
            }
        }
        // The services (app-services.js) lead the tray as one full-width
        // row of cards, above the distro columns; nothing for a show with
        // none.
        if (typeof this._dockRenderServices === 'function') {
            this._dockRenderServices(host);
        }
        const distros = this.getDistros ? this.getDistros() : [];
        if (!distros.length) {
            this._dockNote(host,
                _t('No distros. Press + Add distro above and its multis appear '
                + 'here to drag onto circuits.'));
            return;
        }
        // The roll-up's per-distro amps, read once for the headers' glance
        // bars - the roll-up's own figures, never re-summed here.
        const loads = typeof this.getDistroLoads === 'function'
            ? this.getDistroLoads() : [];
        // The distros deal into vertical COLUMNS (2026-08-30: a folded
        // distro in a flex-wrap row left a dead blank below its header,
        // because wrap rows are uniform-height). i % nCols keeps the deal
        // stable across re-renders - index-based, never height-based, so
        // units don't jump columns when loads change - and inside a
        // column the stack means the unit below a folded one slides
        // straight up. The COUNT is adaptive (same day, third pass: three
        // 380px floors cannot fit a 920px body, so the last column
        // WRAPPED below the stack and grew alone to the cap - "C2 ... is
        // not going to the right where it should"): as many columns as
        // the body's width genuinely holds, so every column keeps the
        // no-clip floor by construction and none ever wraps. The basis
        // is stamped inline to match; _wireDockColumnRedeal re-deals when
        // a resize crosses a count threshold (_dockColPick, stamped at
        // the top of this render, is the comparison point).
        const nCols = Math.max(1, Math.min(
            this._dockColPick, distros.length));
        const cols = [];
        for (let i = 0; i < nCols; i++) {
            const col = document.createElement('div');
            col.className = 'hw-dock-col';
            cols.push(col);
            host.appendChild(col);
        }
        distros.forEach((d, i) => {
            cols[i % nCols].appendChild(this._dockBuildDistro(
                d, loads.find(x => x.id === d.id)));
        });
        // Two multis on one distro wearing one name on two numbers is one
        // box on paper and two on the patch - a label problem, not a block,
        // so it warns amber. Deduped per (distro, name): the collision is
        // symmetric and one row saying both sides is one problem stated
        // once.
        const seen = new Set();
        for (const l of (this.project.layers || [])) {
            if ((l.type || 'screen') !== 'screen') continue;
            for (const rec of this._powerNaming(l).socas.values()) {
                if (!rec.distroId || !rec.name) continue;
                const collisions = this._socaNameCollisions(l, rec.index);
                if (!collisions.length) continue;
                const key = `${rec.distroId}|${rec.name}`;
                if (seen.has(key)) continue;
                seen.add(key);
                const d = distros.find(x => x.id === rec.distroId);
                const minNo = Math.min(rec.number,
                                       ...collisions.map(c => c.number));
                this._dockPowerWarnings.push({
                    mild: true,
                    text: d ? _t('{name} names two multis on {distro}: {places}. Same {type}? Pin both to No. {n}.',
                                 { name: rec.name, distro: this.distroLabel(d), n: minNo, places: this._dockMultiPlaces(l, rec, collisions),
                                   type: this.distroBoxType(d, rec.number).type.name })
                        : _t('{name} names two multis on one distro: {places}. Same one? Pin both to No. {n}.',
                             { name: rec.name, n: minNo, places: this._dockMultiPlaces(l, rec, collisions) }),
                });
            }
        }
        // One TYPED name on boxes of two or more distros (owner,
        // 2026-10-22: "Warn instead"): amber, asking for a rename. The
        // box's name field in the tray wears the same words.
        for (const dup of this._typedMultiNameDuplicates()) {
            this._dockPowerWarnings.push({ mild: true, text: this._typedMultiNameText(dup) });
        }
    }

    _dockBuildDistro(d, load) {
        const unit = document.createElement('div');
        // hw-dock-distro is presentation only: the density pass gives the
        // power units a wider no-clip floor than the data cards need.
        unit.className = 'hw-dock-unit hw-dock-distro';
        // The tray reads its stored order off these (drag-reorder).
        unit.dataset.lrdDistro = d.id;
        // The supply as the system names it (1.5): "120/208V·3φ",
        // "230V·1φ"; an old record its old "208V·1φ".
        const head = this._dockBuildHandle(
            { type: 'distro', distroId: d.id, title: this.distroLabel(d) },
            `distro-${d.id}`,
            '',
            this.distroSupplyText(d),
            _t('Drag onto a screen: its unassigned multis land on this distro. '
            + 'Drag along the tray to reorder.'),
            load && load.ratingA > 0 ? this._dockDistroGlance(d, load) : null);
        // The whole header bar is the distro's handle (owner pick C,
        // 2026-10-20): shaded, a bigger grip than the multi strips' own,
        // and a hint in its empty stretch while hovered. The controls on
        // it stay controls - the drag pickup skips them.
        head.classList.add('hw-dock-distro-head');
        // An over-loaded service is a strip question, not just a red bar.
        // The figure is the WORST LEG against the main's continuous limit
        // (1.5, bug fix 2; the limit 2026-10-18 - 80% of the rating on a
        // US system unless its main is 100% rated), and the strip names
        // the leg. An accepted overload reads amber and says so, with the
        // same figures.
        if (load && load.over) {
            // Over only with the distros fed thru it (owner, 2026-11-11):
            // the line says the combined figure its power in carries.
            const thru = load.thru && load.thru.over ? load.thru : null;
            const worst = thru ? thru.worstLeg : load.worstLeg;
            const leg = (thru ? thru.legs : load.legs) && worst
                ? _t('worst leg {leg}', { leg: this.distroLegLabel(d, worst) }) : '';
            const rule = this.distroMainLimit(d);
            const note = this.distroMainLimitNote(rule);
            const amps = thru ? thru.amps : load.amps;
            const pct = load.ratingA > 0 ? (amps / load.ratingA) * 100 : 0;
            const fig = (thru ? _t('{distro} with {names} thru it', { distro: this.distroLabel(d), names: thru.names.join(', ') })
                : this.distroLabel(d))
                + `${leg ? `, ${leg}` : ''} ${amps.toFixed(1)} A / `
                + `${+load.limitA.toFixed(1)} A`
                + (note ? ` (${_t('{note}, continuous', { note })})` : ` (${Math.round(pct)}%)`);
            // screens planned by average count at their average (owner,
            // 2026-12-17): the figure at max in the row's hover
            const maxText = typeof this.loadAtMaxText === 'function' ? this.loadAtMaxText(load, d) : '';
            if (load.overloadAccepted) {
                this._dockPowerWarnings.push({
                    mild: true, text: `${fig}: ${_t('over, accepted')}`,
                    ...(maxText ? { title: maxText } : {}),
                });
            } else {
                this._dockPowerWarnings.push({
                    text: `${fig}: ${_t('OVER')}`,
                    ...(maxText ? { title: maxText } : {}),
                    offer: {
                        label: _t('Accept overload'),
                        title: _t('Accept {distro}\'s overload: the error turns amber and reads accepted, the figures stay. '
                            + 'Uncheck it behind the distro\'s ⚙. One undoable step.', { distro: this.distroLabel(d) })
                            + (rule.us && !rule.main100
                                ? ` ${_t('If the main is 100% rated, check Main 100% rated behind the ⚙ instead.')}` : ''),
                        run: () => {
                            this.updateDistro(d.id, { overloadAccepted: true },
                                              'Accept Overload');
                            this.renderHardwareDock();
                        },
                    },
                });
            }
        }
        // The system's own checks (1.5): voltages it does not have, the
        // breaker and connector limits, powerCON XX at 208V, a paired
        // circuit patched twice, a multi past the face.
        for (const w of this.distroChecks(d)) this._dockPowerWarnings.push(w);
        // The power in's neutral (2026-11-11, app-neutral.js): red past its
        // rating, amber past 80% of it.
        for (const w of this.distroNeutralWarnings(d, load)) this._dockPowerWarnings.push(w);
        // Balance sits ON the header (legs never interact across services,
        // so each distro carries its own), and the electrical setup -
        // rating, voltage, phase, phasing, location, remove - lives behind
        // the ⚙. The name edits inline where the header reads it.
        // Order settled 2026-08-30, second pass: the figures read first,
        // the action sits with the gear - name · amps · bar · 208V·3φ ·
        // Balance · ⚙. (The first pass tried Balance ahead of the bar;
        // seeing it real, the user swapped it back.)
        let bal = null;
        if (this.distroLegNames(d).length >= 2) {
            bal = document.createElement('button');
            bal.className = 'btn hw-dock-btn';
            bal.textContent = _t('Balance');
            bal.dataset.lrdField = `distro-balance-${d.id}`;
            bal.title = _t('Balance legs. Searches which set of six breakers '
                + 'each partly-filled multi on THIS distro should land on. '
                + 'A full multi balances itself, so only short ones move. '
                + 'Nothing changes until you accept it.');
            bal.addEventListener('click', (e) => {
                e.stopPropagation();
                this.showBalanceDialog(d.id);
            });
        }
        this._dockHeadAugment(head, {
            name: {
                value: d.name,
                placeholder: _t('distro'),
                key: `distro-name-${d.id}`,
                title: _t('Name this power source. Multis on it follow the '
                    + 'name: a distro named SL feeds SL1, SL2.'),
                onCommit: (val) => {
                    this.updateDistro(d.id, { name: val });
                    this._restateNaming();
                },
            },
            gear: {
                id: `distro-${d.id}`,
                title: _t('Configure this distro: rating, voltage, phase, '
                    + 'phasing, location, remove.'),
                build: () => {
                    const raw = this.getDistros().find(x => x.id === d.id);
                    return raw ? this._buildDistroGearContent(raw) : null;
                },
            },
        });
        // Two distros of one name read "-1", "-2" everywhere (distroLabel,
        // 2026-10-22): the name field keeps the name as typed, and the
        // suffix this distro reads by rides beside it.
        const label = this.distroLabel(d);
        const typed = String(d.name || '').trim();
        const nameField = head.querySelector(`[data-lrd-field="distro-name-${d.id}"]`);
        if (nameField && typed && label !== typed && label.startsWith(typed)) {
            const tag = document.createElement('span');
            tag.className = 'hw-dock-distro-suffix';
            tag.dataset.lrdDistroSuffix = d.id;
            tag.textContent = label.slice(typed.length);
            tag.style.color = 'var(--ps-faint, #969696)';
            tag.title = _t('Another distro is also named {name}: this one reads {label} on the '
                + 'map, the pull sheet and the binder, and its boxes and circuits follow it. '
                + 'Rename one to drop the suffix.', { name: typed, label });
            nameField.insertAdjacentElement('afterend', tag);
        }
        // The voltage tag, Balance and the gear ride as ONE group at the
        // header's end: in a narrow tray the header wraps and the group
        // drops to a second line whole, right-aligned, so Balance is never
        // cut short and the gear is never pushed out of reach.
        const acts = document.createElement('span');
        acts.className = 'hw-dock-head-acts';
        const info = head.querySelector(':scope > .hw-dock-unit-info');
        const gearBtn = head.querySelector(':scope > .hw-dock-gear');
        // the distro's ≡ (its cable list, _dockBuildDistroList) rides
        // before the gear, where the processor's ≡ rides on its strip
        const listBtn = this._dockBuildDistroListButton(d);
        [info, bal, listBtn, gearBtn].forEach(el => { if (el) acts.appendChild(el); });
        // The hint fills the free stretch before the group and shows only
        // where it fits whole (style.css); its words ride an attribute, so
        // the header's own text stays the name and the figures.
        const cue = document.createElement('span');
        cue.className = 'hw-dock-dragcue';
        cue.setAttribute('aria-hidden', 'true');
        const cueText = document.createElement('i');
        cueText.dataset.cue = _t('Drag onto a screen');
        cue.appendChild(cueText);
        head.appendChild(cue);
        head.appendChild(acts);
        unit.appendChild(head);
        // The LEGS line rides between the header and the foldable body, so
        // a folded distro still reads its balance at a glance - the
        // sidebar's folded-glance bars generalized to an always-on line.
        const legs = this._dockDistroLegsLine(load);
        if (legs) {
            // the legs at max, where screens planned by average count at
            // their average (owner, 2026-12-17)
            const atMax = typeof this.loadLegsAtMaxText === 'function' ? this.loadLegsAtMaxText(load, d) : '';
            if (atMax) legs.title += ` ${atMax}`;
            // the power in's neutral rides at the end of the line
            const n = this._dockNeutralChip(d, load);
            if (n) legs.appendChild(n);
            unit.appendChild(legs);
        }
        const thruLine = this._dockDistroThruLine(d, load);
        if (thruLine) unit.appendChild(thruLine);
        // The OUTPUTS row rides under LEGS, but it FOLDS with the card
        // (owner, 2026-10-30: "When you minimize distro, we do not need to
        // see the multi and l2130 stuff that you can drag since it is
        // minimized"). It stays where it sits, between LEGS and the body,
        // and .lrd-sec-folds hides it with the body (style.css), so a
        // folded card offers no plug chip to drag or tab to.
        // The distro's cable list, open: under the strip and its lines,
        // above the outputs and multis, outside every fold (the
        // processor's list's seat). Its rows are what the multis below
        // draw, so the slot is filled once they are built
        // (_dockFinishDistro); the render collects them meanwhile.
        const listSlot = this._distroListOpen(d.id) ? document.createElement('div') : null;
        if (listSlot) unit.appendChild(listSlot);
        this._dockDistroListParts = listSlot ? [] : null;
        const outs = this._dockDistroOutputsRow(d);
        if (outs) {
            outs.classList.add('lrd-sec-folds');
            unit.appendChild(outs);
        }
        const body = this._dockSectionBody(unit, head,
                                           `hwdock-distro-${d.id}`);

        // The multis a distro offers are demand-driven, the same unbounded
        // rule the old number select used: every occupied or pinned number,
        // plus exactly one spare on the end, so there is always a free box
        // to drag and never a wall of empty ones. Each multi is a bounded
        // SECTION of its distro - the data side's box grammar - holding its
        // six tails as individually draggable circuit chips.
        const inUse = this._distroMultiNumbers(d.id);
        // A distro with a FACE (1.5) shows its face: every output its rows
        // put on it, used or not - a multi row as one section per
        // connector, a direct row as ONE section holding a chip per output.
        // A number in use past the face follows, flagged by the strip.
        const face = this.distroFace(d);
        // A Soca two-fer (app-soca-twofer.js) shows in its output's place
        // as one pair, its two legs inside; its leg B is no number of its
        // own on the face.
        const twofer = (n) => typeof this.twoferOf === 'function' && this.twoferOf(d, n);
        const legB = (n) => typeof this.isTwoferLegBNumber === 'function' && this.isTwoferLegBNumber(n)
            && twofer(n);
        const boxOrPair = (n) => (twofer(n) ? this._dockBuildTwofer(d, n, inUse)
            : this._dockBuildMulti(d, n, inUse.get(n) || []));
        if (face) {
            for (const r of face.rows) {
                const info = face.rowInfo.get(r.id);
                if (info.conn.kind === 'direct') {
                    body.appendChild(this._dockBuildDirectRow(d, info, inUse));
                } else {
                    info.boxes.forEach(b => body.appendChild(boxOrPair(b.number)));
                }
            }
            [...inUse.keys()].filter(n => n > face.boxes.length && !legB(n)).sort((a, b) => a - b)
                .forEach(n => body.appendChild(this._dockBuildMulti(d, n, inUse.get(n))));
            return this._dockFinishDistro(d, unit, listSlot);
        }
        const own = [...inUse.keys()].filter(n => !legB(n));
        const pairs = typeof this.distroTwoferOutputs === 'function' ? this.distroTwoferOutputs(d) : [];
        const maxN = Math.max(0, ...own.filter(n => !this.isTwoferLegBNumber || !this.isTwoferLegBNumber(n)),
                              ...pairs) + 1;
        for (let n = 1; n <= maxN; n++) body.appendChild(boxOrPair(n));
        // a leg B whose splitter is gone still shows, past the rest
        own.filter(n => n > maxN).sort((a, b) => a - b)
            .forEach(n => body.appendChild(this._dockBuildMulti(d, n, inUse.get(n))));
        return this._dockFinishDistro(d, unit, listSlot);
    }

    // The distro's open cable list goes in its slot, from what the
    // multis, direct rows and two-fers just drew.
    _dockFinishDistro(d, unit, listSlot) {
        const parts = this._dockDistroListParts || [];
        this._dockDistroListParts = null;
        if (listSlot) listSlot.replaceWith(this._dockBuildDistroList(d, parts));
        return unit;
    }

    // One DIRECT row of a face (1.5): one section, the row's plug as its
    // handle ("True1 208V × 6"), a chip per output - each one circuit with
    // its own cable from the distro to the screen. A chip drags as that
    // output (the tail drop: the circuit it lands on goes on it, pinned);
    // clicked, it edits the circuit's label and the cable's length.
    _dockBuildDirectRow(d, info, inUse) {
        const sec = document.createElement('div');
        sec.className = 'hw-dock-box hw-dock-multi hw-dock-direct';
        const type = this.faceBoxType(d, info.boxes[0]);
        const name = this.distroLabel(d);
        let used = 0;
        let amps = 0;
        const perBox = info.boxes.map(box => {
            const holders = [];
            for (const m of (inUse.get(box.number) || [])) {
                const l = (this.project.layers || []).find(x => x.id === m.layerId);
                const s = l ? this.getSocaPlan(l).find(x => x.soca === m.soca) : null;
                if (!s) continue;
                const capA = this.circuitCapacity(l).amps;
                s.legs.forEach(leg => holders.push({
                    who: l.name, layerId: l.id, circuit: leg.circuit, label: leg.label,
                    amps: leg.amps, ampsAvg: leg.ampsAvg, capA, soca: m.soca, length: s.length || null,
                    ...(leg.readsAvg ? { readsAvg: true, breakerA: leg.breakerA } : {}),
                }));
            }
            // (a breakout box fed straight off it is on it too)
            const fed = typeof this.boxPowerOnOutput === 'function' ? this.boxPowerOnOutput(d, box.number) : [];
            if (holders.length || fed.length) used += 1;
            amps += holders.reduce((t, h) => t + (h.amps || 0), 0) + fed.reduce((t, f) => t + f.amps, 0);
            return { box, holders, fed };
        });
        if (this._dockDistroListParts && used) {
            this._dockDistroListParts.push({
                kind: 'direct', rowId: info.row.id, perBox,
                heading: `${type.name} × ${info.row.count}`,
            });
        }
        const about = { n: info.row.count, type: type.name, distro: name };
        const tip = info.row.pairedWith
            ? _t('{n} × {type} on {distro}, one circuit each with its own cable to the screen · paired with {row}, the same circuits. '
                + 'Drag the row onto a screen: its first free output takes the screen\'s next unassigned circuit. '
                + 'Drag one chip onto a circuit to land that circuit on that output.',
                { ...about, row: this._faceRowSummary(d, info.row.pairedWith) })
            : _t('{n} × {type} on {distro}, one circuit each with its own cable to the screen. '
                + 'Drag the row onto a screen: its first free output takes the screen\'s next unassigned circuit. '
                + 'Drag one chip onto a circuit to land that circuit on that output.', about);
        const head = this._dockBuildHandle(
            { type: 'plug', distroId: d.id, output: type.id, title: `${name} · ${type.name}` },
            `drow-${d.id}-${info.row.id}`,
            `${type.name} × ${info.row.count}`,
            `${_t('{used}/{total} used', { used, total: info.row.count })} · ${amps.toFixed(1)} A`,
            tip,
            { frac: info.row.count ? used / info.row.count : 0, over: false,
              text: `${used}/${info.row.count}` });
        sec.appendChild(head);
        const body = this._dockSectionBody(sec, head, `hwdock-drow-${d.id}-${info.row.id}`);
        const grid = document.createElement('div');
        grid.className = 'lrd-tile-grid hw-dock-grid';
        perBox.forEach(({ box, holders }) => {
            grid.appendChild(this._dockBuildDirectChip(d, box, type, holders));
        });
        body.appendChild(grid);
        return sec;
    }

    // "4 × Socapex" - a row as the popover and the paperwork name it.
    _faceRowSummary(d, rowId) {
        const face = this.distroFace(d);
        const info = face && face.rowInfo.get(rowId);
        if (!info) return _t('another row');
        return `${info.row.count} × ${this.faceBoxType(d, info.boxes[0]).name}`;
    }

    // One direct output as a chip: the circuit chip's grammar with the
    // OUTPUT's number on its face (the number its circuit is named by) and
    // the cable in its corner the way the map, the pull sheet and the
    // binder say it - its type outlet to panel ("Edison → powerCON",
    // directCableType) and its length from the direct-output stock; its
    // editor carries the circuit's label and the cable length (the
    // output's home run, in the show's unit).
    _dockBuildDirectChip(d, box, type, holders) {
        const tile = this._dockBuildCircuitChip(d, box.number, 1, holders);
        const num = tile.querySelector('.lrd-tile-line span');
        if (num) num.textContent = String(box.number);
        const face = tile.querySelector('.lrd-tile-face');
        const top = tile.querySelector('.lrd-tile-line');
        const layerOf = (h) => (this.project.layers || []).find(x => x.id === h.layerId) || null;
        const cables = holders.map(h => {
            const l = layerOf(h);
            const one = l ? this.directCircuitCable(l, h.circuit) : null;
            if (one) return one.text;
            const v = this.parseCableLength(h.length);
            return v === null ? null : this.cableText(v, this.directCableType(type.cable, l), 'direct');
        }).filter(Boolean);
        if (cables.length && top && !top.querySelector('.hw-dock-chip-cable')) {
            top.classList.add('lrd-tile-line-cable');
            const corner = document.createElement('span');
            corner.className = 'hw-dock-chip-cable';
            corner.textContent = cables.join(' / ');
            top.appendChild(corner);
        }
        if (face) {
            face.title = `${_t('{box}: {type}, one circuit.', { box: this.distroBoxName(d, box.number), type: type.name })} ${face.title}`;
        }
        const editor = tile.querySelector('.lrd-tile-body');
        if (editor) {
            holders.forEach(h => {
                const l = layerOf(h);
                if (!l) return;
                const tip = _t('The cable from {box} to {screen}, in {unit}. It goes on the pull sheet as {cable}.',
                               { box: this.distroBoxName(d, box.number), screen: l.name, unit: this.cableUnitWord(),
                                 cable: this.directCableType(type.cable, l) })
                    + this.cableStockHint((l.powerSocaLengths || {})[h.soca], 'direct');
                const cell = this._buildPortNameField(
                    _t('Cable ({unit})', { unit: this.cableUnitAbbr() }), `direct-length-${l.id}-${h.soca}`,
                    (l.powerSocaLengths || {})[h.soca] || '',
                    this.cableUnit() === 'm' ? '10' : '25', false,
                    { named: tip, unnamed: tip },
                    (val) => this.setSocaLength(l, h.soca, val));
                cell.classList.add('hw-dock-direct-len');
                editor.appendChild(cell);
            });
        }
        return tile;
    }

    // The distro header's glance (_dockBuildHandle): the busiest leg over
    // the main's continuous limit - "87.1/80 A" - then where the limit
    // came from when it is not the rating ("80% of 100 A"), then the flag
    // when the leg is past it: red OVER, or amber "OVER · accepted". The
    // three are spans of their own so a narrow tray wraps between them,
    // never inside a figure. The bar fills against the rating (the real
    // figure) and wears the flag's color.
    _dockDistroGlance(d, load) {
        const rule = this.distroMainLimit(d);
        const limit = load.limitA > 0 ? load.limitA : load.ratingA;
        const note = this.distroMainLimitNote(rule);
        const extra = [];
        if (note) extra.push({ cls: 'hw-dock-unit-lim', text: `· ${note}` });
        // A distro others are fed thru reads what its power in carries:
        // its own load and theirs (owner, 2026-11-11, getDistroLoads thru).
        const thru = load.thru || null;
        const amps = thru ? thru.amps : load.amps;
        if (load.over) {
            extra.push(load.overloadAccepted
                ? { cls: 'hw-dock-unit-flag hw-dock-unit-flag-ok', text: `${_t('OVER')} · ${_t('accepted')}`,
                    title: _t('Overload accepted. Uncheck it behind the ⚙.') }
                : { cls: 'hw-dock-unit-flag', text: _t('OVER'), over: true,
                    title: thru && thru.over
                        ? _t('With {names} powered thru it, the busiest leg is past the limit.', { names: thru.names.join(', ') })
                        : _t('The busiest leg is past the limit.') });
        }
        // A breaker larger than what it feeds on one of its circuits: a red
        // OVER of its own, never amber, never accepted (owner, 2026-11-11).
        const brk = (this._dockBreakerOver || []).filter(g => g.distro && g.distro.id === d.id);
        if (brk.length && !(load.over && !load.overloadAccepted)) {
            extra.push({ cls: 'hw-dock-unit-flag', text: _t('OVER'), over: true, data: { lrdBreakerOver: d.id },
                         title: brk.map(g => g.text).join(' ') });
        } else if (brk.length) {
            const flag = extra[extra.length - 1];
            flag.title = `${flag.title} ${brk.map(g => g.text).join(' ')}`;
            flag.data = { lrdBreakerOverToo: d.id };
        }
        // A Soca two-fer's pair past its breaker's limit: the same red OVER.
        const tw = (this._dockTwoferOver || []).filter(r => r.distro && r.distro.id === d.id);
        if (tw.length) {
            const flag = extra.find(x => x.over);
            if (flag) {
                flag.title = `${flag.title || ''} ${tw.map(r => r.text).join(' ')}`.trim();
            } else {
                extra.push({ cls: 'hw-dock-unit-flag', text: _t('OVER'), over: true, data: { lrdTwoferOver: d.id },
                             title: tw.map(r => r.text).join(' ') });
            }
        }
        return {
            frac: amps / load.ratingA,
            over: !!load.over && !load.overloadAccepted,
            accepted: !!load.over && !!load.overloadAccepted,
            useClass: load.over
                ? (load.overloadAccepted ? 'hw-dock-unit-use-accepted' : 'hw-dock-unit-use-over')
                : '',
            text: `${amps.toFixed(1)}/${+limit.toFixed(1)} A`,
            title: (thru ? `${_t('{distro}\'s own busiest leg is {own} A; with {names} powered thru it, its power in carries {amps} A.',
                                 { distro: this.distroLabel(d), own: load.amps.toFixed(1), names: thru.names.join(', '),
                                   amps: amps.toFixed(1) })} ` : '')
                + (note ? _t('Busiest leg {amps} A of a {limit} A limit, {note}: a show load is continuous, and a standard main '
                        + 'carries 80% of its rating continuously. Check Main 100% rated behind the ⚙ if it is.',
                        { amps: amps.toFixed(1), limit: +limit.toFixed(1), note })
                    : rule.main100 ? _t('Busiest leg {amps} A of a {limit} A limit, the main is 100% rated.',
                                        { amps: amps.toFixed(1), limit: +limit.toFixed(1) })
                        : _t('Busiest leg {amps} A of a {limit} A limit, the rating.',
                             { amps: amps.toFixed(1), limit: +limit.toFixed(1) }))
                // the figure at max where screens planned by average count
                // at their average (owner, 2026-12-17): no mark, the max here
                + (typeof this.loadAtMaxText === 'function' && this.loadAtMaxText(load, d)
                    ? ` ${this.loadAtMaxText(load, d)}` : ''),
            extra,
        };
    }

    // The slim LEGS line under a 3-phase distro's header: per-leg amps with
    // a mini meter each and the NEMA-style imbalance figure - the roll-up's
    // own numbers (getDistroLoads), never re-summed. Null where there is
    // nothing to say (single phase, or no load record yet).
    _dockDistroLegsLine(load) {
        if (!load || !load.legs) return null;
        const row = document.createElement('div');
        row.className = 'hw-dock-legs';
        row.title = _t('Leg loading. Per-leg current is a phasor sum: '
            + 'line-to-line circuits sit 30 degrees off each leg\'s '
            + 'line-to-neutral reference, so they are not simply added. '
            + 'Imbalance is NEMA-style: max deviation from the average.');
        const tone = load.imbalancePct > 20 ? 'hw-dock-legs-bad'
            : load.imbalancePct > 10 ? 'hw-dock-legs-warn' : '';
        if (tone) row.classList.add(tone);
        const cap = document.createElement('span');
        cap.className = 'hw-dock-legs-cap';
        cap.textContent = _t('LEGS');
        row.appendChild(cap);
        const names = load.legs.names || ['X', 'Y', 'Z'];
        const labels = load.legs.labels || names;
        names.forEach((k, i) => {
            const amps = document.createElement('span');
            amps.textContent = `${labels[i]} ${load.legs[k].amps.toFixed(0)}A`;
            row.appendChild(amps);
            const bar = document.createElement('span');
            bar.className = 'hw-dock-legbar';
            const meat = document.createElement('i');
            // a leg past the main's limit wears the header's flag color
            if (load.legs[k].over) {
                meat.className = load.overloadAccepted
                    ? 'hw-dock-bar-accepted' : 'hw-dock-bar-over';
            }
            meat.style.width =
                `${Math.min(100, Math.round(load.legs[k].pct))}%`;
            bar.appendChild(meat);
            row.appendChild(bar);
        });
        const im = document.createElement('span');
        im.textContent = load.imbalancePct > 1
            ? `±${Math.round(load.imbalancePct)}%` : _tc('even', 'balanced legs');
        row.appendChild(im);
        return row;
    }

    // The THRU line under LEGS (owner, 2026-11-11): what this distro's
    // power in carries with the distros fed thru it, in plain words - "Feeds
    // D2: 99.9 A per leg on an 80 A limit" - red past the limit (amber
    // once the overload is accepted). Null for a distro nothing is fed thru.
    _dockDistroThruLine(d, load) {
        if (!load || !load.thru || typeof this.distroThruText !== 'function') return null;
        const row = document.createElement('div');
        row.className = 'hw-dock-thru';
        row.dataset.lrdThru = d.id;
        row.textContent = this.distroThruText(load);
        const atMax = typeof this.loadAtMaxText === 'function' ? this.loadAtMaxText(load, d) : '';
        row.title = _t('{distro}\'s own load plus every distro powered thru it, leg by leg: '
            + 'its power in and its input carry all of it.', { distro: this.distroLabel(d) }) + (atMax ? ` ${atMax}` : '');
        if (load.thru.over) {
            row.classList.add(load.overloadAccepted ? 'hw-dock-thru-accepted' : 'hw-dock-thru-over');
            row.dataset.lrdThruOver = '1';
        }
        return row;
    }

    // The slim OUTPUTS line under LEGS (user pick A, 2026-08-31): one plug
    // chip per connector type the distro offers, each a drag handle for
    // "one box of this type from this distro". The chips read as what
    // comes off this service, right where its legs are read. Absent when
    // the distro offers nothing - the whole-distro drag on the header and
    // the per-multi / per-circuit drags below stay either way; the plug
    // chip is a third handle, not a replacement.
    _dockDistroOutputsRow(d) {
        const face = this.distroFace(d);
        if (face) return this._dockFaceOutputsRow(d, face);
        const types = this.distroOutputs(d);
        if (!types.length) return null;
        const { row, chips } = this._dockOutputsShell();
        const name = this.distroLabel(d);
        types.forEach(t => {
            const chip = this._plugChip(t);
            chip.title = this._dockAnText(t.name, {
                a: _tk('{type} from {distro}. Drag onto a screen: the next free multi on {distro} lands on the screen\'s next '
                    + 'unassigned circuits as a {type}. The circuits it would feed light up under the cursor, and the {type} '
                    + 'that lands wears its type chip. Refused, with the reason, when the screen\'s breakout does not take a {type}.'),
                an: _tk('{type} from {distro}. Drag onto a screen: the next free multi on {distro} lands on the screen\'s next '
                    + 'unassigned circuits as an {type}. The circuits it would feed light up under the cursor, and the {type} '
                    + 'that lands wears its type chip. Refused, with the reason, when the screen\'s breakout does not take an {type}.'),
            }, { type: t.name, distro: name });
            this._dockWireDraggable(chip, {
                type: 'plug', distroId: d.id, output: t.id,
                title: `${name} · ${t.name}`,
            }, `plug-${d.id}-${t.id}`);
            chips.appendChild(chip);
        });
        return row;
    }

    // The OUTPUTS row's frame: the caption, then the chips in a column of
    // their own beside it (owner pick A, 2026-10-20: "one chip per type"),
    // so a second line of chips wraps under the first chip, never under
    // the caption.
    _dockOutputsShell() {
        const row = document.createElement('div');
        row.className = 'hw-dock-outputs';
        const cap = document.createElement('span');
        cap.className = 'hw-dock-outputs-cap';
        cap.textContent = _t('OUTPUTS');
        row.appendChild(cap);
        const chips = document.createElement('div');
        chips.className = 'hw-dock-outputs-chips';
        row.appendChild(chips);
        return { row, chips };
    }

    // The OUTPUTS line of a distro with a face (1.5): one plug chip per
    // connector TYPE - its connector, its name and how many the face has
    // of it, every row of that type summed (owner pick A, 2026-10-20: three
    // one-Socapex rows read "Socapex 208V × 3", not three chips of "× 1").
    // Each chip is a drag handle for "the next free one of these", on
    // whichever row it sits (_plugGate reads the chip's `group`). Paired
    // rows keep a chip of their own that says so: their outputs are the
    // same circuits as another row's, not more of them.
    _dockFaceOutputsRow(d, face) {
        const { row, chips } = this._dockOutputsShell();
        const name = this.distroLabel(d);
        const groups = new Map();
        for (const r of face.rows) {
            const info = face.rowInfo.get(r.id);
            const t = this.faceBoxType(d, info.boxes[0]);
            const key = `${t.name}|${r.pairedWith ? 'paired' : ''}`;
            if (!groups.has(key)) groups.set(key, { t, infos: [] });
            groups.get(key).infos.push(info);
        }
        for (const { t, infos } of groups.values()) {
            const count = infos.reduce((n, info) => n + info.row.count, 0);
            const free = infos.reduce((n, info) => n + this.faceRowFreeBoxes(d, info).length, 0);
            const paired = infos.filter(info => info.row.pairedWith)
                .map(info => this._faceRowSummary(d, info.row.pairedWith));
            const chip = this._plugChip(Object.assign({}, t, {
                sub: `× ${count}${paired.length ? ` · ${_t('paired')}` : ''}`,
            }));
            const about = { n: count, type: t.name, distro: name, free };
            chip.title = (paired.length
                ? _t('{n} × {type} on {distro}, {free} free, paired with {rows} (the same circuits).',
                     { ...about, rows: this._dockAndText([...new Set(paired)]) })
                : _t('{n} × {type} on {distro}, {free} free.', about))
                + ` ${t.kind === 'direct'
                    ? _t('Drag onto a screen: the next free {type} takes the screen\'s next unassigned circuit. '
                        + 'Refused, with the reason, when the screen cannot run on it.', about)
                    : _t('Drag onto a screen: the next free {type} takes the screen\'s next unassigned multi. '
                        + 'Refused, with the reason, when the screen cannot run on it.', about)}`;
            const group = infos.map(info => `face:${info.row.id}`);
            this._dockWireDraggable(chip, {
                type: 'plug', distroId: d.id, output: t.id, group,
                title: `${name} · ${t.name}`,
            }, `plug-${d.id}-${t.id}`);
            chips.appendChild(chip);
        }
        return row;
    }

    // One plug chip: the connector's face, its plain name, and (full size)
    // what it breaks out to. The same element rides the drag as the ghost.
    _plugChip(t, mini) {
        const el = document.createElement('span');
        el.className = 'hw-dock-plug' + (mini ? ' hw-dock-plug-mini' : '');
        el.appendChild(this.plugGlyph(t.glyph));
        const txt = document.createElement('span');
        txt.className = 'hw-dock-plug-t';
        const b = document.createElement('b');
        b.textContent = t.name;
        txt.appendChild(b);
        if (!mini) {
            const sub = document.createElement('small');
            sub.textContent = t.sub;
            txt.appendChild(sub);
        }
        el.appendChild(txt);
        return el;
    }

    // One multi as one bounded section: header = the whole-multi drag
    // handle (the old slot chip's payload and drop matrix, untouched), body
    // = six circuit chips in the port-chip register, each the tray's finest
    // drag ("power should look more like the data bars - i have to be able
    // to drag individual circuits, not just the whole multi").
    _dockBuildMulti(d, n, members) {
        const sec = document.createElement('div');
        sec.className = 'hw-dock-box hw-dock-multi';

        // Which circuit holds each tail, WITH the plan's own leg figures:
        // getSocaPlan is the one authority for a leg's tail, label and amps
        // (report table, breaker stickers and brackets all read it), so the
        // chips can never disagree with the paperwork. Circuit capacity is
        // the owner screen's amps-per-circuit figure - the same
        // circuitCapacity the plan's own circuits were sized against (80%
        // of the breaker on a US screen).
        const byTail = new Map();   // tail 1..size -> [{who, label, amps, capA}]
        const memberRecs = [];      // {layer, m, s} - the header's inline fields
        let legs = 0;
        let boxAmps = 0;
        let capA = 0;               // smallest member figure: the honest bound
        // The box IS a connector type (distroBoxType, the one resolver):
        // stored on the distro by its chip or by the drop that made the
        // box, else read off its occupants' breakout (the smallest member
        // figure when they disagree, matching _resolveSharedSocas), else
        // the first type the distro offers. Its fan and its feed rating
        // follow the type exactly - six circuits on a soca, three on an
        // L21-30 at 30 A per leg - so a spare box typed L21-30 wears three
        // chips before anything lands on it.
        const typeInfo = this.distroBoxType(d, n, members);
        const boxType = typeInfo.type;
        const boxSize = boxType.boxSize;
        const feedLegA = boxType.feedLegA || 0;   // L21-30: per-leg rating
        members.forEach(m => {
            const l = (this.project.layers || []).find(x => x.id === m.layerId);
            if (!l) return;
            const s = this.getSocaPlan(l).find(x => x.soca === m.soca);
            memberRecs.push({ layer: l, m, s });
            if (s) {
                // a multi on its own source (a screen fed from several
                // kinds) is held to that source's circuit, and its chips
                // say which source it is
                const a = s.spec ? this.specUsableA(s.spec, this.circuitCapacity(l).pct)
                    : this.circuitCapacity(l).amps;
                const src = s.spec ? this.powerSpecText(s.spec) : '';
                if (a > 0) capA = capA > 0 ? Math.min(capA, a) : a;
                s.legs.forEach(leg => {
                    const list = byTail.get(leg.leg) || [];
                    list.push({ who: l.name, layerId: l.id,
                                circuit: leg.circuit, label: leg.label,
                                amps: leg.amps, ampsAvg: leg.ampsAvg, capA: a, src,
                                ...(leg.readsAvg ? { readsAvg: true, breakerA: leg.breakerA } : {}),
                                tiles: leg.tiles });
                    byTail.set(leg.leg, list);
                });
                boxAmps += s.amps;
            }
            legs += m.legs || 0;
        });
        // The breakout boxes fed straight off its circuits (app-box-power.js):
        // a circuit each, in use, its amps on the multi like any other's.
        const fed = typeof this.boxPowerOnOutput === 'function' ? this.boxPowerOnOutput(d, n) : [];
        const fedTails = new Set(fed.map(f => f.tail));
        boxAmps += fed.reduce((t, f) => t + f.amps, 0);
        const used = legs + fed.length;
        if (!(capA > 0) && fed.length) capA = this._dockBoxCircuitCapA(d, n);
        // What the whole box carries: each circuit at its own screen's limit
        // (owner, 2026-12-27: one breakout can feed screens at different
        // Amperages), a circuit no screen is on at the output's own.
        const spareA = capA > 0 ? (this._dockBoxCircuitCapA(d, n) || capA) : 0;
        const boxCapA = capA > 0 ? Array.from({ length: boxSize }, (_, i) => {
            const on = (byTail.get(i + 1) || []).map(h => h.capA).filter(a => a > 0);
            return on.length ? Math.min(...on) : spareA;
        }).reduce((t, a) => t + a, 0) : 0;
        const free = Array.from({ length: boxSize }, (_, i) => i + 1)
            .filter(t => !byTail.has(t) && !fedTails.has(t));
        const tailClash = [...byTail.values()].some(h => h.length > 1)
            || fed.some(f => byTail.has(f.tail));
        const overflow = legs > boxSize;
        if (overflow || tailClash) sec.classList.add('hw-dock-multi-clash');
        // The box's problems are strip questions too - the same states the
        // chips wear, said where a glance lands first.
        const boxName = this.distroBoxName(d, n);
        // Said in the distro checks' words (_boxOverflowText), naming a
        // hidden screen that still holds the box (round 7), and once: the
        // distro's checks, read first, already say it for a box a showing
        // screen is on. A box only hidden screens fill is on no paper, so
        // the strip leaves it out too (the chip still reddens).
        if (overflow) {
            const recs = memberRecs.map(r => ({ layer: r.layer, legs: r.m.legs,
                                                hidden: r.layer.visible === false }));
            const text = this._boxOverflowText({ where: boxName, size: boxSize,
                                                 type: boxType, members: recs });
            if (recs.some(r => !r.hidden)
                    && !this._dockPowerWarnings.some(w => w.text === text)) {
                this._dockPowerWarnings.push({ text });
            }
        }
        // A stored type that contradicts what is on the box - the screen's
        // breakout changed under a typed box, or the numbers shifted - is
        // said, never silently overridden: the stored type is paperwork.
        // The fix offered is the one the read-only chip cannot make.
        if (typeInfo.clash) {
            sec.classList.add('hw-dock-multi-clash');
            this._dockPowerWarnings.push({
                text: _t('{box} is typed {type} but holds {holds} circuits.',
                         { box: boxName, type: boxType.name, holds: typeInfo.implied.name }),
                offer: {
                    label: _t('Make it {type}', { type: typeInfo.implied.name }),
                    title: _t('Retype {box} to follow its circuits. One undoable step.', { box: boxName }),
                    run: () => {
                        this.setDistroBoxType(d.id, n, typeInfo.implied.id);
                        this.renderHardwareDock();
                    },
                },
            });
        }
        // An L21-30 box's feed is rated per leg (30 A), and the box's
        // circuits load the feed legs as phasors - the same math the
        // distro's own LEGS line runs, scoped to this one feed. The leg is
        // held to the main's continuous rule (2026-10-18): 80% of 30 A -
        // 24 A - on a US system unless the distro's main is 100% rated
        // (distroFeedLimit), and the strip says the limit the way the
        // main's does: "30.0 A / 24 A (80% of 30 A)". Over is a strip
        // question and reddens the box like any other clash.
        let feedOver = false;
        const feedRule = feedLegA > 0 && typeof this.distroFeedLimit === 'function'
            ? this.distroFeedLimit(d, feedLegA)
            : { ratingA: feedLegA, pct: 1, limitA: feedLegA, us: false, main100: false };
        const feedNote = typeof this.distroMainLimitNote === 'function' ? this.distroMainLimitNote(feedRule) : '';
        const feedLimitText = `${+feedRule.limitA.toFixed(2)} A`
            + (feedNote ? ` (${feedNote})` : (feedRule.main100 ? ` (${_t('100% rated main')})` : ''));
        if (feedLegA > 0 && (memberRecs.length || fed.length)
                && typeof this.boxFeedLegAmps === 'function') {
            const fl = this.boxFeedLegAmps(d, memberRecs.filter(r => r.s), n);
            const worst = Math.max(fl.X, fl.Y, fl.Z);
            if (worst > feedRule.limitA + 1e-9) {
                feedOver = true;
                sec.classList.add('hw-dock-multi-clash');
                this._dockPowerWarnings.push({
                    // "L21-30 leg", never "feed leg": the cable is named by
                    // its plug, and "feed" is retired display language
                    // (owner, 2026-11-02); one decimal, as every other
                    // line of the strip.
                    text: _t('{box}: L21-30 leg at {amps} A / {limit}, OVER',
                             { box: boxName, amps: worst.toFixed(1), limit: feedLimitText }),
                });
            }
        }
        byTail.forEach((list, t) => {
            if (list.length > 1) {
                this._dockPowerWarnings.push({
                    text: _t('{box} circuit {n} is claimed twice ({names}).',
                             { box: boxName, n: t, names: list.map(h => `${h.who} ${h.label}`).join(' + ') }),
                });
            }
        });

        // a Soca two-fer's leg by its own name ("SL2B"), never its number
        const legTw = typeof this.twoferOf === 'function' ? this.twoferOf(d, n) : null;
        const freeText = free.length ? _t('circuits {list} free', { list: this._fmtTails(free) }) : _t('no circuits free');
        const tip = [
            `${legTw ? _t('{box}, leg {leg} of the Soca two-fer', { box: boxName, leg: legTw.leg })
                : _t('{distro} multi {n}', { distro: this.distroLabel(d), n })}: ${
                members.length ? `${this._dockAndText(members.map(m => m.layerName))}, ${freeText}`
                    : (fed.length ? _t('circuits {list} free', { list: this._fmtTails(free) }) : _t('free'))}.`,
            ...fed.map(f => _t('Circuit {n} powers breakout box {boxes}, {amps} A.',
                               { n: f.tail, boxes: f.p.chain.map(e => this.boxPowerTitle(e.box)).join(' + '), amps: f.amps.toFixed(1) })),
            feedLegA > 0 ? _t('L21-30 feed, {limit} per leg.', { limit: feedLimitText }) : '',
            overflow ? this._dockAnText(boxType.name, boxSize === 1
                ? { a: _tk('OVERFLOW: more circuits than the one a {type} holds.'),
                    an: _tk('OVERFLOW: more circuits than the one an {type} holds.') }
                : boxSize === 3
                    ? { a: _tk('OVERFLOW: more circuits than the three a {type} holds.'),
                        an: _tk('OVERFLOW: more circuits than the three an {type} holds.') }
                    : { a: _tk('OVERFLOW: more circuits than the six a {type} holds.'),
                        an: _tk('OVERFLOW: more circuits than the six an {type} holds.') }, { type: boxType.name }) : '',
            typeInfo.faceBox && typeInfo.faceBox.paired
                ? _t('Paired with {row}, the same circuits; patch a circuit to one connector or the other.',
                     { row: this._faceRowSummary(d, typeInfo.faceBox.primaryRowId) }) : '',
            members.length
                ? _t('Drag onto a circuit to land that circuit\'s multi here: the first circuit takes the whole multi, a later circuit '
                    + 'splits it there and this {type} takes the rest; drag back onto this tray to unassign it.', { type: boxType.name })
                : _t('Drag onto a circuit to land that circuit\'s multi here: the first circuit takes the whole multi, a later circuit '
                    + 'splits it there and this {type} takes the rest.', { type: boxType.name }),
        ].filter(Boolean).join(' ');
        // A box with nothing on it drags AS ITS PLUG (2026-09-05: "when a
        // new Multi/group of circuits is where the port type should be
        // moved to"): the payload carries the type, and the drop resolves
        // through the plug gate - the same compatibility rule, refusal
        // and pill the OUTPUTS row's chips get - before the anchored-span
        // take decides which circuits. An occupied box carries no type on
        // its payload: its drop is the join/move it always was.
        const payload = {
            type: 'slot', distroId: d.id, number: n,
            title: this.distroBoxName(d, n),
        };
        if (!members.length) payload.output = boxType.id;
        const head = this._dockBuildHandle(
            payload,
            `slot-${d.id}-${n}`,
            memberRecs.length ? '' : this.distroBoxName(d, n),
            memberRecs.length || fed.length
                ? `${_tn('{n} circuit', '{n} circuits', used)} · `
                    + `${boxAmps.toFixed(1)} A`
                : _t('free'),
            tip,
            // The folded glance: tails used and the box's whole-fan load
            // against its circuits' capacity - red on overflow, a
            // twice-claimed tail or an over-rated L21-30 feed leg, the
            // same states the chips wear.
            {
                frac: boxCapA > 0 ? boxAmps / boxCapA : 0,
                over: overflow || tailClash || feedOver
                    || (boxCapA > 0 && boxAmps > boxCapA + 1e-9),
                text: `${boxSize - free.length}/${boxSize}`,
            });
        // An occupied box's header carries its NAME and home-run LENGTH
        // inline - the fields the retired soca tiles held, on the box they
        // describe. ONE pair regardless of member count (2026-08-30, user
        // screenshot of "SR1 [100ft] SR1 [100ft] SR1 [100ft]": a multi
        // shared by N screens is ONE physical box with ONE home run, so N
        // identical pairs were N-1 too many). The fields show the FIRST
        // member's stored values and every commit writes through to ALL
        // members as one undo entry, so disagreeing legacy values converge
        // on the first edit. Keys stay the first member's, so focus-restore
        // and the key-based lookups keep a stable anchor; the other
        // members' field keys simply no longer exist in the DOM.
        // The name's placeholder is the derived name (following the
        // distro), so an unnamed box still reads as its identity; typed
        // text stops following. The fields live on a LINE of their own
        // under the glance line (density pass, 2026-08-30) - still inside
        // the header, so the fold and the drag keep their scope.
        // The TYPE CHIP rides every box header after the name (user pick,
        // 2026-09-05: "Type chip on the spare box" - "or both places
        // rather", so the OUTPUTS row stays as the second way). On a box
        // with nothing on it the chip is the picker; on an occupied box it
        // reads what the occupants make it.
        // A Soca two-fer's legs are Socapex whatever lands on them.
        const onTwofer = typeof this.twoferOf === 'function' && !!this.twoferOf(d, n);
        const typeChip = this._dockBuildTypeChip(d, n, typeInfo,
                                                 !members.length && typeInfo.source !== 'face' && !onTwofer);
        if (!memberRecs.length) {
            const label = head.querySelector('.hw-dock-unit-name');
            head.insertBefore(typeChip, label ? label.nextSibling : null);
        }
        // (a multi whose screens are gone still lists the boxes it powers)
        if ((memberRecs.length || fed.length) && this._dockDistroListParts) {
            this._dockDistroListParts.push({
                kind: 'multi', n, boxSize, byTail, memberRecs,
                typeName: boxType.name, homeKind: this.pullHomeRunKind(boxType),
            });
        }
        if (memberRecs.length) {
            const namesRow = document.createElement('span');
            namesRow.className = 'hw-dock-names';
            const first = memberRecs[0];
            // A setter that refuses on every member (a typed length that is
            // no length, a locked screen) returns false and writes nothing,
            // so no entry is made for it.
            const writeThrough = (setter, action, val) => {
                const took = memberRecs.map(({ layer, m }) =>
                    setter.call(this, layer, m.soca, val, false));
                if (took.length && took.every(t => t === false)) return;
                this.updateLayers(memberRecs.map(r => r.layer), true, action);
            };
            const nameField = this._dockHeadName({
                value: (first.layer.powerSocaNames || {})[first.m.soca],
                placeholder: (first.s && first.s.name)
                    || this.distroBoxName(d, n),
                key: `power-soca-name-${first.layer.id}-${first.m.soca}`,
                title: _t('Name this multi by hand, and all screens sharing it '
                    + 'follow. Left blank it follows its distro '
                    + '(multis on a distro named SL are SL1, SL2), so '
                    + 'renaming the distro renames them all.'),
                onCommit: (val) => {
                    writeThrough(this.setSocaName, 'Rename Multi', val);
                    this._restateNaming();
                },
            });
            // A typed name another distro's box also wears: flagged amber
            // on the field, its title saying where (the strip says it too).
            const dup = this._typedMultiNameDuplicates().find(x =>
                x.boxes.some(b => b.distroId === d.id && b.number === Number(n)));
            if (dup) {
                nameField.dataset.lrdDupName = dup.name;
                nameField.style.color = '#ffb84d';
                nameField.style.boxShadow = 'inset 0 -2px 0 #e0a030';
                nameField.title = `${this._typedMultiNameText(dup)} ${nameField.title}`;
            }
            namesRow.appendChild(nameField);
            namesRow.appendChild(typeChip);
            const len = this._dockHeadName({
                value: (first.layer.powerSocaLengths || {})[first.m.soca]
                    || (first.s && first.s.length) || '',
                placeholder: this.cableUnit() === 'm' ? '30m' : '100ft',
                key: `power-soca-length-${first.layer.id}-${first.m.soca}`,
                title: _t('The home-run length of this {type}, one run for every screen sharing it. '
                    + 'It flows into the gear checklist and report.', { type: boxType.name })
                    + this.cableStockHint((first.layer.powerSocaLengths || {})[first.m.soca]
                        || (first.s && first.s.length), this.pullHomeRunKind(boxType)),
                onCommit: (val) => {
                    writeThrough(this.setSocaLength,
                                 'Set Multi Home Run', val);
                },
            });
            len.classList.add('hw-dock-name-len');
            namesRow.appendChild(len);
            // The cable sheet's switch (user pick, 2026-09-06, option B of
            // mocks/cables-mock.html: "Option B is the Best for
            // overall use case"): a small raised ≡ that flips the box
            // between its chips and one row per circuit with a length and
            // connector. A button, so the header's drag guard treats the
            // press as the control's gesture.
            namesRow.appendChild(this._dockBuildCableSheetButton(d, n));
            head.appendChild(namesRow);
        }
        sec.appendChild(head);
        // The sheet rides between the header and the foldable body - the
        // LEGS line's seat on a distro - so a folded box shows the sheet
        // it was asked for without its fold moving, and closing the sheet
        // hands back exactly the fold it found ("when i have the multi
        // collapsed and i open the cable size page and make changes and
        // close the page it uncollapses the multi" - user, 2026-09-06).
        // The fold is the user's; the sheet never touches it.
        const sheetUp = !!memberRecs.length && this._cableSheetOpen(d.id, n);
        if (sheetUp) {
            sec.classList.add('hw-dock-sheet-up');
            sec.appendChild(this._dockBuildCableSheet(
                d, n, boxSize, byTail));
        }
        const body = this._dockSectionBody(sec, head,
                                           `hwdock-multi-${d.id}-${n}`);
        if (sheetUp) return sec;
        const grid = document.createElement('div');
        grid.className = 'lrd-tile-grid hw-dock-grid';
        for (let t = 1; t <= boxSize; t++) {
            grid.appendChild(this._dockBuildCircuitChip(
                d, n, t, byTail.get(t) || []));
        }
        body.appendChild(grid);
        return sec;
    }

    // The box's type chip: the connector's face and plain name in the
    // plug chips' machined-tab register. `editable` (a box with no
    // members) makes it a button whose click cycles through the types the
    // distro offers - the same list the OUTPUTS row shows - and stores the
    // pick as ONE 'Set Multi Type' entry; a button, so the header's drag
    // guard treats the press as the chip's gesture, not a pickup. An
    // occupied box's chip is a plain span: the type follows what is on
    // the box and changes by clearing it. Keyed as a field so focus
    // survives the tray's rebuild after the click.
    _dockBuildTypeChip(d, n, info, editable) {
        const t = info.type;
        const el = document.createElement(editable ? 'button' : 'span');
        if (editable) el.type = 'button';
        el.className = 'hw-dock-typechip'
            + (editable ? '' : ' hw-dock-typechip-ro')
            + (info.clash ? ' hw-dock-typechip-clash' : '');
        el.dataset.lrdField = `distro-box-type-${d.id}-${n}`;
        el.appendChild(this.plugGlyph(t.glyph));
        const name = document.createElement('b');
        name.textContent = t.name;
        el.appendChild(name);
        const boxName = this.distroBoxName(d, n);
        if (editable) {
            const offered = this.distroOutputs(d);
            const list = offered.length ? offered : this.getDistroOutputTypes();
            el.title = this._dockAnText(t.name, {
                a: _tk('{box} is a {type}. Click to cycle: {list}. Drag it onto a circuit and it lands as a {type}; '
                    + 'refused, with the reason, when the screen\'s breakout does not take one.'),
                an: _tk('{box} is an {type}. Click to cycle: {list}. Drag it onto a circuit and it lands as an {type}; '
                    + 'refused, with the reason, when the screen\'s breakout does not take one.'),
            }, { box: boxName, type: t.name, list: list.map(x => x.name).join(' → ') });
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                const i = list.findIndex(x => x.id === t.id);
                const next = list[(i + 1) % list.length];
                this.setDistroBoxType(d.id, n, next.id);
                this.renderHardwareDock();
            });
        } else {
            el.title = info.clash
                ? _t('{box} is typed {type} but holds {holds} circuits. The strip offers the fix.',
                     { box: boxName, type: t.name, holds: info.implied.name })
                : this._dockAnText(t.name, {
                    a: _tk('{box} is a {type}. The type follows what is on it. Clear its circuits to change it.'),
                    an: _tk('{box} is an {type}. The type follows what is on it. Clear its circuits to change it.'),
                }, { box: boxName, type: t.name });
        }
        return el;
    }

    // One tail of the fan as one chip of its multi's grid, the data port
    // chip's register: tail number, the derived circuit label, the occupant
    // screen, the occupied/clash grounds - and the chip is the drag that
    // puts ONE circuit on THIS tail (the old pip's payload and semantics,
    // now on a chip a hand can find).
    _dockBuildCircuitChip(d, n, t, holders) {
        const tile = document.createElement('div');
        tile.className = 'lrd-tile hw-dock-tile';
        if (holders.length > 1) tile.classList.add('lrd-tile-clash');
        else if (holders.length) tile.classList.add('lrd-tile-occupied');

        const face = document.createElement('div');
        face.className = 'lrd-tile-face';
        const top = document.createElement('div');
        top.className = 'lrd-tile-line';
        const num = document.createElement('span');
        num.style.color = 'var(--ps-faint, #969696)';
        num.textContent = String(t);
        top.appendChild(num);
        if (holders.length) {
            const label = document.createElement('span');
            label.style.color = 'var(--ps-text, #f0f0f0)';
            top.appendChild(document.createTextNode(' '));
            label.textContent = holders.map(h => h.label).join(' / ');
            top.appendChild(label);
        }
        face.appendChild(top);
        const who = document.createElement('div');
        who.className = 'lrd-tile-line';
        if (!holders.length) {
            who.style.color = '#6a6a6a';
            who.textContent = _t('free');
        } else if (holders.length > 1) {
            who.style.color = '#d05a52';
            who.textContent = _t('clash');
        } else {
            who.style.color = 'var(--ps-dim, #c0c0c0)';
            // "WALL A · 120V Edison" on a screen fed from several kinds
            who.textContent = holders[0].src ? `${holders[0].who} · ${holders[0].src}` : holders[0].who;
        }
        face.appendChild(who);
        // A chip with a cable wears it small at the END of its top line
        // ("1 A-1 · 10' True1"), so the fact reads without opening the
        // sheet (2026-09-06, the mock's chip corner). In flow, not over
        // the line (2026-09-07: the corner sat on the label and neither
        // read): the line turns flex, the label ellipsizes, the length
        // never shortens (style.css .lrd-tile-line-cable); the bar row
        // under the chip stays clear. Nothing on a chip with none.
        // A circuit alone on a DIRECT output: its cable is the output's
        // one cable, written from the direct-output stock as the map and
        // the pull sheet write it (directCircuitCable).
        const cables = holders.map(h => {
            const l = (this.project.layers || []).find(x => x.id === h.layerId);
            return l ? (this.directCircuitCable(l, h.circuit) || this.powerCircuitCable(l, h.circuit)) : null;
        }).filter(Boolean);
        if (cables.length) {
            top.classList.add('lrd-tile-line-cable');
            const label = top.lastElementChild;
            if (label && label !== num) label.classList.add('lrd-tile-text');
            const corner = document.createElement('span');
            corner.className = 'hw-dock-chip-cable';
            corner.textContent = cables.map(c => c.text).join(' / ');
            top.appendChild(corner);
        }
        tile.appendChild(face);

        face.title = `${_t('Circuit {n}', { n: t })}: ${holders.length
            ? holders.map(h => `${h.who} ${h.label}${h.src ? ` (${h.src})` : ''}`).join(', ')
                + (holders.length > 1 ? ` (${_t('claimed twice')})` : '')
            : _t('free')}. ${holders.length
            ? _t('Drag onto a circuit to land that ONE circuit here; drag back onto this tray to clear it; click to edit its label.')
            : _t('Drag onto a circuit to land that ONE circuit here.')}`;

        // An occupied chip is the circuit's editor too, the port chips'
        // grammar: click (no movement) opens the label override in place -
        // the row the retired Circuit Labels list provided, now on the
        // chip it names. A free tail has no circuit to label, so it stays
        // a plain drag handle (_wireTiles skips editor-less tiles).
        if (holders.length) {
            tile.dataset.lrdTile = `ptail-${d.id}-${n}-${t}`;
            tile.dataset.lrdTileBox = `multi-${d.id}-${n}`;
            const editor = document.createElement('div');
            editor.className = 'lrd-tile-body';
            holders.forEach(h => {
                editor.appendChild(this._buildCircuitLabelField(h));
            });
            tile.appendChild(editor);
            if (this._tileOpenId(tile.dataset.lrdTileBox)
                    === tile.dataset.lrdTile) {
                tile.classList.add('lrd-tile-open');
            }
        }

        // The circuit's load against its capacity, the plan's own leg
        // figures (amps) over the owner screen's amps-per-circuit. A tail
        // two stored sets claim carries both loads against the smaller
        // figure - the honest reading of one breaker asked twice.
        // A breaker larger than what this circuit feeds (owner,
        // 2026-11-11): a red OVER on the chip, the strip line's words on it.
        const brk = holders.length && this._dockBreakerOverKeys
            ? (this._dockBreakerOver || []).filter(g => holders.some(h =>
                g.keys.includes(`${h.layerId}:${h.circuit}`))) : [];
        if (brk.length) {
            tile.classList.add('lrd-tile-clash');
            tile.dataset.lrdBreakerOver = '1';
            const flag = document.createElement('span');
            flag.className = 'hw-dock-chip-over';
            flag.textContent = _t('OVER');
            flag.title = brk.map(g => g.text).join(' ');
            top.appendChild(flag);
            face.title = `${brk.map(g => g.text).join(' ')} ${face.title}`;
        }
        // Its Soca two-fer pair past the breaker they share (owner,
        // 2026-11-12): the same red OVER, the strip line's words on it.
        const twOver = holders.length && this._dockTwoferOver
            ? this._dockTwoferOver.filter(r => holders.some(h =>
                r.keys.includes(`${h.layerId}:${h.circuit}`))) : [];
        if (twOver.length) {
            tile.classList.add('lrd-tile-clash');
            tile.dataset.lrdTwoferOver = '1';
            if (!brk.length) {
                const flag = document.createElement('span');
                flag.className = 'hw-dock-chip-over';
                flag.textContent = _t('OVER');
                top.appendChild(flag);
            }
            const flag = top.querySelector('.hw-dock-chip-over');
            const words = twOver.map(r => r.text).join(' ');
            if (flag) flag.title = flag.title ? `${flag.title} ${words}` : words;
            face.title = `${words} ${face.title}`;
        }
        if (holders.length) {
            const amps = holders.reduce((s, h) => s + h.amps, 0);
            const cap = holders.reduce(
                (s, h) => h.capA > 0 ? (s > 0 ? Math.min(s, h.capA) : h.capA)
                    : s, 0);
            // Planned by average power (owner, 2026-12-14): the circuit is
            // judged on its average, the bar fills to it and the hover reads
            // it against the breaker, "17.1 A of 20 A at average power", the
            // max after it. Every holder must read at average (and so have
            // an average figure); else the chip reads max.
            const ampsAvg = holders.every(h => h.ampsAvg != null)
                ? holders.reduce((s, h) => s + h.ampsAvg, 0) : null;
            const readsAvg = ampsAvg != null && holders.every(h => h.readsAvg);
            const state = cap > 0 ? this.circuitLoadState(cap, amps, ampsAvg, readsAvg) : null;
            const ofA = readsAvg ? holders.reduce((s, h) => (s > 0 ? Math.min(s, h.breakerA) : h.breakerA), 0) : 0;
            this._dockChipFill(face, cap > 0
                ? (readsAvg
                    ? { frac: ampsAvg / cap, over: state === 'over',
                        note: ` · ${_t('{avg} at average power, {max} A at max',
                                       { avg: this.circuitAvgText(ampsAvg, ofA), max: amps.toFixed(1) })}` }
                    : { frac: amps / cap, over: amps > cap,
                        note: ` · ${amps.toFixed(1)} A / ${+cap.toFixed(1)} A` })
                : { unknown: true });
            if (readsAvg) {
                // ...and says it on the chip, a line over its bar
                const said = this.circuitAvgText(ampsAvg, ofA);
                tile.dataset.lrdAvgReading = said;
                const line = document.createElement('div');
                line.className = 'lrd-tile-line hw-dock-chip-avg';
                line.style.color = state === 'over' ? '#d05a52' : 'var(--ps-dim, #c0c0c0)';
                line.textContent = said;
                face.insertBefore(line, face.querySelector('.hw-dock-bar'));
            }
        } else {
            this._dockChipFill(face, { frac: 0, over: false });
        }

        this._dockWireDraggable(face, {
            type: 'tail', distroId: d.id, number: n, tail: t,
            title: _t('{box} circuit {n}', { box: this.distroBoxName(d, n), n: t }),
        }, `tail-${d.id}-${n}-${t}`);
        this._dockBoxPowerChip(tile, d, n, t, holders);
        return tile;
    }

    // The amps a circuit of output `n` carries for a breakout box on it by
    // itself: the output's own breaker where the distro's face is built
    // (the custom outputs), else the figure of the screens on the same
    // multi, else the region's standard breaker. A standard distro has no
    // face, so a box's bar there was empty (owner's picture, 2026-12-16).
    _dockBoxCircuitCapA(d, n) {
        const pct = typeof this._distroPackPct === 'function' ? this._distroPackPct(d) : null;
        const fbox = typeof this.faceBox === 'function' ? this.faceBox(d, n) : null;
        if (fbox && Number(fbox.breakerA) > 0) return Number(fbox.breakerA) * (pct == null ? 1 : pct);
        const on = (this._distroMultiNumbers(d.id).get(Number(n)) || []).map(m => {
            const l = (this.project.layers || []).find(x => x.id === m.layerId);
            const s = l && this.getSocaPlan(l).find(x => x.soca === m.soca);
            if (!s) return 0;
            const lim = this.circuitCapacity(l);
            return s.spec ? this.specUsableA(s.spec, lim.pct) : lim.amps;
        }).filter(a => a > 0);
        if (on.length) return Math.min(...on);
        const region = typeof this.distroRegion === 'function' ? this.distroRegion(d) : null;
        return (DEFAULT_BREAKER[region] || DEFAULT_BREAKER.us) * (pct == null ? 1 : pct);
    }

    // A circuit or output feeding a breakout box by itself
    // (app-box-power.js): the chip says the box where a screen's name
    // would be, its cable in the corner and its amps on the bar; a screen
    // landing on it too is a clash.
    _dockBoxPowerChip(tile, d, n, t, holders) {
        const p = typeof this.boxPowerAtTail === 'function' ? this.boxPowerAtTail(d, n, t) : null;
        if (!p) return;
        const face = tile.querySelector('.lrd-tile-face');
        const lines = face ? face.querySelectorAll('.lrd-tile-line') : [];
        // a long chain is said short on the chip, every box in its hover
        const names = p.chain.map(e => this.boxPowerTitle(e.box)).join(' + ');
        tile.dataset.lrdBoxPower = p.head.box.id;
        tile.classList.remove('lrd-tile-occupied');
        tile.classList.add(holders.length ? 'lrd-tile-clash' : 'lrd-tile-occupied');
        if (lines[1]) {
            lines[1].style.color = holders.length ? '#d05a52' : 'var(--ps-dim, #c0c0c0)';
            lines[1].textContent = holders.length ? _t('clash') : this.boxPowerChainShort(p.chain);
        }
        const watts = this._boxPowerChainWatts(p.chain, p.volts);
        const amps = p.volts > 0 ? watts / p.volts : 0;
        if (!holders.length && lines[0]) {
            // named like the circuits beside it, its amps in figures: a
            // box's draw is a sliver of the bar
            const label = document.createElement('span');
            label.className = 'hw-dock-chip-box-name';
            label.style.color = 'var(--ps-text, #f0f0f0)';
            label.textContent = this.boxPowerCircuitName(d, { number: n, tail: t });
            lines[0].append(' ', label);
            if (amps > 0) {
                const load = document.createElement('span');
                load.className = 'hw-dock-chip-box-amps';
                load.style.color = 'var(--ps-dim, #c0c0c0)';
                load.textContent = `${amps.toFixed(1)} A`;
                lines[0].append(' ', load);
            }
        }
        const cable = this.boxPowerCable(p.head.box.id);
        if (cable && cable.ft != null && lines[0] && !lines[0].querySelector('.hw-dock-chip-cable')) {
            lines[0].classList.add('lrd-tile-line-cable');
            const corner = document.createElement('span');
            corner.className = 'hw-dock-chip-cable';
            corner.textContent = cable.text;
            lines[0].appendChild(corner);
        }
        if (face) {
            // its amps on the bar, against the output's breaker
            const cap = this._dockBoxCircuitCapA(d, n);
            if (!holders.length && cap > 0) {
                face.querySelectorAll('.hw-dock-bar, .hw-dock-fill').forEach(el => el.remove());
                this._dockChipFill(face, { frac: amps / cap, over: amps > cap + 1e-9 });
            }
            const many = p.chain.length > 1;
            const said = [
                many ? _t('{n} breakout boxes powered from this circuit by themselves', { n: p.chain.length })
                    : _t('a breakout box powered from this circuit by itself'),
                `${Math.round(watts)} W`,
                cap > 0 ? _t('{amps} A of {limit} A', { amps: amps.toFixed(2), limit: +cap.toFixed(1) }) : `${amps.toFixed(2)} A`,
            ].join(', ');
            face.title = `${names}: ${said}. ${many ? _t('Right-click to add to the daisy chain or remove it.')
                : _t('Right-click to add to a daisy chain or remove it.')}`
                + (holders.length ? ` ${_t("A screen's circuit is on it too.")}` : '');
        }
    }

    // One holder's label override, in the port-name-field register: the
    // derived label is the placeholder, typed text beats it for this
    // circuit only. Writes the HOLDER's layer - the chip is unambiguous
    // about whose circuit it is, unlike the retired list, which wrote every
    // selected screen. Same override store, same history action.
    _buildCircuitLabelField(h) {
        const layer = (this.project.layers || [])
            .find(l => l.id === h.layerId);
        const override = (layer && layer.powerLabelOverrides
            && layer.powerLabelOverrides[h.circuit]) || '';
        return this._buildPortNameField(
            _t('Label'), `power-label-${h.layerId}-${h.circuit}`,
            override, h.label, !!override,
            {
                named: _t('Named by hand. Clear the field to go back to the '
                    + 'name derived from the multi.'),
                unnamed: _t('Name this circuit. It beats the derived label '
                    + 'for this circuit only.'),
            },
            (val) => {
                if (!layer) return;
                // A locked screen keeps its label: the error says why and
                // the dock redraws so the field shows the label it kept.
                if (this._lockedRefused(layer)) {
                    this._rebuildAfterGesture(() => this.renderHardwareDock());
                    return;
                }
                if (!layer.powerLabelOverrides) {
                    layer.powerLabelOverrides = {};
                }
                if (val) layer.powerLabelOverrides[h.circuit] = val;
                else delete layer.powerLabelOverrides[h.circuit];
                this.saveClientSideProperties();
                this.updateLayers([layer]);
                if (window.canvasRenderer) window.canvasRenderer.render();
                this.saveState('Edit Circuit Label');
                // The chip face prints the label it just changed; the
                // rebuild waits a macrotask so the Tab this change rode
                // lands on a real element first (_rebuildAfterGesture's
                // rule).
                this._rebuildAfterGesture(() => this.renderHardwareDock());
            });
    }

    // ── the chips' load fill ──────────────────────────────────────────────
    //
    // Every dock chip wears its load twice, the user's pick of the rendered
    // options: the chip's ground fills left-to-right like a meter (visible
    // from across the room) AND a crisp bar row sits along the chip's
    // bottom (the distro cards' rack-bar, miniaturized), with the exact
    // figure on the hover title. The ground fill is a translucent layer
    // INSIDE the face, above the tile's occupied/clash ground but below the
    // text - it tints the state color rather than replacing it, so an
    // occupied chip stays readably lit and a clash stays readably red with
    // the meter riding on top. Over-capacity turns both layers red.

    // `info` is null for "draw nothing", { unknown: true } for a chip whose
    // capacity has no figure (NO bar rather than a lying one - the hover
    // says so), else { frac, over, note }. A free chip passes frac 0: the
    // empty track renders, the ground stays untouched.
    _dockChipFill(face, info) {
        if (!info) return;
        if (info.unknown) {
            face.title += ` · ${_t('load not scored, no capacity figure to measure against')}`;
            return;
        }
        const w = `${Math.min(Math.max(info.frac, 0), 1) * 100}%`;
        if (info.frac > 0) {
            const ground = document.createElement('div');
            ground.className = 'hw-dock-fill'
                + (info.over ? ' hw-dock-fill-over' : '');
            ground.style.width = w;
            face.insertBefore(ground, face.firstChild);
        }
        const bar = document.createElement('div');
        bar.className = 'hw-dock-bar';
        const meat = document.createElement('i');
        if (info.over) meat.className = 'hw-dock-bar-over';
        meat.style.width = w;
        bar.appendChild(meat);
        face.appendChild(bar);
        if (info.note) face.title += info.note;
    }

    // A data port chip's load, scored by THE authority the canvas badge
    // uses: canvasRenderer.getPortLoadStats. The dock only gathers the same
    // panels the badge scores (the drawn run, claimant by claimant) and
    // never re-derives capacity arithmetic of its own. Two claimants on one
    // socket (a clash) sum their loads against the smaller capacity - one
    // physical socket cannot carry more because two screens ask.
    _dockPortFill(cardId, number) {
        const r = window.canvasRenderer;
        if (!r || typeof r.getPortLoadStats !== 'function') return null;
        const occupants = this._portOccupants(cardId, number);
        if (!occupants.length) return { frac: 0, over: false };
        let load = 0;
        let capacity = Infinity;
        let any = false;
        for (const o of occupants) {
            const layer = (this.project.layers || [])
                .find(l => String(l.id) === String(o.layerId));
            if (!layer) continue;
            const stats = r.getPortLoadStats(
                layer, this._dockRunPanels(layer, o.number));
            // One claimant without a capacity figure poisons the whole
            // reading: a bar built from the rest would understate.
            if (!stats) return { unknown: true };
            load += stats.load;
            capacity = Math.min(capacity, stats.capacity);
            any = true;
        }
        if (!any || !Number.isFinite(capacity) || !(capacity > 0)) {
            return { unknown: true };
        }
        const over = load > capacity;
        // The badge's own clamp: a port that fits never prints past 100, an
        // over one never prints under 101 - digits and color always agree.
        const pct = over
            ? Math.max(101, Math.round((load / capacity) * 100))
            : Math.min(100, Math.round((load / capacity) * 100));
        return {
            frac: load / capacity, over,
            note: ` · ${pct}% · ${this._dockFmtPx(load)} / `
                + `${this._dockFmtPx(capacity)} px`,
        };
    }

    _dockFmtPx(n) {
        return n >= 10000 ? `${Math.round(n / 1000)}k` : String(Math.round(n));
    }

    // The panels one drawn port run carries, gathered exactly the way
    // _dockBuildDataMap gathers them (calculatePortAssignments / the drawn
    // custom paths) - the same single implementation of "which panels ride
    // this port", filtered to one run. Cached per microtask because every
    // chip of a 40-port card asks during one render, and the assignment
    // walk is proportional to the wall.
    _dockRunPanels(layer, num) {
        if (!this._dockRunPanelsCache) {
            this._dockRunPanelsCache = new Map();
            Promise.resolve().then(() => {
                this._dockRunPanelsCache = null;
            });
        }
        let byPort = this._dockRunPanelsCache.get(layer);
        if (!byPort) {
            byPort = new Map();
            if ((layer.flowPattern || 'tl-h') === 'custom'
                    && layer.customPortPaths) {
                Object.keys(layer.customPortPaths).forEach(numStr => {
                    const n = parseInt(numStr, 10);
                    // each step on the screen it names (group peers too)
                    byPort.set(n, this.getResolvedPathPanels(
                        layer, layer.customPortPaths[numStr] || [], 'data')
                        .map(r => r.panel));
                });
            } else {
                const items =
                    typeof this.calculatePortAssignments === 'function'
                        ? this.calculatePortAssignments(layer) : [];
                items.forEach(it => {
                    if (!it || !it.panel || it.panel.hidden) return;
                    const arr = byPort.get(it.port) || [];
                    arr.push(it.panel);
                    byPort.set(it.port, arr);
                });
            }
            this._dockRunPanelsCache.set(layer, byPort);
        }
        return byPort.get(num) || [];
    }

    // "SR A port 3", or "port 3" with no box to name.
    _dockPortWords(n, box) {
        return box ? _t('{box} port {n}', { box, n }) : _t('port {n}', { n });
    }

    // Names one after the other, "A and B and C".
    _dockAndText(names) {
        return names.reduce((a, b) => (a ? _t('{first} and {second}', { first: a, second: b }) : b), '');
    }

    // "LEFT at No. 3, RIGHT at No. 4": where two multis of one name sit.
    _dockMultiPlaces(l, rec, collisions) {
        return [{ layerName: l.name, number: rec.number }, ...collisions]
            .map(c => _t('{name} at No. {n}', { name: c.layerName, n: c.number })).join(', ');
    }

    // The word a box's inputs go by: "OPT" as printed, else plain "input".
    _dockInputWord(fit) {
        const word = this._boxInputWord(fit);
        return word === 'input' ? _t('input') : word;
    }

    // A box row's ports as its header says them: "ports 1-10", and one
    // socket "port 1", never "ports 1-1" (QA round 3, 2026-11-03).
    _dockPortSpanText(numbers) {
        const lo = Math.min(...numbers), hi = Math.max(...numbers);
        return lo === hi ? _t('port {n}', { n: lo }) : _t('ports {first}-{last}', { first: lo, last: hi });
    }

    // A unit's title strip, which is also the unit's drag handle. The grip
    // glyph is the affordance the canvas-group rows already use. `glance`
    // adds the folded header's earn-its-keep readout: an optional compact
    // count/figure and a slim fill line, so a section folded away still
    // says how full it is.
    _dockBuildHandle(payload, key, name, detail, tip, glance) {
        const head = document.createElement('div');
        head.className = 'hw-dock-head-row';
        const grip = document.createElement('span');
        grip.className = 'hw-dock-grip';
        grip.textContent = '⋮⋮';
        head.appendChild(grip);
        // An empty name means the caller puts an inline name FIELD where
        // the static text would sit (_dockHeadAugment) - a label span with
        // nothing in it would still take its gap.
        if (name) {
            const label = document.createElement('span');
            label.className = 'hw-dock-unit-name';
            label.textContent = name;
            head.appendChild(label);
        }
        if (glance) {
            if (glance.text) {
                const use = document.createElement('span');
                use.className = 'hw-dock-unit-use'
                    + (glance.useClass ? ` ${glance.useClass}` : '');
                use.textContent = glance.text;
                if (glance.title) use.title = glance.title;
                head.appendChild(use);
            }
            // Optional spans after the figure (the distro's limit note and
            // flag), each its own so the header wraps between them.
            (glance.extra || []).forEach(x => {
                const el = document.createElement('span');
                el.className = x.cls;
                el.textContent = x.text;
                if (x.title || glance.title) el.title = x.title || glance.title;
                if (x.data) Object.assign(el.dataset, x.data);
                head.appendChild(el);
            });
            const bar = document.createElement('span');
            bar.className = 'hw-dock-headbar';
            const meat = document.createElement('i');
            if (glance.over) meat.className = 'hw-dock-bar-over';
            else if (glance.accepted) meat.className = 'hw-dock-bar-accepted';
            meat.style.width =
                `${Math.min(Math.max(glance.frac || 0, 0), 1) * 100}%`;
            bar.appendChild(meat);
            head.appendChild(bar);
        }
        if (detail) {
            const info = document.createElement('span');
            info.className = 'hw-dock-unit-info';
            info.textContent = detail;
            head.appendChild(info);
        }
        head.title = tip;
        this._dockWireDraggable(head, payload, key);
        return head;
    }

    // ── the headers' live controls ───────────────────────────────────────
    //
    // The retired sidebars' per-thing editors, re-hosted onto the section
    // headers themselves: the NAME edits inline (the dashed underline says
    // "click to type"), a ⚙ opens the thing's configuration popover, and a
    // header can carry a control of its own (Balance, a length field). The
    // drag guard in _dockWireDraggable is what keeps a press on any of
    // these the control's gesture rather than a pickup.

    // A dashed inline name field for a dock header. The value is the hand
    // name; the placeholder is what the thing is called when unnamed, so an
    // empty field still reads as its identity - the ladder every naming
    // field in this app follows.
    _dockHeadName(opts) {
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'hw-dock-name';
        input.value = opts.value || '';
        input.placeholder = opts.placeholder || _t('unnamed');
        if (opts.title) input.title = opts.title;
        input.dataset.lrdField = opts.key;
        // Sized to what it holds (placeholder included), so a header reads
        // as a line of text with an underline, not a text box with slack.
        const shown = (opts.value || opts.placeholder || _t('unnamed'));
        input.size = Math.min(18, Math.max(4, shown.length + 1));
        input.addEventListener('change',
                               () => opts.onCommit(input.value.trim()));
        return input;
    }

    // The read-only redundancy pill on a tray header - the user's pick of
    // option D's cheap half (2026-09-04, mocks/redundancy-mock.html):
    // "a read-only state pill on each header that opens the ⚙ to the
    // redundancy section, so the tray reports the state without growing
    // a second editing surface." It states the shape in force - on a
    // processor `R → H9 BACKUP` (whole unit), `R per card`, `R per port`,
    // `R mixed` (each card its own, read on the card rows);
    // on a card `R 1:1 → SL in H9 BACKUP`, `R seq`, `R halves`, `R
    // manual`, `R 1:1 — no partner` - and a click opens the PROCESSOR's
    // gear, where the bar that sets it lives (a card's pill too: the
    // card's own gear only restates the fact). Nothing while redundancy
    // is off. A unit consumed whole as another's backup wears its role
    // instead - "backs up X" - and a consumed card's header already
    // carries that in its name, so it gets no pill. Gold is the backup
    // role's family everywhere in the dock; a state color never follows
    // the accent. A button, so the drag pickup skips it.
    _dockRedundancyPill(proc, card) {
        let text;
        let loops = false;      // the text is the pairs themselves, "Backup: A to B"
        // The consumed role is the MAIN's doing - its picks consume this
        // unit whatever this unit's own flag says - so it is read before
        // the flag, the way the consumed cards' own headers read theirs.
        const mainId = card ? null : this._backupUnitMainId(proc);
        if (mainId) {
            const main = (this._processorsResolved || [])
                .find(p => p.id === mainId);
            text = main ? _t('backs up {main}', { main: main.name || main.deviceName }) : _t('backs up another processor');
        } else if (!proc.redundancy || !proc.redundancySupported) {
            return null;
        } else if (card && this._procRedundancyLevel(proc) === 'fixed') {
            // A vendor-fixed pairing (an SX40's loops) is read on the card
            // row, where its boxes are - never "R seq", the stored shape
            // the pairing happens to resolve through (owner, 2026-09-26:
            // "why does it say R seq? its A to B with SX40's"). The header
            // leaves it to this row ("dont know we need the A to B top
            // part. the bottom one is fine").
            text = this._dockLoopText(proc);
            loops = this._dockLoopsNamed(proc);
        } else if (card) {
            if (card.backupFor) return null;
            const shape = card.redundancyShape;
            if (!shape) return null;
            if (shape.mode === '1to1') {
                const found = card.backupCardId
                    ? this._otherCards(card.id)
                        .find(x => x.card.id === card.backupCardId)
                    : null;
                text = found
                    ? _t('R 1:1 → {unit}', { unit: this._backupUnitTitle(found.proc, found.card) })
                    : _t('R 1:1, no partner');
            } else {
                // The pill says what the card's own face says, in the pill's
                // own register - the split reads "OPT split" on a
                // card whose trunks are OPTs and "split" on one whose are
                // not, never the stored id "halves" (2026-09-11: the mode
                // was renamed everywhere the user reads it, and this pill
                // was the last place still printing the id).
                const word = (card.trunkWord || '').trim();
                text = shape.mode === 'halves' ? (word ? _t('R {output} split', { output: word }) : _t('R split'))
                    : shape.mode === 'sequential' ? _t('R seq')
                        : shape.mode === 'manual' ? _t('R manual') : `R ${shape.mode}`;
            }
        } else {
            const level = this._procRedundancyLevel(proc);
            if (level === 'off') return null;
            if (level === 'unit') {
                // A standalone unit at 1:1: its one card's own reading.
                const one = (proc.slots || []).map(s => s.card)
                    .find(Boolean);
                const found = one && one.backupCardId
                    ? this._otherCards(one.id)
                        .find(x => x.card.id === one.backupCardId)
                    : null;
                text = found
                    ? _t('R → {unit}', { unit: this._backupUnitTitle(found.proc, found.card) })
                    : _t('R 1:1, no partner');
            } else if (level === 'fixed') {
                // The card row states the loops (above); the header
                // carries only the backup processor's pill.
                return null;
            } else if (level === 'mixed') {
                // Each card says its own on its row (above); the header
                // says only that they differ.
                text = _t('R mixed');
            } else {
                text = level === 'card' ? _t('R per card') : level === 'port' ? _t('R per port') : `R per ${level}`;
            }
        }
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'hw-dock-redpill';
        pill.textContent = text;
        pill.title = `${loops ? '' : `${_t('Redundancy')}: `}${text}. ${_t('Click to open the processor’s ⚙, where it is set.')}`;
        pill.addEventListener('click', (e) => {
            e.stopPropagation();
            this._dockOpenProcGear(proc.id);
        });
        return pill;
    }

    // Whether _dockLoopText names the pairs, "Backup: A to B", rather than
    // the plain "Redundancy on".
    _dockLoopsNamed(proc) {
        return !!this._dockLoopPairs(proc);
    }

    // The pairs alone, "A to B, C to D", for a place headed Backup already;
    // '' where they carry no letters. Never cut from the whole text: another
    // language may word it with no colon, or the pairs first.
    _dockLoopPairs(proc) {
        const pairing = proc.redundancyPairing;
        if (pairing && pairing.short) return _tError(pairing, '', 'shortPairs');
        const marks = proc.redundancyPairMarks || [];
        const on = proc.redundancyPairs || marks;
        if (!marks.length || !on.length) return '';
        return on.map(m =>
            _t('{main} to {backup}', { main: m, backup: String.fromCharCode(m.charCodeAt(0) + 1) })).join(', ');
    }

    // A vendor-fixed pairing in words: "Backup: A to B", "Backup: A to B,
    // C to D" - every pair the SX40 runs, by its trunk letters - and plain
    // "Redundancy on" for a fixed unit whose pairs carry no letters.
    _dockLoopText(proc) {
        // An SQ200's loops follow its QD-S count, and the server words
        // them: "Backup: A to B … K to L" on one, "Backup: QD 1 to QD 2" on
        // two.
        const pairing = proc.redundancyPairing;
        if (pairing && pairing.short) return _tError(pairing, '', 'short');
        const pairs = this._dockLoopPairs(proc);
        return pairs ? _t('Backup: {pairs}', { pairs }) : _t('Redundancy on');
    }

    // The backup processor's pill (2026-09-25), beside the redundancy one:
    // "Backup: WALL SR BU" - the backup unit is an option ON this processor,
    // never a unit of its own in the tray, so its name rides the main's
    // header, in the gold redundancy family, and a click opens the main's
    // ⚙ where it is switched and named. Nothing without one.
    _dockBackupProcPill(proc) {
        const unit = proc.backupUnit;
        if (!unit) return null;
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'hw-dock-redpill hw-dock-backuppill';
        pill.textContent = _t('Backup: {name}', { name: unit.name });
        pill.title = proc.deviceName
            ? _t('Backup processor {name}: a second {model} mirroring this one. Click to open the processor’s ⚙, '
                + 'where it is switched and named.', { name: unit.name, model: proc.deviceName })
            : _t('Backup processor {name}: a second unit mirroring this one. Click to open the processor’s ⚙, '
                + 'where it is switched and named.', { name: unit.name });
        pill.addEventListener('click', (e) => {
            e.stopPropagation();
            this._dockOpenProcGear(proc.id);
        });
        return pill;
    }

    // Open a processor's gear popover by the same path the gear itself
    // takes - a click on that gear - so placement, the focus machinery
    // and the click-away teardown all behave exactly as for the gear.
    // The document's mousedown has already closed whatever was open (the
    // pill is nobody's anchor), so the click always lands as an open.
    _dockOpenProcGear(procId) {
        const gear = document.querySelector(
            `[data-hwpop="${CSS.escape(`proc-${procId}`)}"]`);
        if (gear) gear.click();
    }

    // Grow a drag-handle header: the inline name field goes where the
    // static label would sit (before the glance readouts), extra controls
    // and the gear go on the end. `gear.build` is re-invoked on every
    // popover refresh, so it must read live state, never a closure snapshot
    // of stale data beyond the ids it needs.
    _dockHeadAugment(head, opts) {
        if (opts.name) {
            const before = head.querySelector(
                '.hw-dock-unit-use, .hw-dock-headbar, .hw-dock-unit-info');
            head.insertBefore(this._dockHeadName(opts.name), before || null);
        }
        (opts.controls || []).forEach(c => head.appendChild(c));
        if (opts.gear) {
            const btn = document.createElement('button');
            btn.className = 'hw-dock-gear';
            btn.textContent = '⚙';
            btn.title = opts.gear.title
                || _t('Configure: templates, mode, redundancy, remove.');
            btn.dataset.hwpop = opts.gear.id;
            btn.dataset.lrdField = `hwgear-${opts.gear.id}`;
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this._hwPopoverToggle(btn, opts.gear.id, opts.gear.build);
            });
            head.appendChild(btn);
        }
        return head;
    }

    // Every pin in ONE request and ONE history entry for the gesture, so a
    // single Ctrl+Z puts the whole card back. It was one request per pin,
    // each sending every screen, re-solving the whole assignment on the
    // server and re-drawing the page after it: a processor with 30 ports
    // took seconds to clear where a distro cleared at once (owner,
    // 2026-11-16). The server releases them as one edit
    // (routes_port_assignment _unpin_many), each exactly as its own
    // release would have.
    //
    // A LOCKED screen keeps its port (the owner's ruling, 2026-10-16): its
    // pins are left out HERE, before the chain, so the one error names every
    // locked screen at once and the undo step lands on the last release that
    // really goes out (the request guard skips a locked pin without sending
    // anything, so a locked pin last in the chain used to take the step with
    // it). The request is one action for the locked error
    // (_beginLockedAction).
    //
    // This is a CLEAR and the request says so (`clear`), so a snake with no
    // port left in use goes with the ports (owner, 2026-12-23); a move never
    // comes through here. `sockets`, [{cardId, ports}], names what was
    // cleared, so a snake left there with nothing on it goes too, with no
    // pins to release if need be. Where every port is held by a locked
    // screen the whole Clear is refused, snakes included.
    _dockReleasePins(pins, action, sockets) {
        const layers = (this.project && this.project.layers) || [];
        const layerOf = (p) => layers.find(l => String(l.id) === String(p.layerId));
        const lockedMet = [];
        const going = (pins || []).filter(p => {
            const l = layerOf(p);
            if (l && this._layerLocked(l)) {
                if (!lockedMet.includes(l)) lockedMet.push(l);
                return false;
            }
            return true;
        });
        this._showLockedError(lockedMet);
        if (going.length === 0 && (lockedMet.length || !sockets)) {
            return Promise.resolve();
        }
        const end = this._beginLockedAction();
        // One pin keeps the single release's own form.
        const body = going.length === 1
            ? { layerId: going[0].layerId, index: going[0].index }
            : { pins: going.map(p => ({ layerId: p.layerId,
                                         index: p.index })) };
        body.clear = true;
        if (sockets) body.sockets = sockets;
        return this._assignmentRequest('/api/port-assignments/unpin', 'POST',
                                       body, null, action)
            .finally(end);
    }

    // Clear a set of multis as ONE gesture with ONE history entry: a
    // distro-level clear is one decision, and Ctrl+Z must put every feed
    // back at once. A clear FORGETS the multi's stored programming, not
    // just its assignment (user ruling, 2026-08-30: clearing must not
    // remember "how i had it programmed before with balancing etc"):
    // distro, number, the stored tail set and breaker offset, the typed
    // name and home-run length, the circuits' label overrides, and the
    // manual share/split entries covering those circuits - see
    // _wipeSocaProgramming. Every cut left between two multis nobody is
    // feeding on the touched layers goes too, the cleared multis' own
    // edges included (user ruling, 2026-09-04, extending the above: after
    // a clear the one-circuit multis a run of pip drops left behind still
    // read S1[1-6] S2[7] S3[8] ..., "the numbering is all wrong"), so the
    // cleared circuits AND the unassigned leftovers fall back onto the
    // natural box grid. A cut beside a multi that is still fed stays
    // (owner, 2026-11-02: "it should just clear the ports"): the clear
    // never grows another feed over the freed circuits.
    // _socaClearSplitPoints decides which points, _resegmentSocaStores
    // re-keys every multi that was NOT cleared so it keeps its name,
    // distro, number, length and tails under its new index. Still ONE
    // history entry.
    // `opts.also`, where given, runs once the clear is certain, before its
    // one history entry: a gesture that clears multis and changes
    // something else with them (a Soca two-fer removed with its legs'
    // multis) stays one undo step. True when the clear went through.
    _clearMultis(members, action, opts = null) {
        sendClientLog('dock_clear', { kind: 'multis', action,
                                      count: members.length });
        // Every member's circuits and run ids are read BEFORE any store
        // moves - the wipe itself renumbers the wall it would otherwise
        // be reading.
        // A locked screen keeps its multis (the owner's ruling, 2026-10-16):
        // it is skipped and named, and the unlocked members still clear.
        // An unlocked member of a half-locked group is LOCKED (round 6,
        // _layerLocked) and behaves exactly as a locked member does, as in
        // a group locked as one (round 7): skipped, its group's locked
        // members named, and the other screens still clear. A clear that
        // would REPACK a locked screen is still refused whole below.
        const jobs = [];
        const lockedMet = [];
        members.forEach(m => {
            const layer = (this.project.layers || [])
                .find(l => l.id === m.layerId);
            if (!layer) return;
            if (this._layerLocked(layer)) {
                if (!lockedMet.includes(layer)) lockedMet.push(layer);
                return;
            }
            jobs.push({ layer, soca: m.soca,
                        targets: this._socaClearTargets(layer, m.soca) });
        });
        this._showLockedError(lockedMet);
        if (!jobs.length) return false;
        // a screen taken off a standard US distro packs to its full
        // Amperage again: the log says so (_watchRepack)
        this._watchRepack(jobs.map(j => j.layer), action || 'Unplug');
        const strip = () => {
            jobs.forEach(j =>
                this._wipeSocaProgramming(j.layer, j.soca, j.targets));
            // The wipe deleted the cleared multis' entries under their OLD
            // indexes; now the cuts go and the survivors move to their new
            // ones - per layer, every cleared multi of that layer at once.
            const byLayer = new Map();
            jobs.forEach(j => {
                const arr = byLayer.get(j.layer) || [];
                arr.push(j.soca);
                byLayer.set(j.layer, arr);
            });
            for (const [layer, socas] of byLayer) {
                this._resegmentSocaStores(
                    layer, this._socaClearSplitPoints(layer, socas));
            }
            // A cable left under a circuit number nothing feeds now goes
            // too, not only the cleared circuits' own (2026-11-04).
            for (const layer of byLayer.keys()) {
                this._forgetUnfedCircuitCables(layer);
            }
        };
        // A locked screen the clear would REPACK - one grouped with a
        // screen it clears, whose packing % the group shares - stays
        // unchanged (owner, 2026-10-22): the clear is tried and put back,
        // and refused whole when it moves a locked screen's %.
        if (this._repackRefused(strip, [...new Set(jobs.map(j => j.layer))])) return false;
        // The pull-sheet rows as they print now, so an edit on a row this
        // clear takes away goes with it (_dropPullEditsGoneWith).
        const pullBefore = this._pullLiveRowKeys();
        // Nor does a locked screen sharing a box with a multi it clears:
        // the clear frees tails, and a locked member dealt after it would
        // slide onto them. Refused whole then, the screen named
        // (_lockedPowerTrial); otherwise the locked screen is not written.
        const shared = this._lockedPowerTrial();
        strip();
        // The clear renumbers both buckets it touches, so every label
        // on the show can move - same cache drop the setters make.
        this._circuitTailCache = null;
        if (shared()) return false;
        if (opts && typeof opts.also === 'function') opts.also();
        this._dropPullEditsGoneWith(pullBefore);
        this.updateLayers([...new Set(jobs.map(j => j.layer))], true,
                          action);
        this._restateNaming();
        return true;
    }

    // One circuit chip's clear - the chip is the circuit, so ONE circuit
    // comes off the box: the assignment goes AND the programming the
    // gesture stored - the position on the box, the label override, any
    // manual share entries - so re-assigning deals naturally instead of
    // resurrecting the old seat. The multi's typed name and home-run
    // length are identity, not programming, and stay at this scope (the
    // multi's own clear forgets those).
    //
    // Where the holder is a multi of ONE circuit (the pip drop's product)
    // the multi IS the circuit: each cut the pip drop made around it goes
    // with it when the multi on the other side is unassigned too, and so
    // does every cut between the unassigned leftovers its neighbors were
    // chopped into (user ruling, 2026-09-04), so the run falls back into
    // the natural box; a cut against a multi that is still fed stays, so
    // that multi keeps its circuits and tails (owner, 2026-11-02) -
    // _socaClearSplitPoints, the same rule the multi clear runs. Where the holder has MORE
    // circuits (user, 2026-09-05: "delete the 6th circuit from the
    // distro"), the circuit is cut out on its own and the rest of the
    // multi stays put - head and tail parts on the same box, holding the
    // tails they showed (_socaReleaseCircuit); the freed circuit is then
    // a one-circuit unassigned leftover, and the NEXT clear beside it
    // welds it by the 2026-09-04 rule, the next drop absorbs it by the
    // take rule. The removed circuit's own paperwork is forgotten AFTER
    // the cut, which read the wall as shown - the tails held are the
    // tails the user saw. ONE history entry either way.
    _clearCircuitChip(layer, socaIndex, circuitNum) {
        // A locked screen keeps its circuit, and says so.
        if (this._lockedRefused(layer)) return;
        sendClientLog('dock_clear', { kind: 'circuit', layerId: layer.id,
                                      soca: socaIndex, circuit: circuitNum });
        const idx = Number(socaIndex);
        this._watchRepack([layer], 'Unplug Circuit');
        // Never a taken-over circuit's number read as a run ordinal
        // (_shareRunSegments, as _socaClearTargets).
        const runIds = this._shareRunSegments(layer, [circuitNum]).flat();
        const rec = this._powerNaming(layer).socas.get(idx);
        // A locked screen taking this circuit off would REPACK - one
        // grouped with this screen - stays unchanged (owner, 2026-10-22):
        // the release is tried and put back, refused whole when it moves
        // the locked screen's %.
        if (this._repackRefused(() => {
            if (rec && rec.circuits.length > 1) {
                this._socaReleaseCircuit(layer, idx, circuitNum);
                return;
            }
            for (const field of ['powerSocaNumber', 'powerSocaDistro',
                                 'powerSocaPhasePos', 'powerSocaPhaseOffset']) {
                if (layer[field]) delete layer[field][idx];
            }
            this._resegmentSocaStores(
                layer, this._socaClearSplitPoints(layer, [idx]));
        }, [layer])) return;
        const pullBefore = this._pullLiveRowKeys();
        // A locked screen sharing the box keeps its tails: the circuit
        // coming off frees one, and a locked member dealt after it would
        // slide onto it. Refused whole then, the screen named
        // (_lockedPowerTrial); otherwise the locked screen is not written.
        const shared = this._lockedPowerTrial();
        if (rec && rec.circuits.length > 1) {
            const r = this._socaReleaseCircuit(layer, idx, circuitNum);
            if (!r) return;
            if (layer.powerLabelOverrides) {
                delete layer.powerLabelOverrides[circuitNum];
            }
            if (layer.powerCircuitCables) {
                delete layer.powerCircuitCables[circuitNum];
            }
            this._wipeSplitterManualFor(layer, runIds);
            this._circuitTailCache = null;
            if (shared()) return;
            this._dropPullEditsGoneWith(pullBefore);
            this.updateLayers(r.touched, true, 'Unplug Circuit');
            this._restateNaming();
            return;
        }
        // Another part of this multi still on the box keeps the home run
        // (_passHomeRunOn), read before the box is let go.
        this._passHomeRunOn(layer, idx);
        for (const field of ['powerSocaNumber', 'powerSocaDistro',
                             'powerSocaPhasePos', 'powerSocaPhaseOffset']) {
            if (layer[field]) delete layer[field][idx];
        }
        if (layer.powerLabelOverrides) {
            delete layer.powerLabelOverrides[circuitNum];
        }
        // The cable is programming like the label (2026-09-06). Here the
        // circuit IS the multi - a one-circuit holder, a direct output's
        // included - so its home run goes with the feed too (owner,
        // 2026-10-17): nothing is left on the box to own it, and a later
        // feed on this index must start blank.
        this._forgetFeedLengths(layer, idx, [circuitNum]);
        this._wipeSplitterManualFor(layer, runIds);
        this._resegmentSocaStores(
            layer, this._socaClearSplitPoints(layer, [idx]));
        this._circuitTailCache = null;
        if (shared()) return;
        this._dropPullEditsGoneWith(pullBefore);
        this.updateLayers([layer], true, 'Unplug Circuit');
        this._restateNaming();
    }

    // The home run belongs to the BOX, not to the part of the multi that
    // happens to carry it. Unplug circuit leaves a multi in parts on one
    // box (1-2 and 4-5 with 3 taken off) and the home run rides the first
    // part alone - one cable, counted once (_socaReleaseCircuit). When
    // that part leaves the box while another part of this screen's multi
    // stays on it, the length moves to the part that stays, so it is
    // forgotten only when nothing of the multi is left on the box (the
    // feed-lengths rule, 2026-10-17). A part that already has a length
    // keeps its own. No history entry: the caller's carries it.
    _passHomeRunOn(layer, socaIndex) {
        const idx = Number(socaIndex);
        const len = ((layer && layer.powerSocaLengths) || {})[idx];
        if (len === undefined || len === null || len === '') return false;
        const nm = this._powerNaming(layer);
        const rec = nm.socas.get(idx);
        if (!rec || !rec.distroId) return false;
        const heir = [...nm.socas.values()].find(r => r.index !== idx
            && r.distroId === rec.distroId
            && Number(r.number) === Number(rec.number));
        if (!heir) return false;
        const cur = layer.powerSocaLengths[heir.index];
        if (cur !== undefined && cur !== null && cur !== '') return false;
        layer.powerSocaLengths[heir.index] = len;
        return true;
    }

    // One resolved card (with its processor, for the routes that key on
    // both) off the same tree the tiles drew.
    _dockCardById(cardId) {
        for (const proc of this._processorsResolved || []) {
            for (const slot of proc.slots || []) {
                if (slot.card && slot.card.id === cardId) {
                    return { proc, card: slot.card };
                }
            }
        }
        return null;
    }

    // The Clear of a port, box or card: its screen ports (`pins`, `sockets`,
    // as _dockReleasePins takes them) and its hand-picked backups (`picks`,
    // port numbers), one undo step. The step is taken by the last request
    // that goes out: `pickAction` names it where a backup goes, else
    // `action`.
    //
    // A locked screen never changes, so the backup of a port it is on stays,
    // also where an unlocked screen shares that port. _dockReleasePins names
    // the locked screens among the pins; one met only through a backup is
    // named here.
    _dockClearPinsAndPicks(found, pins, picks, sockets, action, pickAction) {
        const going = [];
        const met = [];
        (picks || []).forEach(port => {
            const holders = this._lockedOnSocket(found.card.id, port);
            if (!holders.length) going.push(port);
            holders.forEach(l => { if (!met.includes(l)) met.push(l); });
        });
        this._showLockedError(met.filter(l => !pins.some(
            p => String(p.layerId) === String(l.id))));
        const release = this._dockReleasePins(
            pins, going.length ? null : action, sockets);
        return going.length
            ? release.then(() => this._dockClearPortPicks(found, going, pickAction))
            : release;
    }

    // The locked screens with a port on this socket: drawn there, or holding
    // it by a pin they no longer draw. A mirrored return is not a port of
    // the socket's own.
    _lockedOnSocket(cardId, port) {
        const pins = (this.project && this.project.port_assignments
            && this.project.port_assignments.pins) || [];
        const ids = new Set([
            ...this._portOccupants(cardId, port).filter(o => o.role !== 'return'),
            ...pins.filter(p => p && p.cardId === cardId && Number(p.port) === port),
        ].map(o => String(o.layerId)));
        return ((this.project && this.project.layers) || [])
            .filter(l => ids.has(String(l.id)) && this._layerLocked(l));
    }

    // Clear the hand-picked backup on each named port of one card, all in
    // ONE request (the card's `clearBackups`, each the port route's
    // `backup: null`). Its snapshot is the gesture's one history entry: a
    // Clear that released pins first named no action there
    // (_dockClearPinsAndPicks), so Ctrl+Z puts pins and picks back together.
    _dockClearPortPicks(found, ports, action) {
        if (!found || !ports || !ports.length) return Promise.resolve();
        return this._processorRequest(
            `/api/processors/${found.proc.id}/cards/${found.card.id}`,
            'PUT', { clearBackups: ports.slice() }, action);
    }

    // One resolved port off the same tree the tiles drew, so a menu can
    // read the role facts (backsUp) the occupancy alone cannot carry.
    _dockResolvedPort(cardId, number) {
        for (const proc of this._processorsResolved || []) {
            for (const slot of proc.slots || []) {
                const card = slot.card;
                if (card && card.id === cardId) {
                    return (card.ports || [])
                        .find(p => p.number === number) || null;
                }
            }
        }
        return null;
    }

    // The one sentence every refusal on a mirrored backup socket says:
    // whose return the socket carries, and where the clear actually lands.
    // The display is derived - it follows the main through the backup link
    // - so the main is the only thing there is to clear.
    _returnFollowsNote(payload, occupant) {
        const main = occupant.main || {};
        const mainName = main.label
            || (main.port ? this._dockPortWords(main.localPort || main.port, main.boxTitle) : _t('its main port'));
        return _t('{port} carries {screen} P{n}\'s return. It follows {main}; clear that port to clear both ends.',
                  { port: payload.title, screen: occupant.name, n: occupant.number, main: mainName });
    }

    // A refusal the server never saw still deserves a sentence somewhere
    // visible; the status bar is the one strip that exists in every view.
    _dockSay(text) {
        const el = document.getElementById('status-message');
        if (!el) return;
        el.textContent = text;
        this._dockSaid = text;
        clearTimeout(this._dockSayTimer);
        this._dockSayTimer = setTimeout(() => {
            el.textContent = _t('Ready');
        }, 6000);
    }

    // The next drop starts with the strip clear: a refusal said before it
    // is not about this drop, and it stood over a drop that went through
    // until its timer ran out (QA 1.6.0). Only the dock's own sentence
    // goes; anything else the strip says since is left.
    _dockSayClear() {
        const el = document.getElementById('status-message');
        if (!el || !this._dockSaid) return;
        if (el.textContent === this._dockSaid) {
            clearTimeout(this._dockSayTimer);
            el.textContent = _t('Ready');
        }
        this._dockSaid = null;
    }
}

for (const k of Object.getOwnPropertyNames(_HardwareDock.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_HardwareDock.prototype, k));
    }
}
