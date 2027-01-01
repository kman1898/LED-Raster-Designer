// LEDRasterApp core: constructor, socket wiring, and primary UI setup.
// Feature areas live in the app-*.js modules, which extend the prototype.
import { evaluateMathExpression, sendClientLog, setClientLogPage, setupColorPickerWithHex, isTypingTarget, installEnterEndsEdit, installNameDragSelects, escapeLayerOpen,
    showLookOwn, showLookDiffers, showLookFollow } from './helpers.js';

// The tabs the NAMES switch keeps a value for, by the canvas's view mode
// (setupNameDisplayToggles; owner, 2026-10-01: "Yes, per tab"; per group
// since 2026-11-04), and the values it takes.
export const NAME_DISPLAY_VIEWS = ['pixel-map', 'cabinet-id', 'data-flow', 'power', 'show-look', 'rigging'];
export const NAME_DISPLAY_VALUES = ['screens', 'group', 'both'];

// THIS PAGE, AS THE SERVER KNOWS IT (2026-11-09). Every request the page
// makes to the app's own /api/ routes says which page it came from (the
// X-LRD-Page header), so a whole-project replace it caused comes back to
// it marked as its own and is not applied a second time
// (_onProjectReplaced). A layer PUT's echo is told apart the same way
// (_putLayer's `client`). One id per page load.
export const PAGE_CLIENT_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);
// and every line of the page's log names it
setClientLogPage(PAGE_CLIENT_ID);

// THIS PAGE'S OWN WRITES TO THE SHOW, ON THEIR WAY (2026-11-10). Another
// page's change to the show (_onProjectEdited) waits while any is out:
// taken in then, its copy of the show would not hold this page's own
// change yet, and the change's echo is this page's own, so nothing would
// bring it back. Once they have landed the page reads the show again. The
// same routes as the server's (routes_project is_show_write); a read-only
// POST is not a write. `landed` counts the ones answered: a copy of the show
// made before one of them does not hold it (_ownWritesSince).
const SHOW_WRITE = /^\/api\/(project|layer|canvas|processors|port-assignments|beaches)(\/|$)/;
const NOT_SHOW_WRITES = new Set(['/api/project/unsaved', '/api/project/saved', '/api/project/stage3d',
    '/api/port-assignments/resolve', '/api/port-assignments/link-check']);
export const LIVE_WRITES = { out: 0, landed: 0, pending: new Set(), onSettled: null, onGuideRefused: null };

// THIS PAGE'S LAST WRITE OF THE PREFERENCES, ON ITS WAY (2026-12-31).
// Every write is the whole set, and the server's preferences_updated says
// whose it was. Until this page's last one comes back, a message is older
// than what the page holds: taken in, a second quick change read as undone
// (the paper size, then the frame). `held` is another page's, kept for
// when the write does not land.
export const PREFS_WRITE = { count: 0, last: null, held: null, onLost: null };

// ONLY THE PAGE THAT MAKES A CHANGE WRITES IT (owner, 2026-11-10). The
// running app is a live service and other tabs and devices follow along.
// A page taking in another page's change (_adoptReplacedProject, a screen
// another page saved, a reconnect's copy) or joining the show as it
// stands (loadProject) recomputes what it shows and writes nothing back:
// not the mirror copy, not the footer lift, not a repaired breakout, not
// the active canvas. Its writes came back to the page that acted as
// another page's edit, a step nobody made in its undo (CI, 2026-11-10:
// a second page's mirror copy, run as it followed a restore), and two
// devices would bounce writes between them. Derived state the show must
// hold is written by the page that acted, with its own change. `depth`
// counts the follow passes running now (_asFollower); while one runs the
// write helpers keep their change on the page (_putLayer,
// _persistDistros, setActiveCanvas), and any other write to the show is
// refused before it leaves (below) and logged, so a path missed here
// shows in the log rather than on another page.
export const FOLLOWING = { depth: 0 };

// THE APP, STILL RUNNING? (2026-11-10, app-server-link.js). Once the page
// has found the app gone (`gone`), nothing it sends changes the show: a
// write is refused here before it leaves, so none can wait to land on
// whatever server answers next (the app started again holds the truth,
// never this page's copy). `onTrouble` hears of a request that could not
// reach the server at all. `working` counts this page's exports the app
// still holds.
//
// The refused writes are kept (`held`), each with the show it was made on
// (`show`, the server's routes_project show_token), for the one case in
// which they may still be sent: the app was never gone, the same run of
// it answers (_linkResume, 2026-12-16). A new run reloads the page, and
// they go with it. `failed` says a write failed on its way: whether it
// landed is not known, so it is never sent again.
const HELD_MAX = 500;
export const SERVER_LINK = {
    gone: false, onTrouble: null, working: 0,
    held: [], failed: false, show: null,
    // A write did not land, as far as this page knows: one refused, one
    // that failed on its way, or one still out when the app went.
    writeLost() {
        return this.failed || this.held.length > 0 || LIVE_WRITES.out > 0;
    },
    // Sends what was refused, in order, and opens the gate once none is
    // left. {sent, unsaved}: unsaved when one did not land.
    async sendHeld() {
        let sent = 0;
        let unsaved = this.failed;
        if (this.held.length) {
            let show = null;
            try {
                const res = await window.fetch('/api/project', { cache: 'no-store' });
                show = res.ok ? res.headers.get('X-Project-Show') : null;
            } catch (_) { show = null; }
            while (this.held.length) {
                const w = this.held.shift();
                // another show is open now: its screens have the same ids
                if (!w.send || (w.show && w.show !== show)) { unsaved = true; continue; }
                try {
                    const res = await w.send();
                    if (res.ok) sent += 1; else unsaved = true;
                } catch (_) { unsaved = true; }
            }
        }
        this.failed = false;
        this.gone = false;
        return { sent, unsaved };
    },
};
// The exports the app works on for this page, and the saving of a file.
const LONG_WORK = /^\/api\/(export|native-dialog)\//;

(function tagOwnRequests() {
    if (typeof window === 'undefined' || typeof window.fetch !== 'function' || window.fetch.__lrdTagged) return;
    const native = window.fetch;
    const tagged = function (input, init) {
        let write = false;
        let send = false;   // anything but a read or the page's log
        let ours = false;   // one of the app's own routes
        let long = false;   // an export, or its file being saved
        let prefs = null;   // the number of a write of the Preferences
        try {
            const url = typeof input === 'string' ? input : (input instanceof URL ? input.href : null);
            if (url !== null) {
                const at = new URL(url, window.location.href);
                if (at.origin === window.location.origin && at.pathname.startsWith('/api/')) {
                    ours = true;
                    const headers = new Headers((init && init.headers) || undefined);
                    headers.set('X-LRD-Page', PAGE_CLIENT_ID);
                    // (what the server writes for this person: a file
                    // dialog's title, i18n.py page_language)
                    headers.set('X-LRD-Lang', lrdI18n.page());
                    const method = String((init && init.method) || 'GET').toUpperCase();
                    if (method === 'PUT' && at.pathname === '/api/preferences') {
                        prefs = String(PREFS_WRITE.count += 1);
                        headers.set('X-LRD-Write', prefs);
                    }
                    init = Object.assign({}, init, { headers });
                    write = method !== 'GET' && method !== 'HEAD'
                        && SHOW_WRITE.test(at.pathname) && !NOT_SHOW_WRITES.has(at.pathname);
                    send = method !== 'GET' && method !== 'HEAD' && at.pathname !== '/api/log';
                    long = LONG_WORK.test(at.pathname);
                }
            }
        } catch (_) { /* sent as it was */ }
        if (write && FOLLOWING.depth > 0) {
            const path = pathOf(input);
            try { sendClientLog('follow_write_refused', { path, method: String((init && init.method) || 'GET').toUpperCase() }); } catch (_) { /* refused anyway */ }
            return Promise.reject(new TypeError(`A page following another page's change does not write (${path})`));
        }
        if (send && SERVER_LINK.gone) {
            holdRefused(this, input, init);
            return Promise.reject(new TypeError(_t('LED Raster Designer is not running')));
        }
        if (prefs) PREFS_WRITE.last = prefs;
        const raw = native.call(this, input, init);
        if (prefs) {
            const lost = () => {
                if (PREFS_WRITE.last !== prefs) return;
                PREFS_WRITE.last = null;
                if (PREFS_WRITE.held && PREFS_WRITE.onLost) PREFS_WRITE.onLost(PREFS_WRITE.held);
            };
            raw.then((res) => { if (!res.ok) lost(); }, lost);
        }
        if (long) {
            const over = () => { SERVER_LINK.working = Math.max(0, SERVER_LINK.working - 1); };
            SERVER_LINK.working += 1;
            raw.then(over, over);
        }
        // A request that never reached the server (not one it answered
        // with an error) has the page check whether the app is still up.
        const sent = raw.catch((err) => {
            if (ours && err && err.name !== 'AbortError') {
                if (send) SERVER_LINK.failed = true;
                if (typeof SERVER_LINK.onTrouble === 'function') {
                    try { SERVER_LINK.onTrouble(); } catch (_) { /* checked anyway */ }
                }
            }
            throw err;
        });
        if (!write) return sent;
        LIVE_WRITES.out += 1;
        LIVE_WRITES.pending.add(sent);
        const landed = () => {
            LIVE_WRITES.pending.delete(sent);
            LIVE_WRITES.out = Math.max(0, LIVE_WRITES.out - 1);
            LIVE_WRITES.landed += 1;
            // after the caller's own handling of its answer
            if (LIVE_WRITES.out === 0) {
                setTimeout(() => {
                    if (LIVE_WRITES.out === 0 && typeof LIVE_WRITES.onSettled === 'function') LIVE_WRITES.onSettled();
                }, 0);
            }
        };
        return sent.then((res) => {
            landed();
            // refused while a guide runs on another page (routes_project)
            if (res && res.status === 409 && res.headers.get('X-LRD-Guide') === 'running'
                    && typeof LIVE_WRITES.onGuideRefused === 'function') {
                try { LIVE_WRITES.onGuideRefused(pathOf(input)); } catch (_) { /* said once */ }
            }
            return res;
        }, (err) => { landed(); throw err; });
    };
    // A request refused while the app seems gone (SERVER_LINK.held). What
    // changes the show or the Preferences can be sent later as it stands;
    // anything else (an export, a file dialog) is only counted as lost.
    function holdRefused(self, input, init) {
        const path = pathOf(input);
        if (path === '/api/port-assignments/resolve' || path === '/api/port-assignments/link-check') return;
        const later = SHOW_WRITE.test(path || '') || path === '/api/preferences';
        const room = SERVER_LINK.held.length < HELD_MAX;
        const body = init && init.body;
        // (the Preferences are no show's)
        const show = path === '/api/preferences' ? null : SERVER_LINK.show;
        const send = later && room && (show || path === '/api/preferences') && (body === undefined || body === null || typeof body === 'string')
            ? () => native.call(self, input, init) : null;
        if (!send && SERVER_LINK.held.length && !SERVER_LINK.held[SERVER_LINK.held.length - 1].send) return;
        SERVER_LINK.held.push({ show, send });
    }
    function pathOf(input) {
        try { return new URL(typeof input === 'string' ? input : input.href, window.location.href).pathname; } catch (_) { return null; }
    }
    tagged.__lrdTagged = true;
    window.fetch = tagged;
})();

// A replace that leaves the page on the same show (an undo, a redo, a group
// change, any other change another page made, or this page putting back
// the show a refused change was made on): the selection follows its ids,
// the undo history and a field being typed in stay. Any other (a show
// opened, New, a guide's show) is a different show: the page lands on it
// as a load would.
const SAME_SHOW_REPLACES = new Set(['undo', 'redo', 'group', 'edit', 'resync']);
// The undo step another page's changes make on this page (_recordForeignStep).
export const FOREIGN_STEP = 'Changes From Another Page';
// How long after its answer a write of a screen still counts as on its
// way while its socket echo has not come (_noteLayerWriteOut).
const ECHO_WAIT_MS = 10000;

export class LEDRasterApp {
    constructor() {
        this.project = null;
        this.socket = null;
        this.currentLayer = null;
        this.selectedLayerIds = new Set();
        this.lastSelectedLayerId = null;
        this.selectionAnchorLayerId = null;
        this.customSelectMode = false;
        // Manual data-flow / power selections. v0.11.0: Sets of SCOPED keys,
        // `${layerId}:${row},${col}` (app-power.js getScopedPanelKey), because
        // a marquee over a screen group has to be able to name member A's R0C0
        // and member B's R0C0 as two different cabinets. Under the unscoped
        // `${row},${col}` they were ONE entry, which is why a cross-member
        // selection could only ever have committed the owner's cabinets under
        // the peer's row and column. Anything reading these back must resolve
        // the layer id first - see canvas.js renderCustomSelectionOverlay.
        this.customSelection = new Set();
        this.customDebug = false;
        this.powerCustomSelection = new Set();
        this.powerCustomDebug = false;
        // Pixel Map bulk-select: drag-select panels of the current layer to
        // bulk-toggle blank or half-tile state. Set of "row,col" strings -
        // deliberately still UNSCOPED (getPanelKey). This is a single-screen
        // feature, nothing about it is grouped, and its overlay parses the key
        // back with split(','), which a layer id in front would silently break.
        this.pixelMapSelection = new Set();
        
        // Undo/Redo system
        this.history = [];
        this.historyIndex = -1;
        this.maxHistory = 50;
        this._saveStateTimer = null;
        this._pendingSaveAction = null;
        
        // Clipboard for copy/paste
        this.clipboard = null;
        
        // Prevent double-delete
        this.deletionInProgress = false;

        // Track whether the initial loadProject() has completed.
        // When true, socket project_data events are reconnects (skip preference enforcement).
        // When false, it's a cold start (allow preferences to apply).
        this._initialLoadComplete = false;

        this.init();
    }
    
    init() {
        window.canvasRenderer = new CanvasRenderer('main-canvas');
        // The zoom buttons work from the moment the canvas does, like the
        // wheel and a middle drag (owner, 2026-11-05: zooming right as the
        // app opens stays put). Wired with the rest after the server's
        // session check, a click on + while the app opened was lost
        // (CI, 2026-12-01). They touch only the canvas and its zoom field.
        this._wireCanvasControls();

        // Restore collapsed sidebar state before anything paints so there's
        // no flash of the open panel.
        this.initSidebarToggles();
        // Same doctrine one level down: per-section collapse, restored
        // before first paint.
        this.initSectionCollapse();
        // Half-typed field text rides a panel rebuild (app-naming.js
        // _preserveEditorFocus).
        this._trackEditorDrafts();
        // An echo of this page's own save waits out a gesture
        // (_holdForGesture).
        this._wireGestureHold();
        // A held number spinner or a dragged slider is one undo step
        // (app-history _wireNumberHold).
        this._wireNumberHold();
        // The Signal and Power panels' markup ships hidden, which is right for
        // the pixel-map view the app opens on. Reconcile anyway so neither can
        // be left behind if the renderer ever boots on another view.
        this.updateViewSidebars(window.canvasRenderer.viewMode);

        // Check server session FIRST - if server restarted, clear localStorage
        this.checkServerSession().then(() => {
            // Never let a socket/transport failure block the rest of boot. If
            // io() is missing or throws, the app must still load the project and
            // wire up interactions (it just won't get live push updates).
            try {
                this.connectWebSocket();
            } catch (e) {
                console.error('WebSocket init failed; continuing without live updates:', e);
            }
            // A reload of this browser tab keeps its place; anything else
            // is a launch (app-start-page.js).
            if (typeof this._takeReloadPlace === 'function') this._takeReloadPlace();
            // Only the app's first page after the server starts is the
            // launch; every other page joins the live show (owner,
            // 2026-11-09). Asked beside the project's read, answered
            // before the load's resumeOrLaunch acts on it.
            if (typeof this._claimLaunchPage === 'function') this._claimLaunchPage();
            this.loadProject();
            // A reload or a closing window says "unsaved" one last time,
            // so a debounced edit still waiting is counted too, and notes
            // the tab and any start page still up for a reload to read.
            window.addEventListener('pagehide', (e) => {
                if (typeof this._saveReloadPlace === 'function') this._saveReloadPlace();
                if (typeof this._flushPendingSaveState === 'function') this._flushPendingSaveState();
                if (typeof this._noteUnsavedState === 'function') this._noteUnsavedState({ beacon: true });
                // asked, and left; a page the browser keeps may come back
                if (!e.persisted) this._sayGoodbye();
            });
            // Closing or leaving the tab asks first when the show differs
            // from its last save (app-project-io.js _asksBeforeLeaving). The
            // words are the browser's own.
            window.addEventListener('beforeunload', (e) => {
                if (this._asksBeforeLeaving()) {
                    e.preventDefault();
                    e.returnValue = '';
                } else {
                    this._sayGoodbye();
                }
            });
            // Reads /api/version once: a beta build names itself in the
            // title and header (app-project-io.js _showBuildVersion).
            if (typeof this.appVersion === 'function') this.appVersion();
            this.setupEventListeners();
            // The Processors panel is project state, not layer state, so it
            // loads its own catalog and its own tree rather than waiting on a
            // selection. A project with no processors leaves it empty and
            // touches nothing else.
            this.initProcessorPanel();
            this.initPortAssignmentPanel();
            // The hardware dock draws the same processor and distro state
            // the panels do, so it initializes alongside them.
            this.initHardwareDock();
            sendClientLog('app_init', { ua: navigator.userAgent });
            // (a change of it is app-language.js's language_changed)
            sendClientLog('page_language', { language: lrdI18n.page() });
            // Background-check upstream panel catalog after the rest of boot
            // settles so we don't slow first paint. Failure is silent.
            setTimeout(() => this.checkPanelCatalogUpdate(), 1500);
        });
    }

    /**
     * Wire the sidebar collapse toggles. Each panel is independent and its
     * collapsed state persists in localStorage so the panel stays
     * the way the user left it across reloads. The toggle button is
     * positioned dynamically against the sidebar's actual geometry (via
     * getBoundingClientRect), so it always sits flush with the sidebar's
     * inner edge regardless of monitor size, sidebar width, or window
     * resize. ResizeObserver keeps it pinned in place if the sidebar's
     * dimensions ever change at runtime.
     *
     * `edge` is which side of the app the panel docks to, and it is NOT the
     * same thing as `key`: the Signal and Power panels are middle columns that
     * dock left like the left sidebar, so their toggles hug their right-hand
     * edges the same way, but their storage keys have to stay their own.
     * The hardware dock is the horizontal member of the family - it docks to
     * the BOTTOM of the canvas column, so its chevrons point down/up and its
     * toggle hugs its top edge, the sidebars' rule turned on its side.
     */
    initSidebarToggles() {
        // The panels come from the frame's one table (layout.js), and each
        // one's edge is read when it is needed, never kept: a panel can move.
        // A toggle's chevrons point the way its panel folds: toward the
        // panel's own edge to fold, away to open.
        const CHEVRONS = {
            left: { expandSym: '›', collapseSym: '‹' },
            right: { expandSym: '‹', collapseSym: '›' },
            bottom: { expandSym: '▴', collapseSym: '▾' },
            top: { expandSym: '▾', collapseSym: '▴' },
        };
        const sides = window.LRD_LAYOUT ? window.LRD_LAYOUT.panels() : [];
        // each tab's hover text, panel by panel (the keys are layout.js's)
        const tabTitles = {
            left: [_t('Expand left panel'), _t('Collapse left panel')],
            right: [_t('Expand right panel'), _t('Collapse right panel')],
            dock: [_t('Expand hardware panel'), _t('Collapse hardware panel')],
        };
        // Kept so a panel entering or leaving layout (see
        // updateViewSidebars) can re-pin every toggle at once.
        this._sidebarPositioners = [];
        // Two panels on one edge put their tabs on the same line, and with
        // one of them folded on the same spot: each tab steps along its edge
        // by its panel's place among those sharing it, the outermost staying
        // put - so a lone panel's tab is exactly where it always was.
        const TAB_STEP = 64;
        sides.forEach(({ name, key, sidebarId, toggleId }) => {
            const sidebar = document.getElementById(sidebarId);
            const btn = document.getElementById(toggleId);
            if (!sidebar || !btn) return;
            const storageKey = `ledRasterSidebarCollapsed_${key}`;
            const edgeNow = () => sidebar.dataset.lrdEdge || 'left';
            const stepNow = (edge) => {
                if (!window.LRD_LAYOUT) return 0;
                const shared = window.LRD_LAYOUT.rings().filter(r => r.panel && r.edge === edge);
                return Math.max(0, shared.findIndex(r => r.panel === name)) * TAB_STEP;
            };
            const positionToggle = () => {
                // A panel out of layout (the tray outside Data and Power)
                // measures as nothing at the window's corner. Pinning its
                // tab there parked it at the window's edge, and when the
                // panel came back the tab slid across the whole window from
                // that spot - stranded mid-screen if the machine was busy.
                // Its tab is hidden with it, so it simply stays put.
                if (!sidebar.offsetParent && getComputedStyle(sidebar).display === 'none') return;
                const edge = edgeNow();
                const step = stepNow(edge);
                const rect = sidebar.getBoundingClientRect();
                // A side tab sits halfway down the canvas, not the window:
                // the hardware tray drawn tall reaches the window's middle,
                // and a tab there covered the first letters of the tray's
                // rows (QA, 1.6.0 beta 5: "creen1 7 of 12 ports"). Where
                // the canvas cannot be measured, the window's middle.
                const wrap = document.getElementById('canvas-wrapper');
                const wr = wrap ? wrap.getBoundingClientRect() : null;
                const sideTop = (wr && wr.height > 0)
                    ? `${Math.round(wr.top + wr.height / 2 + step)}px`
                    : (step ? `calc(50% + ${step}px)` : '');
                if (edge === 'left') {
                    btn.style.left = `${Math.round(rect.right)}px`;
                    btn.style.right = '';
                    btn.style.top = sideTop;
                } else if (edge === 'right') {
                    btn.style.right = `${Math.round(window.innerWidth - rect.left)}px`;
                    btn.style.left = '';
                    btn.style.top = sideTop;
                } else {
                    // Across the top or bottom: the tab sits on the panel's
                    // inner edge, centered on it - "hug the inner edge" turned
                    // on its side. Its CSS translate makes these coordinates
                    // the tab's center and its side against that edge.
                    btn.style.left = `${Math.round(rect.left + rect.width / 2 + step)}px`;
                    btn.style.top = `${Math.round(edge === 'top' ? rect.bottom : rect.top)}px`;
                    btn.style.right = '';
                }
            };
            const apply = (collapsed) => {
                const syms = CHEVRONS[edgeNow()];
                sidebar.classList.toggle('collapsed', collapsed);
                document.body.classList.toggle(`${key}-sidebar-collapsed`, collapsed);
                btn.textContent = collapsed ? syms.expandSym : syms.collapseSym;
                btn.title = tabTitles[key][collapsed ? 0 : 1];
                // The tray's own fold chevron in its header points the same
                // way the tab does.
                if (key === 'dock') {
                    const fold = document.getElementById('hw-dock-fold');
                    if (fold) fold.textContent = syms.collapseSym;
                }
                this.settleLayout();
            };
            // A panel that took another edge keeps its fold, turns its
            // chevrons and moves its tab.
            window.addEventListener('lrd-layout-change', () => {
                apply(sidebar.classList.contains('collapsed'));
                positionToggle();
            });
            // A named layout sets the folds it carries, and they are kept
            // exactly as a click on the tab keeps them.
            window.addEventListener('lrd-apply-folds', (e) => {
                const folds = (e.detail && e.detail.folds) || {};
                if (!(key in folds)) return;
                try { localStorage.setItem(storageKey, folds[key] ? '1' : '0'); } catch (err) { /* ignore */ }
                apply(!!folds[key]);
                positionToggle();
            });
            const saved = localStorage.getItem(storageKey) === '1';
            apply(saved);
            btn.addEventListener('click', () => {
                const nowCollapsed = !sidebar.classList.contains('collapsed');
                localStorage.setItem(storageKey, nowCollapsed ? '1' : '0');
                apply(nowCollapsed);
                if (typeof sendClientLog === 'function') {
                    sendClientLog('sidebar_toggle', { side: key, collapsed: nowCollapsed });
                }
            });
            // The timers in settleLayout guess when the fold is over; on a
            // busy machine it can still be running at the last one, and the
            // canvas kept a mid-fold size. The fold's own end measures again.
            sidebar.addEventListener('transitionend', (e) => {
                if (e.target === sidebar && (e.propertyName === 'width' || e.propertyName === 'height')) {
                    this.remeasureCanvas({ ifResized: true });
                }
            });
            window.addEventListener('resize', positionToggle);
            this._sidebarPositioners.push(positionToggle);
        });
        // Keep every tab pinned whenever ANY panel changes size (a fold, a
        // drag, the window, a scrollbar): panels share edges, so the outer
        // one folding slides the inner one along without resizing it, and
        // its tab has to follow. One observer re-pins them all.
        if (typeof ResizeObserver === 'function') {
            const all = new ResizeObserver(() => this._sidebarPositioners.forEach(fn => fn()));
            sides.forEach(({ sidebarId }) => {
                const el = document.getElementById(sidebarId);
                if (el) all.observe(el);
            });
            // The side tabs ride the canvas's middle (positionToggle).
            const wrap = document.getElementById('canvas-wrapper');
            if (wrap) all.observe(wrap);
        }
    }

    /**
     * Collapsible sections, one mechanism for every titled block.
     *
     * Every section title bar carried a ▾ glyph (theme.css ::after) that did
     * nothing. It is now the collapse affordance, with one behavior
     * everywhere it appears (user spec, fixed):
     *
     *   - a single click on the ARROW collapses/expands the section
     *   - a DOUBLE-click anywhere on the header does the same; a single
     *     click on the header does nothing, so stray clicks are harmless
     *   - state persists per section (ledRasterPanelCollapsed_<id>) and is
     *     independent of the sidebar-level collapse above
     *
     * Two header shapes come through here: the static .panel-header bars
     * (arrow at the right, where the decorative glyph sat) and the generated
     * block headings inside the Power panel (.lrd-sec-head, arrow leading
     * the title the way the screen-group rows lead with theirs). Both hide
     * their body with a class - never detach it - so getElementById lookups
     * and live references into a collapsed section keep working, and the
     * hosts that rebuild with innerHTML re-wire themselves by calling
     * _wireSectionCollapse(host) after every render.
     *
     * A focus restore into a collapsed section auto-expands it
     * (_expandSectionsFor, called from _preserveEditorFocus): a field the
     * app is putting the user's caret back into must not be display:none.
     */
    initSectionCollapse() {
        this._wireSectionCollapse(document);
    }

    _wireSectionCollapse(scope) {
        scope.querySelectorAll('.panel-header, .lrd-sec-head').forEach(head => {
            if (head.dataset.lrdSecWired) return;
            if (head.classList.contains('no-fold')) return;   // sits open in the page (the Rigging panel)
            const container = head.parentElement;
            if (!container) return;
            const generated = head.classList.contains('lrd-sec-head');
            const body = container.querySelector(
                generated ? ':scope > .lrd-sec-body' : ':scope > .panel-content');
            if (!body) return;   // a bar with nothing under it has nothing to fold
            // The id is what the collapsed state persists under, so it must
            // be stable across reloads and unique across sections. Generated
            // heads declare theirs (data-lrd-sec); the static panels derive
            // tab + title, which disambiguates the three "Image Layer" bars.
            let id = head.dataset.lrdSec;
            if (!id) {
                const h2 = head.querySelector('h2, h3');
                const slug = ((h2 ? h2.textContent : head.textContent) || '')
                    .trim().toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
                if (!slug) return;
                const tab = container.dataset.tab || '';
                id = tab ? `${tab}--${slug}` : slug;
            }
            head.dataset.lrdSecWired = '1';
            head.classList.add('lrd-sec-click');
            container.dataset.lrdSecId = id;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'lrd-sec-arrow';
            // Out of the tab ring on purpose: the headers sit between every
            // panel's fields, and a focusable stop there would rewrite the
            // tab order the editors' focus tests pin. The arrow is a pointer
            // affordance; double-click serves the same gesture.
            btn.tabIndex = -1;
            btn.textContent = '▾';
            if (generated) {
                // Lead the title with the arrow, the way the screen-group
                // rows do. Into the title LABEL when the head is a flex row
                // (the distro heading carries buttons beside its label) so
                // the arrow wraps with the title instead of stranding on its
                // own line at the 180px clamp.
                const anchor = head.querySelector(':scope > label') || head;
                anchor.insertBefore(btn, anchor.firstChild);
            } else {
                head.appendChild(btn);
            }
            const toggle = () => this._setSectionCollapsed(
                container, !container.classList.contains('lrd-sec-collapsed'));
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                toggle();
            });
            head.addEventListener('dblclick', (e) => {
                // A double-click that lands on a real control is the
                // control's, not ours - the distro heading carries the
                // Balance and + Add buttons. Our own arrow still counts.
                const hit = e.target.closest && e.target.closest(
                    'button, input, select, textarea');
                if (hit && hit !== btn) return;
                toggle();
            });
            this._setSectionCollapsed(container,
                localStorage.getItem(`ledRasterPanelCollapsed_${id}`) === '1');
        });
    }

    // Whether `container`'s fold hides `el`: the fold hides exactly the
    // section's body (.lrd-sec-body / .panel-content, style.css) and any
    // strip marked to fold with it (.lrd-sec-folds, a distro card's
    // OUTPUTS row), so an element on the header or on anything else the
    // section carries outside its body stays visible through the fold.
    _sectionFoldHides(container, el) {
        const parts = container.querySelectorAll(
            ':scope > .lrd-sec-body, :scope > .panel-content, :scope > .lrd-sec-folds');
        return [...parts].some(p => p.contains(el));
    }

    _setSectionCollapsed(container, collapsed) {
        container.classList.toggle('lrd-sec-collapsed', collapsed);
        // A tray section re-stacks its column now, in this frame (the
        // tray's observer only schedules, app-dock.js _dockMasonryWatch).
        if (typeof this._dockMasonryNow === 'function') {
            this._dockMasonryNow(container);
        }
        const btn = container.querySelector(
            ':scope > .panel-header .lrd-sec-arrow, '
            + ':scope > .lrd-sec-head .lrd-sec-arrow');
        if (btn) {
            btn.setAttribute('aria-expanded', String(!collapsed));
            btn.title = collapsed ? _t('Expand section') : _t('Collapse section');
        }
        const id = container.dataset.lrdSecId;
        if (id) {
            try {
                localStorage.setItem(`ledRasterPanelCollapsed_${id}`,
                                     collapsed ? '1' : '0');
            } catch (_) { /* storage full/blocked: state just won't persist */ }
        }
    }

    /**
     * Expand every collapsed section above `el`, persisting the expansion.
     * The focus-restore rule: a field the app is programmatically focusing
     * (after a rebuild, or from a test driving the editors) must be visible,
     * so the section it lives in opens rather than swallowing the focus.
     */
    _expandSectionsFor(el) {
        for (let n = el && el.parentElement; n; n = n.parentElement) {
            if (!n.classList) continue;
            // A field that lives inside a closed tile is the same case one
            // register down: the restore is about to focus it, so the tile
            // opens - and records the opening, or the next rebuild would
            // close the editor around the caret.
            if (n.classList.contains('lrd-tile')
                    && !n.classList.contains('lrd-tile-open')) {
                this._setTileOpen(n, true);
            }
            // Only a fold that actually HIDES the field: the fold hides the
            // section's body, and a control on its header (the dock's ≡,
            // a name box) or on a strip that rides outside the fold (a
            // distro's LEGS line, a box's cable sheet) is visible folded.
            // Unfolding for those rewrote the user's fold on every
            // rebuild that restored focus into a header control.
            if (n.classList.contains('lrd-sec-collapsed')
                    && this._sectionFoldHides(n, el)) {
                this._setSectionCollapsed(n, false);
            }
            // A backup nested in a redundant pair hides WHOLE when its main
            // folds (the pair is one thing), so a restore aiming inside the
            // backup must open the MAIN - a sibling, which the ancestor
            // walk alone would never touch.
            if (n.classList.contains('lrd-red-pair')) {
                const main = n.firstElementChild;
                if (main && main.classList
                        && main.classList.contains('lrd-sec-collapsed')
                        && !main.contains(el)) {
                    this._setSectionCollapsed(main, false);
                }
            }
            // The dock folds by the SIDEBAR machinery, not the section
            // machinery, and the port chips' editors live inside it - so a
            // restore aiming into a collapsed tray reopens it through its
            // own toggle, which is what persists the state and settles the
            // canvas around the returning height.
            if (n.id === 'hardware-dock'
                    && n.classList.contains('collapsed')) {
                const toggle =
                    document.getElementById('hardware-dock-toggle');
                if (toggle) toggle.click();
            }
        }
    }

    /**
     * Tiles: a port or a multi drawn as one dense cell of a wrapping grid,
     * with its editor folded inside it (style.css .lrd-tile). Clicking the
     * face opens the editor in place; one editor per box at a time, so
     * opening a tile closes whichever neighbor was open.
     *
     * Which tile is open lives HERE (`_openTiles`, boxId -> tileId), never
     * in the DOM: both panels that draw tiles rebuild wholesale on every
     * resolution, and the open editor has to come back by id through the
     * wipe - the same reason the fold state lives off the markup. In memory
     * only, on purpose: an editor is a gesture, not a preference, so unlike
     * the fold it does not outlive the page.
     */
    _tileOpenId(boxId) {
        return (this._openTiles || {})[boxId] || null;
    }

    _setTileOpen(tile, open, focusFace) {
        if (!tile) return;
        const boxId = tile.dataset.lrdTileBox || '';
        const id = tile.dataset.lrdTile || '';
        if (!this._openTiles) this._openTiles = {};
        // Where the clicked face is on the screen, to hold it there.
        const tray = focusFace && tile.closest('#hardware-dock-body');
        const heldAt = tray ? tile.getBoundingClientRect().top : 0;
        if (open) {
            const prev = this._openTiles[boxId];
            if (prev && prev !== id) {
                // the box's other open tile closes as this one opens
                const el = document.querySelector(
                    `[data-lrd-tile="${prev}"]`);
                if (el) {
                    el.classList.remove('lrd-tile-open');
                    const f = el.querySelector(':scope > .lrd-tile-face');
                    if (f) f.setAttribute('aria-expanded', 'false');
                }
            }
            this._openTiles[boxId] = id;
        } else if (this._openTiles[boxId] === id) {
            delete this._openTiles[boxId];
        }
        tile.classList.toggle('lrd-tile-open', open);
        // The tray lays itself out around the new size in this frame, the
        // way a fold does: the columns under it and the snake brackets,
        // which otherwise stayed where the closed chips had been, drawn
        // across the editor. The editor that closed may have been above
        // this one, so the tray scrolls to keep the clicked face where it
        // was clicked, as a rebuild does (renderHardwareDock).
        if (typeof this._dockMasonryNow === 'function') {
            this._dockMasonryNow(tile);
        }
        if (tray) tray.scrollTop += tile.getBoundingClientRect().top - heldAt;
        // Opening grows the tile, and in a scrolling host (the dock's body
        // caps its height) the editor can land partly outside the visible
        // area - open half-off-screen, with the face no longer clickable
        // where the eye left it. Nearest-edge scrolling keeps the opened
        // tile in view and is a no-op when it already is.
        if (open && tile.scrollIntoView) {
            tile.scrollIntoView({ block: 'nearest' });
        }
        const face = tile.querySelector(':scope > .lrd-tile-face');
        if (face) {
            face.setAttribute('aria-expanded', String(open));
            // Closing from inside the editor would otherwise drop focus into
            // a field that just went display:none - the tile is the stop the
            // gesture came from, so it is where focus goes back to.
            if (!open && focusFace) face.focus();
        }
    }

    _wireTiles(scope) {
        scope.querySelectorAll('.lrd-tile').forEach(tile => {
            if (tile.dataset.lrdTileWired) return;
            const face = tile.querySelector(':scope > .lrd-tile-face');
            if (!face) return;
            // A tile with no editor folded inside it (a FREE circuit chip -
            // there is no override to edit until a circuit holds the tail)
            // is a plain drag handle: wiring it would make its face toggle
            // an empty body open and closed.
            if (!tile.querySelector(':scope > .lrd-tile-body')) return;
            tile.dataset.lrdTileWired = '1';
            // The face is a real tab stop: the old rows were keyboard-
            // reachable through their inputs, and a tile whose fields are
            // hidden until opened would otherwise take that access away.
            // Enter/Space open it, Escape anywhere in the tile closes it.
            face.tabIndex = 0;
            face.setAttribute('role', 'button');
            face.setAttribute('aria-expanded',
                              String(tile.classList.contains('lrd-tile-open')));
            const toggle = () => this._setTileOpen(
                tile, !tile.classList.contains('lrd-tile-open'), true);
            face.addEventListener('click', toggle);
            face.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggle();
                }
            });
            tile.addEventListener('keydown', (e) => {
                if (e.key === 'Escape'
                        && tile.classList.contains('lrd-tile-open')) {
                    e.stopPropagation();
                    this._setTileOpen(tile, false, true);
                }
            });
        });
    }

    /**
     * Re-pin every sidebar toggle and re-size the canvas backing store to the
     * wrapper it now has.
     *
     * The canvas is sized in setupCanvas() from wrapper.clientWidth/Height,
     * and its only automatic trigger is the window resize listener - so a
     * panel that changed width without the window changing leaves the canvas
     * painting at its old pixel size, with a black strip where the panel used
     * to be. Cheap enough to call on every frame of a drag.
     *
     * With { ifResized: true } (the settles after a layout change) the wall
     * is redrawn only when the size really changed, and not while a panel's
     * fold is still running: a fold is about 180 ms, a redraw of a big wall
     * up to 70, so a redraw per frame of the fold dropped its frames and
     * drew sizes that were gone a moment later. The canvas is measured once
     * the fold has ended instead (one redraw, where there were four).
     */
    remeasureCanvas(opts) {
        (this._sidebarPositioners || []).forEach(fn => {
            try { fn(); } catch (_) { /* a panel may not be in the DOM */ }
        });
        // The tray's columns and snake brackets follow its width, on every
        // frame of a drag and at each settle (app-dock.js).
        if (typeof this._dockFollowWidth === 'function') this._dockFollowWidth();
        const renderer = window.canvasRenderer;
        if (!renderer) return;
        const onlyIfResized = !!(opts && opts.ifResized === true);
        if (onlyIfResized && this._waitForPanelFolds()) return;
        // setupCanvas() renders as its last step, so this is one paint.
        if (renderer.setupCanvas) renderer.setupCanvas(onlyIfResized ? { ifResized: true } : undefined);
        else if (renderer.render) renderer.render();
    }

    // True when a panel's width or height is still moving (a fold under
    // way): the canvas is measured again once every such move has ended,
    // canceled or finished (one wait, however many settles ask).
    _waitForPanelFolds() {
        const moving = this._panelFoldsMoving();
        if (!moving.length) return false;
        if (!this._panelFoldWait) {
            this._panelFoldWait = Promise.allSettled(moving.map(a => a.finished)).then(() => {
                this._panelFoldWait = null;
                this.remeasureCanvas({ ifResized: true });
            });
        }
        return true;
    }

    // A panel's size on its way through a transition.
    _isPanelFold(el, property) {
        return (property === 'width' || property === 'height')
            && !!(el && el.matches)
            && el.matches('.lrd-panel, #left-sidebar, #right-sidebar');
    }

    // The panel folds running right now.
    _panelFoldsMoving() {
        if (typeof document.getAnimations !== 'function' || typeof CSSTransition !== 'function') return [];
        return document.getAnimations().filter(a => a instanceof CSSTransition
            && a.playState === 'running'
            && a.effect && this._isPanelFold(a.effect.target, a.transitionProperty));
    }

    /**
     * One layout change, three re-measures. The panels' width transition runs
     * ~180ms, so measuring once measures the wrong frame - the canvas would
     * settle at whatever width it happened to have mid-animation.
     *
     * Collapse, view switching (updateViewSidebars) and the end of a
     * drag-resize (theme.js, through window.app) all land here, so there is
     * one mechanism for this rather than one per caller. A live drag suppresses
     * the transition and calls remeasureCanvas() directly instead.
     */
    settleLayout() {
        const settle = () => this.remeasureCanvas({ ifResized: true });
        requestAnimationFrame(settle);
        setTimeout(settle, 60);
        setTimeout(settle, 220);
    }

    /**
     * The hardware dock belongs to the two hardware views and nowhere else:
     * processors and ports describe how signal reaches the cabinets, distros
     * and multis how power does, and neither means anything in Pixel Map,
     * Cabinet ID or Show Look - so the tray and its toggle leave layout
     * completely everywhere else (.view-hidden is display:none, not a
     * collapse). That is the whole reason a user who only ever opens Pixel
     * Map sees nothing new. The Signal and Power middle sidebars used to be
     * two more rows of this table; they retired when the dock absorbed the
     * hardware surfaces, and the canvas got their width back.
     *
     * The table shape stays (one row per view-scoped panel, the same shape
     * as the collapse and resize tables in initSidebarToggles above and
     * theme.js's PANELS): a future view-scoped panel is a row here rather
     * than a near-copy of this function.
     *
     * Collapsed state is untouched here: collapsing the tray and then
     * leaving its views must not silently re-expand it on the way back.
     */
    updateViewSidebars(mode) {
        // The Settings panel's title bar says which view's settings it holds.
        const viewName = document.getElementById('left-sidebar-view');
        const tab = document.querySelector(`.view-tab[data-mode="${mode}"]`);
        if (viewName) viewName.textContent = tab ? tab.textContent.trim() : '';
        const panels = [
            { sidebarId: 'hardware-dock', toggleId: 'hardware-dock-toggle', modes: ['data-flow', 'power'] },
        ];
        let touched = false;
        panels.forEach(({ sidebarId, toggleId, modes }) => {
            const sidebar = document.getElementById(sidebarId);
            if (!sidebar) return;
            touched = true;
            const btn = toggleId ? document.getElementById(toggleId) : null;
            const visible = modes.includes(mode);
            sidebar.classList.toggle('view-hidden', !visible);
            if (btn) btn.classList.toggle('view-hidden', !visible);
        });
        // The dock's CONTENT is per-view too - processors in Data, distros
        // in Power - so entering either view redraws it for that view.
        if (typeof this.renderHardwareDock === 'function') {
            try { this.renderHardwareDock(); } catch (_) {}
        }
        if (!touched) return;
        // A whole flex column appearing or disappearing changes the width the
        // canvas has to fill, and moves every toggle - and the dock changes
        // the HEIGHT the canvas has to fill the same way.
        this.settleLayout();
    }

    // Check if server has restarted - if so, clear localStorage
    // Also fetch server-side preferences so all clients share the same config
    async checkServerSession() {
        try {
            const response = await fetch('/api/server-session');
            const data = await response.json();
            // A reload counts only on the server that wrote its record
            // (app-start-page.js _takeReloadPlace).
            this._serverSessionId = data && data.session_id ? data.session_id : null;
            const savedSessionId = localStorage.getItem('ledRasterServerSession');

            if (savedSessionId !== data.session_id) {
                // Server has restarted - clear all localStorage and use defaults
                console.log('Server restarted - clearing localStorage and using defaults');
                localStorage.removeItem('ledRasterSize');
                localStorage.removeItem('ledRasterClientProps');
                localStorage.removeItem('ledRasterPropsVersion');
                localStorage.setItem('ledRasterServerSession', data.session_id);
                // Apply preferences-based raster size after reset
                this.loadRasterSize();
            } else {
                // Same server session - load from localStorage
                console.log('Same server session - loading from localStorage');
                this.loadRasterSize();
            }
        } catch (e) {
            console.error('Error checking server session:', e);
            // On error, just load from localStorage
            this.loadRasterSize();
        }

        // Fetch server-side preferences (shared across all clients)
        try {
            const prefResp = await fetch('/api/preferences');
            const serverPrefs = await prefResp.json();
            if (serverPrefs && Object.keys(serverPrefs).length > 0) {
                // Server has preferences, use them (overrides localStorage)
                this._serverPreferences = serverPrefs;
                console.log('Loaded server-side preferences:', Object.keys(serverPrefs));
            } else {
                // No server prefs yet, seed from localStorage if available
                const localPrefs = this.getLocalPreferences();
                if (Object.keys(localPrefs).length > 0) {
                    this._serverPreferences = localPrefs;
                    // Push local prefs to server so other clients pick them up
                    fetch('/api/preferences', {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(localPrefs)
                    });
                    console.log('Seeded server preferences from localStorage');
                }
            }
        } catch (e) {
            console.error('Error fetching server preferences:', e);
        }
        // The printed keys and the 3D hint follow the person's Controls,
        // and the log says which keys they changed.
        if (typeof this.refreshControlLabels === 'function') {
            this.refreshControlLabels();
            sendClientLog('controls_in_use', this.controlsLogSummary());
        }
        // The saved cable stock presets, before the project loads: the
        // pristine startup show takes the default one's stock in the same
        // pass that takes the cable unit (app-cable-stock.js).
        if (typeof this.loadCableStockPresets === 'function') {
            try { await this.loadCableStockPresets(); } catch (e) { /* none saved yet */ }
        }
    }
    
    connectWebSocket() {
        // The page's id goes with the socket: the server lets a launch page
        // closed with its start page up give the start page to the next
        // page once this socket is gone (app-start-page.js _claimLaunchPage),
        // and a guide running here holds the show only while it is up
        // (routes_project guide_page). The same id every request carries.
        const page = typeof this.launchPageId === 'function' ? this.launchPageId() : PAGE_CLIENT_ID;
        // The page says itself that it leaves (_sayGoodbye). Left to the
        // socket's own beforeunload, a person who was asked and stayed had a
        // page with a dead socket.
        this.socket = io({ closeOnBeforeunload: false, ...(page ? { query: { page } } : {}) });
        this._wireLiveWrites();
        // A save or a quit made without this page: it sends what it still
        // has waiting and answers (app-project-io.js).
        this.socket.on('save_check', (data) => this._answerSaveCheck(data && data.ask));
        // The show was saved, by another page or by the launcher.
        this.socket.on('project_saved', (data) => this._savedElsewhere(data || {}));
        this.socket.on('connect', () => {
            this._socketConnects = (this._socketConnects || 0) + 1;
            document.getElementById('status-message').textContent = _t('Connected');
            // (a message sent while the connection was down never comes)
            PREFS_WRITE.last = PREFS_WRITE.held = null;
            sendClientLog('socket_connect');
        });
        this.socket.on('disconnect', () => {
            document.getElementById('status-message').textContent = _t('Disconnected');
            this._landedAtDrop = LIVE_WRITES.landed;
            sendClientLog('socket_disconnect');
        });
        // A reconnect's copy of the show is taken in and shown; nothing
        // worked out on the way is written back (FOLLOWING).
        this.socket.on('project_data', (data) => this._asFollower(() => {
            console.log('WEBSOCKET project_data received');
            // The server sends this on every connect. The FIRST connect's copy
            // usually lands a few ms after loadProject's own read has finished
            // (measured: every time), so it is the project as it was before
            // anything the page did since; adopting it threw those edits off
            // the page (CI, 2026-10-18: a wall seeded right after load read
            // 0 kg). loadProject already holds that state, so the first copy
            // is dropped once the load is done, when it is the show the load
            // read. A first connect that only completes after another page
            // changed the show (a slow join, a drop mid-handshake) brings a
            // different one: this page heard none of the change, so it reads
            // the show again and follows it (_catchUpFirstConnect). A
            // reconnect's copy still applies: the server is the truth after
            // a disconnect.
            const firstConnect = (this._socketConnects || 0) <= 1 && !this._firstProjectDataSeen;
            this._firstProjectDataSeen = true;
            if (firstConnect && this._initialLoadComplete) {
                const loaded = this._loadedShowJson;
                this._loadedShowJson = null;
                const same = typeof loaded === 'string' && typeof this._canonicalJson === 'function'
                    && this._canonicalJson(data) === loaded;
                if (same) {
                    sendClientLog('socket_project_data_skipped', { reason: 'first_connect_after_load' });
                } else {
                    sendClientLog('socket_project_data_first_differs', {
                        layers: data && data.layers ? data.layers.length : 0,
                        compared: typeof loaded === 'string',
                    });
                    this._catchUpFirstConnect();
                }
                return;
            }
            // A write of this page's own still on its way: this copy does
            // not hold it yet, and taken in it would also drop the saves
            // queued behind it (_putLayer, a show that was replaced). The
            // show is read again once they have landed. A page that was
            // busy for long meets this: what was clicked meanwhile and the
            // socket's reconnect come due together (2026-12-16).
            if (this._initialLoadComplete && (LIVE_WRITES.out > 0 || this._restorePutPending)) {
                this._resyncWanted = true;
                sendClientLog('socket_project_data_waits_for_own', { out: LIVE_WRITES.out });
                return;
            }
            // Or one that landed since the socket dropped. The server made
            // this copy as the socket came back, and it can get here after
            // the answer to a change stored later: taken in, it took that
            // change off the page while the server kept it (CI,
            // 2026-12-23: the screen just added was gone).
            if (this._initialLoadComplete && this._landedAtDrop !== undefined
                    && this._ownWritesSince(this._landedAtDrop)) {
                sendClientLog('socket_project_data_older_than_own',
                              { landed: LIVE_WRITES.landed - this._landedAtDrop });
                this._readShowAgain(true);
                return;
            }
            sendClientLog('socket_project_data', { layers: data.layers ? data.layers.length : 0 });
            
            // Preserve client-side properties when server sends project data
            const savedClientProps = {};
            if (this.project && this.project.layers) {
                this.project.layers.forEach(layer => {
                    savedClientProps[layer.id] = this.extractClientSideProps(layer);
                });
            }
            
            // A reconnect takes the server's canvas sizes as they are: the
            // server's word is the truth after a disconnect (2026-11-10).
            // The page used to keep the size it had (a guard from when the
            // launch's Canvas Size never reached the server), and wrote it
            // onto whichever canvas the server's copy had active. A size
            // that changes here says so in the log.
            const beforeReconnect = this._initialLoadComplete ? this.project : null;
            this.project = data;
            this.dedupeProjectLayers('socket_project_data');
            // The keys the server's copy of each screen holds, before the
            // defaults below fill the rest in.
            const serverKeys = new Map((this.project.layers || []).map(l => [l.id, new Set(Object.keys(l))]));
            if (data && data.raster_width && data.raster_height) {
                this.syncRasterFromProject();
                this.saveRasterSize();
            }

            if (beforeReconnect && typeof this._logCanvasSizesTaken === 'function') {
                this._logCanvasSizesTaken(beforeReconnect, this.project, 'reconnect');
            }

            // Restore client-side properties and layer defaults.
            // On reconnect (after sleep), skip preference enforcement, the project
            // already has the correct state from before the disconnect.
            this.loadClientSideProperties({ skipPreferences: this._initialLoadComplete });
            
            // Also restore any in-memory props we had, where the server's
            // copy holds none: the server's word is the truth after a
            // disconnect, and a tablet waking from sleep shows the data map,
            // power map and processor other pages gave the show meanwhile
            // (applyServerLayer `follow`, 2026-11-10).
            if (this.project && this.project.layers) {
                this.project.layers.forEach(layer => {
                    const memProps = savedClientProps[layer.id];
                    if (memProps) {
                        // Only apply if the value was actually set (not undefined)
                        Object.keys(memProps).forEach(key => {
                            if (memProps[key] !== undefined && !(serverKeys.get(layer.id) || new Set()).has(key)) {
                                layer[key] = memProps[key];
                            }
                        });
                    }
                });
            }
            
            // Re-select current layer to sync currentLayer reference
            if (this.currentLayer) {
                const layerId = this.currentLayer.id;
                const updatedLayer = this.project.layers.find(l => l.id === layerId);
                if (updatedLayer) {
                    this.currentLayer = updatedLayer;
                }
            }

            this.updateUI();
        }));
        this.socket.on('layer_updated', (layer) => {
            console.log('WEBSOCKET layer_updated received for layer:', layer.id);
            const echo = layer && layer._echo;
            if (layer) delete layer._echo;
            this._onSocketLayerUpdated(layer, echo);
        });
        // A whole project replaced (routes_project _emit_project_replaced),
        // or any other change to the show (emit_project_edited: reason
        // 'edit'). `_rev` numbers the message (routes_project project_rev).
        this.socket.on('project_updated', (data) => {
            const mark = data && data._replace;
            if (!mark) return;
            if (mark.show) SERVER_LINK.show = mark.show;
            delete data._replace;
            if (typeof data._rev === 'number') mark.rev = data._rev;
            delete data._rev;
            this._onProjectReplaced(data, mark);
        });
        // Which show is open (routes_project show_token), after a connect's
        // project_data: a write refused while the app seemed gone is sent
        // later only to the show it was made on (SERVER_LINK.held).
        this.socket.on('project_show', (data) => {
            if (data && data.show) SERVER_LINK.show = data.show;
        });
        // Which page's guide holds the show (routes_project guide_page):
        // while it is another page's, this one changes nothing on it.
        this.socket.on('guide_state', (data) => {
            this._guidePage = data && typeof data.page === 'string' ? data.page : null;
            sendClientLog('guide_state', { elsewhere: this._guideRunningElsewhere() });
        });
        const takePreferences = PREFS_WRITE.onLost = (prefs) => {
            PREFS_WRITE.last = PREFS_WRITE.held = null;
            this._serverPreferences = prefs;
            // the Quick Palettes may now come from the user's own eight
            if (typeof this.renderQuickPalettes === 'function') this.renderQuickPalettes();
            // and the printed keys from the person's Controls
            if (typeof this.refreshControlLabels === 'function') this.refreshControlLabels();
        };
        this.socket.on('preferences_updated', (prefs, from) => {
            console.log('WEBSOCKET preferences_updated received');
            const own = !!from && from.page === PAGE_CLIENT_ID;
            if (PREFS_WRITE.last !== null && !(own && from.write === PREFS_WRITE.last)) {
                if (!own) PREFS_WRITE.held = prefs;
                return;
            }
            takePreferences(prefs);
        });
        // The app quit or went away: the page dims and waits for it
        // (app-server-link.js). After the handlers above, so a connect
        // has been counted when it asks.
        if (typeof this._wireServerLink === 'function') this._wireServerLink();
        if (typeof this._wireAssistant === 'function') this._wireAssistant();
    }

    // The page is going: the server is told now, before the next page asks
    // for anything, and it closes the socket. The page never closes it by
    // hand: the server answers a close from the thread that reads, while the
    // one that writes may still hold a message for this page, and a message
    // after the close reads as a broken connection. Told in a message, the
    // server closes behind the last one it had to send. Said once for each
    // connection: a page that was not asked comes here twice as it goes, and
    // by the second time the server may be closing.
    _sayGoodbye() {
        try {
            const transport = this.socket.io.engine.transport;
            if (transport === this._goodbyeSaidOn) return;
            this._goodbyeSaidOn = transport;
            transport.removeAllListeners();
            if (transport.name === 'websocket') transport.send([{ type: 'close' }]);
            else transport.close();      // long polling says it the same way
        } catch (_) { /* not connected: nobody to tell */ }
    }

    // layer_updated: a screen as the server now holds it. `echo` names the
    // PUT it answers when it was one of this page's own (routes_layers
    // update_layer stamps it; the socket handler takes it off the layer).
    _onSocketLayerUpdated(layer, echo) {
        // The server's copy of this page's write is here, whatever is done
        // with it below: from now on another page's copy is newer than it
        // (_noteLayerWriteOut).
        if (layer && echo && echo.client && echo.client === this._echoClientId) {
            this._layerWriteEchoed(layer.id, echo.seq);
        }
        // Undo audit: while an undo/redo restore PUT is on its way to the
        // server, a layer_updated broadcast describes the PRE-restore
        // server state (typically the very edit being undone - e.g. the
        // just-committed drag's offsets). Applying it re-imposed the
        // undone edit on the restored client project; the restore PUT's
        // own adopted response is the reconciliation for this window.
        if (this._restorePutPending) {
            sendClientLog('socket_layer_updated_suppressed_during_restore',
                          { id: layer.id });
            return;
        }
        // The echo of this page's own PUT. An older one would put a
        // stale copy back over a newer edit. The newest one usually
        // holds exactly what the page already has, and applying it
        // anyway rebuilt the whole tray at whatever moment it landed -
        // under load, mid-drag, so a drag back to the tray missed its
        // drop (full suite, 2026-10-19). Other windows' echoes apply.
        const own = !!(echo && echo.client === this._echoClientId);
        // The echo of a write made before this page put a whole show in
        // place since (an undo, a guide's end, a show opened): the server
        // holds that show over it, and so does the page (_noteShowReplaced).
        if (own && this._echoBeforeReplace(layer.id, echo.seq)) {
            sendClientLog('socket_layer_updated_suppressed_replaced', { id: layer.id, seq: echo.seq });
            return;
        }
        // A guide running here on its demo show, after another page put a
        // show of its own on the server (_onProjectReplaced): that page's
        // screens are not the demo's, whatever their ids.
        if (!own && this._guideShowReplaced) {
            if (typeof this._guideHoldsWindow === 'function' && this._guideHoldsWindow()) {
                sendClientLog('socket_layer_updated_held_by_guide', { id: layer.id });
                return;
            }
            this._guideShowReplaced = false;
        }
        // The echo of this page's own save, while a hand is still on a
        // gesture (a drag, a slider, a picker): held until it lets go,
        // then run as it would have (_holdForGesture).
        if (own && this._holdForGesture(`echo:${layer.id}`,
                () => this._onSocketLayerUpdated(layer, echo))) {
            sendClientLog('socket_layer_updated_held_for_gesture', { id: layer.id });
            return;
        }
        if (own) {
            const latest = (this._layerPutSeq && this._layerPutSeq.get(layer.id)) || 0;
            if (echo.seq < latest) {
                sendClientLog('socket_layer_updated_suppressed_older_put', { id: layer.id });
                return;
            }
            // The newest one: applied only when the server changed
            // something the page does not already hold (a normalized
            // path, a derived field); the same copy is let go.
            const mine = (this.project && this.project.layers || []).find(l => l.id === layer.id);
            // A screen this page has taken out since (deleted, or its
            // project replaced): the echo landed after the delete.
            // Applying it put the screen back on this page only, the
            // server no longer holding it; a reload over the emptied
            // launch project came back with its startup screen (CI,
            // 2026-11-04). The server holds socket sends while the
            // socket upgrades from polling, so an echo can land well
            // after its PUT's own answer and the DELETE's.
            if (!mine) {
                sendClientLog('socket_layer_updated_suppressed_gone', { id: layer.id });
                return;
            }
            this._keepUnsavedEdits(mine, layer);
            if (typeof this._canonicalJson === 'function'
                    && this._canonicalJson(mine) === this._canonicalJson(layer)) {
                sendClientLog('socket_layer_updated_suppressed_same_copy', { id: layer.id });
                return;
            }
        }
        // Another page's save of a screen (its PUT names the page): a
        // change made elsewhere, kept as one undo step here
        // (_recordForeignStep), after any step of this page's own still
        // waiting.
        const otherPage = !own && !!(echo && echo.client);
        if (otherPage && typeof this._flushPendingSaveState === 'function') this._flushPendingSaveState();
        // A number held here: its ticks so far are its own step, not the
        // other page's (app-history _numberHoldCheckpoint).
        if (otherPage && typeof this._numberHoldCheckpoint === 'function') this._numberHoldCheckpoint();
        sendClientLog('socket_layer_updated', { id: layer.id, own: !!own });
        // The server's copy of a screen is taken in and shown; nothing
        // worked out on the way is written back (FOLLOWING). Another
        // page's change, or the server's own, is followed field for field
        // (applyServerLayer `follow`), and Screen Info shows it when the
        // screen is selected here, a field being typed in kept as typed.
        this._asFollower(() => {
            const typing = own ? null : this._typingInScreenInfo();
            this.applyServerLayer(layer, 'socket_layer_updated', { ownEcho: own, follow: !own });
            if (otherPage) this._recordForeignStep();
            this.updateUI();
            if (!own) this._showFollowedScreen(layer.id, typing);
        });
    }

    // The Screen Info field the person is typing in and has not committed,
    // as {el, value}, or null (the rule a replace of the show keeps,
    // _adoptReplacedProject).
    _typingInScreenInfo() {
        const el = document.activeElement;
        if (!el || !el.id || !this._screenInfoShown || !this._screenInfoShown.has(el.id)) return null;
        if (typeof this._screenInfoTouched !== 'function' || !this._screenInfoTouched(el)) return null;
        return { el, value: el.value };
    }

    // A screen another page (or the server) changed, shown in Screen Info
    // when it is one of the selection; the field being typed in keeps its
    // typing, and the baseline beneath it is the server's value, so leaving
    // the field still commits it.
    _showFollowedScreen(layerId, typing) {
        const selected = typeof this.getSelectedLayers === 'function' ? this.getSelectedLayers() : [];
        if (!selected.some(l => l && l.id === layerId)) return;
        if (typeof this.loadLayerToInputs !== 'function') return;
        try { this.loadLayerToInputs(); } catch (_) { return; }
        if (typing && document.activeElement === typing.el && typing.el.value !== typing.value) {
            typing.el.value = typing.value;
        }
        sendClientLog('follow_screen_info_shown', { id: layerId, keptTyping: !!typing });
    }

    // ── THE WHOLE PROJECT REPLACED (2026-11-09) ──
    //
    // Owner: once the app is running it is "treated like a live service":
    // every tab, browser and tablet on it shows the show the server holds.
    // A show opened, File > New, an undo or a redo, a group change, a
    // guide's demo show and its end replace the whole project, and the
    // server tells every page (routes_project _emit_project_replaced).
    // Until now the pages dropped that message and kept showing the old
    // show, and their next save wrote the old show's screens into the new.
    //
    // The query a replacing request carries (`reason`, and this page's
    // number for the request, so its echo can be told apart). Noted with
    // how many other pages' replaces this page had taken in when it went.
    _replaceQuery(reason) {
        const token = this._replaceTokenSeq = (this._replaceTokenSeq || 0) + 1;
        if (!this._replacesSent) this._replacesSent = new Map();
        this._replacesSent.set(token, this._foreignReplaces || 0);
        return `reason=${encodeURIComponent(reason)}&token=${token}`;
    }

    _onProjectReplaced(project, mark) {
        if (!project || !Array.isArray(project.layers) || !mark) return;
        const reason = mark.reason || 'restore';
        // Another change to the show: its own way in (_onProjectEdited).
        if (reason === 'edit') {
            if (mark.client && mark.client === PAGE_CLIENT_ID) {
                sendClientLog('socket_project_edited_own');
                return;
            }
            this._onProjectEdited(project, mark);
            return;
        }
        // A message older than the show this page last took in whole.
        if (reason !== 'resync' && typeof mark.rev === 'number' && mark.rev <= (this._syncRev || 0)
                && !(mark.client && mark.client === PAGE_CLIENT_ID)) {
            sendClientLog('socket_project_replaced_older', { reason, rev: mark.rev, have: this._syncRev || 0 });
            return;
        }
        if (mark.client && mark.client === PAGE_CLIENT_ID) {
            // This page's own request: it holds the project already. Unless
            // another page's replace was taken in after the request went
            // and the server then stored this one over it: the server holds
            // this page's request again, and the page follows it.
            const sent = this._replacesSent;
            const at = sent && mark.token != null ? sent.get(mark.token) : undefined;
            if (sent && mark.token != null) sent.delete(mark.token);
            if (at === undefined || at === (this._foreignReplaces || 0)) {
                sendClientLog('socket_project_replaced_own', { reason });
                return;
            }
            sendClientLog('socket_project_replaced_own_after_other', { reason });
        }
        // Still loading: the load's own read may be from before the
        // replace, so the project is read again once the load is done
        // (loadProject).
        if (!this._initialLoadComplete) {
            this._replacedDuringLoad = true;
            sendClientLog('socket_project_replaced_during_load', { reason });
            return;
        }
        // A guide running on this page works on its own demo show and puts
        // the person's project back when it ends; it is never pulled out
        // from under the person watching it.
        // The other page's screens that follow it (their layer_updated
        // echoes) are of that other show too, and are let go as well
        // (_onSocketLayerUpdated) until the guide ends.
        if (typeof this._guideHoldsWindow === 'function' && this._guideHoldsWindow()) {
            this._guideShowReplaced = true;
            sendClientLog('socket_project_replaced_held_by_guide', { reason, from: mark.client || null });
            return;
        }
        this._guideShowReplaced = false;
        // The server's show put back over a change it refused: the same
        // show, nothing of this page's still on its way.
        if (reason === 'resync') {
            this._adoptReplacedProject(project, mark);
            return;
        }
        this._foreignReplaces = (this._foreignReplaces || 0) + 1;
        // From here no save of the show going reaches the server, where it
        // would write its screens into the new show under the same ids
        // (_putLayer). A hand still on a gesture (a drag, a slider) keeps
        // the old show under it until it lets go, then the page follows.
        this._retireProject(this.project);
        if (this._holdForGesture('project_replaced', () => this._adoptReplacedProject(project, mark))) {
            sendClientLog('socket_project_replaced_held_for_gesture', { reason });
            return;
        }
        this._adoptReplacedProject(project, mark);
    }

    // The show going: its project and its screens, so a save made from
    // either after the replace is dropped (_putLayer).
    _retireProject(project) {
        if (!project || typeof project !== 'object') return;
        if (!this._retiredProjects) {
            this._retiredProjects = new WeakSet();
            this._retiredLayers = new WeakSet();
        }
        this._retiredProjects.add(project);
        (Array.isArray(project.layers) ? project.layers : []).forEach(l => {
            if (l && typeof l === 'object') this._retiredLayers.add(l);
        });
    }

    _adoptReplacedProject(project, mark) {
        const reason = mark.reason || 'restore';
        const sameShow = SAME_SHOW_REPLACES.has(reason);
        const before = this.project;
        // What the person is typing and has not committed. On the same
        // show it stays in its field (and commits to the screen of the same
        // id when they press Enter or leave the field); on another show it
        // goes, and the field shows the new show's value.
        const active = document.activeElement;
        let typed = null;
        if (sameShow && active && active.id) {
            if (active.id === 'project-name') {
                if (before && active.value !== before.name) typed = active.value;
            } else if (this._screenInfoShown && this._screenInfoShown.has(active.id)
                    && typeof this._screenInfoTouched === 'function' && this._screenInfoTouched(active)) {
                typed = active.value;
            }
        }
        // A name being typed in the Screens list (or a canvas's, a group's,
        // a beach's) commits when its field lets go, to the screen it was
        // opened on. Another show's screen may carry the same id, so on a
        // different show the name goes back and the field lets go now,
        // while the show it belongs to is still the page's.
        if (!sameShow && active && active.matches
                && active.matches('.layer-name-input, .canvas-name-input, .screen-group-name-input, .beach-name-input')) {
            active.value = active.defaultValue;
            active.blur();
        }
        if (sameShow) {
            // a snapshot still waiting is of this page's own edit, before the replace
            if (typeof this._flushPendingSaveState === 'function') this._flushPendingSaveState();
            if (typeof this._numberHoldCheckpoint === 'function') this._numberHoldCheckpoint();
        } else if (this._saveStateTimer) {
            // the show it was of is gone, and its history with it
            clearTimeout(this._saveStateTimer);
            this._saveStateTimer = null;
            this._pendingSaveAction = null;
            this._pendingSaveKey = null;
        }
        // From here the page takes in a change it did not make: it works
        // out what to show and writes none of it (FOLLOWING).
        this._asFollower(() => this._takeReplacedProject(project, mark, { before, active, typed, sameShow }));
    }

    _takeReplacedProject(project, mark, { before, active, typed, sameShow }) {
        const reason = mark.reason || 'restore';
        // the same show's canvases taking another size (an undo, another
        // page's edit) say so in the log (app-canvas-ui _logCanvasSizesTaken)
        if (sameShow && typeof this._logCanvasSizesTaken === 'function') {
            this._logCanvasSizesTaken(before, project, `project_replaced_${reason}`);
        }
        // The show read again from the server after this page's writes
        // landed (_liveWritesSettled): the echoes of those writes still on
        // the socket are older than it (_noteShowReplaced). A replace the
        // socket brought carries no `seqs`: it came in the server's order.
        if (mark.seqs instanceof Map) this._noteShowReplaced(mark.seqs, { follow: true });
        this._noteScreenKeys(project);
        this.project = project;
        this.dedupeProjectLayers('socket_project_replaced');
        this.project.layers.forEach(layer => {
            if (typeof this.applyMissingLayerDefaults === 'function') this.applyMissingLayerDefaults(layer);
            if (typeof this.normalizeLoadedPowerFlowPattern === 'function') this.normalizeLoadedPowerFlowPattern(layer);
            if (typeof this._fillLayerDefaults === 'function') this._fillLayerDefaults(layer);
        });
        // A group change this page still has on its way answers for the
        // project before this one: let go (app-screen-groups
        // _commitGroupChange drops the answer).
        this._groupOut = null;
        if (typeof this._resetMultiBaseline === 'function') this._resetMultiBaseline();
        if (typeof this._qpProjectChanged === 'function') this._qpProjectChanged();
        this._circuitTailCache = null;
        if (sameShow) {
            // the selection follows its ids; one that is gone is let go
            if (typeof this._reconcileSelectionAfterRestore === 'function') this._reconcileSelectionAfterRestore();
        } else {
            // a different show: the page lands on it as a load does
            this._editorDraft = null;
            if (typeof this._selectOpeningScreen === 'function') this._selectOpeningScreen();
        }
        if (reason === 'new') this._takeNewProjectRaster();
        if (typeof this.syncRasterFromProject === 'function') {
            try { this.syncRasterFromProject(); } catch (_) { /* no canvas yet */ }
        }
        if (!sameShow) {
            // This page's undo history was of the show that went: an Undo
            // here would put it back over the new one. The new history
            // starts from the show as it came, saved or not as the server
            // says.
            this._serverUnsaved = mark.unsaved === true;
            this._unsavedCarried = mark.unsaved === true;
            this.resetHistory('Initial State');
            this._unsavedCarried = false;
        }
        // The launch's start page, or a startup picker, asked about the
        // project that was there: a show opened or made new elsewhere
        // answered it.
        if (reason === 'open' || reason === 'new') this._launchAnsweredElsewhere();
        // The stand-in screen a launch or a File > New makes: this page's
        // question closes when it went, and comes up when it is here with
        // nobody on this page asking (app-start-page.js _standInWatch).
        if (typeof this._standInWatch === 'function') this._standInWatch(reason);
        try { this.updateCustomFlowUI(); } catch (_) { /* no flow panel */ }
        try { this.updateCustomPowerUI(); } catch (_) { /* no power panel */ }
        if (typeof this._refreshPowerPanelsAfterRestore === 'function') this._refreshPowerPanelsAfterRestore();
        this.updateUI();
        if (typeof this.loadLayerToInputs === 'function') {
            try { this.loadLayerToInputs(); } catch (_) { /* inputs are optional here */ }
        }
        if (typed !== null && document.activeElement === active) active.value = typed;
        if (!sameShow && window.canvasRenderer) window.canvasRenderer.fitToView();
        else if (window.canvasRenderer) window.canvasRenderer.render();
        if (typeof mark.rev === 'number') this._syncRev = Math.max(this._syncRev || 0, mark.rev);
        // The processors and the port map are read through their own
        // routes (resolved counts, labels): read again when they changed.
        const hardware = (p) => JSON.stringify([p && p.processors, p && p.port_assignments,
            p && p.snakes, p && p.fiberCables, p && p.fiberSignals, p && p.network]);
        if (hardware(before) !== hardware(this.project) && typeof this.refreshProcessors === 'function') {
            this.refreshProcessors();
        }
        // Another page's change to this show: one undo step here, so an
        // Undo on this page never takes it back together with this page's
        // own last change, and a Redo brings it back.
        // The server's "unsaved" is the show's (the page that changed it
        // said so); this page does not say it again.
        if (sameShow && typeof mark.unsaved === 'boolean') this._serverUnsaved = mark.unsaved;
        if (sameShow && reason !== 'resync') this._recordForeignStep();
        // Following another window's guide onto its demo show: said once.
        if (reason === 'guide' && !this._followingGuide && typeof this._toast === 'function') {
            this._toast(_t('A guide is running in another window. Your show comes back when the guide ends.'), false, 6000);
        }
        if (reason !== 'edit' && reason !== 'resync') this._followingGuide = reason === 'guide';
        sendClientLog('socket_project_replaced', {
            reason,
            from: mark.client || null,
            layers: this.project.layers.length,
            selected: this.currentLayer ? this.currentLayer.id : null,
            keptTyping: typed !== null,
        });
    }

    // File > New on another page: the raster its page gives the new show
    // (createNewProject: the preference size, sent with keep_pristine), so
    // both pages show the same one.
    _takeNewProjectRaster() {
        if (typeof this.getPreferences !== 'function' || !this.project) return;
        const prefs = this.getPreferences();
        const w = Number(prefs && prefs.rasterWidth), h = Number(prefs && prefs.rasterHeight);
        if (!(w > 0 && h > 0)) return;
        const sizes = { raster_width: w, raster_height: h, show_raster_width: w, show_raster_height: h };
        Object.assign(this.project, sizes);
        const canvases = Array.isArray(this.project.canvases) ? this.project.canvases : [];
        const active = canvases.find(c => c && c.id === this.project.active_canvas_id) || canvases[0];
        if (active) Object.assign(active, sizes);
    }

    _launchAnsweredElsewhere() {
        this._startupPickerToken = (this._startupPickerToken || 0) + 1;
        if (this._startupWaiting === 'launch' || this._startupWaiting === 'new') this._startupWaiting = null;
        if (typeof this.startPageOpen === 'function' && this.startPageOpen()
                && this._startPageReason !== 'guide' && typeof this.closeStartPage === 'function') {
            this.closeStartPage();
        }
        const picker = document.getElementById('preset-picker-modal');
        if (picker && picker.style.display === 'block' && this._pickerMode === 'startup'
                && typeof this.closePresetPicker === 'function') {
            this._pickerFromStartPage = false;
            this.closePresetPicker();
        }
        this._startupTargetId = null;
    }

    // ── ANY OTHER CHANGE TO THE SHOW (2026-11-10) ──
    //
    // A screen added or deleted (Add, Duplicate, Paste, a preset), a
    // processor, a canvas, the port map, a beach, the Screens list's order,
    // the distros, the binder, the pull sheet, the cable stock: the server
    // sends every page the show as it now stands (routes_project
    // emit_project_edited), and every page but the one that made the
    // change takes it in as the same show (_adoptReplacedProject): its
    // selection by id, its tab, a field being typed in, its history with
    // one more step. Quietly: nothing is said.
    _onProjectEdited(project, mark) {
        if (!this._initialLoadComplete) {
            this._replacedDuringLoad = true;
            sendClientLog('socket_project_replaced_during_load', { reason: 'edit' });
            return;
        }
        // A newer show already taken in (a read after this page's own
        // writes, or a later message) holds this one.
        if (typeof mark.rev === 'number' && mark.rev <= (this._syncRev || 0)) {
            sendClientLog('socket_project_edited_older', { rev: mark.rev, have: this._syncRev || 0 });
            return;
        }
        // A guide on this page works on its demo show; no other page can
        // change it meanwhile (the server refuses them).
        if (typeof this._guideHoldsWindow === 'function' && this._guideHoldsWindow()) {
            sendClientLog('socket_project_edited_held_by_guide', { from: mark.client || null });
            return;
        }
        // This page's own change still on its way: this copy of the show
        // does not hold it yet. Read again once it has landed.
        if (LIVE_WRITES.out > 0 || this._restorePutPending) {
            this._editWaiting = true;
            sendClientLog('socket_project_edited_waits_for_own', { out: LIVE_WRITES.out });
            return;
        }
        // A hand on a gesture keeps the show under it until it lets go.
        if (this._holdForGesture('project_edited', () => this._onProjectEdited(project, mark))) {
            sendClientLog('socket_project_edited_held_for_gesture', {});
            return;
        }
        this._adoptReplacedProject(project, mark);
    }

    _wireLiveWrites() {
        LIVE_WRITES.onSettled = () => this._liveWritesSettled();
        LIVE_WRITES.onGuideRefused = (path) => this._guideRefused(path);
    }

    // Whether a write of this page's is out, or landed since LANDED (what
    // LIVE_WRITES.landed read then): a copy of the show made in between may
    // not hold it.
    _ownWritesSince(landed) {
        return LIVE_WRITES.out > 0 || LIVE_WRITES.landed !== landed;
    }

    // The show read again once this page's writes have landed: now, with
    // none out. RESYNC: the server's own word, no step in the undo history.
    _readShowAgain(resync) {
        if (resync) this._resyncWanted = true; else this._editWaiting = true;
        if (LIVE_WRITES.out === 0) setTimeout(() => this._liveWritesSettled(), 0);
    }

    // Every write of this page's own has landed: the show is read again
    // when another page's change waited for them, or a change of this
    // page's was refused (the server's show goes back on the page).
    _liveWritesSettled() {
        if (!this._editWaiting && !this._resyncWanted) return;
        if (this._liveReread) return;
        const resync = !!this._resyncWanted;
        this._editWaiting = false;
        this._resyncWanted = false;
        // how far this page's writes had got when the read went: their
        // echoes are older than what it brings (_noteShowReplaced)
        let seqs = null;
        let replaces = 0;
        let landed = 0;
        this._liveReread = Promise.resolve(typeof this._layerSavesSettled === 'function'
            ? this._layerSavesSettled() : null)
            .then(() => {
                seqs = this._layerSeqsNow();
                replaces = this._showReplaceMark();
                landed = LIVE_WRITES.landed;
                return fetch('/api/project');
            })
            .then(res => {
                const rev = Number(res.headers.get('X-Project-Rev'));
                const unsaved = res.headers.get('X-Project-Unsaved') === '1';
                return res.json().then(p => ({ p, rev, unsaved }));
            })
            .then(({ p, rev, unsaved }) => {
                this._liveReread = null;
                // a show this page put in place after the read went holds
                // this answer (_catchUpFirstConnect)
                if (this._replacedSince(replaces)) {
                    sendClientLog('live_reread_after_own_replace', { layers: (p.layers || []).length });
                    return;
                }
                const mark = { reason: resync ? 'resync' : 'edit', client: '', token: null, unsaved, seqs };
                if (Number.isFinite(rev)) mark.rev = rev;
                // something new went out meanwhile, landed or not: read
                // again after it
                if (this._ownWritesSince(landed)) {
                    this._readShowAgain(resync);
                    return;
                }
                this._onProjectReplaced(p, mark);
            })
            .catch((err) => {
                this._liveReread = null;
                sendClientLog('live_reread_failed', { error: String(err && err.message || err) });
            });
    }

    // The first connect's copy was not the show the load read: another
    // page changed it while this page was joining, before its socket could
    // hear the change. The copy itself is not taken: it may have left the
    // server before the load's own read did (a polling socket holds it
    // until its next poll), so the show is read again, once this page's
    // own writes have landed, and followed the way another page's edit is
    // (_onProjectEdited: the selection by id, one undo step).
    _catchUpFirstConnect() {
        if (this._firstConnectCatchUp) return;
        let seqs = null;
        let replaces = 0;
        let landed = 0;
        const read = () => Promise.resolve(typeof this._layerSavesSettled === 'function'
            ? this._layerSavesSettled() : null)
            .then(() => {
                seqs = this._layerSeqsNow();
                replaces = this._showReplaceMark();
                landed = LIVE_WRITES.landed;
                return fetch('/api/project');
            })
            .then(res => {
                const rev = Number(res.headers.get('X-Project-Rev'));
                const unsaved = res.headers.get('X-Project-Unsaved') === '1';
                return res.json().then(p => ({ p, rev, unsaved }));
            })
            .then(({ p, rev, unsaved }) => {
                // This page put a show in place after the read went (the
                // launch putting a show back after an interrupted guide, a
                // show opened): the answer is the show it replaced, and
                // taken in it put that one back on the page while the
                // server kept the new one (CI, 2026-12-01). Let go.
                if (this._replacedSince(replaces)) {
                    sendClientLog('first_connect_reread_after_own_replace', { layers: (p.layers || []).length, rev });
                    return;
                }
                // a write of this page's went out meanwhile, landed or
                // not: read after it
                if (this._ownWritesSince(landed)) return read();
                sendClientLog('first_connect_reread', { layers: (p.layers || []).length, rev });
                this._onProjectReplaced(p, { reason: 'edit', client: '', token: null, unsaved, seqs });
                if (Number.isFinite(rev)) this._syncRev = Math.max(this._syncRev || 0, rev);
            });
        this._firstConnectCatchUp = read()
            .catch((err) => {
                sendClientLog('first_connect_reread_failed', { error: String(err && err.message || err) });
            })
            .finally(() => { this._firstConnectCatchUp = null; });
    }

    // Which page's guide holds the show, when it is not this one.
    _guideRunningElsewhere() {
        return !!(this._guidePage && this._guidePage !== PAGE_CLIENT_ID);
    }

    // Asked before a change that would replace the show (Open, New, Undo,
    // Redo, a guide): with a guide running on another page, the change is
    // not made and the person is told where the guide is.
    _refuseWhileGuideElsewhere(what) {
        if (!this._guideRunningElsewhere()) return false;
        sendClientLog('guide_elsewhere_refused', { what: what || null });
        this._sayGuideElsewhere();
        return true;
    }

    _sayGuideElsewhere() {
        const now = Date.now();
        if (this._guideSaidAt && now - this._guideSaidAt < 3000) return;
        this._guideSaidAt = now;
        if (typeof this._toast === 'function') {
            this._toast(_t('A guide is running in another window. Finish it there first.'), true, 5000);
        }
    }

    // The server refused a change of this page's: a guide runs on another
    // page (routes_project). Said once, and the show as the server holds
    // it goes back on the page once this page's writes have landed.
    _guideRefused(path) {
        sendClientLog('guide_elsewhere_server_refused', { path: path || null });
        this._sayGuideElsewhere();
        this._readShowAgain(true);
    }

    // CHANGES FROM ANOTHER PAGE, AS ONE UNDO STEP (2026-11-10). Every page
    // keeps its own history of whole-show snapshots. A change made on
    // another page and left out of it was lost to an Undo here: the step
    // before held the show without it, and the Redo after did not bring it
    // back. So the changes other pages make between two of this page's own
    // steps are one step of their own: Undo here takes them back (on every
    // page), Redo brings them back. Taken straight, never through
    // saveState, whose commit passes would write back to the server.
    _recordForeignStep() {
        if (!Array.isArray(this.history) || this.historyIndex < 0 || !this.project) return;
        const json = JSON.stringify(this.project, this._snapshotReplacer);
        // compared as the server would write them (key order aside)
        const now = this._canonicalJson(JSON.parse(json));
        const same = (p) => !!p && this._canonicalJson(p) === now;
        const tip = this.history[this.historyIndex];
        if (tip && same(tip.project)) return;
        const atEnd = this.historyIndex === this.history.length - 1;
        // The step before the other pages' changes: when they come back to
        // it (another page's undo), the step goes again. Read loosely: the
        // server's copy fills defaults the page's own load did not have
        // (a screen's `locked: false`), and those are no change.
        const loose = (v) => {
            const walk = (x) => {
                if (Array.isArray(x)) return '[' + x.map(walk).join(',') + ']';
                if (x && typeof x === 'object') {
                    const keys = Object.keys(x).filter(k => !(k.length > 1 && k.charAt(0) === '_')
                        && !(x[k] === undefined || x[k] === null || x[k] === false || x[k] === ''
                            || (Array.isArray(x[k]) && !x[k].length)
                            || (x[k] && typeof x[k] === 'object' && !Array.isArray(x[k]) && !Object.keys(x[k]).length)))
                        .sort();
                    return '{' + keys.map(k => JSON.stringify(k) + ':' + walk(x[k])).join(',') + '}';
                }
                return JSON.stringify(x);
            };
            return walk(v);
        };
        if (tip && tip.action === FOREIGN_STEP && atEnd && this.historyIndex > 0
                && loose(this.history[this.historyIndex - 1].project) === loose(JSON.parse(json))) {
            this.history.pop();
            this.historyIndex -= 1;
            sendClientLog('foreign_step_undone_elsewhere', { historyIndex: this.historyIndex });
            return;
        }
        const snapshot = JSON.parse(json);
        if (typeof this._shareBinderLogo === 'function') this._shareBinderLogo(snapshot, tip ? tip.project : null);
        const state = {
            action: FOREIGN_STEP,
            project: snapshot,
            timestamp: Date.now(),
            redraw: typeof this._powerRedrawRecord === 'function' ? this._powerRedrawRecord() : null,
            quickPalette: typeof this._qpHistoryRecord === 'function' ? this._qpHistoryRecord(true) : null,
        };
        if (tip && tip.action === FOREIGN_STEP && atEnd) {
            // more from other pages since: the same step
            this.history[this.historyIndex] = state;
        } else {
            if (!atEnd) this.history = this.history.slice(0, this.historyIndex + 1);
            this.history.push(state);
            if (this.history.length > this.maxHistory) this.history.shift();
            else this.historyIndex++;
        }
        sendClientLog('foreign_step', { historyIndex: this.historyIndex, historyLength: this.history.length });
    }

    // Extract client-side only properties from a layer.
    //
    // v0.11.0: `group_id` does NOT belong here, for the same reason
    // `canvas_id` / `show_canvas_id` never have. This list (and its twin in
    // saveClientSideProperties / loadClientSideProperties) exists for fields
    // the SERVER does not round-trip, which are then re-applied on top of a
    // server payload and cached in localStorage keyed by layer id. group_id
    // is server-owned and whitelisted on PUT /api/layer/<id>, so it already
    // survives every round trip; adding it would let a stale membership from
    // a previous project be re-stamped onto a same-numbered layer.
    extractClientSideProps(layer) {
        return {
            dataFlowColor: layer.dataFlowColor,
            arrowColor: layer.arrowColor,
            dataFlowLabelSize: layer.dataFlowLabelSize,
            arrowLineWidth: layer.arrowLineWidth,
            primaryColor: layer.primaryColor,
            primaryTextColor: layer.primaryTextColor,
            backupColor: layer.backupColor,
            backupTextColor: layer.backupTextColor,
            randomDataColors: layer.randomDataColors,
            flowPattern: layer.flowPattern,
            bitDepth: layer.bitDepth,
            frameRate: layer.frameRate,
            processorType: layer.processorType,
            lowLatency: layer.lowLatency,
            portMappingMode: layer.portMappingMode,
            portNumberOrder: layer.portNumberOrder,
            portLabelTemplatePrimary: layer.portLabelTemplatePrimary,
            portLabelTemplateReturn: layer.portLabelTemplateReturn,
            portLabelOverridesPrimary: layer.portLabelOverridesPrimary,
            portLabelOverridesReturn: layer.portLabelOverridesReturn,
            customPortPaths: layer.customPortPaths,
            customPortIndex: layer.customPortIndex,
            customPortOverrides: layer.customPortOverrides,
            customPortCleared: layer.customPortCleared,
            screenNameSizeCabinet: layer.screenNameSizeCabinet,
            screenNameSizeDataFlow: layer.screenNameSizeDataFlow,
            screenNameSizePower: layer.screenNameSizePower,
            screenNameOffsetXPixelMap: layer.screenNameOffsetXPixelMap,
            screenNameOffsetYPixelMap: layer.screenNameOffsetYPixelMap,
            screenNameOffsetXCabinet: layer.screenNameOffsetXCabinet,
            screenNameOffsetYCabinet: layer.screenNameOffsetYCabinet,
            screenNameOffsetXDataFlow: layer.screenNameOffsetXDataFlow,
            screenNameOffsetYDataFlow: layer.screenNameOffsetYDataFlow,
            screenNameOffsetXPower: layer.screenNameOffsetXPower,
            screenNameOffsetYPower: layer.screenNameOffsetYPower,
            screenNameOffsetXRigging: layer.screenNameOffsetXRigging,
            screenNameOffsetYRigging: layer.screenNameOffsetYRigging,
            screenNameOffsetXShowLook: layer.screenNameOffsetXShowLook,
            screenNameOffsetYShowLook: layer.screenNameOffsetYShowLook,
            labelLinesOffsetXPixelMap: layer.labelLinesOffsetXPixelMap,
            labelLinesOffsetYPixelMap: layer.labelLinesOffsetYPixelMap,
            labelLinesOffsetXShowLook: layer.labelLinesOffsetXShowLook,
            labelLinesOffsetYShowLook: layer.labelLinesOffsetYShowLook,
            labelLinesOffsetXDataFlow: layer.labelLinesOffsetXDataFlow,
            labelLinesOffsetYDataFlow: layer.labelLinesOffsetYDataFlow,
            labelLinesOffsetXPower: layer.labelLinesOffsetXPower,
            labelLinesOffsetYPower: layer.labelLinesOffsetYPower,
            labelInfoOffsetXPixelMap: layer.labelInfoOffsetXPixelMap,
            labelInfoOffsetYPixelMap: layer.labelInfoOffsetYPixelMap,
            gradientEnabled: layer.gradientEnabled,
            transparentFill: layer.transparentFill,
            rotation: layer.rotation,
            rotateLabels: layer.rotateLabels,
            rotateXY: layer.rotateXY,
            showRotation: layer.showRotation,
            gradientType: layer.gradientType,
            gradientScope: layer.gradientScope,
            gradientPanelAlternate: layer.gradientPanelAlternate,
            gradientRadialCenterX: layer.gradientRadialCenterX,
            gradientRadialCenterY: layer.gradientRadialCenterY,
            gradientRadialRadius: layer.gradientRadialRadius,
            gradientAngle: layer.gradientAngle,
            gradientOpacity: layer.gradientOpacity,
            gradientBlend: layer.gradientBlend,
            gradientStops: layer.gradientStops,
            panelColorMode: layer.panelColorMode,
            panelColors: layer.panelColors,
            showDataFlowPortInfo: layer.showDataFlowPortInfo,
            showDataFlowPortLoad: layer.showDataFlowPortLoad,
            showPowerCircuitInfo: layer.showPowerCircuitInfo,
            showPowerNferTags: layer.showPowerNferTags,
            showPowerCircuitAmps: layer.showPowerCircuitAmps,
            showPowerCableTags: layer.showPowerCableTags,
            showDataCableTags: layer.showDataCableTags,
            powerVoltage: layer.powerVoltage,
            powerVoltageCustom: layer.powerVoltageCustom,
            powerAmperage: layer.powerAmperage,
            powerAmperageCustom: layer.powerAmperageCustom,
            panelWatts: layer.panelWatts,
            panelWattsAvg: layer.panelWattsAvg,
            panelWattsIdle: layer.panelWattsIdle,
            powerBrightness: layer.powerBrightness,
            powerPlanAverage: layer.powerPlanAverage,
            powerMaximize: layer.powerMaximize,
            powerOrganized: layer.powerOrganized,
            powerNumberOrder: layer.powerNumberOrder,
            powerCustomPath: layer.powerCustomPath,
            powerFlowPattern: layer.powerFlowPattern,
            powerLineWidth: layer.powerLineWidth,
            powerLineColor: layer.powerLineColor,
            powerArrowColor: layer.powerArrowColor,
            powerRandomColors: layer.powerRandomColors,
            powerColorCodedView: layer.powerColorCodedView,
            powerCircuitColors: layer.powerCircuitColors,
            powerLabelSize: layer.powerLabelSize,
            powerLabelBgColor: layer.powerLabelBgColor,
            powerLabelTextColor: layer.powerLabelTextColor,
            powerLabelTemplate: layer.powerLabelTemplate,
            powerLabelOverrides: layer.powerLabelOverrides,
            powerCircuitCables: layer.powerCircuitCables,
            dataJumpV: layer.dataJumpV,
            dataJumpH: layer.dataJumpH,
            powerJumpV: layer.powerJumpV,
            powerJumpH: layer.powerJumpH,
            powerCustomPaths: layer.powerCustomPaths,
            powerCustomIndex: layer.powerCustomIndex,
            powerCustomOverrides: layer.powerCustomOverrides,
            powerCleared: layer.powerCleared,
            powerSplitters: layer.powerSplitters,
            border_color_pixel: layer.border_color_pixel,
            border_color_cabinet: layer.border_color_cabinet,
            border_color_data: layer.border_color_data,
            border_color_power: layer.border_color_power,
            weight_unit: layer.weight_unit,
            panel_weight: layer.panel_weight,
            infoLabelSize: layer.infoLabelSize,
            // Text layer properties
            textContent: layer.textContent,
            textContentPixelMap: layer.textContentPixelMap,
            textContentCabinetId: layer.textContentCabinetId,
            textContentShowLook: layer.textContentShowLook,
            textContentDataFlow: layer.textContentDataFlow,
            textContentPower: layer.textContentPower,
            textContentOverridePixelMap: layer.textContentOverridePixelMap,
            textContentOverrideCabinetId: layer.textContentOverrideCabinetId,
            textContentOverrideShowLook: layer.textContentOverrideShowLook,
            textContentOverrideDataFlow: layer.textContentOverrideDataFlow,
            textContentOverridePower: layer.textContentOverridePower,
            textWidth: layer.textWidth,
            textHeight: layer.textHeight,
            fontSize: layer.fontSize,
            fontFamily: layer.fontFamily,
            fontColor: layer.fontColor,
            bgColor: layer.bgColor,
            bgOpacity: layer.bgOpacity,
            textAlign: layer.textAlign,
            textPadding: layer.textPadding,
            showBorder: layer.showBorder,
            borderColor: layer.borderColor,
            showOnPixelMap: layer.showOnPixelMap,
            showOnCabinetId: layer.showOnCabinetId,
            showOnShowLook: layer.showOnShowLook,
            showOnDataFlow: layer.showOnDataFlow,
            showOnPower: layer.showOnPower,
            showRasterSize: layer.showRasterSize,
            showProjectName: layer.showProjectName,
            showDate: layer.showDate,
            showPrimaryPorts: layer.showPrimaryPorts,
            showBackupPorts: layer.showBackupPorts,
            showCircuits: layer.showCircuits,
            showSinglePhase: layer.showSinglePhase,
            showThreePhase: layer.showThreePhase,
            fontBold: layer.fontBold,
            fontItalic: layer.fontItalic,
            fontUnderline: layer.fontUnderline,
            // Image layer Drop Shadow. The server does store these now, but a
            // socket echo of a layer that was PUT before the shadow edit would
            // otherwise land on top of it and un-shadow the layer for a frame.
            imageShadowEnabled: layer.imageShadowEnabled,
            imageShadowColor: layer.imageShadowColor,
            imageShadowOpacity: layer.imageShadowOpacity,
            imageShadowAngle: layer.imageShadowAngle,
            imageShadowDistance: layer.imageShadowDistance,
            imageShadowSpread: layer.imageShadowSpread,
            imageShadowSize: layer.imageShadowSize,
            // Image layer opacity: same echo race as the shadow block.
            imageOpacity: layer.imageOpacity,
            // An image or text layer's Rotation (app-layer-turn.js), the same.
            layerAngle: layer.layerAngle
        };
    }

    // v0.10.8: merge a server-sent layer into this.project, preserving the
    // client-side-only props the server never round-trips. Shared by the
    // socket `layer_updated` handler and by fetch callers whose response
    // carries the rebuilt layer, so both paths merge identically. Returns
    // false when there is nothing to apply (no layer / no project yet).
    // `ownEcho`: the layer is the echo of this page's own newest PUT, its
    // unsaved edits already kept (_keepUnsavedEdits); anything else is
    // the server's word, and the page's note of what it sent gives way.
    // THE SCREEN THE PAGE HOLDS STAYS THE SAME OBJECT (2026-11-10). The
    // server's copy of a screen (a save's reply, an echo, another page's
    // change) used to take the place of the screen object in the project.
    // Anything still holding the old object (code between two edits, the
    // selection until its next refresh) then wrote into a screen the
    // project no longer had: two quick renames on a slow CI runner read
    // the first name back 50 ms after the second, the first save's reply
    // having replaced the screen just before the second edit went into
    // the old one; the page showed the older name until the second save's
    // reply came back. So the copy is written into the screen the page
    // holds: every key it has, none it lacks. Returns that screen.
    _takeServerCopy(index, copy) {
        const live = this.project.layers[index];
        if (!live || typeof live !== 'object' || live === copy || !copy || typeof copy !== 'object') {
            this.project.layers[index] = copy;
            return copy;
        }
        if (this._groupOut) this._keepGroupChange(live, copy);
        Object.keys(live).forEach(key => {
            if (!Object.prototype.hasOwnProperty.call(copy, key)) delete live[key];
        });
        Object.assign(live, copy);
        return live;
    }

    // THE SERVER'S WORD WINS ON A FOLLOW (2026-11-10). `follow`: another
    // page's save of the screen, or the server's own change to it (a
    // mirror's copy, a panel toggle), as the socket brings it. Every field
    // the server sends is taken, the client-side props too: they were kept
    // here from when the server dropped them on every PUT (all of them are
    // stored since, test_layer_appearance_persistence), and keeping them
    // left a tablet on its own data map, power map or processor after a
    // laptop changed them. Except a field the server's copy does not hold
    // at all (a default this page filled in), and, while this page is
    // still at work on the screen (a hand on a gesture, a save of it on its
    // way), a field changed here since its last save (_keepUnsavedEdits,
    // the rule its own echoes follow), and a field a write of this page's
    // still on its way changes (_keepOwnWrites). A Screen Info field being typed in
    // keeps its typing (_onSocketLayerUpdated).
    applyServerLayer(layer, reason = 'apply_server_layer', opts = {}) {
        if (!layer || !this.project || !this.project.layers) return false;
        const follow = !!(opts && opts.follow);
        const ownEcho = !!(opts && opts.ownEcho);
        const index = this.project.layers.findIndex(l => l.id === layer.id);
        const live = index >= 0 ? this.project.layers[index] : null;
        // the fields this page's writes of the screen, still on their way,
        // change: kept over another page's copy (_noteLayerWriteOut)
        const out = follow && live ? this._layerWritesOutKeys(layer.id) : null;
        if (follow && live && (this._gestureHeld() || this._layerHasNewerPut(layer.id) || out.size)) {
            this._keepOwnWrites(live, layer, out);
            this._keepUnsavedEdits(live, layer);
        } else if (!ownEcho) {
            this._noteLayerHeld(layer);
        }
        // A followed screen, until this page next saves it whole
        // (_putLayer): the echo of a save of this page's that went before
        // the follow is the server's word too, never re-stamped with the
        // followed values (the server stored this page's save after them).
        if (follow) {
            if (!this._followedLayers) this._followedLayers = new Set();
            this._followedLayers.add(layer.id);
        }
        const followed = !!(this._followedLayers && this._followedLayers.has(layer.id));
        if (index >= 0) {
            // Preserve client-side properties when server sends layer
            // update: on a follow, and on any copy of a followed screen,
            // only those the server's copy lacks.
            const clientProps = this.extractClientSideProps(live);
            const lacking = follow || followed;
            const held = this._takeServerCopy(index, layer);

            // Restore client props
            Object.keys(clientProps).forEach(key => {
                if (clientProps[key] === undefined) return;
                if (lacking && Object.prototype.hasOwnProperty.call(layer, key)) return;
                held[key] = clientProps[key];
            });

            if (this.currentLayer && this.currentLayer.id === layer.id) {
                this.currentLayer = held;
            }
            this.dedupeProjectLayers(reason);
        } else {
            this.upsertProjectLayer(layer);
            this.dedupeProjectLayers(`${reason}_upsert`);
        }
        return true;
    }

    loadProject() {
        fetch('/api/project')
            .then(res => {
                // Unsaved edits made before this page loaded (the server
                // keeps the answer: app-project-io markProjectClean).
                this._unsavedCarried = res.headers.get('X-Project-Unsaved') === '1';
                this._serverUnsaved = this._unsavedCarried;
                this._noteOpenShow(res);
                // the newest message to every page this read holds
                // (routes_project project_rev)
                const rev = Number(res.headers.get('X-Project-Rev'));
                if (Number.isFinite(rev)) this._syncRev = Math.max(this._syncRev || 0, rev);
                return res.json();
            })
            .then(data => {
                // Only this load's own pass may owe the startup sync: one a
                // socket copy left owing before the load answered was for a
                // pristine show that may be gone (another page opened a file),
                // and sent now it would put the Preferences' Canvas Size,
                // cable unit and stock on the show this load brings.
                this._owedStartupSync = null;
                // The show as this read had it, before the page works on
                // it: the first connect's copy is dropped only when it is
                // this same show (the project_data handler).
                this._loadedShowJson = !this._firstProjectDataSeen && typeof this._canonicalJson === 'function'
                    ? this._canonicalJson(data) : null;
                this._noteScreenKeys(data);
                this.project = data;
                // The page joins the show as the server holds it: what the
                // load works out (defaults, the opening screen and its
                // canvas, a mirror's copied map, a footer's lift) is shown
                // and never written back over the live show (FOLLOWING).
                // The server keeps the stored copy right itself: it
                // migrates the Names values and normalizes every screen's
                // breakout (app.py, rung for rung with normalizePowerBreakout)
                // as the show opens, so the same passes here only match it.
                const opened = this._asFollower(() => {
                    this.dedupeProjectLayers('load_project');
                    this.migrateGroupNameDisplay();
                    if (data && data.raster_width && data.raster_height) {
                        this.syncRasterFromProject();
                        this.saveRasterSize();
                    }
                    sendClientLog('load_project', { name: data.name, layers: data.layers ? data.layers.length : 0 });
                    // Load client-side properties from localStorage
                    this.loadClientSideProperties();
                    // Auto-select first layer BEFORE updateUI so render has correct data
                    // (the first on the active canvas, so a reload stays on it)
                    return this._selectOpeningScreen();
                });
                // The pristine startup show's Preferences (Canvas Size, cable
                // unit, cable stock), held back by the follow pass above,
                // go to the server now, where its copy differs
                // (app-client-props _sendOwedStartupSync).
                if (typeof this._sendOwedStartupSync === 'function') this._sendOwedStartupSync();
                if (opened) {
                    // Never force-apply defaults to arbitrary loaded projects.
                    // Only apply to true startup default project when criteria
                    // match, and only what it changes: a page joining a startup
                    // show another page has already given the Preferences
                    // finds nothing to change and writes nothing.
                    this.applyPreferencesToDefaultLayerIfMatch(false, { onlyIfChanged: true });
                }

                // A circuit redraw the page was reloaded on ends here, the
                // way Esc ends it (app-run-overrides finishRedrawLeftOpen).
                if (typeof this.finishRedrawLeftOpen === 'function') {
                    const left = this._redrawLeftOnReload();
                    this.finishRedrawLeftOpen(left);
                    // no longer open for a save made without a page either
                    if (left) {
                        fetch('/api/project/unsaved', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ redrawEnded: true }),
                        }).catch(() => { /* the next page to load says it */ });
                    }
                }

                // Save initial state for undo/redo: the show as it came, its
                // commit passes worked out on this page only.
                this._asFollower(() => this.resetHistory('Initial State'));

                // Mark initial load complete. The first connect's project_data
                // is dropped after this (see the socket handler); a later one
                // is a reconnect and does not re-apply preferences.
                this._initialLoadComplete = true;
                // Another page replaced the project while this load was on
                // its way: read it again and follow it (_onProjectReplaced).
                if (this._replacedDuringLoad) {
                    this._replacedDuringLoad = false;
                    fetch('/api/project').then(r => {
                        const rev = Number(r.headers.get('X-Project-Rev'));
                        return r.json().then(p => ({ p, rev }));
                    }).then(({ p, rev }) => {
                        const unsaved = this._serverUnsaved === true;
                        this._onProjectReplaced(p, { reason: 'restore', client: '', token: null, unsaved });
                        if (Number.isFinite(rev)) this._syncRev = Math.max(this._syncRev || 0, rev);
                    }).catch(() => { /* the next replace brings it */ });
                }
                // The carried answer was used by the reset above (or the
                // project is the pristine startup one, which never asks).
                this._unsavedCarried = false;
                if (typeof this._noteUnsavedState === 'function') this._noteUnsavedState();
                // The page paints from the loaded project itself. This used
                // to ride on the first connect's project_data, which landed a
                // moment later and ran updateUI; that copy is now dropped, and
                // without this the show's unit words, the project name and
                // the rest of updateUI stayed as the page shipped.
                this._asFollower(() => this.updateUI());

                // A launch is a fresh project (the app never reopens a
                // show at boot): ask for the first screen's panel once the
                // guide and the What's New window are out of the way
                // (app-presets.js maybeOpenStartupPicker). A reload of
                // this browser tab goes back to its tab instead and asks
                // only if the start page was still up (app-start-page.js
                // resumeOrLaunch). Only the app's first page after the
                // server starts is a launch; any other page joins the show
                // as it stands (_claimLaunchPage).
                if (typeof this.resumeOrLaunch === 'function') this.resumeOrLaunch();
                else if (typeof this.maybeOpenStartupPicker === 'function') this.maybeOpenStartupPicker('launch');

                // Default to Fit view on load. Retry while layout settles: on
                // a slow first paint the canvas wrapper can still be 0-height
                // at +100ms, which computes zoom 0 and leaves the canvas blank
                // until the user manually hits Fit.
                //
                // A view moved at any time before this fit (a hand on the
                // wheel, a drag, a guide, a test's seed) is left alone, so
                // the fit compares with the view the renderer was built
                // with: the canvas takes input from the moment it is there,
                // long before this load answers. Compared with the view at
                // load done, a wheel just before it counted as no move and
                // the fit landed on it (owner, 2026-11-05: zooming or
                // panning right as the app opens stays put). Fitting over a
                // view set after it moved the walls off the canvas under
                // the next drag (CI, 2026-11-04).
                const viewNow = () => window.canvasRenderer.viewKey();
                let viewAtLoad = window.canvasRenderer.openingView;
                const initialFit = (attempt = 0) => {
                    // A panel saved folded folds again as the app starts. A
                    // fit made mid-fold measured a canvas that was still
                    // changing size and left the wall off-center until the
                    // user pressed Fit, so a running fold is waited out.
                    const folding = (document.getAnimations ? document.getAnimations() : []).filter(a =>
                        a.playState === 'running' && a.effect && a.effect.target
                        && ['left-sidebar', 'right-sidebar', 'hardware-dock'].includes(a.effect.target.id));
                    if (folding.length && attempt < 8) {
                        Promise.all(folding.map(a => a.finished.catch(() => {})))
                            .then(() => initialFit(attempt + 1));
                        return;
                    }
                    const viewMoved = viewNow() !== viewAtLoad;
                    window.canvasRenderer.setupCanvas();
                    if (viewMoved) return;
                    window.canvasRenderer.fitToView();
                    if (!window.canvasRenderer.zoom && attempt < 8) {
                        viewAtLoad = viewNow();
                        setTimeout(() => initialFit(attempt + 1), 250);
                    }
                };
                setTimeout(() => initialFit(), 100);
            });
    }
    
    // v0.11.0: 'brompton-ull' used to be its own processor entry holding the
    // Brompton table halved. It is now Brompton + Low Latency, which produces
    // the same numbers from one table. Old files and old presets keep the old
    // value forever, so every load path runs this. Returns true if it changed
    // the layer.
    migrateLowLatencyProcessor(layer) {
        if (!layer || layer.processorType !== 'brompton-ull') return false;
        layer.processorType = 'brompton';
        layer.lowLatency = true;
        return true;
    }

    // v0.11.0 (step 6): a cross-member path entry ({row, col, layerId}) is only
    // meaningful while the layer it names is still a reachable peer of the
    // owner. Three things restore paths without any guarantee of that:
    // localStorage client props (keyed by layer id, so a project with the same
    // ids gets another project's wiring stamped on it), File > Open, and
    // Recent Files. On top of that a group can be dissolved, or a member moved
    // to another canvas, between the save and the load.
    //
    // The server prunes the same entries inside _enforce_group_integrity on
    // every restore, so this pass does not have to be exhaustive - it exists so
    // the canvas does not draw a port reaching into an unrelated screen in the
    // window BEFORE the first sync comes back.
    //
    // Entries with no layerId - every path in every pre-step-6 project - are
    // not touched, not even rewritten, so a project with no cross-member paths
    // comes out of here byte-for-byte as it went in. Returns the number of
    // entries dropped.
    sanitizeCrossLayerPaths(layer) {
        if (!layer || (layer.type || 'screen') !== 'screen') return 0;
        // A group commit is mid-flight: the client's copy is half-written and
        // the repaired project is already on its way back. Judging wiring
        // against a project in that state is exactly how the same sequence of
        // actions produced two different outcomes depending on timing.
        if (this._groupCommitDepth > 0) return 0;
        const layers = (this.project && this.project.layers) || [];
        // THE SERVER'S RULE, deliberately - _prune_cross_layer_paths in app.py:
        // a step is legal while it names a layer that exists and sits in the
        // SAME GROUP as the owner. It is not canPathReachLayer's rule, which
        // additionally requires the same canvas: that is a DRAWABILITY test
        // (the renderer must not paint a cable into another workspace) and it
        // is right for the renderer, but a destructive pass that used it
        // deleted wiring the server had kept, so whether a wall survived
        // "move a member to canvas 2, save, reopen" came down to which pass
        // ran first. The renderer still refuses to draw those steps; this one
        // no longer throws them away.
        const groupIdOf = (l) => {
            if (!l || !l.group_id) return null;
            if (typeof this.resolveGroup === 'function') {
                return this.resolveGroup(l.group_id) ? l.group_id : null;
            }
            return l.group_id;
        };
        const ownGroup = groupIdOf(layer);
        let dropped = 0;
        ['customPortPaths', 'powerCustomPaths'].forEach(key => {
            const paths = layer[key];
            if (!paths || typeof paths !== 'object') return;
            Object.keys(paths).forEach(pathKey => {
                const path = paths[pathKey];
                if (!Array.isArray(path)) return;
                const kept = path.filter(entry => {
                    if (!entry || typeof entry !== 'object') return true;
                    if (entry.layerId === undefined || entry.layerId === null) return true;
                    if (entry.layerId === layer.id) {
                        // "this layer", written the long way. Normalize it to
                        // the plain form the renderers fast-path on.
                        delete entry.layerId;
                        return true;
                    }
                    if (!ownGroup) return false;   // owner is not in a group at all
                    const target = layers.find(l => l && l.id === entry.layerId);
                    if (!target || groupIdOf(target) !== ownGroup) return false;
                    // A cross-layer step with no cell to land on is a
                    // truncated or hand-edited file; the server drops it too.
                    return entry.row !== undefined && entry.row !== null
                        && entry.col !== undefined && entry.col !== null;
                });
                if (kept.length === path.length) return;
                dropped += path.length - kept.length;
                // An emptied path loses its key: a port listed with an empty
                // path reads as hand-routed with nothing drawn.
                if (kept.length === 0) delete paths[pathKey];
                else paths[pathKey] = kept;
            });
        });
        if (dropped > 0) {
            sendClientLog('cross_layer_paths_pruned', {
                layerId: layer.id, layerName: layer.name, entries: dropped,
            });
        }
        return dropped;
    }

    // Run the pass above over every layer, and answer how many entries went.
    //
    // POST /api/project (saveProject) is a straight dict update on the server:
    // no _enforce_group_integrity, no _prune_cross_layer_paths. Whatever the
    // client sends through it BECOMES the canonical project, so a client
    // holding a step the server already pruned would put it straight back -
    // onto layers that are no longer grouped. Callers that save through that
    // route run this first: it applies the server's own rule, so it can only
    // remove what the server would have removed anyway.
    //
    // A project with no cross-member wiring - every project written before
    // v0.11.0 - comes out of here untouched, not even rewritten.
    pruneStaleCrossLayerPaths() {
        const layers = (this.project && this.project.layers) || [];
        let dropped = 0;
        layers.forEach(layer => { dropped += this.sanitizeCrossLayerPaths(layer); });
        return dropped;
    }

    createNewProject({ pick = true } = {}) {
        if (this._refuseWhileGuideElsewhere('new')) return;
        this.resetApplicationState();
        // Another page's replace taken in after this request went: the
        // server stored that one after this one, and this page follows it
        // already (_onProjectReplaced). This answer is let go.
        let replacesAtSend = null;
        let show = null;
        return this._layerSavesSettled().then(() => {
            replacesAtSend = this._foreignReplaces || 0;
            return fetch(`/api/project/new?${this._replaceQuery('new')}`, { method: 'POST' });
        })
            .then(res => {
                show = this._noteOpenShow(res);
                return res.json();
            })
            .then(data => {
                if ((this._foreignReplaces || 0) !== replacesAtSend) {
                    sendClientLog('new_answer_after_other_page', {});
                    return;
                }
                if (!data || !Array.isArray(data.layers)) {
                    sendClientLog('new_project_refused', { error: data && data.error ? data.error : null });
                    return;
                }
                // every save made until now was of the show that went
                this._noteShowReplaced();
                this.project = data;
                this.dedupeProjectLayers('new_project');
                this.project.layers.forEach(layer => this._fillLayerDefaults(layer));
                this.syncRasterFromProject();
                sendClientLog('new_project');
                this.updateUI();

                // Auto-select first layer if available
                if (this.project.layers && this.project.layers.length > 0) {
                    this.selectLayer(this.project.layers[0]);
                    const prefs = this.getPreferences();
                    this.applyPreferencesToCurrentLayer(prefs);
                } else {
                    this.currentLayer = null;
                }

                // Reset raster dimensions to defaults. Both the Pixel Map and
                // Show Look rasters start at the preference size so a new
                // project's Show Look matches (not the server's 1080p default).
                const prefs = this.getPreferences();
                window.canvasRenderer.pixelRasterWidth = prefs.rasterWidth;
                window.canvasRenderer.pixelRasterHeight = prefs.rasterHeight;
                window.canvasRenderer.showRasterWidth = prefs.rasterWidth;
                window.canvasRenderer.showRasterHeight = prefs.rasterHeight;
                document.getElementById('toolbar-raster-width').value = prefs.rasterWidth;
                document.getElementById('toolbar-raster-height').value = prefs.rasterHeight;
                this.syncCanvasSizeList();

                // Undo audit: resetApplicationState() above snapshotted the
                // OLD project (it runs before the fetch), so the first Ctrl+Z
                // in the new project restored - and PUT back - the project the
                // user had just left. Reset again now that this.project IS the
                // new project, the same post-load reset File > Open and Recent
                // Files perform.
                this.resetHistory('Initial State');
                this._tellSaved({ show });

                // Save the default raster size to localStorage
                // This way refresh after "New" will show defaults
                this.saveRasterSize();
                // Persist both rasters to the server so the Show Look raster
                // doesn't snap back to the default on the next project echo.
                // `keep_pristine`: this is the page's own sync, not a user
                // save - the new project stays pristine on the server, so
                // its startup screen follows Preferences until a hand
                // touches it (same marker as the load-time sync in
                // loadClientSideProperties). The build's version rides
                // along and is mirrored here so the first undo snapshot
                // carries it (see appVersion).
                this.project.app_version = this.appVersion();
                this._trackProjectSync(fetch('/api/project', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        raster_width: prefs.rasterWidth,
                        raster_height: prefs.rasterHeight,
                        show_raster_width: prefs.rasterWidth,
                        show_raster_height: prefs.rasterHeight,
                        app_version: this.project.app_version,
                        keep_pristine: true
                    })
                }));

                // Fit to view
                setTimeout(() => {
                    window.canvasRenderer.fitToView();
                }, 100);

                // File > New asks for the panel of the first screen, the
                // same as a launch (app-presets.js maybeOpenStartupPicker).
                if (pick && typeof this.maybeOpenStartupPicker === 'function') this.maybeOpenStartupPicker('new');
            });
    }

    applyPreferencesToCurrentLayer(prefs, { was = null } = {}) {
        if (!this.currentLayer) return;
        this.currentLayer.columns = prefs.columns;
        this.currentLayer.rows = prefs.rows;
        // The cabinet itself (pixels, millimeters, weight) is no longer a
        // preference (1.6.0): the startup screen keeps the server's
        // cabinet until the startup panel pick replaces the screen.
        this.currentLayer.weight_unit = prefs.weightUnit || 'kg';
        this.currentLayer.number_size = prefs.cabinetFontSize;
        this.currentLayer.labelsFontSize = prefs.labelFontSize;
        // The screen name on the other tabs uses the same default size as the
        // Pixel Map label font size, so the name is consistent across tabs.
        this.currentLayer.screenNameSizeCabinet = prefs.labelFontSize;
        this.currentLayer.screenNameSizeDataFlow = prefs.labelFontSize;
        this.currentLayer.screenNameSizePower = prefs.labelFontSize;
        // The tile colors the same way the new colors below are checked:
        // a stored '#FFF' expands, '' or 'abc' falls back to the shipped
        // literal (hexToRgb('#FFF') read as red; '' landed on the server).
        const tile = (value, fallback) => this.normalizeTileColor(value, fallback);
        this.currentLayer.color1 = this.hexToRgb(tile(prefs.color1, '#404680'));
        this.currentLayer.color2 = this.hexToRgb(tile(prefs.color2, '#959CB8'));
        const borderColor = tile(prefs.borderColor, '#FFFFFF');
        this.currentLayer.border_color = borderColor;
        this.currentLayer.border_color_pixel = borderColor;
        this.currentLayer.border_color_cabinet = borderColor;
        this.currentLayer.border_color_data = borderColor;
        this.currentLayer.border_color_power = borderColor;
        this.currentLayer.flowPattern = prefs.flowPattern;
        this.currentLayer.arrowLineWidth = prefs.dataLineWidth;
        this.currentLayer.dataFlowLabelSize = prefs.dataLabelSize;
        this.currentLayer.powerLineWidth = prefs.powerLineWidth;
        this.currentLayer.powerLabelSize = prefs.powerLabelSize;
        // The pristine startup screen is, in effect, a new screen: it takes
        // every color default the Preferences dialog holds (the same set
        // initializeLayerDefaults and addLayer give a screen that is added),
        // not only the tile colors. The literal behind each is what shipped
        // before the preference existed, for a stored value that is not a
        // color. The circuit colors are the preference's A to F.
        const color = (value, fallback) => this.normalizeHexColor(value, fallback);
        this.currentLayer.labelsColor = color(prefs.screenNameColor, '#FFFFFF');
        this.currentLayer.cabinetIdColor = color(prefs.cabinetIdColor, '#FFFFFF');
        this.currentLayer.dataFlowColor = color(prefs.dataLineColor, '#FFFFFF');
        this.currentLayer.arrowColor = color(prefs.dataArrowColor, '#0042AA');
        this.currentLayer.primaryColor = color(prefs.dataPrimaryColor, '#00FF00');
        this.currentLayer.primaryTextColor = color(prefs.dataPrimaryTextColor, '#000000');
        this.currentLayer.backupColor = color(prefs.dataBackupColor, '#FF0000');
        this.currentLayer.backupTextColor = color(prefs.dataBackupTextColor, '#FFFFFF');
        this.currentLayer.powerLineColor = color(prefs.powerLineColor, '#FF0000');
        this.currentLayer.powerArrowColor = color(prefs.powerArrowColor, '#0042AA');
        this.currentLayer.powerLabelBgColor = color(prefs.powerLabelBgColor, '#D95000');
        this.currentLayer.powerLabelTextColor = color(prefs.powerLabelTextColor, '#000000');
        const circuits = this.getPreferenceCircuitColorList(prefs);
        this.currentLayer.powerCircuitColors = {
            A: circuits[0], B: circuits[1], C: circuits[2],
            D: circuits[3], E: circuits[4], F: circuits[5]
        };
        this.currentLayer.processorType = prefs.processorType;
        this.currentLayer.lowLatency = !!prefs.lowLatency;
        this.currentLayer.bitDepth = prefs.bitDepth;
        this.currentLayer.frameRate = prefs.frameRate;
        this.settleProcessing([this.currentLayer]);
        // The pristine screen is re-MADE here, so it takes the Breakout
        // preference outright (when the preference voltage allows it, else
        // the voltage class default) - not merely normalized, which would
        // let an eligible stored choice stand and leave the screen on the
        // breakout of a Save gone by (2026-09-23). An edited screen never
        // comes through here (shouldApplyStartupPreferences).
        this.currentLayer.powerVoltage = prefs.powerVoltage;
        this.currentLayer.powerVoltageCustom = prefs.powerVoltage;
        this.currentLayer.powerBreakoutType = this._preferenceBreakoutFor(prefs).id;
        this.normalizePowerBreakout(this.currentLayer);   // the breakout follows the voltage just written (2026-09-22)
        this.currentLayer.powerAmperage = prefs.powerAmperage;
        this.currentLayer.powerAmperageCustom = prefs.powerAmperage;
        this.currentLayer.panelWatts = prefs.powerWatts;
        this.currentLayer.panelWattsAvg = null;
        this.currentLayer.powerFlowPattern = prefs.powerFlowPattern || 'tl-h';
        this.loadLayerToInputs();
        // `was`: the screen before the Preferences, from a page load. Left
        // as it was, there is nothing to send.
        if (was !== null && JSON.stringify(this.currentLayer, this._snapshotReplacer) === was) {
            sendClientLog('startup_preferences_unchanged', { layerId: this.currentLayer.id });
            return;
        }
        // This PUT is the preference Save re-making the pristine startup
        // screen, not a hand on it: it must not end the pristine state on
        // the server (see _layerPutIsAnEdit), or the screen would stop
        // following Preferences after the next relaunch.
        this._pristinePreferencePut = true;
        try {
            this.updateLayer();
        } finally {
            this._pristinePreferencePut = false;
        }
    }

    // Does a layer PUT made right now count as the USER editing the screen?
    // The answer rides every PUT updateLayer / updateLayers makes as
    // `edited`, and the server ends the project's pristine state only on
    // a PUT that says true (routes_layers update_layer). No while the page
    // is still booting - the load pass writes back what it normalized (a
    // breakout the server lacked) before _initialLoadComplete is set, and
    // nobody has touched anything - and no for the Preferences dialog's
    // own Save re-making the startup screen (applyPreferencesToCurrentLayer
    // raises _pristinePreferencePut around its PUT). Every other PUT is a
    // hand on the screen: the sidebar's updateLayerFromInputs, a drag, the
    // push after an add (add_layer cleared the flag already).
    _layerPutIsAnEdit() {
        return this._initialLoadComplete === true && !this._pristinePreferencePut;
    }

    // THE way a layer is PUT to /api/layer/<id> (2026-09-23). The marker
    // above rides the query string, never the body, so the layer's keys
    // round-trip untouched. Every caller - updateLayer, updateLayers, the
    // eye and lock toggles, both renames - goes through here; a bare
    // fetch PUT elsewhere carried no marker, so hiding, locking or
    // renaming the startup screen left the server pristine and the next
    // preference Save re-made the screen (tests/test_pristine_flag.py
    // closes the list).
    // Resolves once every layer save already made has landed (the tracked
    // updateLayer/updateLayers batches and the per-screen chains). A path
    // that REPLACES the project - New, file open, a recent file - waits on
    // it first, as undo and redo do, so a save still on its way cannot land
    // on the new project's screen with the same id (2026-09-24).
    // A write the page sends on its own (the raster sync after New Project
    // and on load) joins the saves _layerSavesSettled waits on, so File >
    // Open's PUT and an undo's restore cannot be overtaken by it: landing
    // late, it put the new show's default raster on the opened show.
    _trackProjectSync(promise) {
        if (!this._inflightLayerPuts) this._inflightLayerPuts = new Set();
        const tracked = Promise.resolve(promise).catch(() => {});
        this._inflightLayerPuts.add(tracked);
        tracked.then(() => this._inflightLayerPuts.delete(tracked));
        return tracked;
    }

    _layerSavesSettled() {
        const pending = [...(this._inflightLayerPuts || [])]
            .concat([...((this._layerPutChains && this._layerPutChains.values()) || [])])
            // and an undo or redo's restore PUT (app-history
            // _syncRestoredProject), which carries the whole project as it
            // was: landing after New or Open's PUT, it put the undone show
            // back over the new one, its screens under the new screens' ids
            // (2026-11-01: a test's last Undo overwrote the next test's
            // freshly made screen 2 with the old 4-wide one).
            .concat([...(this._restorePutsInFlight || [])]);
        // the pull sheet's POST queue too (the show's cable unit, its edits)
        const sheet = typeof this._pullSheetStateSettled === 'function'
            ? this._pullSheetStateSettled() : null;
        if (sheet) pending.push(sheet);
        // and the pin follows (app-merge-runs _queuePinFollow): a shrink's
        // ports closing up move the cards on the server a moment after the
        // screen's own save. Left out, New or Open could go ahead with one
        // still on its way, and it would move the pins of the show just
        // opened (1.7.0 CI: a shrink read before its pins had moved).
        if (this._pinFollowTail) pending.push(this._pinFollowTail);
        return Promise.all(pending.map(p => Promise.resolve(p).catch(() => {})));
    }

    // Run `fn` as a follow pass (FOLLOWING): the page takes in a change it
    // did not make, and nothing it works out on the way is written.
    _asFollower(fn) {
        FOLLOWING.depth += 1;
        try {
            return fn();
        } finally {
            FOLLOWING.depth -= 1;
        }
    }

    // True while a follow pass runs: a write helper keeps its change on
    // the page and says so in the log (`what`).
    _followingHolds(what, details = {}) {
        if (FOLLOWING.depth <= 0) return false;
        sendClientLog('follow_write_kept_local', Object.assign({ what }, details));
        return true;
    }

    _putLayer(id, body) {
        // A follow pass never writes (FOLLOWING): the screen keeps what it
        // worked out on this page, answered here with its own body as a
        // dropped PUT is below.
        if (this._followingHolds('layer', { id, keys: body && typeof body === 'object' ? Object.keys(body) : [] })) {
            return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        }
        // The screen the page holds keeps its Show Look following its
        // Pixel Map place (_showLookSettle), whichever edit saves it.
        if (body && this.project && (this.project.layers || []).some(l => l.id === id && l === body)) {
            this._showLookSettle(body);
        }
        // The body and the edit marker are taken now; only the send waits
        // for the write before it (_queueLayerWrite).
        const edit = this._layerPutIsAnEdit() ? '?edited=1&' : '?';
        // the fields this save changes, from what the server holds as this
        // page knows it (_layerWritesOutKeys)
        const changed = new Set();
        const payload = this._noteLayerSent(id, body, changed);
        const logLabel = encodeURIComponent(typeof this._putLogLabel === 'function' ? this._putLogLabel() : '');
        // A save of the whole screen carries what it followed.
        if (this._followedLayers && body && this.project
                && (this.project.layers || []).some(l => l.id === id && l === body)) {
            this._followedLayers.delete(id);
        }
        // A PUT still waiting its turn when the whole project is replaced
        // (file open, New, undo, redo) describes a screen that no longer
        // exists - and the new project's screen may carry the same id - so
        // it is dropped, answered locally with its own body. Every caller
        // already ignores an echo from a project that is gone.
        // The same goes for a save made from a show another page replaced
        // (_onProjectReplaced): the project it was made on, or the screen
        // object it carries, is the old show's, and the server's screen
        // with that id is now the new show's.
        const sentProject = this.project;
        const retired = () => !!(this._retiredProjects && (this._retiredProjects.has(sentProject)
            || (body && typeof body === 'object' && this._retiredLayers.has(body))));
        return this._queueLayerWrite(id, (marker) => (
            (this.project !== sentProject || retired())
                ? (retired() && sendClientLog('layer_put_dropped_show_replaced', { id }),
                   new Response(payload, { status: 200, headers: { 'Content-Type': 'application/json' } }))
                : fetch(`/api/layer/${id}${edit + marker}`, {
                    method: 'PUT',
                    // The server's log line names what the person did
                    // (app-history _putLogLabel); a header, so the body
                    // stays the layer byte for byte.
                    headers: { 'Content-Type': 'application/json', 'X-LRD-Action': logLabel },
                    body: payload
                })), changed);
    }

    // One write of screen `id` (a PUT, or a panel POST), sent in its turn:
    // `send(marker)` is called once every write of the screen made before
    // it has been answered, and returns the request's promise. One
    // screen's writes go to the server one after another, in the order
    // they were made. A PUT carries the WHOLE layer as it stood when it
    // was made, and the threaded server can finish two of them out of
    // order, so a busy machine let an older copy land last and undo a
    // newer edit: three quick edits to one screen (distro, number, length)
    // came back without the length (binder test under a parallel run,
    // 2026-09-24). Numbered per screen (the `marker`, seq=&client=) so its
    // echo can be told from an older one's (the socket handler;
    // routes_layers _emit_layer_echo stamps `_echo`).
    // `keys`: the fields of the screen the write changes, kept on the page
    // over another page's copy until the server's copy of this write is
    // back (_layerWritesOutKeys).
    _queueLayerWrite(id, send, keys) {
        if (!this._layerPutSeq) this._layerPutSeq = new Map();
        if (!this._echoClientId) this._echoClientId = PAGE_CLIENT_ID;
        const seq = (this._layerPutSeq.get(id) || 0) + 1;
        this._layerPutSeq.set(id, seq);
        const marker = `seq=${seq}&client=${this._echoClientId}`;
        if (!this._layerPutChains) this._layerPutChains = new Map();
        const prev = this._layerPutChains.get(id) || Promise.resolve();
        const sent = prev.then(() => undefined, () => undefined).then(() => send(marker));
        this._noteLayerWriteOut(id, seq, keys, sent);
        this._layerPutChains.set(id, sent);
        const clear = () => {
            if (this._layerPutChains.get(id) === sent) this._layerPutChains.delete(id);
        };
        sent.then(clear, clear);
        // How many of this screen's writes are still out. Settled before
        // any caller's own .then runs, so a reply's handler sees only the
        // writes queued after it (see _layerHasNewerPut).
        if (!this._layerPutsPending) this._layerPutsPending = new Map();
        this._layerPutsPending.set(id, (this._layerPutsPending.get(id) || 0) + 1);
        const settle = () => {
            const n = (this._layerPutsPending.get(id) || 1) - 1;
            if (n > 0) this._layerPutsPending.set(id, n);
            else this._layerPutsPending.delete(id);
        };
        sent.then(settle, settle);
        return sent;
    }

    // A screen's cabinets written through their own endpoint: `route` is
    // 'set_hidden' or 'set_half_tile' (POST /api/layer/<id>/panels/...),
    // whose answer is {updated, layer}, the screen rebuilt around the new
    // flags. `onReply(data)` takes it in; what it returns is what this
    // resolves to.
    //
    // A write of the screen like any PUT, so in the screen's one order of
    // writes (_queueLayerWrite): it goes after the saves made before it,
    // a save made after it goes after it, its echo is known for this
    // page's own (an older one is dropped), and its reply is taken in
    // before _layerSavesSettled resolves. Its answer holds the screen as
    // the server had it then, so every field the page has changed on the
    // screen since the POST went keeps the page's value.
    //
    // Sent on its own (a bare fetch, until 2026-11-25), a blanked
    // cabinet's echo was taken as a change from another page and its
    // reply as the server's word on every field: on a busy machine both
    // landed after the next edit, a Quick Palette and a Hue turn, and put
    // the screen's colors back to the ones before them. The Data guide's
    // demo show stopped at Quick Palettes.
    _postLayerPanels(id, route, body, onReply) {
        const liveOf = () => this.project && (this.project.layers || []).find(l => l.id === id);
        const at = liveOf();
        const sentAs = at ? new Map(Object.keys(at).map(key => [key, JSON.stringify(at[key])])) : null;
        const sentProject = this.project;
        const done = this._queueLayerWrite(id, (marker) => (this.project !== sentProject
            // the show was replaced while it waited its turn: dropped
            ? new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
            : fetch(`/api/layer/${id}/panels/${route}?${marker}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            })), new Set(['panels']))
            .then(res => res.json())
            .then(data => {
                if (this.project !== sentProject) return onReply({});
                const layer = data && data.layer;
                const live = liveOf();
                if (layer && live && sentAs) {
                    new Set([...sentAs.keys(), ...Object.keys(live)]).forEach(key => {
                        if (key === 'id' || JSON.stringify(live[key]) === sentAs.get(key)) return;
                        if (live[key] === undefined) delete layer[key];
                        else layer[key] = live[key];
                    });
                }
                const out = onReply(data);
                // The page follows the rebuilt screen the way it follows a
                // change from elsewhere (FOLLOWING: shown, nothing
                // written): the port assignment (a mirror whose cabinets
                // no longer match its source's) and Screen Info. Its echo
                // did this when it was taken as another page's.
                if (layer && this.project === sentProject) {
                    this._asFollower(() => {
                        this.updateUI();
                        this._showFollowedScreen(id, this._typingInScreenInfo());
                    });
                }
                return out;
            });
        this._trackProjectSync(done);
        return done;
    }

    // True while a later PUT of this screen is still on its way. The server
    // echoes (layer_updated) and answers every PUT with the screen as THAT
    // PUT left it; one landing while a newer edit is still queued put the
    // older copy back on the page until the next echo (a renamed screen
    // flicked back to its old name; the guide read a 3fer as unshared on a
    // slow CI run, 2026-10-19). The newest PUT's own reply brings the
    // screen up to date, so the older ones are let go.
    _layerHasNewerPut(id) {
        return !!(this._layerPutsPending && (this._layerPutsPending.get(id) || 0) > 0);
    }

    // THIS PAGE'S WRITES ON THEIR WAY, FIELD BY FIELD (2026-11-25).
    //
    // Another page's change of a screen (its layer_updated) holds the
    // screen as the server had it when that page's write landed. While a
    // write of this page's is still on its way (queued, sent and not yet
    // answered, or answered while the server's copy of it has not reached
    // this page), that copy knows nothing of it. Taken as the server's
    // word on every field, it put back what this page had just changed: a
    // Quick Palette went back to the old colors, a blanked cabinet came
    // back, and the server then kept the new ones.
    //
    // So each write notes the fields it changes (a PUT: every field whose
    // value differs from what the server holds as this page knows it,
    // _layerKnownKeys; a panel POST: the cabinets), and until the server's
    // copy of that write reaches this page (its echo: the socket delivers
    // in the server's order, so a copy of another page's that the server
    // made after this write comes after it) another page's copy keeps this
    // page's value for those fields (applyServerLayer). Every other field
    // is the other page's at once. A write that never reaches the server
    // (refused, failed, dropped with its show) changes nothing there and
    // is let go when it is answered; one whose echo never comes is let go
    // ECHO_WAIT_MS after its answer.
    _noteLayerWriteOut(id, seq, keys, sent) {
        if (!keys || !keys.size) return;
        if (!this._layerWritesOut) this._layerWritesOut = new Map();
        const list = this._layerWritesOut.get(id) || [];
        const entry = { seq, keys, project: this.project, answeredAt: null };
        list.push(entry);
        this._layerWritesOut.set(id, list);
        const drop = () => {
            const now = this._layerWritesOut.get(id);
            if (!now) return;
            const left = now.filter(e => e !== entry);
            if (left.length) this._layerWritesOut.set(id, left);
            else this._layerWritesOut.delete(id);
        };
        // A Response made on the page (a dropped write) has no url.
        sent.then(res => {
            if (!res || !res.ok || !res.url) drop();
            else entry.answeredAt = Date.now();
        }, drop);
    }

    // The server's copy of this page's write `seq` of screen `id` is here:
    // that write, and every one before it, is in what the server sends now.
    _layerWriteEchoed(id, seq) {
        const list = this._layerWritesOut && this._layerWritesOut.get(id);
        if (!list) return;
        const left = list.filter(e => !(typeof seq === 'number' && e.seq <= seq));
        if (left.length) this._layerWritesOut.set(id, left);
        else this._layerWritesOut.delete(id);
    }

    // THIS PAGE PUT A WHOLE SHOW IN PLACE (2026-11-27).
    //
    // An undo or a redo, a guide's start or its end, a show opened or made
    // new, the show read again from the server: the page holds the show
    // the replace put in place, and the server holds it after every write
    // of this page's made before it (each replace waits for them). The
    // echo of such a write, still on the socket, holds the screen as it
    // was before the replace. Taken as this page's newest save of a screen
    // the new show also has, it put the older screen back over the show
    // just put in place while the server kept the replace: leaving the
    // Quick Palettes guide step left the guide's Hue-turned colors on the
    // person's screen (CI, 2026-11-26), and an undone save came back.
    //
    // So each replace notes how far this page's writes of each screen had
    // got (`seqs`: the numbers _queueLayerWrite gave, now when not given)
    // and the echo of a write numbered no later is dropped
    // (_onSocketLayerUpdated). Another page's replace is not one of these:
    // the socket brings it in the server's order, after the echoes of
    // this page's writes that landed before it.
    //
    // `follow` is a read of the server's show taken in (_takeReplacedProject),
    // not a show this page chose. Every other one is counted
    // (_ownShowReplaces): a read of the server's show that went before it
    // answers for the show it replaced, and is let go (_replacedSince).
    _noteShowReplaced(seqs, { follow = false } = {}) {
        if (!follow) {
            this._ownShowReplaces = (this._ownShowReplaces || 0) + 1;
            this._groupOut = null;   // a group change on its way is let go
        }
        const at = seqs || this._layerSeqsNow();
        if (!this._layerEchoFloor) this._layerEchoFloor = new Map();
        at.forEach((seq, id) => {
            if (seq > (this._layerEchoFloor.get(id) || 0)) this._layerEchoFloor.set(id, seq);
        });
    }

    // A mark of the shows this page has put in place so far, and whether
    // it has put one in place since `mark` was taken.
    _showReplaceMark() {
        return this._ownShowReplaces || 0;
    }
    _replacedSince(mark) {
        return (this._ownShowReplaces || 0) !== mark;
    }

    // The number of this page's newest write of each screen, now.
    _layerSeqsNow() {
        return new Map(this._layerPutSeq || []);
    }

    // True for this page's write `seq` of screen `id` made before a whole
    // show this page has put in place since (_noteShowReplaced).
    _echoBeforeReplace(id, seq) {
        if (typeof seq !== 'number' || !this._layerEchoFloor) return false;
        return seq <= (this._layerEchoFloor.get(id) || 0);
    }

    // The fields of screen `id` this page's writes on their way change.
    _layerWritesOutKeys(id) {
        const out = new Set();
        const list = this._layerWritesOut && this._layerWritesOut.get(id);
        if (!list) return out;
        const now = Date.now();
        const left = list.filter(e => e.project === this.project
            && (e.answeredAt === null || now - e.answeredAt < ECHO_WAIT_MS));
        if (left.length !== list.length) {
            if (left.length) this._layerWritesOut.set(id, left);
            else this._layerWritesOut.delete(id);
        }
        left.forEach(e => e.keys.forEach(k => out.add(k)));
        return out;
    }

    // Another page's copy of a screen, about to land on `live` while this
    // page has writes of it on their way: the fields those writes change
    // keep the page's value (see _noteLayerWriteOut).
    _keepOwnWrites(live, copy, keys) {
        if (!live || !copy || !keys || !keys.size) return;
        const kept = [];
        keys.forEach(key => {
            if (key === 'id') return;
            const mine = live[key];
            if (JSON.stringify(mine) === JSON.stringify(copy[key])) return;
            if (mine === undefined) delete copy[key];
            else copy[key] = mine;
            kept.push(key);
        });
        if (kept.length) sendClientLog('follow_kept_own_writes', { id: live.id, keys: kept.slice(0, 12), n: kept.length });
        // With no save of the whole screen noted (only cabinet writes on
        // their way), what the server holds as this page knows it takes
        // the other page's fields, the ones the page has not changed.
        const rec = this._layerSent && this._layerSent.get(live.id);
        const known = this._layerKnown && this._layerKnown.project === this.project
            && this._layerKnown.layers.get(live.id);
        if ((rec && rec.project === this.project) || !known) return;
        new Set([...Object.keys(live), ...Object.keys(copy)]).forEach(key => {
            if (key === 'id' || keys.has(key) || JSON.stringify(live[key]) !== known.get(key)) return;
            const json = JSON.stringify(copy[key]);
            if (json === undefined) known.delete(key);
            else known.set(key, json);
        });
    }

    // What the server holds of screen `id`, as this page knows it, key by
    // key (JSON): the page's newest save of the whole screen
    // (_noteLayerSent), else the server's copy it last took in, else the
    // screen as it stood when the show came in (_noteLayersKnown). Null
    // when the page knows nothing of it.
    _layerKnownKeys(id) {
        const rec = this._layerSent && this._layerSent.get(id);
        if (rec && rec.project === this.project) return rec.keys;
        const known = this._layerKnown && this._layerKnown.project === this.project
            && this._layerKnown.layers.get(id);
        return known || null;
    }

    // SHOW LOOK FOLLOWS THE PIXEL MAP (helpers.js showLookOwn), on every
    // save of a screen, whatever moved it: the net under the moves that
    // keep it themselves (a drag, typed X / Y, Center on Canvas). Read
    // against the screen as the server holds it (_layerKnownKeys):
    //   * set on its own (showLookMoved) - nothing to do;
    //   * its Show Look place changed and its Pixel Map place did not - a
    //     Show Look move that did not say so: it is set on its own now;
    //   * otherwise it follows: its Show Look place is its Pixel Map place.
    // A screen from a show saved before the flag is judged by its numbers
    // as the server holds them, and stamped. Returns true when it wrote.
    _showLookSettle(layer) {
        if (!layer || layer.id === undefined || layer.showLookMoved === true) return false;
        const known = this._layerKnownKeys(layer.id);
        const was = (key) => {
            if (!known || !known.has(key)) return undefined;
            try { return JSON.parse(known.get(key)); } catch (_) { return undefined; }
        };
        const before = known ? {
            offset_x: was('offset_x'), offset_y: was('offset_y'),
            showOffsetX: was('showOffsetX'), showOffsetY: was('showOffsetY'),
            show_canvas_id: was('show_canvas_id'), canvas_id: was('canvas_id'),
            showLookMoved: was('showLookMoved'),
        } : null;
        if (layer.showLookMoved == null) {
            const own = showLookOwn(before || layer);
            layer.showLookMoved = own;
            if (own) return true;
        }
        if (!showLookDiffers(layer)) return showLookFollow(layer);
        const num = (v) => Number(v) || 0;
        const offsetMoved = !!before && (num(before.offset_x) !== num(layer.offset_x)
            || num(before.offset_y) !== num(layer.offset_y));
        const showMoved = !!before && (num(before.showOffsetX ?? before.offset_x) !== num(layer.showOffsetX)
            || num(before.showOffsetY ?? before.offset_y) !== num(layer.showOffsetY)
            || (before.show_canvas_id || null) !== (layer.show_canvas_id || null));
        if (showMoved && !offsetMoved) {
            layer.showLookMoved = true;
            return true;
        }
        return showLookFollow(layer);
    }

    // The server's copy of a screen, taken in: what the server holds.
    _noteLayerKnown(layer) {
        if (!layer || layer.id === undefined || !this.project) return;
        if (!this._layerKnown || this._layerKnown.project !== this.project) {
            this._layerKnown = { project: this.project, layers: new Map() };
        }
        const keys = new Map();
        Object.keys(layer).forEach(key => {
            const json = JSON.stringify(layer[key]);
            if (json !== undefined) keys.set(key, json);
        });
        this._layerKnown.layers.set(layer.id, keys);
    }

    // Every screen of the show the page has no note of yet (a show just
    // loaded, opened, restored or replaced, a screen just added), noted as
    // it stands: nothing has been changed on it here since it came in
    // (dedupeProjectLayers runs as each comes in, and before an edit reads
    // the selection).
    _noteLayersKnown() {
        if (!this.project || !Array.isArray(this.project.layers)) return;
        this.project.layers.forEach(layer => {
            if (layer && layer.id !== undefined && !this._layerKnownKeys(layer.id)) this._noteLayerKnown(layer);
        });
    }

    // WHAT THE SERVER HOLDS, AS THIS PAGE KNOWS IT (2026-11-08).
    //
    // A gesture changes a screen on every move and saves only when it lets
    // go: a drag moves offset_x/y (and the cabinets), the Hue slider and
    // the color pickers turn color1/color2, a bar drag rewrites the bars,
    // a module stroke marks idm. The reply or the echo of the save BEFORE
    // it, landing mid-move, carried the screen as that save left it, and
    // put the older value back: the screen jumped back under the hand, the
    // slider turned from the old colors, a stroke lost its first marks.
    //
    // So a PUT of the screen the page holds notes, per key, the JSON it
    // sent (`_noteLayerSent`, which also builds the body, so nothing is
    // stringified twice): the screen as the server will have it. An echo
    // of the page's own newest PUT then keeps every field the page has
    // changed since: its value differs from the noted one, so the echo
    // cannot know of it (`_keepUnsavedEdits`). A field the page has not
    // touched since takes the server's value, as before, and is noted as
    // the server's. A PUT of any other object (a few fields, or a copy of
    // the screen the page has since replaced) says nothing of the screen
    // the page holds, and notes nothing. While a hand is on a gesture the
    // echo is held as well (`_holdForGesture`): replacing the screen
    // object mid-drag cut it off from the gesture still writing into it.
    // `changed` (a Set, optional) is given the keys whose value differs
    // from what the server holds as this page knows it (_layerKnownKeys),
    // every key when it knows nothing of the screen.
    _noteLayerSent(id, body, changed) {
        if (!body || typeof body !== 'object' || Array.isArray(body)) return JSON.stringify(body);
        const live = this.project && (this.project.layers || []).find(l => l.id === id);
        const keys = live === body ? new Map() : null;
        const base = changed ? this._layerKnownKeys(id) : null;
        // JSON.stringify of a plain object, one key at a time: the same
        // text, keys in the same order, undefined values left out.
        const parts = [];
        Object.keys(body).forEach(key => {
            const json = JSON.stringify(body[key]);
            if (changed && key !== 'id' && (!base || base.get(key) !== json)) changed.add(key);
            if (json === undefined) return;
            if (keys) keys.set(key, json);
            parts.push(JSON.stringify(key) + ':' + json);
        });
        if (keys) {
            if (!this._layerSent) this._layerSent = new Map();
            this._layerSent.set(id, { project: this.project, keys });
        }
        return '{' + parts.join(',') + '}';
    }

    // The server's own copy of a screen arrived (another window's echo, an
    // endpoint's answer) and replaces the page's: nothing noted holds now.
    _noteLayerHeld(layer) {
        if (layer && this._layerSent) this._layerSent.delete(layer.id);
        this._noteLayerKnown(layer);
    }

    // An echo of this page's own newest PUT (its reply, or the socket's
    // layer_updated), about to land on `live`: every field the page has
    // changed since it sent it keeps the page's value, a field it has
    // added since included (a screen's first bars, marks, 3D place). The
    // rest are the server's, and noted so.
    _keepUnsavedEdits(live, echo) {
        if (!live || !echo) return;
        const rec = this._layerSent && this._layerSent.get(live.id);
        if (!rec || rec.project !== this.project) return;
        const keys = new Set([...rec.keys.keys(), ...Object.keys(live), ...Object.keys(echo)]);
        keys.forEach(key => {
            if (key === 'id' || key === '_echo') return;
            const mine = live[key];
            if (JSON.stringify(mine) !== rec.keys.get(key)) {
                if (mine === undefined) delete echo[key];
                else echo[key] = mine;
                return;
            }
            const json = JSON.stringify(echo[key]);
            if (json === undefined) rec.keys.delete(key);
            else rec.keys.set(key, json);
        });
    }

    // GESTURES. A hand is on one from a trusted pointer press anywhere on
    // the page until its release (a move with no button down, or the
    // window losing focus, ends it too: a release outside the window may
    // never arrive). Untrusted presses (a guide's scripted ones) do not
    // count.
    _wireGestureHold() {
        if (this._gesturePointers) return;
        this._gesturePointers = new Set();
        const down = (e) => {
            if (!e.isTrusted) return;
            this._gesturePointers.add(e.pointerId);
        };
        const up = (e) => {
            if (!this._gesturePointers.delete(e.pointerId)) return;
            this._gestureLetGo();
        };
        const move = (e) => {
            if (e.buttons === 0 && this._gesturePointers.size) {
                this._gesturePointers.clear();
                this._gestureLetGo();
            }
        };
        document.addEventListener('pointerdown', down, true);
        window.addEventListener('pointerup', up, true);
        window.addEventListener('pointercancel', up, true);
        window.addEventListener('pointermove', move, true);
        window.addEventListener('blur', () => {
            if (!this._gesturePointers.size) return;
            this._gesturePointers.clear();
            this._gestureLetGo();
        });
    }

    _gestureHeld() {
        return !!(this._gesturePointers && this._gesturePointers.size);
    }

    // Holds `run` (keyed: the newest of a kind replaces the one before)
    // while a gesture is on, and answers true; answers false, and holds
    // nothing, when no gesture is.
    _holdForGesture(key, run) {
        if (!this._gestureHeld()) return false;
        if (!this._gestureHeldRuns) this._gestureHeldRuns = new Map();
        this._gestureHeldRuns.delete(key);
        this._gestureHeldRuns.set(key, run);
        return true;
    }

    // The gesture let go. Its own release (mouseup, change, click) runs in
    // the same input task and sends its save first, so by the time the
    // held echoes run they answer an older save and go, as they would
    // have; one with nothing newer lands then.
    _gestureLetGo() {
        if (this._gestureHeld()) return;
        if (!this._gestureHeldRuns || !this._gestureHeldRuns.size) return;
        setTimeout(() => {
            if (this._gestureHeld() || !this._gestureHeldRuns) return;
            // A number hold let go with this gesture takes its step before
            // the held echoes land (this timeout is queued ahead of the
            // hold's own, app-history _wireNumberHold).
            const hold = this._numberHold;
            if (hold && hold.releasing && typeof this._endNumberHold === 'function') this._endNumberHold();
            const runs = [...this._gestureHeldRuns.values()];
            this._gestureHeldRuns.clear();
            runs.forEach(run => {
                try { run(); } catch (e) { console.error('held echo failed', e); }
            });
            if (window.canvasRenderer) window.canvasRenderer.render();
        }, 0);
    }

    // The breakout the pristine startup screen is re-made with, from a
    // preference set handed in (the Save's own, before getPreferences
    // could read it): the Breakout preference when the preference voltage
    // allows it, else the voltage class default - the two rungs
    // _preferredBreakoutFor reads from the stored set.
    _preferenceBreakoutFor(prefs) {
        const voltage = prefs && prefs.powerVoltage;
        const want = this.getPowerBreakoutTypes().find(t => t.id === (prefs && prefs.breakoutType));
        if (want && this._breakoutEligible(want, voltage)) return want;
        return this._defaultBreakoutFor(voltage);
    }

    shouldApplyStartupPreferences() {
        if (!this.project || !this.project.layers || this.project.layers.length !== 1) return false;
        if (!this.currentLayer) return false;
        if (this.project.is_pristine !== true) return false;
        if (this.project.name !== 'Untitled Project') return false;
        // Pristine on BOTH sides. The flag above is the server's, as the
        // project was last fetched: it starts true on the project the
        // server builds (startup, New Project) and is cleared by a user
        // save or file load (POST / PUT /api/project), by adding or
        // deleting a layer, and by a layer PUT that carries `edited: true`
        // - which updateLayer / updateLayers send for every write made
        // after boot except the preference Save's own (_layerPutIsAnEdit).
        // The page's own writes carry no marker: the raster sync POST on
        // load says `keep_pristine`, and the boot pass's normalization
        // PUTs come before _initialLoadComplete. So the flag survives a
        // relaunch, and the startup screen keeps following Preferences
        // until a hand touches it. (Until 2026-09-22 the raster sync
        // cleared it on every load, so the screen followed only inside
        // the session that made it.)
        // The server never tells this copy when it clears the flag, so the
        // second guard is the client's own: a user edit lands an undo step
        // (startupScreenWasEdited), and the Save then leaves the screen
        // alone even before the next fetch.
        if (this.startupScreenWasEdited()) {
            this.project.is_pristine = false;
            return false;
        }
        return true;
    }

    // Has the user edited the startup screen since it was made? Every
    // user edit lands an undo step (updateLayerFromInputs, a drag, a
    // panel toggle: saveState), and both makers of the startup screen -
    // loadProject and createNewProject - resetHistory to the one 'Initial
    // State' entry AFTER applying the preferences; a preference Save's
    // own PUT (applyPreferencesToCurrentLayer -> updateLayer()) saves no
    // step. So a history longer than that one entry is an edit - undone
    // or not, the way the server's flag stays cleared after an undo. A
    // debounced picker commit still waiting is landed first so it counts.
    // Another page's change is not this page's edit (_recordForeignStep):
    // the project it brought carries the server's own flag, which that
    // page's edit cleared or (File > New's raster, keep_pristine) did not.
    // Counted as an edit here, a File > New made on another page never
    // showed this page the start page over its stand-in (owner,
    // 2026-11-17).
    startupScreenWasEdited() {
        if (typeof this._flushPendingSaveState === 'function') this._flushPendingSaveState();
        return Array.isArray(this.history)
            && this.history.some((step, i) => i > 0 && !(step && step.action === FOREIGN_STEP));
    }

    shouldUseSavedClientProps() {
        // Local client props are keyed only by layer id. Restrict use to the
        // untouched startup default project so they don't bleed into loaded files.
        if (!this.project || !this.project.layers || this.project.layers.length !== 1) return false;
        return this.project.name === 'Untitled Project';
    }

    // `onlyIfChanged` (a page load): the screen is PUT only when the
    // Preferences change it. A page joining a startup show that another
    // page has already given them finds nothing to change and writes
    // nothing (app-core FOLLOWING).
    applyPreferencesToDefaultLayerIfMatch(force = false, { onlyIfChanged = false } = {}) {
        if (!this.shouldApplyStartupPreferences()) return;
        const prefs = this.getPreferences();
        sendClientLog('apply_preferences_to_default_layer', {
            force: !!force,
            projectName: this.project.name,
            processorType: prefs.processorType,
            bitDepth: prefs.bitDepth,
            frameRate: prefs.frameRate
        });
        // The pristine show follows the Preferences' cable unit too
        // (2026-10-16): a changed unit lands on the project, and the
        // screen holds no jumper lengths of its own, so it reads the set
        // in the show's unit. The POST keeps the show pristine.
        const unit = this.preferredCableUnit();
        if (this.cableUnit() !== unit || this.project.cableUnit !== unit) {
            this.project.cableUnit = unit;
            fetch('/api/project', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ cableUnit: unit, keep_pristine: true }),
            }).catch(() => {});
            if (this.syncCableUnitControls) this.syncCableUnitControls();
        }
        // And the default cable stock preset (app-cable-stock.js), the same
        // way: its own POST keeps the show pristine.
        if (typeof this.followDefaultCableStock === 'function' && this.followDefaultCableStock(true)
                && typeof this.refreshCableUnitViews === 'function') {
            this.refreshCableUnitViews();
        }
        const was = onlyIfChanged ? JSON.stringify(this.currentLayer, this._snapshotReplacer) : null;
        this.clearJumperLengths(this.currentLayer);
        this.applyPreferencesToCurrentLayer(prefs, { was });
    }
    
    updateUI() {
        // The tray rebuilds this refresh asks for, and those of whatever its
        // caller does next in the same breath (a save's answer refreshes the
        // Power figures again), are let go when only display settings
        // changed since the tray was drawn (app-naming _rebuildAfterGesture).
        if (typeof this._gateRebuildsThisTask === 'function') this._gateRebuildsThisTask();

        const projectNameEl = document.getElementById('project-name');
        projectNameEl.value = this.project.name;
        // Refresh illegal-character warning whenever the project name changes
        // programmatically (e.g. on project load).
        projectNameEl.dispatchEvent(new Event('input'));
        // Sync the Front/Back perspective toggle buttons to the loaded
        // project's saved values.
        if (this.refreshPerspectiveButtons) this.refreshPerspectiveButtons();
        // Same for the NAMES (Screens / Group / Both) switch, so undo and
        // file open land the buttons on the project's stored choice.
        if (this.refreshNameDisplayButtons) this.refreshNameDisplayButtons();
        // And the cable unit's words ("ft" / "m") on the page's own fields,
        // so a file open or an undo lands them on the show's unit.
        if (this.syncCableUnitControls) this.syncCableUnitControls();

        // Load project notes
        const notesEl = document.getElementById('project-notes');
        if (notesEl) notesEl.value = this.project.notes || '';
        // ...and the checklist under them (app-notes-checklist.js).
        if (typeof this._notesChecklistRender === 'function') this._notesChecklistRender();

        this.renderLayers();
        this.loadTextLayerToInputs();
        // Slice 10: keep the Totals panels (Data Flow + Power tabs) in sync
        // with whatever just changed. Always cheap, two aggregations over
        // the visible screen layers, plus a handful of textContent writes.
        if (typeof this.refreshTotalsSidebar === 'function') {
            try { this.refreshTotalsSidebar(); } catch (_) {}
        }

        // The processor tree can change under the panel without the panel
        // asking - undo/redo and a file load both replace the whole project -
        // so re-resolve, but only when it actually differs from what was last
        // drawn. Comparing a small blob beats a fetch on every UI update, and
        // a project with no processors compares equal on the first line and
        // never touches the network at all.
        if (typeof this.refreshProcessors === 'function' && this.project) {
            const raw = JSON.stringify(this.project.processors || []);
            if (raw !== this._processorsRaw) this.refreshProcessors();
        }

        // Port assignment follows both sides: the cards it allocates onto and
        // the screens it allocates for. Guarded on there being a processor at
        // all, because working out what to compare means asking every screen
        // how many ports it needs, and getLayerPortsRequired walks the wall to
        // answer. A project with no processors has nothing to assign to, so it
        // never pays for the walk - which is also what keeps it behaving
        // exactly as it did before this panel existed.
        if (typeof this.refreshPortAssignment === 'function' && this.project
                && (this.project.processors || []).length) {
            // A quiet point for the canvas guard's base (a loaded or
            // restored project, a screen it has not met).
            if (typeof this._canvasKeepBase === 'function') this._canvasKeepBase();
            const raw = this._assignmentKey();
            if (raw !== this._assignmentKeyRaw) this.refreshPortAssignment();
        }
        // The Add-processor picker lists the gear the screens can land on,
        // so it follows the screens here too: with nothing in the tray the
        // guard above skips the resolve, and no dock render would follow a
        // Processing change or a load (app-dock _refillProcessorPicker).
        if (typeof this._refillProcessorPicker === 'function') {
            this._refillProcessorPicker();
        }
        // Quick Palettes shows the current screen's colors as the page
        // holds them now, by whatever way they came: the page's own save
        // coming back changed, another page's change, an undo. Only Screen
        // Info's fill and the panel's own clicks redrew it, so a save that
        // came back with other colors left the old pair pressed.
        if (typeof this.renderQuickPalettes === 'function') this.renderQuickPalettes();
        // The ports with no cable length, while a window that says so is up.
        if (typeof this.syncPullLengthWarning === 'function') this.syncPullLengthWarning();

        if (window.canvasRenderer) {
            if (window.canvasRenderer.viewMode === 'data-flow' && this.currentLayer) {
                this.updatePortCapacityDisplay();
                this.updatePortLabelEditor();
                this.updateCustomFlowUI();
            } else if (window.canvasRenderer.viewMode === 'power' && this.currentLayer) {
                this.updatePowerCapacityDisplay();
                this.updatePowerLabelEditor();
                this.updateCustomPowerUI();
            }
            // Drawn by the caller's own render() if one follows in the same
            // breath (a save's answer redraws right after), else before this
            // task ends: one redraw, never a frame late (canvas.js).
            window.canvasRenderer.requestRender();
        }
    }
    
    setupPixelMapBulkActions() {
        const wireBtn = (id, fn) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.addEventListener('click', () => {
                const panels = this.getPixelMapSelectedPanels();
                if (panels.length === 0) return;
                fn(panels);
            });
        };
        wireBtn('bulk-set-blank',       (panels) => this.setPanelsBlankBulk(panels, true));
        wireBtn('bulk-unset-blank',     (panels) => this.setPanelsBlankBulk(panels, false));
        wireBtn('bulk-set-half-auto',   (panels) => this.setPanelsHalfTileBulk(panels, 'auto'));
        wireBtn('bulk-set-half-width',  (panels) => this.setPanelsHalfTileBulk(panels, 'width'));
        wireBtn('bulk-set-half-height', (panels) => this.setPanelsHalfTileBulk(panels, 'height'));
        wireBtn('bulk-clear-half',      (panels) => this.setPanelsHalfTileBulk(panels, 'none'));

        // Esc clears the pixel-map selection. Only react when the person is
        // not typing (helpers.js isTypingTarget - the one guard every
        // shortcut shares; this was an inline INPUT/TEXTAREA/SELECT copy
        // that counted a focused checkbox as typing, 2026-09-23) and the
        // pixel-map view is active. A dialog, panel or menu open over the
        // canvas takes that Esc instead (helpers.js escapeLayerOpen): an
        // Output to Display opened from the right-click menu closes on the
        // first Esc and the cabinets stay picked.
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            if (isTypingTarget(document.activeElement)) return;
            if (escapeLayerOpen(e)) return;
            if (window.canvasRenderer && window.canvasRenderer.viewMode === 'pixel-map'
                    && this.pixelMapSelection && this.pixelMapSelection.size > 0) {
                this.clearPixelMapSelection();
                e.preventDefault();
                e.stopPropagation();
            }
        }, true);
    }

    /**
     * Wire the Front / Back perspective toggles in the Data Flow and Power
     * sidebars. Each tab has its own perspective stored on the project
     * (project.data_flow_perspective, project.power_perspective). 'back'
     * horizontally mirrors the wiring view so techs working behind the wall
     * see things from their perspective; labels stay readable (un-mirrored
     * inside the canvas mirror transform during render).
     */
    setupPerspectiveToggles() {
        document.querySelectorAll('.perspective-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const target = btn.getAttribute('data-target');
                const value = btn.getAttribute('data-perspective');
                if (!target || !value || !this.project) return;
                // v0.8 Slice 8: perspective is per-canvas. Write to the active
                // canvas (which routes through updateCanvas → server PUT, undo
                // entry, and a re-render via _applyProjectUpdate). Mirror
                // project-root field too so legacy code paths keep working
                // until they're all migrated to read from active canvas.
                const active = this._activeCanvas();
                const currentVal = (active && active[target]) || this.project[target] || 'front';
                if (currentVal === value) return;
                this.project[target] = value;
                if (active && typeof this.updateCanvas === 'function') {
                    this.updateCanvas(active.id, { [target]: value });
                } else {
                    this.refreshPerspectiveButtons();
                    this.saveProject();
                    // Undo audit: on a pre-multi-canvas project the history
                    // entry lived only inside updateCanvas, so this branch
                    // mutated and saved with no entry at all.
                    if (typeof this.saveState === 'function') {
                        this.saveState('Change Perspective');
                    }
                    if (window.canvasRenderer) window.canvasRenderer.render();
                }
                if (typeof sendClientLog === 'function') {
                    sendClientLog('perspective_change', {
                        target, value, canvasId: active && active.id
                    });
                }
            });
        });
        this.refreshPerspectiveButtons();
    }

    /**
     * Find the active canvas object, or null. v0.8 Slice 8 helper.
     */
    _activeCanvas() {
        if (!this.project || !Array.isArray(this.project.canvases)) return null;
        const id = this.project.active_canvas_id;
        if (!id) return this.project.canvases[0] || null;
        return this.project.canvases.find(c => c && c.id === id) || null;
    }

    /**
     * v0.8 Slice 9: ids of all canvases whose visibility is explicitly off.
     * Used by aggregate counters (data ports, power totals) to exclude
     * hidden canvases so the numbers in the sidebar match what's drawn.
     */
    _hiddenCanvasIdSet() {
        const set = new Set();
        if (!this.project || !Array.isArray(this.project.canvases)) return set;
        this.project.canvases.forEach(c => {
            if (c && c.visible === false && c.id) set.add(c.id);
        });
        return set;
    }

    /**
     * v0.8 Slice 10: paint the Totals panels on the Data Flow + Power tabs.
     * Two columns each: active canvas + project-wide. Numbers come from
     * getPortCounts/getPowerCounts which already exclude hidden canvases.
     * Cheap to call on every updateUI, the Totals panels are display:none
     * unless the user is on the relevant tab.
     */
    refreshTotalsSidebar() {
        // The stand-in under the start page counts for nothing (owner,
        // 2026-12-01; app-start-page.js _standInOutOfView).
        if (typeof this._standInOutOfView === 'function' && this._standInOutOfView()) {
            return this._withStandInOutOfView(() => this.refreshTotalsSidebar());
        }
        const setText = (id, value) => {
            const el = document.getElementById(id);
            if (el) el.textContent = value;
        };
        const fmtAmps = (a) => (a > 0) ? `${a.toFixed(2)} A` : '0';
        const fmtWatts = (w) => (w > 0) ? `${Math.round(w).toLocaleString('en-US')} W` : '0';

        // v0.8.7.7.4: list every visible canvas individually instead of a
        // single "active canvas" column. The old active-canvas readout was
        // ambiguous on Data/Power (a layer has both a processor canvas and a
        // show canvas, and the active-canvas tracker flips between them), so a
        // selection on one canvas could show another canvas's numbers. Listing
        // each canvas by name removes that guesswork. getPortCounts/
        // getPowerCounts already group by the show canvas on these tabs and
        // exclude hidden canvases.
        const hidden = this._hiddenCanvasIdSet();
        const canvases = (this.project && Array.isArray(this.project.canvases))
            ? this.project.canvases.filter(c => c && c.id && !hidden.has(c.id))
            : [];

        // Build one block per canvas. A single-canvas project is left empty
        // (the "All Canvases" total below already covers it, no point in
        // duplicating it).
        const buildPerCanvas = (containerId, rowsFor) => {
            const container = document.getElementById(containerId);
            if (!container) return;
            container.innerHTML = '';
            if (canvases.length <= 1) return;
            canvases.forEach(c => {
                const block = document.createElement('div');
                block.style.cssText = 'padding: 8px; background: #111; border: 1px solid #333; border-radius: 4px; font-size: 12px; color: #ccc; margin-bottom: 8px;';
                const title = document.createElement('div');
                title.style.cssText = 'font-weight: 600; color: #fff; margin-bottom: 4px;';
                title.textContent = c.name || _t('Canvas');
                block.appendChild(title);
                rowsFor(c.id).forEach((r) => {
                    // a built element (the power grid) rides as it is
                    if (r instanceof Node) { block.appendChild(r); return; }
                    const [text, style] = r;
                    const row = document.createElement('div');
                    row.textContent = text;
                    if (style) row.style.cssText = style;
                    block.appendChild(row);
                });
                container.appendChild(block);
            });
        };

        // Data Flow totals
        buildPerCanvas('data-totals-per-canvas', (cid) => {
            const d = this.getPortCounts(cid);
            return [[_t('Primary Ports: {n}', { n: d.primary })], [_t('Backup Ports: {n}', { n: d.backup })]];
        });
        const dataProject = this.getPortCounts();
        setText('data-totals-project-primary', dataProject.primary);
        setText('data-totals-project-backup', dataProject.backup);

        // Power totals
        // Two walls on different supplies is a real thing, so the amps are
        // reported PER VOLTAGE rather than blended: getPowerCounts returns null
        // for the combined figures when voltages differ, and fmtAmps would
        // print a confident "0" over a wall that is actually drawing current.
        // Each figure at MAX and at AVERAGE power side by side (owner,
        // 2026-12-01: "max and average amps. Right now just shows max"):
        // a screen whose panel has no average figure is left out of the
        // average and named under it.
        // With no average figure at all the cell stays blank, never a dash
        // (owner, 2026-11-03: empty cells are blank).
        // (the breakout boxes' own watts are no average of the screens:
        // owner, 2026-12-15, four walls with none read 613 W)
        const avgOf = (p, fmt, v) => (p.avgScreens > 0 || !p.avgUnset.length ? fmt(v) : '');
        // The 1φ and the 3φ amps both, whatever distros the screens are on
        // (owner, 2026-12-15: "Show both everywhere"). `keys` names each row
        // for the ids below.
        const powerGrid = (p) => {
            const cells = [['', _t('Max'), _t('Average')]];
            const keys = [null];
            cells.push([_t('Watts'), fmtWatts(p.totalWatts), avgOf(p, fmtWatts, p.totalWattsAvg)]);
            keys.push('watts');
            if (p.voltageMismatch && Array.isArray(p.byVoltage) && p.byVoltage.length) {
                p.byVoltage.forEach(b => {
                    cells.push([_t('Amps (1φ) @ {volts}V', { volts: b.voltage }), fmtAmps(b.amps1ph), avgOf(p, fmtAmps, b.amps1phAvg)]);
                    cells.push([_t('Amps (3φ) @ {volts}V', { volts: b.voltage }), fmtAmps(b.amps3ph), avgOf(p, fmtAmps, b.amps3phAvg)]);
                    keys.push(null, null);
                });
            } else {
                cells.push([_t('Amps (1φ)'), fmtAmps(p.singlePhaseAmps), avgOf(p, fmtAmps, p.singlePhaseAmpsAvg)]);
                cells.push([_t('Amps (3φ)'), fmtAmps(p.threePhaseAmps), avgOf(p, fmtAmps, p.threePhaseAmpsAvg)]);
                keys.push('1ph', '3ph');
            }
            cells.keys = keys;
            return cells;
        };
        const fillGrid = (grid, cells) => {
            grid.innerHTML = '';
            cells.forEach((row, i) => row.forEach(text => {
                const cell = document.createElement('span');
                if (i === 0 && text) cell.className = 'power-totals-head';
                cell.textContent = text;
                grid.appendChild(cell);
            }));
        };
        const avgUnsetText = (p) => (typeof this.noAveragePowerText === 'function'
            ? this.noAveragePowerText(p.avgUnset) : '');
        const powerRows = (p) => {
            const grid = document.createElement('div');
            grid.className = 'power-totals-grid';
            fillGrid(grid, powerGrid(p));
            const rows = [grid, [_t('Circuits: {n}', { n: p.circuits })]];
            const noAvg = avgUnsetText(p);
            if (noAvg) rows.push([noAvg, 'color: #f5a623;']);
            // Screens left out for want of a power figure are named, so
            // the figures above never pass for the whole canvas.
            const unset = this.noPowerText(p.wattsUnset);
            if (unset) rows.push([unset]);
            return rows;
        };
        buildPerCanvas('power-totals-per-canvas', (cid) => powerRows(this.getPowerCounts(cid)));
        const pwrProject = this.getPowerCounts();
        const grid = document.getElementById('power-totals-project-grid');
        if (grid) {
            // The single-figure readouts have nowhere to put two answers, so
            // they say which voltages are in play rather than printing one.
            const cells = powerGrid(Object.assign({}, pwrProject, { voltageMismatch: false }));
            const ids = cells.keys;
            if (pwrProject.voltageMismatch) {
                const volts = _t('mixed: {volts} V', { volts: (pwrProject.voltages || []).filter(v => v > 0).join(' / ') });
                ids.forEach((id, i) => {
                    if (id === '1ph') cells[i] = [_t('Amps (1φ)'), volts, volts];
                    if (id === '3ph') cells[i] = [_t('Amps (3φ)'), volts, volts];
                });
            }
            fillGrid(grid, cells);
            // the figures keep their ids, so a reader finds them by name
            const spans = grid.querySelectorAll('span');
            ids.forEach((id, i) => {
                if (!id) return;
                spans[i * 3 + 1].id = `power-totals-project-${id}`;
                spans[i * 3 + 2].id = `power-totals-project-${id}-avg`;
            });
        }
        setText('power-totals-project-circuits', pwrProject.circuits);
        const avgUnsetEl = document.getElementById('power-totals-project-avg-unset');
        if (avgUnsetEl) {
            const said = avgUnsetText(pwrProject);
            avgUnsetEl.textContent = said;
            avgUnsetEl.style.display = said ? '' : 'none';
        }
        // Screens counted below 100% brightness (owner, 2026-12-25): the
        // totals are an estimate, not verified, and say so.
        const brightEl = document.getElementById('power-totals-project-brightness');
        if (brightEl) {
            const ids = new Set((pwrProject.lowered || []).map(String));
            const said = ids.size && typeof this.brightnessNoteForAll === 'function'
                ? this.brightnessNoteForAll((this.project.layers || []).filter(l => ids.has(String(l.id)))) : '';
            brightEl.textContent = said;
            brightEl.style.display = said ? '' : 'none';
        }
        // The screens these totals leave out: their panel has no power
        // figure (owner, 2026-11-16), so they are named, never counted as 0.
        const unsetEl = document.getElementById('power-totals-project-unset');
        if (unsetEl) {
            const said = this.noPowerText(pwrProject.wattsUnset);
            unsetEl.textContent = said;
            unsetEl.style.display = said ? '' : 'none';
        }
    }

    /**
     * Reflect the active canvas's perspective values on the toggle buttons.
     * Falls back to the project root for pre-Slice-1 / legacy projects that
     * have no canvas list yet. Called on project load and on every active-
     * canvas switch.
     */
    refreshPerspectiveButtons() {
        if (!this.project) return;
        const active = this._activeCanvas();
        document.querySelectorAll('.perspective-btn').forEach(btn => {
            const target = btn.getAttribute('data-target');
            const value = btn.getAttribute('data-perspective');
            if (!target || !value) return;
            const current = (active && active[target]) || this.project[target] || 'front';
            btn.classList.toggle('active', current === value);
        });
    }

    /**
     * Wire the NAMES switch (Screens / Group / Both) for grouped screens.
     * PER GROUP, PER TAB (owner, 2026-11-04: "depending on which group is
     * selected, I need to be able to individually change screens, group or
     * both per group"): each group keeps its own value for each of Pixel
     * Map, Cabinet ID, Data, Power and Show Look in
     * group.nameDisplayByView, keyed by the canvas's view mode. The switch
     * acts on the SELECTION: a selected member or the whole group sets that
     * group, several groups selected are set together, and with no group in
     * the selection the row hides (refreshNameDisplayButtons). The binder's
     * Power and Data sheets follow each group's own value (a wall named by
     * its group on Power prints one Power sheet; set to Screens on Data it
     * prints a Data sheet per member).
     *
     * Before this the value was per tab for the whole show,
     * project.groupNameDisplayByView (2026-10-01), and before that ONE
     * field, project.groupNameDisplay. Both stay where they are (an older
     * build still reads them) and are now the show-wide value: what a
     * group with no value of its own reads (groupNameDisplayFor), so a new
     * group starts on it, and what an old show's groups are given as it
     * opens (migrateGroupNameDisplay). 'group' is the default and the
     * pre-switch behavior.
     */
    setupNameDisplayToggles() {
        document.querySelectorAll('.name-display-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const value = btn.getAttribute('data-name-display');
                const view = btn.getAttribute('data-name-view');
                if (!value || !this.project || !NAME_DISPLAY_VIEWS.includes(view)) return;
                if (!NAME_DISPLAY_VALUES.includes(value)) return;
                const groups = this.nameDisplayGroups();
                if (!groups.length) return;
                if (groups.every(g => this.groupNameDisplayFor(view, g) === value)) return;
                // Each group keeps a whole record from here: every tab as it
                // reads now, the clicked one set.
                groups.forEach(g => {
                    const next = {};
                    for (const v of NAME_DISPLAY_VIEWS) next[v] = this.groupNameDisplayFor(v, g);
                    next[view] = value;
                    g.nameDisplayByView = next;
                });
                this.refreshNameDisplayButtons();
                this.saveProject();
                this.saveState('Change Name Display');
                if (window.canvasRenderer) window.canvasRenderer.render();
                if (typeof sendClientLog === 'function') {
                    sendClientLog('name_display_change',
                        { value, view, groups: groups.map(g => g.id) });
                }
            });
        });
        this.refreshNameDisplayButtons();
    }

    // The groups the Names switch acts on: every group the selection
    // touches (a member picked out of a wall counts), first-seen order.
    nameDisplayGroups() {
        if (!this.project || typeof this.getSelectedGroupIds !== 'function') return [];
        return this.getSelectedGroupIds()
            .map(id => (typeof this.resolveGroup === 'function') ? this.resolveGroup(id) : null)
            .filter(Boolean);
    }

    // THE one reader of the Names value: the canvas, the binder and the
    // switch's own buttons all ask here. With a group (or its id): that
    // group's own value for the tab where it has one. Without one, or for
    // a group that has none: the show-wide value, the tab's own
    // (project.groupNameDisplayByView), else the single project field every
    // tab shared before 2026-10-01, else 'group'. A binder sheet drawing a
    // group or one member pins the answer for its view while it draws
    // (_nameDisplayForce, app-binder.js).
    groupNameDisplayFor(view, group = null) {
        const ok = (m) => NAME_DISPLAY_VALUES.includes(m);
        const force = this._nameDisplayForce;
        if (force && ok(force[view])) return force[view];
        const g = (group && typeof this.resolveGroup === 'function') ? this.resolveGroup(group) : group;
        const own = g && g.nameDisplayByView && typeof g.nameDisplayByView === 'object'
            ? g.nameDisplayByView[view] : null;
        if (ok(own)) return own;
        const p = this.project || {};
        const by = (p.groupNameDisplayByView && typeof p.groupNameDisplayByView === 'object')
            ? p.groupNameDisplayByView : {};
        if (ok(by[view])) return by[view];
        return ok(p.groupNameDisplay) ? p.groupNameDisplay : 'group';
    }

    // An old show opening. A file carrying the single groupNameDisplay
    // gets it on every tab of groupNameDisplayByView that has no value of
    // its own; then, when the show has a show-wide value at all, every
    // group is given each tab's value where it has none of its own, so
    // nothing visible changes. A show with neither field is left alone: its
    // groups read 'group', the default, either way. Idempotent; the old
    // fields are left where they were (an older build still reads them).
    // The server does the same on load (app._migrate_group_name_display,
    // from routes_project.restore_project).
    migrateGroupNameDisplay() {
        const p = this.project;
        if (!p) return false;
        const ok = (m) => NAME_DISPLAY_VALUES.includes(m);
        const isMap = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
        let changed = false;
        let by = isMap(p.groupNameDisplayByView) ? p.groupNameDisplayByView : null;
        if (ok(p.groupNameDisplay)) {
            if (!by) by = {};
            for (const v of NAME_DISPLAY_VIEWS) {
                if (!ok(by[v])) { by[v] = p.groupNameDisplay; changed = true; }
            }
            if (p.groupNameDisplayByView !== by) p.groupNameDisplayByView = by;
        }
        const showWide = ok(p.groupNameDisplay)
            || (!!by && NAME_DISPLAY_VIEWS.some(v => ok(by[v])));
        if (!showWide || !Array.isArray(p.groups)) return changed;
        for (const g of p.groups) {
            if (!isMap(g)) continue;
            const own = isMap(g.nameDisplayByView) ? g.nameDisplayByView : {};
            const missing = NAME_DISPLAY_VIEWS.filter(v => !ok(own[v]));
            if (!missing.length) continue;
            for (const v of missing) own[v] = this.groupNameDisplayFor(v);
            g.nameDisplayByView = own;
            changed = true;
        }
        return changed;
    }

    // The buttons follow the selection: the row hidden with no group in
    // it, the group's value lit for one group (or several that agree), none
    // lit when the selected groups differ (data-mixed on the row).
    refreshNameDisplayButtons() {
        if (!this.project) return;
        const groups = this.nameDisplayGroups();
        const rows = new Map();
        document.querySelectorAll('.name-display-btn').forEach(btn => {
            const view = btn.getAttribute('data-name-view');
            const values = new Set(groups.map(g => this.groupNameDisplayFor(view, g)));
            const shown = values.size === 1 ? [...values][0] : null;
            btn.classList.toggle('active', btn.getAttribute('data-name-display') === shown);
            const row = btn.closest('.name-display-row');
            if (row) rows.set(row, values.size > 1);
        });
        rows.forEach((mixed, row) => {
            row.style.display = groups.length ? '' : 'none';
            if (mixed) row.setAttribute('data-mixed', '1');
            else row.removeAttribute('data-mixed');
        });
    }

    setupEventListeners() {
        // Enter in any single-line field ends the edit - one document-level
        // rule for every field, the JS-built ones included (helpers.js
        // installEnterEndsEdit; owner, 2026-09-24: "when I hit enter it
        // doesn't complete the process. It doesn't until I click out of the
        // box"). Tab is untouched.
        installEnterEndsEdit(document);
        installNameDragSelects(document);
        this.setupPixelMapBulkActions();
        this.setupPerspectiveToggles();
        this.setupNameDisplayToggles();
        // The listener wiring lives in app-wiring.js, one _wire* method per
        // area of the page. They run in this order because the old single
        // body registered its listeners in this order.
        this._wireProjectChrome();
        this._wireViewTabs();
        this._wireRigging();
        this._wireLayerToolbar();
        // (the canvas's zoom controls are wired in init, before the rest)
        this._wireScreenInfo();
        // Rotation of image and text layers (app-layer-turn.js).
        this._wireLayerTurn();
        // A screen's Show Look rotation and the tabs' Match Show Look checkbox
        // (app-look-turn.js).
        this._wireLookTurn();
        this._wireLabelsAndBorders();
        this._wireDataPanel();
        this._wirePowerPanel();
        this._wireColorsAndSizes();
        this._wireToolbarRaster();
        this._wireExportAndPrefs();
        // The IDM Locator tab's tools and panel (app-idm-locator.js).
        this._idmWire();

        this.setupMenuBar();
        this.setupPreferences();
    }
    
    getNextScreenName() {
        let maxNum = 0;
        if (this.project && this.project.layers) {
            for (const l of this.project.layers) {
                // Match "Screen1", "Screen 1", "Screen_1", "screen 12", etc.
                const m = (l.name || '').match(/^Screen[\s_]*(\d+)$/i);
                if (m) {
                    const n = parseInt(m[1], 10);
                    if (n > maxNum) maxNum = n;
                }
            }
        }
        // Also ensure we don't collide with the total layer count
        const layerCount = this.project && this.project.layers ? this.project.layers.length : 0;
        if (layerCount > maxNum) maxNum = layerCount;
        return `Screen${maxNum + 1}`;
    }

    // Resolves once the new screen has landed (or the add has failed and
    // said so), so a caller can follow it: the startup panel pick resets
    // the history after it.
    addLayer(presetData) {
        // Server-side props control panel generation (columns/rows/cabinet sizes/colors/etc.)
        // Client-side props (data flow, power, labels...) are applied after the layer is returned.
        const prefs = this.getPreferences();
        // Nothing picked: the new screen hangs the last screen's panel
        // (1.6.0, owner 2026-11-02; the cabinet is no longer a
        // preference).
        if (!(presetData && typeof presetData === 'object')
                && typeof this._lastScreenPanelData === 'function') {
            presetData = this._lastScreenPanelData() || undefined;
        }
        // With no screen to copy either (an empty project), nothing is
        // made: the panel picker asks for the panel, and its Cancel adds
        // nothing. A screen is never made of the server's stand-in panel
        // (500 mm, 20 kg, default watts; owner, 2026-11-17: "new projects
        // dont have empty screen i thought? you have to select a panel").
        if (!(presetData && typeof presetData === 'object')) {
            sendClientLog('add_layer_needs_panel', {
                layers: this.project && this.project.layers ? this.project.layers.length : 0
            });
            if (typeof this.openPresetPicker === 'function') this.openPresetPicker();
            return Promise.resolve(false);
        }
        // A preset saved before 110V became 120V makes a 120V screen
        // (app-power-sources.js presetAt120).
        if (typeof this.presetAt120 === 'function') presetData = this.presetAt120(presetData);
        // A stored preference that is not a color ('#FFF', 'abcdef', '')
        // must not reach the server verbatim; the literal is what shipped.
        // The tile colors take the same check (a 3-digit '#FFF' expands):
        // hexToRgb('#FFF') read as red, and a '' border landed as-is on
        // the server and on all four per-view borders.
        const color = (value, fallback) => this.normalizeHexColor(value, fallback);
        const tile = (value, fallback) => this.normalizeTileColor(value, fallback);
        const color1 = this.hexToRgb(tile(prefs.color1, '#404680'));
        const color2 = this.hexToRgb(tile(prefs.color2, '#959CB8'));
        const borderColor = tile(prefs.borderColor, '#FFFFFF');
        const labelsColor = color(prefs.screenNameColor, '#FFFFFF');
        const cabinetIdColor = color(prefs.cabinetIdColor, '#FFFFFF');
        // A preset's two tile colors take the same check as the rest of
        // its colors. The canvas draws a tile from an {r, g, b} object
        // (canvas-render's rgb()), which is what a layer stores and what a
        // preset saved from one carries; a hand-edited preset may hold a
        // hex string instead, and anything else ('', 'nope', [], {r: 'x'})
        // is no color. So: a well-formed {r, g, b} lands as is, a hex
        // string (3 or 6 digits, # or not) becomes the object, and the
        // rest fall back to the preference's color - which until
        // 2026-09-22 only '' and null did, so 'nope' reached the server
        // and drew gray.
        const tileRgb = (value, fallback) => {
            if (value && typeof value === 'object' && !Array.isArray(value)) {
                const ch = ['r', 'g', 'b'].map(k => Number(value[k]));
                return ch.every(n => Number.isInteger(n) && n >= 0 && n <= 255)
                    ? { r: ch[0], g: ch[1], b: ch[2] } : fallback;
            }
            const hex = tile(value, '');
            return hex ? this.hexToRgb(hex) : fallback;
        };
        // A cabinet figure the data does not carry is left out of the
        // request (undefined drops from the JSON), so the server's own
        // default stands: the canvas's newest screen, else 128 px, 500 mm,
        // 20 kg (routes_layers add_layer, create_layer). A weight and its
        // unit travel as a pair, so a missing weight never takes a unit
        // that does not belong to it.
        const given = (v) => (v != null && v !== '' ? v : undefined);
        // ...except a pick that SAYS its panel has no weight (null, or
        // the library's 0): that lands as null, never the server's
        // 20 kg or the canvas's newest screen's (owner, 2026-11-16:
        // "no weight means no weight").
        const noWeight = Object.prototype.hasOwnProperty.call(presetData, 'panel_weight')
            && presetData.panel_weight !== undefined && !(Number(presetData.panel_weight) > 0);
        const weight = noWeight ? null : given(presetData.panel_weight);
        const serverProps = {
            columns: presetData.columns != null ? presetData.columns : prefs.columns,
            rows: presetData.rows != null ? presetData.rows : prefs.rows,
            cabinet_width: given(presetData.cabinet_width),
            cabinet_height: given(presetData.cabinet_height),
            color1: tileRgb(presetData.color1, color1),
            color2: tileRgb(presetData.color2, color2),
            border_color: tile(presetData.border_color, borderColor),
            panel_weight: weight,
            weight_unit: weight === undefined ? undefined : (presetData.weight_unit || prefs.weightUnit),
            // The two colors the server sets on a new layer (create_layer);
            // the Look tab's "Info labels" and "Cabinet ID text" preferences.
            // A preset value that is not a color ('nope', 'red', [], {})
            // is no color: the preference default applies, the same
            // rule applyPresetClientProps holds for the rest.
            labelsColor: color(presetData.labelsColor, labelsColor),
            cabinetIdColor: color(presetData.cabinetIdColor, cabinetIdColor),
            // The voltage the screen will run at, so the server's
            // breakout write-in judges eligibility at THIS figure and
            // not at the newest sibling's (a 120 V preference beside a
            // 208 V wall used to land True1 because the server saw 208).
            // applyNewScreenPowerPreferences writes the same figure on
            // the client; normalizePowerBreakout runs after it.
            powerVoltage: presetData.powerVoltage != null ? presetData.powerVoltage : prefs.powerVoltage,
            powerVoltageCustom: presetData.powerVoltage != null ? presetData.powerVoltage : prefs.powerVoltage
        };

        const spot = this._newScreenSpot(serverProps, presetData);
        return fetch('/api/layer/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: this.getNextScreenName(),
                offset_x: spot.x,
                offset_y: spot.y,
                ...serverProps
            })
        })
        .then(res => {
            // A 4xx/5xx still parses (the server answers {error}), and the
            // chain below would go on to select a layer with no id.
            if (!res.ok) throw new Error(`POST /api/layer/add answered ${res.status}`);
            return res.json();
        })
        .then(layer => {
            // A 200 whose body carries no id is no layer either: landing
            // it would put an {id: undefined} screen in the project that
            // every later PUT 404s on.
            if (!layer || typeof layer !== 'object' || layer.id == null) {
                throw new Error('POST /api/layer/add answered with no layer id');
            }
            sendClientLog('add_layer', {
                id: layer.id, name: layer.name,
                columns: layer.columns, rows: layer.rows,
                cabinet_width: layer.cabinet_width, cabinet_height: layer.cabinet_height,
                offset_x: layer.offset_x, offset_y: layer.offset_y,
                preset: presetData ? (presetData._presetName || true) : false,
                totalLayers: this.project.layers ? this.project.layers.length + 1 : 1
            });
            // Initialize client-side defaults first (baseline)
            this.initializeLayerDefaults(layer);
            // Then overlay preset client-side props on top
            const appliedPreset = presetData && typeof presetData === 'object';
            if (appliedPreset) {
                this.applyPresetClientProps(layer, presetData);
            }
            // A NEW screen's breakout and splitter packing come from the
            // Distros & multis preferences - here, at creation, and never
            // on a screen that exists (initializeLayerDefaults runs on
            // every load, so it is not the place). A preset that carries
            // its own wins. The breakout is stored only where the
            // screen's voltage allows it (2026-09-22: a 110 V / 120 V
            // screen runs True1, powerCON or Edison; the L21-30 box is
            // 208 V only); otherwise the screen stays unset and reads
            // the voltage's own default, as it always has.
            this.applyNewScreenPowerPreferences(layer, appliedPreset ? presetData : null);
            // Then the store's own rule: a preference the voltage does not
            // allow (L21-30 at 110 V, Edison at 208 V) was skipped above and
            // left the screen with no breakout at all, and a preset carries
            // whatever it holds; both end on the eligible default (Edison
            // at or below 120 V, True1 above) - here, so the PUT below
            // stores it, rather than on the next load.
            if (typeof this.normalizePowerBreakout === 'function') {
                this.normalizePowerBreakout(layer);
            }

            this.upsertProjectLayer(layer);
            this.selectLayer(layer);
            window.canvasRenderer.fitToView();

            // saveState AFTER the layer lands in the project (same fix as Add
            // Canvas): snapshotting before the fetch resolved captured the
            // pre-add state, so redo after undo silently lost the new screen.
            this.saveState('Add Layer');

            // Save the new defaults to localStorage
            this.saveClientSideProperties();

            // IMPORTANT: the server only knows the structural fields sent via
            // /api/layer/add (columns, cabinet dims, tile colors, the two
            // label colors); create_layer stores its own literal defaults
            // for everything else. Every client-side default that
            // initializeLayerDefaults just set - the Data and Power tab
            // colors, the circuit colors, bitDepth, frameRate, flowPattern,
            // line widths, label sizes - and any preset value on top lives
            // only on the client at this point. Any subsequent server
            // re-fetch (delete_layer, reload, file load) would clobber them
            // with the literals. Push the enriched layer back now, preset or
            // not, so server + client stay in sync. (Until 2026-09-22 only
            // the preset branch did this, so a new screen lost its
            // Preferences colors on the next reload unless it was saved.)
            this.updateLayers([layer]);
        })
        .catch(error => {
            // The POST itself failing (offline, the server gone, a 500)
            // was an unhandled rejection on the page: nothing was added,
            // and nothing said so. Log it and say so; never throw from
            // here. (updateLayers has its own catch for the push above.)
            sendClientLog('add_layer_failed', {
                preset: presetData ? (presetData._presetName || true) : false,
                error: error ? String(error.message || error) : ''
            });
            if (typeof this._toast === 'function') {
                this._toast(_t('The screen was not added. Check the connection and try again.'), true);
            }
        });
    }

    // Where a new screen lands (the owner, 2026-11-04): the FIRST FREE SPOT
    // on the active canvas, the first gap big enough for it, scanning left
    // to right, then top to bottom. An empty canvas is 0,0, and it never
    // overlaps a screen on that canvas. It landed at 0,0 every time, on top
    // of the screen already there.
    //
    // Its size is the one the server will build (create_layer): columns x
    // rows of the cabinet the data names, else the cabinet of the canvas's
    // newest screen (_seed_data_with_canvas_defaults), else 128 px; a
    // preset's 90 / 270 rotation turns its footprint. Coordinates are the
    // canvas raster's pixels (offset_x / offset_y, Pixel Map), the screens
    // there read as drawn (getLayerFootprintBounds).
    //
    // The scan steps through the left and top edges a free spot can start
    // at: 0 and every screen's right edge across, 0 and every screen's
    // bottom edge down. The first free spot of a pixel-by-pixel scan always
    // sits on one of them (slid any further up or left it would meet a
    // screen or the canvas edge), so this finds the same spot, exactly, in
    // a few hundred looks. Stepping by the new screen's size or by its
    // cabinet would miss a gap whose edges are off that grid. A screen that
    // fits nowhere on the canvas starts a row under the lowest screen.
    _newScreenSpot(serverProps, presetData) {
        const p = this.project || {};
        const r = window.canvasRenderer;
        const activeId = p.active_canvas_id || null;
        const screens = (p.layers || []).filter(l => l && (l.type || 'screen') === 'screen'
            && (l.canvas_id || null) === activeId);
        if (!screens.length || !r || typeof r.getLayerFootprintBounds !== 'function') return { x: 0, y: 0 };
        const size = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
        const donor = screens.reduce((a, b) => ((Number(b.id) || 0) > (Number(a.id) || 0) ? b : a));
        const props = serverProps || {};
        const cw = size(props.cabinet_width) || size(donor.cabinet_width) || 128;
        const ch = size(props.cabinet_height) || size(donor.cabinet_height) || 128;
        const w = (Number(props.columns) || 0) * cw;
        const h = (Number(props.rows) || 0) * ch;
        const deg = ((((Number(presetData && presetData.rotation) || 0) % 360) + 360) % 360);
        const swap = deg === 90 || deg === 270;
        const fw = swap ? h : w;
        const fh = swap ? w : h;
        // A turned screen's footprint sits off its stored offset by this
        // (getLayerFootprintOffset).
        const dx = swap ? (w - h) / 2 : 0;
        const dy = swap ? (h - w) / 2 : 0;
        const boxes = screens.map(l => {
            // where the Pixel Map draws it (its Pixel Map rotation)
            const b = typeof r._withTurn === 'function'
                ? r._withTurn('pixel', () => r.getLayerFootprintBounds(l)) : r.getLayerFootprintBounds(l);
            return { x1: b.x, y1: b.y, x2: b.x + b.width, y2: b.y + b.height };
        });
        const canvas = (p.canvases || []).find(c => c && c.id === activeId) || {};
        const rasterW = size(canvas.raster_width) || size(p.raster_width) || Infinity;
        const rasterH = size(canvas.raster_height) || size(p.raster_height) || Infinity;
        const hits = (x, y) => boxes.some(b => x < b.x2 && x + fw > b.x1 && y < b.y2 && y + fh > b.y1);
        const edges = (vals) => [...new Set([0, ...vals])].filter(v => Number.isFinite(v) && v >= 0)
            .sort((a, b) => a - b);
        const xs = edges(boxes.map(b => b.x2));
        const ys = edges(boxes.map(b => b.y2));
        for (const y of ys) {
            if (y + fh > rasterH) break;
            for (const x of xs) {
                if (x + fw > rasterW) break;
                if (!hits(x, y)) return { x: x - dx, y: y - dy };
            }
        }
        const below = Math.max(0, ...boxes.map(b => b.y2));
        return { x: 0 - dx, y: below - dy };
    }

    applyNewScreenPowerPreferences(layer, presetData) {
        if (!layer || (layer.type || 'screen') !== 'screen') return;
        const prefs = this.getPreferences();
        const preset = presetData || {};
        if (preset.powerBreakoutType == null && typeof this.getPowerBreakoutTypes === 'function') {
            const want = this.getPowerBreakoutTypes().find(t => t.id === prefs.breakoutType);
            if (want && (typeof this._breakoutEligible !== 'function'
                         || this._breakoutEligible(want, layer.powerVoltage))) {
                layer.powerBreakoutType = want.id;
            }
        }
        if (preset.powerSplitters == null) {
            const cur = (layer.powerSplitters && typeof layer.powerSplitters === 'object')
                ? layer.powerSplitters : { enabled: false, maxWays: 3, manual: { merge: [], split: [] } };
            layer.powerSplitters = { ...cur, enabled: !!prefs.splittersEnabled };
        }
    }

    // Properties excluded from presets (identity, runtime position, cached computations).
    // Everything else on a layer can be preserved as a preset.
    getPresetExcludedKeys() {
        return new Set([
            'id', 'name', 'visible', 'locked',
            'offset_x', 'offset_y',
            // Where the screen stands in the 3D view is placement, like the
            // offsets - never a setting a preset hands another screen.
            'stage3d',
            // A screen's Brightness is how this show runs it, not the panel's:
            // a new screen starts at 100% (owner, 2026-12-25).
            'powerBrightness',
            // v0.11.0: group membership is identity, not a setting. A preset
            // is a bag of hardware/appearance values reused across projects,
            // and a group id only means anything inside the one project that
            // owns it - carrying it would drop a fresh screen into a group
            // that does not exist (or worse, into an unrelated group that
            // happens to reuse the id).
            'group_id',
            'panels',  // panel array is regenerated from columns/rows on server
            '_powerError', '_powerCircuits', '_powerPanelCircuitMap', '_powerPanelIndexMap',
            // The scoped twins carry the same per-frame render data keyed by
            // layer as well as row/col, so a circuit crossing members can tint
            // both. Same lifetime as the unscoped maps above - rebuilt every
            // frame, and Maps besides, so serializing them writes `{}` into a
            // preset and leaves a dead key behind on load.
            '_powerPanelCircuitScopedMap', '_powerPanelIndexScopedMap',
            '_powerCircuitOwners',
            '_powerCircuitNumKeys', '_powerTotalAmps1', '_powerTotalAmps3',
            '_powerCircuitsRequired', '_capacityError', '_portsRequired', '_autoPortsRequired',
            '_lowLatencyDerate',
            '_imageObj', 'imageData'
        ]);
    }

    serializeLayerAsPreset(layer) {
        if (!layer) return null;
        const excluded = this.getPresetExcludedKeys();
        const out = {};
        Object.keys(layer).forEach(k => {
            if (excluded.has(k)) return;
            if (k.startsWith('_')) return;  // skip runtime caches
            out[k] = layer[k];
        });
        // Ensure common layer-default keys are always present even if the
        // source layer was loaded from an older project file that lacked them.
        // Without this, a fresh layer created from the preset would fall back
        // to `initializeLayerDefaults` values instead of the intended preset.
        const ensuredDefaults = {
            portMappingMode: 'organized',
            randomDataColors: false
        };
        Object.keys(ensuredDefaults).forEach(k => {
            if (out[k] === undefined) out[k] = ensuredDefaults[k];
        });
        // Saved where 110V is a typed Custom figure, never the old list's
        // (app-power-sources.js presetAt120).
        out.powerVoltage120 = true;
        // A panel preset carries the jumper lengths the screen holds -
        // the ones somebody typed, null included (a blank is a decision).
        // One nobody typed is left out, so the preset's screens read the
        // Preferences in whatever unit their show is in (2026-10-16). The
        // copy above already took exactly those.
        // v0.11.0 (step 6): hand-drawn paths still travel with a preset - the
        // geometry that gives them meaning (columns / rows / cabinet size)
        // travels with it too - but only the entries that mean "a panel in
        // this screen". A preset is reused in OTHER projects, where a layer id
        // from this one names a different screen or nothing at all, so a
        // cross-member entry is dropped at SAVE time rather than being carried
        // out of the only project it was ever true in. Same rule as duplicate
        // and paste: nothing but the owner is being copied, so nothing that
        // names a peer can survive.
        // Only rewritten when the layer actually carried them, so a preset
        // saved from a layer without paths keeps the exact shape it had before.
        if (out.customPortPaths !== undefined) {
            out.customPortPaths = this.copyPathsForNewOwner(
                layer.customPortPaths, layer.id, null);
        }
        if (out.powerCustomPaths !== undefined) {
            out.powerCustomPaths = this.copyPathsForNewOwner(
                layer.powerCustomPaths, layer.id, null);
        }
        // The IDM Locator's module layout travels with a preset; its marks
        // never do - they name modules on one physical wall.
        if (out.idm !== undefined) {
            const layout = typeof this._idmPresetLayout === 'function'
                ? this._idmPresetLayout(layer) : undefined;
            if (layout) out.idm = layout;
            else delete out.idm;
        }
        // The panel's curve lock positions travel with a panel preset when
        // the show has its own list for that panel (app-curve.js); the
        // library's or the owner's list needs no carrying.
        delete out.curveLocks;
        if (typeof this.curveLocksOf === 'function') {
            const locks = this.curveLocksOf(layer);
            if (locks.source === 'user' && Array.isArray(locks.list)) out.curveLocks = [...locks.list];
        }
        return out;
    }

    applyPresetClientProps(layer, presetData) {
        const excluded = this.getPresetExcludedKeys();
        // Server-side structural props already applied via /api/layer/add; skip them here.
        const serverKeys = new Set(['columns', 'rows', 'cabinet_width', 'cabinet_height',
            'color1', 'color2', 'border_color', 'panel_weight', 'weight_unit']);
        // A color key a preset carries as anything but a hex color - null,
        // '', 'nope', 'red', [], {} (a hand-edited file, or one saved from
        // a layer that never had the color) - is "no color", not a
        // color: the default initializeLayerDefaults (or the server, for
        // the two label colors) already gave the layer stays, with the
        // shipped literal behind it should the layer somehow lack one.
        // Every preset color goes through normalizeHexColor, so a valid
        // one lands upper case the way the layer stores it. The circuit
        // map is checked letter by letter: a letter that is not a color
        // keeps the default in that position, and a map that is not a
        // plain object ([] included) is no map at all.
        const colorKeys = {
            labelsColor: '#FFFFFF', cabinetIdColor: '#FFFFFF',
            arrowColor: '#0042AA', dataFlowColor: '#FFFFFF',
            primaryColor: '#00FF00', primaryTextColor: '#000000',
            backupColor: '#FF0000', backupTextColor: '#FFFFFF',
            powerLineColor: '#FF0000', powerArrowColor: '#0042AA',
            powerLabelBgColor: '#D95000', powerLabelTextColor: '#000000',
            border_color_pixel: '#FFFFFF', border_color_cabinet: '#FFFFFF',
            border_color_data: '#FFFFFF', border_color_power: '#FFFFFF'
        };
        Object.keys(presetData).forEach(k => {
            if (excluded.has(k)) return;
            if (serverKeys.has(k)) return;
            if (k.startsWith('_')) return;
            // the preset's own mark, never the screen's (presetAt120)
            if (k === 'powerVoltage120') return;
            if (k === 'powerCircuitColors') {
                const given = presetData[k];
                if (!given || typeof given !== 'object' || Array.isArray(given)) return;
                const current = (layer.powerCircuitColors && typeof layer.powerCircuitColors === 'object')
                    ? layer.powerCircuitColors : this.getDefaultPowerCircuitColors();
                const next = { ...current };
                ['A', 'B', 'C', 'D', 'E', 'F'].forEach(letter => {
                    next[letter] = this.normalizeHexColor(given[letter], current[letter]);
                });
                layer[k] = next;
                return;
            }
            if (k === 'curveLocks') {
                // The panel's lock positions are the show's, not the
                // screen's (app-curve.js _curveAdoptPresetLocks, below).
                return;
            }
            if (k === 'idm') {
                // The module layout only (app-idm-locator.js): a preset
                // never brings marks, and a screen keeps its own marks only
                // while the layout stays the one it has.
                if (typeof this._idmApplyPresetLayout === 'function') {
                    this._idmApplyPresetLayout(layer, presetData[k]);
                }
                return;
            }
            if (Object.prototype.hasOwnProperty.call(colorKeys, k)) {
                layer[k] = this.normalizeHexColor(presetData[k],
                    this.normalizeHexColor(layer[k], colorKeys[k]));
                return;
            }
            layer[k] = presetData[k];
        });
        // v0.11.0 (step 6): the same drop on the way IN. serializeLayerAsPreset
        // strips cross-member entries at save time, but presets already sitting
        // on disk from an in-between build can still hold one, and a preset
        // file is hand-editable. Passing a null owner id and no idMap means no
        // id from the preset's project maps to anything here, so every entry
        // naming a peer is dropped and only the plain {row, col} route lands.
        if (layer.customPortPaths !== undefined) {
            layer.customPortPaths = this.copyPathsForNewOwner(
                layer.customPortPaths, null, null);
        }
        if (layer.powerCustomPaths !== undefined) {
            layer.powerCustomPaths = this.copyPathsForNewOwner(
                layer.powerCustomPaths, null, null);
        }
        // v0.11.0: presets saved before Low Latency existed can still carry
        // 'brompton-ull', so migrate here as well as on the file-load paths.
        this.migrateLowLatencyProcessor(layer);
        if (layer.lowLatency === undefined) layer.lowLatency = false;
        // A preset's own curve lock positions: the show takes them for this
        // panel when it has none (rides the Add Layer step).
        if (Array.isArray(presetData.curveLocks) && typeof this._curveAdoptPresetLocks === 'function') {
            this._curveAdoptPresetLocks(layer, presetData.curveLocks);
        }
    }

    // v0.11.0: Low Latency behavior per processor family. Single source of
    // truth for both the capacity math (calculatePortCapacity) and the note
    // shown next to the Low Latency control.
    //
    // Provenance:
    //  - Brompton: Tessera User Manual section 4.4, the published Ultra Low
    //    Latency pixels-per-port columns (16 frame rates x 3 bit depths).
    //    Every ULL cell is the normal-mode cell halved and floored, so the
    //    factor is EXACTLY 0.5 rather than a per-cell table. ULL is an
    //    SX40/S8 feature and needs an HDMI source. The "Low Latency Mode" on
    //    T1/M2 is a different feature and costs no capacity at all.
    //  - Megapixel: "HELIOS(R) LED Processing Platform - User Guide" v26.04.0
    //    (2026-04-20). Tile LL + Processor LL do not change the Appendix K.15
    //    port capacities; the real cost is halved daisy-chain length in
    //    stacked columns.
    //  - NovaStar: low latency constrains port GEOMETRY rather than the pixel
    //    budget. Sourced from NovaStar's OWN answers to our questions, which
    //    supersede the published manuals we first worked from:
    //      * there is NO 512 px port-width limit. NovaStar: on the latest
    //        firmware the single Ethernet port loading width limit of 512 px
    //        "has been removed" on NovaPro UHD Jr, and "this limitation has
    //        also been removed" on MCTRL4K and MCTRL660 Pro; the manuals are
    //        wrong and are being revised. The cap used to be enforced here and
    //        must not come back from a manual reading.
    //      * (1 - Y / canvasHeight) applies to EVERY NovaStar product, legacy
    //        and COEX alike. NovaStar: "for any novastar product including
    //        legacy and coex, when low-latency mode is enabled, the screen
    //        connection must meet the required conditions, including top
    //        alignment and vertical cabinet formula". So ports load as
    //        vertical runs of cabinets, and a port whose topmost cabinet does
    //        not sit at canvas Y=0 keeps only that fraction of the table
    //        figure. This is why yDerate is true on all three NovaStar lines.
    //    Every NovaStar sending device is treated as low-latency compatible.
    //    Receiving cards are NOT: A5S Plus/-N, A8S/-N, A8S Pro, A10S Plus/-N,
    //    A10S Pro, MRV208-N, MRV412-N and MRV416-N support it; MRV328 and
    //    MRV336 do not. We do not model cards, so that list is UI text (the
    //    descriptor's `cards`), not math. In a correctly built layout the
    //    ports are top-aligned, Y is 0, and the derate costs nothing; it is
    //    the penalty for a port that is NOT top-aligned.
    //
    // capacity.kind:
    //   'factor'      - multiply the table lookup by capacity.factor
    //   'none'        - low latency costs no pixels per port
    //   'novastar-ll' - geometric, so the TABLE VALUE IS UNCHANGED: the lookup
    //                   is the port's TOTAL at the current bit depth and frame
    //                   rate. The per-port (1 - Y/H) derate is applied in
    //                   calculatePortAssignments, the only place that can see
    //                   where a port actually sits on the canvas.
    //
    // `cards`: receiving cards, shown as the note's tooltip. Informational -
    // the app does not model cards, so nothing in the math reads this.
    //
    // v0.11.0: `rules` is the same behavior written out as the rules the user
    // is actually working under, listed in the Data sidebar under the
    // Pixels/Port readout whenever Low Latency is on (setLowLatencyRules in
    // app-screen-info.js). It lives HERE, next to the capacity block it
    // describes, so the wording cannot drift away from the math the way strings
    // built inside a render function would. DISPLAY ONLY - nothing in any
    // calculation reads `rules`.
    //   `text` - one rule, plain language, terse.
    //   `tip`  - optional tooltip for a rule with more detail than a line holds.
    // The three NovaStar entries repeat the same three geometric rules, exactly
    // as they already repeat `note` and `cards`; 5G carries a fourth for its
    // narrow-port penalty. test_low_latency_rules_do_not_drift_between_novastar_lines
    // pins that repetition so an edit to one line cannot silently miss another.
    // The words are English, marked with _tk; whoever shows them asks _t.
    lowLatencyProfiles = {
        'novastar-armor': {
            supported: true,
            capacity: { kind: 'novastar-ll', yDerate: true },
            note: _tk('Ports must load vertically and start at the top of the canvas; a port that starts lower loses capacity. MRV328 and MRV336 cannot do low latency.'),
            cards: _tk('Receiving cards with low latency: A5S Plus, A5S Plus-N, A8S, A8S-N, A8S Pro, A10S Plus, A10S Plus-N, A10S Pro, MRV208-N, MRV412-N, MRV416-N. MRV328 and MRV336 do NOT support low latency.'),
            rules: [
                { text: _tk('Ports load vertically and must start at the top of the canvas.') },
                { text: _tk('A port starting lower keeps only (1 - Y/H) of its pixels per port.') },
                {
                    text: _tk('Needs a supported receiving card. MRV328 and MRV336 cannot do low latency.'),
                    tip: _tk('Receiving cards with low latency: A5S Plus, A5S Plus-N, A8S, A8S-N, A8S Pro, A10S Plus, A10S Plus-N, A10S Pro, MRV208-N, MRV412-N, MRV416-N. MRV328 and MRV336 do NOT support low latency.')
                }
            ]
        },
        'novastar-coex-1g': {
            supported: true,
            capacity: { kind: 'novastar-ll', yDerate: true },
            note: _tk('Ports must load vertically and start at the top of the canvas; a port that starts lower loses capacity. MRV328 and MRV336 cannot do low latency.'),
            cards: _tk('Receiving cards with low latency: A5S Plus, A5S Plus-N, A8S, A8S-N, A8S Pro, A10S Plus, A10S Plus-N, A10S Pro, MRV208-N, MRV412-N, MRV416-N. MRV328 and MRV336 do NOT support low latency.'),
            rules: [
                { text: _tk('Ports load vertically and must start at the top of the canvas.') },
                { text: _tk('A port starting lower keeps only (1 - Y/H) of its pixels per port.') },
                {
                    text: _tk('Needs a supported receiving card. MRV328 and MRV336 cannot do low latency.'),
                    tip: _tk('Receiving cards with low latency: A5S Plus, A5S Plus-N, A8S, A8S-N, A8S Pro, A10S Plus, A10S Plus-N, A10S Pro, MRV208-N, MRV412-N, MRV416-N. MRV328 and MRV336 do NOT support low latency.')
                }
            ]
        },
        'novastar-5g': {
            supported: true,
            capacity: { kind: 'novastar-ll', yDerate: true },
            note: _tk('Ports must load vertically and start at the top of the canvas; a port that starts lower loses capacity. MRV328 and MRV336 cannot do low latency.'),
            cards: _tk('Receiving cards with low latency: A5S Plus, A5S Plus-N, A8S, A8S-N, A8S Pro, A10S Plus, A10S Plus-N, A10S Pro, MRV208-N, MRV412-N, MRV416-N. MRV328 and MRV336 do NOT support low latency.'),
            rules: [
                { text: _tk('Ports load vertically and must start at the top of the canvas.') },
                { text: _tk('A port starting lower keeps only (1 - Y/H) of its pixels per port.') },
                {
                    text: _tk('Needs a supported receiving card. MRV328 and MRV336 cannot do low latency.'),
                    tip: _tk('Receiving cards with low latency: A5S Plus, A5S Plus-N, A8S, A8S-N, A8S Pro, A10S Plus, A10S Plus-N, A10S Pro, MRV208-N, MRV412-N, MRV416-N. MRV328 and MRV336 do NOT support low latency.')
                },
                {
                    // v0.11.0: 5G only - novastarMinLoadWidth returns 0 everywhere
                    // else, so no other entry may carry this rule. The second
                    // sentence is not padding: calculatePortAssignments reads
                    // novastarMinLoadWidth unconditionally, so the penalty is a
                    // property of the 5G port and NOT of Low Latency. Listing it
                    // here without saying so would read as a low latency cost.
                    text: _tk('A port narrower than 128 px loses (128 - width) x height. On 5G that applies with or without Low Latency.'),
                    tip: _tk('NovaStar publish this under the 5G Ethernet Port Load Capacity table (XA50 Pro / CA50E receiving cards) only. Load width is the port\'s own width, not one cabinet\'s.')
                }
            ]
        },
        'brompton': {
            supported: true,
            capacity: { kind: 'factor', factor: 0.5 },
            note: _tk('Ultra Low Latency: SX40/S8 only. HDMI input, no SDI. Halves pixels per port.'),
            rules: [
                { text: _tk('Pixels per port is halved.') },
                { text: _tk('Ultra Low Latency is an SX40/S8 feature.') },
                { text: _tk('HDMI input only, no SDI.') }
            ]
        },
        'megapixel-1g': {
            supported: true,
            capacity: { kind: 'none' },
            note: _tk('No capacity change; halves daisy-chain length in stacked columns.'),
            rules: [
                { text: _tk('No change to pixels per port.') },
                { text: _tk('Halves the daisy-chain length in stacked columns.') }
            ]
        },
        'megapixel-2.5g': {
            supported: true,
            capacity: { kind: 'none' },
            note: _tk('No capacity change; halves daisy-chain length in stacked columns.'),
            rules: [
                { text: _tk('No change to pixels per port.') },
                { text: _tk('Halves the daisy-chain length in stacked columns.') }
            ]
        }
    };

    // v0.11.0: capacity kinds whose math actually runs today. Until a kind is
    // listed, isLowLatencyCapacityPending() is true and the UI states plainly
    // that the constraint is not in the numbers yet. 'novastar-ll' joined the
    // list in pass 2, when calculatePortAssignments started applying the
    // per-port (1 - Y/H) derate.
    lowLatencyImplementedKinds = ['factor', 'none', 'novastar-ll'];

    // The frame rates the Screen Info #frame-rate dropdown offers, before the
    // processor narrows them.
    //
    // For the Screen Info list (updateFrameRateOptions, app-port-routing.js)
    // and the group settings dialog alike.
    //
    // NOT a capacity table: no figure here feeds a calculation. It is the set
    // of rates a user may pick from; which of them a given processor actually
    // publishes is publishedFrameRates' answer, not this list's.
    frameRateChoices = [
        23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 72, 100, 120, 144, 150,
        180, 192, 200, 240, 250
    ];

    // Which of those a processor may be set to. publishedFrameRates
    // (app-export-io.js) is the authority - the rates the processor's own
    // table has a row for - and this makes the same call, in the same way, as
    // updateFrameRateOptions, so the group settings dialog and the Screen Info
    // dropdown can never offer different lists.
    // tests/test_screen_groups_integrity.py pins the two together.
    getSelectableFrameRates(processorType) {
        const published = (typeof this.publishedFrameRates === 'function')
            ? this.publishedFrameRates(processorType) : null;
        // No table at all (an unknown processor) keeps every rate rather than
        // leaving nothing to pick, same as the dropdown.
        if (!published) return this.frameRateChoices.slice();
        const allowed = this.frameRateChoices.filter(
            rate => published.has(Math.round(rate)));
        return allowed.length ? allowed : this.frameRateChoices.slice();
    }

    // Port capacity lookup tables from manufacturer specs
    // Keys are frame rates, values are pixel capacities. Every value that
    // comes from a formula is ROUNDED DOWN (owner, 2026-09-26: "make sure
    // the table values are rounded down") - a pixel over the real limit is
    // a port that does not fit. 5G is NovaStar's published table verbatim,
    // already below its formula. A rate between two rows is answered by
    // lookupPortCapacity from portCapacityFormulas (below) where a formula
    // exists, and never by interpolation.
    portCapacityTables = {
        // NovaStar Armor (MSD/MRV) legacy 1G receiving cards
        // 8-bit uses 24x; 10/12-bit use 48x (max 120 Hz)
        'novastar-armor': {
            8:  { 24:1649305, 25:1583333, 30:1319444, 50:791666, 60:659722, 120:329861 },
            10: { 24:824652,  25:791666,  30:659722,  50:395833, 60:329861, 120:164930 },
            12: { 24:824652,  25:791666,  30:659722,  50:395833, 60:329861, 120:164930 }
        },
        // NovaStar COEX 1G (A10s/A8s Pro) receiving cards
        // 8-bit uses 24x; 10-bit uses 32x; 12-bit uses 48x
        'novastar-coex-1g': {
            8:  { 24:1649305, 25:1583333, 30:1319444, 50:791666, 60:659722, 120:329861, 144:274884, 240:164930 },
            10: { 24:1236979, 25:1187500, 30:989583,  50:593750, 60:494791, 120:247395, 144:206163, 240:123697 },
            12: { 24:824652,  25:791666,  30:659722,  50:395833, 60:329861, 120:164930, 144:137442, 240:82465 }
        },
        // NovaStar COEX 5G (CX40 Pro) receiving cards
        // v0.11.0: NovaStar 5G (CX40 Pro etc. with XA50 Pro / CA50E receiving
        // cards), from NovaStar's published "Ethernet Port Load Capacity" table,
        // confirmed direct with NovaStar. Their formula is
        //   8-bit:  capacity x 24 x frame rate < 5G x 0.85
        //   10-bit: capacity x 32 x frame rate < 5G x 0.88
        //   12-bit: capacity x 48 x frame rate < 5G x 0.85
        // Note the multipliers are 24/32/48, NOT bitDepth x 3. Our previous
        // figures used x36 for 12-bit, which overstated 12-bit capacity by ~17%
        // and under-counted ports. These are the published values verbatim.
        // NovaStar also state a port only reaches these figures when its load
        // width is >= 128 px; below that, capacity drops by (128 - width) x height.
        'novastar-5g': {
            8:  { 24:7378000, 25:7082800, 30:5902400, 50:3541440, 60:2951200, 120:1475600, 144:1229600, 240:737800 },
            10: { 24:5728280, 25:5499149, 30:4582624, 50:2749574, 60:2291312, 120:1145656, 144:954713,  240:572828 },
            12: { 24:3689000, 25:3541440, 30:2951200, 50:1770720, 60:1475600, 120:737800,  144:612374,  240:368900 }
        },
        'brompton': {
            8:  { 24:1312500, 25:1260000, 30:1050000, 48:656250, 50:630000, 60:525000, 72:437500, 100:315000, 120:262500, 144:218750, 150:210000, 180:175000, 192:164062, 200:157500, 240:131250, 250:126000 },
            10: { 24:1050000, 25:1008000, 30:840000,  48:525000, 50:504000, 60:420000, 72:350000, 100:252000, 120:210000, 144:175000, 150:168000, 180:140000, 192:131250, 200:126000, 240:105000, 250:100800 },
            12: { 24:875000,  25:840000,  30:700000,   48:437500, 50:420000, 60:350000, 72:291666, 100:210000, 120:175000, 144:145833, 150:140000, 180:116666, 192:109375, 200:105000, 240:87500,  250:84000 }
        },
        // v0.11.0: superseded by 'brompton' + lowLatency (migrateLowLatencyProcessor).
        // Kept so a stale value that slipped past the migration - an old preset, a
        // hand-edited file, a layer restored from localStorage - still resolves to a
        // real capacity instead of falling through to 0 / "N/A". Removed from both
        // <select> blocks so it can no longer be chosen. Do NOT halve it again:
        // these cells are already the ULL numbers.
        'brompton-ull': {
            8:  { 24:656250,  25:630000,  30:525000,  48:328125, 50:315000, 60:262500, 72:218750, 100:157500, 120:131250, 144:109375, 150:105000, 180:87500,  192:82031,  200:78750,  240:65625,  250:63000 },
            10: { 24:525000,  25:504000,  30:420000,  48:262500, 50:252000, 60:210000, 72:175000, 100:126000, 120:105000, 144:87500,  150:84000,  180:70000,  192:65625,  200:63000,  240:52500,  250:50400 },
            12: { 24:437500,  25:420000,  30:350000,  48:218750, 50:210000, 60:175000, 72:145833, 100:105000, 120:87500,  144:72916,  150:70000,  180:58333,  192:54687,  200:52500,  240:43750,  250:42000 }
        },
        // v0.11.0: Megapixel HELIOS switch-to-tile output port capacity.
        // Source: "HELIOS(R) LED Processing Platform - User Guide", v26.04.0 (2026-04-20),
        // Appendix K.15 "HELIOS & Switch - Output Port Capacity (Pixels)", p.216.
        // Megapixel publishes no 8-bit figures for HELIOS, so only 10/12 exist here.
        // Prior values came from the rounded switch spec-sheet figure (425,000 px
        // @ 12-bit/60Hz) and ran up to ~6% HIGH against K.15; do not reintroduce them.
        // 2.5G requires 2.5G-capable tiles; most tiles are 1G only.
        'megapixel-1g': {
            10: { 24:1237000, 25:1187000, 30:985000, 48:608000, 50:583000, 60:482000, 120:230000, 144:188000, 180:146000, 200:129000, 240:104000 },
            12: { 24:1031000, 25:989000,  30:821000, 48:506000, 50:485000, 60:401000, 120:192000, 144:157000, 180:122000, 200:108000, 240:87000 }
        },
        'megapixel-2.5g': {
            10: { 24:3094000, 25:2968000, 30:2464000, 48:1520000, 50:1457000, 60:1205000, 120:576000, 144:471000, 180:366000, 200:324000, 240:261000 },
            12: { 24:2578000, 25:2473000, 30:2053000, 48:1267000, 50:1214000, 60:1004000, 120:480000, 144:393000, 180:305000, 200:270000, 240:218000 }
        }
    };

    // The formula behind the tables that ARE formula-derived, so a frame rate
    // between two published rows gets its own exact figure instead of a
    // straight line between its neighbors. Capacity runs as 1 / frame rate,
    // so a straight line always sits ABOVE the curve: Armor 8-bit 72 Hz read
    // 593,749 by interpolation where the formula gives 549,768 (+8%).
    //
    //   capacity = floor(budget / (perPixel x frame rate))
    //
    // - NovaStar Armor / COEX 1G: 95% of 1 Gbit, at 24 / 48 / 48 (Armor) or
    //   24 / 32 / 48 (COEX 1G) per pixel for 8 / 10 / 12-bit.
    // - Brompton: the published 24 Hz figure x 24, per bit depth. The retired
    //   brompton-ull table is the same budget halved (perPixel 2), which is
    //   what Ultra Low Latency's floor(capacity / 2) gives too.
    //
    // Every published row above is EXACTLY this formula, floored
    // (tests/test_capacity_formulas.py holds each cell to it), so the table
    // and the formula cannot drift apart. NovaStar 5G and Megapixel HELIOS
    // are deliberately absent: their tables are the manufacturers' published
    // figures, 5G already below its own formula and HELIOS on no 1 / frame
    // rate curve at all. lookupPortCapacity never invents a figure for them.
    portCapacityFormulas = {
        'novastar-armor': {
            budget:   { 8: 950000000, 10: 950000000, 12: 950000000 },
            perPixel: { 8: 24, 10: 48, 12: 48 }
        },
        'novastar-coex-1g': {
            budget:   { 8: 950000000, 10: 950000000, 12: 950000000 },
            perPixel: { 8: 24, 10: 32, 12: 48 }
        },
        'brompton': {
            budget:   { 8: 31500000, 10: 25200000, 12: 21000000 },
            perPixel: { 8: 1, 10: 1, 12: 1 }
        },
        'brompton-ull': {
            budget:   { 8: 31500000, 10: 25200000, 12: 21000000 },
            perPixel: { 8: 2, 10: 2, 12: 2 }
        }
    };
}
