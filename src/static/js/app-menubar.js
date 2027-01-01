// app-menubar: the top menu bar - setupMenuBar wires the dropdowns,
// handleMenuAction dispatches every menu item, and the Move-to-Canvas,
// Shortcuts and About surfaces open from here. Moved verbatim out of
// app-export-io.js and attached to the prototype via the carrier class.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, isTypingTarget, escapeCovered } from './helpers.js';

// Help > Guides: each menu item's guide (quickstart.js GUIDES).
const GUIDE_MENU = {
    'guide-pixel-map': 'pixelMap',
    'guide-data': 'data',
    'guide-power': 'power',
    'guide-header-footer': 'headerFooter',
    'guide-3d-output': 'threeD',
    'guide-idm': 'idm',
    'guide-binder': 'binder',
};


// The Controls actions this dispatcher answers, and the menu action each
// runs (selectAll runs selectAllInView instead).
const MENU_SHORTCUT_ACTIONS = {
    selectAll: null,
    open: 'open',
    save: 'save',
    exportPng: 'export-png',
    exportPsd: 'export-psd',
};

// How long a list stays open after the pointer leaves its row.
const SUBMENU_HOLD_MS = 300;

class _MenuBar {
    // A row's list stays open a moment after the pointer leaves the row, in
    // every menu (owner, 2026-12-22): on the way to an entry further down,
    // the pointer crosses the rows below, and that closed the list before
    // it got there. Another row with a list of its own takes over at once,
    // so two never show together; crossed on the way to the open list, it
    // waits until the pointer has stayed on it.
    _bindSubmenuHold() {
        if (this._submenuHoldBound) return;
        this._submenuHoldBound = true;
        let held = null, timer = null, waiting = null, last = null;
        const drop = () => {
            clearTimeout(timer);
            if (held) held.classList.remove('menu-submenu-held');
            if (waiting) waiting.classList.remove('menu-submenu-wait');
            held = waiting = null;
        };
        document.addEventListener('mousemove', (e) => { last = e.clientX; }, { passive: true });
        // is the pointer on its way across to the open list?
        const heading = (e) => {
            const list = held.querySelector(':scope > .menu-submenu');
            const r = list && last !== null && list.getBoundingClientRect();
            if (!r || !r.width) return false;
            return r.left >= e.clientX ? e.clientX > last : r.right <= e.clientX && e.clientX < last;
        };
        this._dropSubmenuHold = drop;      // (a menu that closes lets go of its list)
        document.addEventListener('mouseout', (e) => {
            const row = e.target.closest && e.target.closest('.menu-has-submenu');
            if (!row || (e.relatedTarget && row.contains(e.relatedTarget))) return;
            if (row === waiting) {       // only crossed: the open list keeps its moment
                row.classList.remove('menu-submenu-wait');
                waiting = null;
                return;
            }
            drop();
            if (!row.getClientRects().length) return;    // its menu just closed
            held = row;
            row.classList.add('menu-submenu-held');
            timer = setTimeout(drop, SUBMENU_HOLD_MS);
        });
        document.addEventListener('mouseover', (e) => {
            const row = held && e.target.closest && e.target.closest('.menu-has-submenu');
            if (!row || row === waiting) return;
            if (row === held || !heading(e)) { drop(); return; }
            if (waiting) waiting.classList.remove('menu-submenu-wait');
            waiting = row;
            row.classList.add('menu-submenu-wait');
        });
    }

    setupMenuBar() {
        const menuItems = document.querySelectorAll('#menu-bar .menu-item');
        const menus = document.querySelectorAll('.menu-dropdown');
        const hideMenus = () => {
            menus.forEach(menu => menu.style.display = 'none');
            menuItems.forEach(item => item.classList.remove('active'));
            this._dropSubmenuHold();
        };
        this._bindSubmenuHold();
        // Esc closes an open File / Edit / View / Help menu too
        // (_escapeClosesDialog).
        this._hideMenuBarMenus = hideMenus;

        this.updateShortcutLabels();

        menuItems.forEach(item => {
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                const menuId = `menu-${item.dataset.menu}`;
                const menu = document.getElementById(menuId);
                if (!menu) return;
                const rect = item.getBoundingClientRect();
                const isVisible = menu.style.display === 'block';
                hideMenus();
                if (!isVisible) {
                    menu.style.display = 'block';
                    menu.style.left = `${rect.left}px`;
                    menu.style.top = `${rect.bottom + 4}px`;
                    item.classList.add('active');
                }
            });
        });

        document.addEventListener('click', () => {
            hideMenus();
            this.hideContextMenu();
        });
        window.addEventListener('resize', () => {
            hideMenus();
            this.hideContextMenu();
        });

        const handleMenuClick = (e) => {
            const target = e.target.closest('.menu-option');
            if (!target) return;
            // A row with a list of its own: in the right-click menu the
            // click opens the list and holds it (openContextSubmenu), and
            // goes no further, or the page's own click would close the menu
            if (target.classList.contains('menu-has-submenu')) {
                if (target.closest('#context-menu')) {
                    e.stopPropagation();
                    this.openContextSubmenu(target);
                }
                return;
            }
            // A disabled item is a sentence, not a control: it stays put so
            // its title (the reason) can be read, and clicking it neither
            // acts nor closes the menu - native menu behavior.
            if (target.classList.contains('menu-disabled')) return;
            const action = target.dataset.action;
            if (!action) return;
            hideMenus();
            // Edit > Copy, Paste and Duplicate are the fibers' on the Fiber
            // Plan; the screens' own menu names its screen (app-fiber-plan.js)
            if (!target.closest('#context-menu') && this._fpEdit(action)) return;
            this.handleMenuAction(action);
        };
        document.querySelectorAll('.menu-dropdown').forEach(menu => {
            menu.addEventListener('click', handleMenuClick);
        });

        const contextMenu = document.getElementById('context-menu');
        if (contextMenu) {
            contextMenu.addEventListener('click', handleMenuClick);
        }

        if (!this.globalContextMenuBound) {
            const appRoot = document.getElementById('app') || document.body;
            appRoot.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                this.showContextMenu(e.clientX, e.clientY);
            });
            this.globalContextMenuBound = true;
        }

        // The File menu's printed accelerators are honored here, on the
        // same dispatcher the menu items go through (handleMenuAction), so
        // a label never promises a key the app ignores. Bound once, like
        // the context menu above: setupMenuBar can run again.
        if (!this.menuShortcutsBound) {
            document.addEventListener('keydown', (e) => this.handleMenuShortcut(e));
            // Esc closes the dialog on top (_escapeClosesDialog). On the
            // window, capturing, so it answers before the canvas's own Esc
            // (a pixel-map selection, a redraw) reads a key the dialog owns.
            window.addEventListener('keydown', (e) => this._escapeClosesDialog(e), true);
            this.menuShortcutsBound = true;
        }

        // Populate recent files submenu
        this.updateRecentFilesMenu();
        // ...and Help > Language's (app-language.js)
        this.initLanguageMenu();
    }

    // Esc closes what is on top: the right-click menu, or a dialog the way
    // its Cancel or Close button does - never its OK: Preferences and Export
    // cancel, the rest just close. Each dialog entry names the button the
    // Esc presses, so the close runs through the dialog's own handler (Logs
    // stops its refresh, What's New stamps the version it showed). A dialog
    // with its own Esc (the group dialogs, the preset save, License) is not
    // listed and keeps it. The pull sheet editor closes as its Close button
    // does (QA 1.7.0: Esc did nothing there while Export and Preferences
    // closed): a cell being typed in lets go first, its change kept, as a
    // click on Close keeps it, then the editor closes - back to the Export
    // dialog where that opened it.
    //
    // The right-click menu closes and nothing else happens: cabinets picked
    // on the Pixel Map, data ports about to be dealt, an Alt redraw under
    // way all stay for the next Esc, which reaches them as before.
    //
    // An open File, Edit, View or Help menu closes first, the way a click
    // anywhere else closes it (QA 2026-11-03), and the panel picker's Esc
    // is its Cancel: back to the start page when the start page opened it,
    // an empty project at launch, nothing added from Add Screen.
    //
    // Only the open .modal drawn on top answers, and only when it is one of
    // these: a confirm opened over Preferences takes the Esc for itself.
    // Whatever is drawn over it - a dock gear panel, the Colors window or a
    // swatch popover, a canvas popup menu, a 3D field menu - closes first
    // on its own Esc, and the dialog waits for the next (helpers.js
    // escapeCovered: the page's real stacking, read once per key press,
    // here, before anything closes). A running guide owns the Esc.
    _escapeClosesDialog(e) {
        if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
        escapeCovered(null, e);
        const guide = window.QuickStart && typeof window.QuickStart.state === 'function'
            ? window.QuickStart.state() : null;
        if (guide && guide.visible) return;
        const dropdown = [...document.querySelectorAll('.menu-dropdown')]
            .find(m => m.style.display === 'block');
        if (dropdown && !escapeCovered(dropdown, e) && typeof this._hideMenuBarMenus === 'function') {
            e.preventDefault();
            e.stopPropagation();
            this._hideMenuBarMenus();
            sendClientLog('menu_escape', { menu: dropdown.id });
            return;
        }
        const menu = document.getElementById('context-menu');
        if (menu && menu.style.display === 'block' && !escapeCovered(menu, e)) {
            e.preventDefault();
            e.stopPropagation();
            this.hideContextMenu();
            return;
        }
        const CLOSERS = {
            'preferences-modal': 'preferences-cancel',
            'export-modal': 'export-cancel',
            'about-modal': 'about-close',
            'assistant-modal': 'assistant-close',
            'shortcuts-modal': 'shortcuts-close',
            'logs-modal': 'logs-close',
            'whatsnew-modal': 'whatsnew-close',
            'preset-picker-modal': 'preset-picker-cancel',
            // Balance phase legs: Esc is Leave it (or Close), never Apply
            'balance-modal': 'balance-leave',
            'pull-sheet-modal': 'pull-sheet-close',
            'cable-labels-modal': 'cable-labels-close',
        };
        const top = [...document.querySelectorAll('.modal')]
            .filter(m => m.style.display !== 'none' && getComputedStyle(m).display !== 'none')
            .find(m => !escapeCovered(m, e));
        if (!top || !CLOSERS[top.id]) return;
        const btn = document.getElementById(CLOSERS[top.id]);
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        // (the pull sheet's cell commits on its change, as on a click away)
        const field = document.activeElement;
        if (top.id === 'pull-sheet-modal' && field && top.contains(field) && typeof field.blur === 'function') field.blur();
        btn.click();
        sendClientLog('dialog_escape', { dialog: top.id });
    }

    // The keyboard route into the File menu, and Select All. Each item's
    // key is the person's (Preferences > Controls, controls.js): shipped,
    // Open is Cmd/Ctrl+O, Save Cmd/Ctrl+S, Export PNG Alt/Option+S and
    // Export PSD Cmd/Ctrl+Alt/Option+S, matched on the physical key (e.code,
    // because Option+S types 'ss' on a Mac) with exactly the modifiers set:
    // Shift added, or the other platform's command key, is no match.
    //
    // No Cmd/Ctrl+N: the app runs in the user's browser, and Chrome, Edge
    // and Firefox all reserve New Window at the browser level - the page
    // never sees that keydown, so File > New carries no accelerator (and
    // Controls refuses it).
    //
    // Same typing guard as canvas-input's handleKeyDown (Cmd+C/V/J/,):
    // never while focus is in a field, and - matching those - no check for
    // an open modal or tour. Ctrl+S in a browser would save the page, so
    // the default is prevented on every key that lands.
    //
    // Select All is not a File menu item: it is app-selection's
    // selectAllInView - every screen on the active canvas, or every cabinet
    // of the screen when a cabinet selection is open on Pixel Map. Out of a
    // field the browser's own select-all would turn every label in the app
    // into a text selection that the next canvas drag then DRAGS instead
    // of marquee-selecting (Windows/Firefox, 2026-09-16), so the default
    // is prevented here. In a field the typing guard above leaves the
    // browser's select-all to it.
    handleMenuShortcut(e) {
        if (e.repeat) return;
        const id = Object.keys(MENU_SHORTCUT_ACTIONS).find(a => this.controlMatches(e, a));
        if (!id) return;
        if (isTypingTarget(document.activeElement)) return;
        e.preventDefault();
        if (id === 'selectAll') {
            const picked = this.selectAllInView();
            if (typeof sendClientLog === 'function') {
                sendClientLog('select_all_shortcut', {
                    viewMode: window.canvasRenderer ? window.canvasRenderer.viewMode : null,
                    selected: picked,
                });
            }
            return;
        }
        this.handleMenuAction(MENU_SHORTCUT_ACTIONS[id]);
    }

    // The typing guard above is helpers.js isTypingTarget - the one copy
    // every shortcut handler shares. This class used to carry its own
    // (INPUT/TEXTAREA/SELECT/contentEditable), one of four that had
    // drifted apart and all counted a focused checkbox as typing
    // (2026-09-23); see the predicate for the finding.

    // ONE platform read for every printed accelerator - the menu labels
    // and the Keyboard Shortcuts modal both say Cmd on a Mac and Ctrl
    // elsewhere, and they must never disagree.
    _isMacPlatform() {
        return /Mac|iPhone|iPad|iPod/.test(navigator.platform) || /Mac/.test(navigator.userAgent);
    }

    // On a Mac a press with Ctrl held is the right-click (the menu event
    // comes with it), whatever button number it carries.
    _isMacRightClick(e) {
        return !!(e && e.ctrlKey && this._isMacPlatform());
    }

    // The printed key is the person's (app-controls controlMenuShortcut):
    // the template's own words while the action keeps its shipped keys.
    updateShortcutLabels() {
        const isMac = this._isMacPlatform();
        document.querySelectorAll('.menu-option[data-label]').forEach(option => {
            // Skip options with submenus, they manage their own content
            if (option.classList.contains('menu-has-submenu')) return;
            const label = option.getAttribute('data-label') || '';
            const shortcut = typeof this.controlMenuShortcut === 'function'
                ? this.controlMenuShortcut(option, isMac)
                : (isMac ? option.getAttribute('data-shortcut-mac') : option.getAttribute('data-shortcut-win'));
            if (shortcut) {
                option.textContent = `${label} (${_tKeys(shortcut)})`;
            } else {
                option.textContent = label;
            }
        });
    }

    // Move the selected layers to another canvas from the right-click menu.
    //
    // The canvas list is built when the menu opens rather than declared in the
    // template: canvases are added, renamed and deleted at runtime, so a static
    // list would go stale. Follows the same popup shape as the per-canvas
    // "+ Add" chooser so the two feel like the same control.
    //
    // Layers keep their position when they move (routes_layers.move_layer_to_
    // canvas) - canvases share a coordinate space, so a screen lands where it
    // already was rather than jumping to the corner.
    openMoveToCanvasMenu() {
        // Locked screens are offered with the rest; picking a canvas moves
        // the unlocked ones and names the locked ones (a locked screen stays
        // where it is - the owner's ruling, 2026-10-16).
        const layers = this.getSelectedLayers().filter(Boolean);
        if (layers.length === 0) return;
        const canvases = (this.project && this.project.canvases) || [];
        // Where the selection already lives. With a mixed selection every
        // canvas is a real destination for something, so nothing is excluded.
        const originIds = new Set(layers.map(l => l.canvas_id));
        const targets = canvases.filter(c => !(originIds.size === 1 && originIds.has(c.id)));
        if (targets.length === 0) return;

        document.querySelectorAll('.canvas-add-popup, .canvas-menu-popup, .canvas-color-popup').forEach(el => el.remove());
        const menu = document.createElement('div');
        menu.className = 'canvas-menu-popup canvas-add-popup';
        menu.innerHTML = targets
            .map(c => `<button data-canvas-id="${c.id}">${c.name}</button>`)
            .join('');
        document.body.appendChild(menu);

        const cm = document.getElementById('context-menu');
        const r = cm ? cm.getBoundingClientRect() : { left: 100, top: 100, width: 0 };
        menu.style.position = 'fixed';
        menu.style.left = `${Math.min(r.left + Math.max(r.width, 40), window.innerWidth - 180)}px`;
        menu.style.top = `${Math.max(8, Math.min(r.top, window.innerHeight - 40 - targets.length * 28))}px`;
        menu.style.zIndex = '12000';

        const close = () => {
            menu.remove();
            document.removeEventListener('mousedown', onOutside, true);
            document.removeEventListener('keydown', onKey, true);
        };
        const onOutside = (e) => { if (!menu.contains(e.target)) close(); };
        const onKey = (e) => { if (e.key === 'Escape' && !escapeCovered(menu, e)) close(); };
        setTimeout(() => {
            document.addEventListener('mousedown', onOutside, true);
            document.addEventListener('keydown', onKey, true);
        }, 0);

        menu.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const canvasId = btn.dataset.canvasId;
                close();
                // A locked screen stays, and so does a member of a wall
                // that has a locked member (_canvasMovePlan): one error
                // names them all.
                const plan = this._canvasMovePlan(layers.map(l => l.id), canvasId);
                this._showLockedError(plan.locked);
                const goingIds = new Set(plan.ids);
                const going = layers.filter(l => goingIds.has(l.id));
                if (going.length === 0) return;
                // ONE BATCH, not a layer at a time, because a group is one
                // wall. /api/layer/<id>/canvas can only ever see ONE layer,
                // so it has to assume the rest of the wall is staying where
                // it is: it takes the member out of its group on the way
                // across (_detach_from_cross_canvas_group), and what is left
                // of a group of one is dissolved. Run over three members
                // that delivered three loose screens on the target canvas.
                // moveLayersCrossCanvas is the same gesture the cross-canvas
                // DRAG already goes through: it still PUTs sequentially (the
                // server answers with the whole project, so overlapping calls
                // would race and the last response would undo the others),
                // but it snapshots the whole walls inside the batch first and
                // puts them back together once every PUT has landed. Layers
                // already sitting on the destination are handed over too - in
                // a mixed selection they can be members of a wall the rest of
                // the batch is bringing, and the batch has to see all of it
                // to recognize a whole wall; the PUT is a no-op move for them.
                await this.moveLayersCrossCanvas(going.map(l => l.id), canvasId, 'move');
                sendClientLog('move_to_canvas', { count: going.length, canvasId });
            });
        });
    }

    handleMenuAction(action) {
        switch (action) {
            case 'new':
                this.requestNewProject();
                break;
            case 'open':
                this.loadProjectFromFile();
                break;
            case 'save':
                this.saveProjectToFile();
                break;
            case 'export-png':
                this.openExportModal('png');
                break;
            case 'export-psd':
                this.openExportModal('psd');
                break;
            case 'export-svg':
                this.openExportModal('svg');
                break;
            case 'export-pdf':
                this.openExportModal('pdf');
                break;
            case 'export-resolume-xml':
                this.openExportModal('resolume-xml');
                break;
            case 'export-obj':
                this.openExportModal('obj');
                break;
            case 'export-3d-png':
                this.openExportModal('png-3d');
                break;
            case 'pull-sheet':
                // The in-app editor over the pull list (app-pull-sheet-editor.js).
                this.openPullSheetEditor();
                break;
            case 'export-pull-sheet':
                this.openExportModal('pull-sheet');
                break;
            case 'cable-labels':
                // Sticker sheets for the show's cables (app-cable-labels.js).
                this.openCableLabels();
                break;
            case 'show-paperwork':
                this.showPaperwork();
                break;
            case 'export-binder':
                this.openExportModal('binder');
                break;
            // The canvas's right-click on a screen (app-binder.js): the same
            // dialog, preset to that screen's pages alone.
            case 'export-screen-binder':
                this.openScreenBinderExport(this._binderMenuLayer || this.currentLayer);
                break;
            // The screen under the pointer as a picture of its own size
            // (app-screen-png.js): saved at once, no window.
            case 'export-screen-png':
                this.exportScreenPng(this._screenPngMenuLayer);
                break;
            case 'preferences':
                this.openPreferencesModal();
                break;
            case 'quit-app':
                this.quitApp();
                break;
            case 'undo':
                this.undo();
                break;
            case 'redo':
                this.redo();
                break;
            case 'copy':
                this.copyLayer();
                break;
            case 'paste':
                this.pasteLayer();
                break;
            case 'duplicate':
                // every selected screen (app-clipboard duplicateSelection)
                if (this.currentLayer) this.duplicateSelection();
                break;
            case 'delete':
                if (this.currentLayer) this.deleteLayer(this.currentLayer.id);
                break;
            // v0.11.0: screen groups. showContextMenu() hides these when the
            // selection cannot take them, and each action re-checks, so a
            // keyboard-driven call can't make a group of one either.
            case 'group-screens':
                this.groupSelectedLayers();
                break;
            case 'ungroup-screens':
                this.ungroupSelectedLayers();
                break;
            case 'remove-from-group':
                this.removeSelectedFromGroup();
                break;
            case 'custom-mode-toggle':
                this.runCustomModeMenu();
                break;
            case 'rigging-remove-bar':
                this.removePickedRiggingBar();
                break;
            // A label dragged off its spot (app-context-menu.js).
            case 'label-reset':
                this.runLabelResetMenu();
                break;
            case 'center-x':
                this.centerLayersOnCanvas('x');
                break;
            case 'center-y':
                this.centerLayersOnCanvas('y');
                break;
            case 'center-both':
                this.centerLayersOnCanvas('both');
                break;
            case 'move-to-canvas':
                this.openMoveToCanvasMenu();
                break;
            case 'next-port':
                this.stepCustomPort(1);
                break;
            case 'prev-port':
                this.stepCustomPort(-1);
                break;
            // The assignment clear armed for this opening of the menu
            // (showContextMenu stored it). Re-checked here rather than
            // trusted: the disabled guard in handleMenuClick already blocks
            // the click, but a keyboard-driven call must not clear either.
            case 'hw-clear':
                if (this._clearMenuAction && !this._clearMenuAction.disabled
                        && typeof this._clearMenuAction.run === 'function') {
                    this._clearMenuAction.run();
                }
                break;
            // The merge-back armed for this opening of the menu, same
            // doctrine as the clear above: stored at open time, re-checked
            // here so a keyboard-driven call cannot merge what the cursor
            // never named.
            case 'hw-merge':
                if (this._mergeMenuAction
                        && typeof this._mergeMenuAction.run === 'function') {
                    this._mergeMenuAction.run();
                }
                break;
            // "Reset these circuits" on a hole, armed at open time on the
            // circuit the cursor named, same doctrine.
            case 'hw-reset-hole':
                if (this._resetHoleMenuAction
                        && typeof this._resetHoleMenuAction.run === 'function') {
                    this._resetHoleMenuAction.run();
                }
                break;
            // The Soca two-fer's add or remove, same doctrine: armed at open
            // time on the output the cursor named, re-checked here; a
            // refused add stays on the menu to be read, never to run.
            case 'hw-twofer':
                if (this._twoferMenuAction && !this._twoferMenuAction.disabled
                        && typeof this._twoferMenuAction.run === 'function') {
                    this._twoferMenuAction.run();
                }
                break;
            // Circuit sharing, same doctrine: armed at open time on the
            // circuit the cursor named, re-checked here.
            case 'hw-share':
                if (this._shareMenuAction && !this._shareMenuAction.disabled
                        && typeof this._shareMenuAction.run === 'function') {
                    this._shareMenuAction.run();
                }
                break;
            case 'hw-unshare':
                if (this._unshareMenuAction
                        && typeof this._unshareMenuAction.run === 'function') {
                    this._unshareMenuAction.run();
                }
                break;
            // "3fer it": armed at open time on the circuit the cursor (or a
            // one-circuit Alt pick) named; a refused split stays on the menu
            // to be read, never to run.
            case 'hw-nfer-it':
                if (this._nferItMenuAction && !this._nferItMenuAction.disabled
                        && typeof this._nferItMenuAction.run === 'function') {
                    this._nferItMenuAction.run();
                }
                break;
            // The batch verb's entries, armed at open time on the sweep
            // selection (or the whole screen) the cursor named - re-checked
            // here like every hw item, disabled included: a gated entry
            // stays on the menu to be read, never to run.
            case 'hw-batch-n0':
            case 'hw-batch-n1':
            case 'hw-batch-n2': {
                const i = parseInt(action.slice(-1), 10);
                const en = this._batchMenuActions
                    && this._batchMenuActions.entries
                    && this._batchMenuActions.entries[i];
                if (en && !en.disabled && typeof en.run === 'function') {
                    en.run();
                }
                break;
            }
            case 'hw-batch-unshare':
                if (this._batchMenuActions && this._batchMenuActions.unshare
                        && typeof this._batchMenuActions.unshare.run === 'function') {
                    this._batchMenuActions.unshare.run();
                }
                break;
            // The data snake entries (2026-09-06), armed at open time on
            // the lit chips, a snake's tag or a snaked chip - re-checked
            // here like every hw item.
            case 'hw-snake-n0':
            case 'hw-snake-n1':
            case 'hw-snake-n2':
            case 'hw-snake-n3': {
                const i = parseInt(action.slice(-1), 10);
                const en = this._snakeMenuActions
                    && this._snakeMenuActions.entries
                    && this._snakeMenuActions.entries[i];
                if (en && !en.disabled && typeof en.run === 'function') {
                    en.run();
                }
                break;
            }
            // Per-run override, same doctrine as the clears above: armed at
            // open time on the run the cursor named, re-checked here.
            case 'ovr-redraw':
                if (this._overrideMenuActions && this._overrideMenuActions.redraw
                        && typeof this._overrideMenuActions.redraw.run === 'function') {
                    this._overrideMenuActions.redraw.run();
                }
                break;
            case 'ovr-merge':
                if (this._mergeRunsMenuAction
                        && typeof this._mergeRunsMenuAction.run === 'function') {
                    this._mergeRunsMenuAction.run();
                }
                break;
            case 'ovr-clear':
                if (this._clearRunsMenuAction
                        && typeof this._clearRunsMenuAction.run === 'function') {
                    this._clearRunsMenuAction.run();
                }
                break;
            case 'ovr-auto':
                if (this._overrideMenuActions && this._overrideMenuActions.backToAuto
                        && typeof this._overrideMenuActions.backToAuto.run === 'function') {
                    this._overrideMenuActions.backToAuto.run();
                }
                break;
            case 'bulk-set-blank':
                this.setPanelsBlankBulk(this.getPixelMapSelectedPanels(), true);
                break;
            case 'bulk-unset-blank':
                this.setPanelsBlankBulk(this.getPixelMapSelectedPanels(), false);
                break;
            case 'bulk-set-half-auto':
                this.setPanelsHalfTileBulk(this.getPixelMapSelectedPanels(), 'auto');
                break;
            case 'bulk-set-half-width':
                this.setPanelsHalfTileBulk(this.getPixelMapSelectedPanels(), 'width');
                break;
            case 'bulk-set-half-height':
                this.setPanelsHalfTileBulk(this.getPixelMapSelectedPanels(), 'height');
                break;
            case 'bulk-clear-half':
                this.setPanelsHalfTileBulk(this.getPixelMapSelectedPanels(), 'none');
                break;
            case 'fit':
                if (window.canvasRenderer) window.canvasRenderer.fitToView(true);
                break;
            case 'actual-size':
                if (window.canvasRenderer) {
                    window.canvasRenderer.zoom = 1;
                    window.canvasRenderer.panX = 0;
                    window.canvasRenderer.panY = 0;
                    window.canvasRenderer.render();
                }
                break;
            case 'reset-layout':
                // Every panel back to its own edge and the order the frame
                // has always had; sizes and folds are left as they are.
                if (window.LRD_LAYOUT) window.LRD_LAYOUT.reset();
                break;
            case 'output-to-display':
                this.openOutputDisplayDialog();
                break;
            case 'output-canvas-to-display':
                // The canvas the right-click landed on (showContextMenu).
                this.openOutputDisplayDialog(this._outputDisplayMenuCanvasId);
                break;
            case 'toggle-snap':
                if (window.canvasRenderer) {
                    window.canvasRenderer.magneticSnap = !window.canvasRenderer.magneticSnap;
                    const snapCb = document.getElementById('magnetic-snap');
                    if (snapCb) snapCb.checked = window.canvasRenderer.magneticSnap;
                }
                break;
            case 'quick-start':
                if (window.QuickStart) window.QuickStart.start();
                break;
            // Help > Guides: one guide per part of the app (quickstart.js
            // GUIDES).
            case 'guide-pixel-map':
            case 'guide-data':
            case 'guide-power':
            case 'guide-header-footer':
            case 'guide-3d-output':
            case 'guide-idm':
            case 'guide-binder':
                if (window.QuickStart) window.QuickStart.startTour(GUIDE_MENU[action]);
                break;
            case 'whats-new':
                if (window.WhatsNew) window.WhatsNew.open();
                break;
            case 'keyboard-shortcuts':
                this.openShortcutsModal();
                break;
            case 'connect-assistant':
                this.openAssistantWindow();
                break;
            case 'show-logs':
                this.openLogsModal();
                break;
            case 'license':
                this.openLicenseModal();
                break;
            case 'about':
                this.openAboutModal();
                break;
            default:
                if (action && action.startsWith('recent-file-')) {
                    const idx = parseInt(action.replace('recent-file-', ''), 10);
                    this.loadRecentFile(idx);
                }
                // Help > Language (app-language.js).
                if (action && action.startsWith('language-')) this.changeLanguage(action.slice('language-'.length));
                // The outputs submenu's entries, armed at open time on the
                // screen the cursor named (showContextMenu stored them),
                // re-checked here like every hw item - a disabled entry is
                // a sentence, never a control.
                // The box-power entries (app-box-power.js), armed at open
                // time the same way: hw-bp-s<slot>-<n> in a submenu,
                // hw-bp-i<n> on the menu itself.
                const bp = action && /^hw-bp-(?:s(\d+)-(\d+)|i(\d+))$/.exec(action);
                if (bp && this._boxPowerMenuActions) {
                    const acts = this._boxPowerMenuActions;
                    const en = bp[3] != null ? (acts.items || [])[Number(bp[3])]
                        : (((acts.slots || [])[Number(bp[1])] || {}).entries || [])[Number(bp[2])];
                    if (en && !en.disabled && typeof en.run === 'function') en.run();
                }
                // "Add to snake"'s entries and a port's own Snake list
                // (app-dock-sweep.js _prepareSnakeMenu), armed at open
                // time: hw-snake-j<n>, hw-snake-p<n>.
                const sj = action && /^hw-snake-([jp])(\d+)$/.exec(action);
                const list = sj && this._snakeMenuActions
                    && this._snakeMenuActions[sj[1] === 'j' ? 'join' : 'port'];
                if (list) {
                    const en = (list.entries || [])[Number(sj[2])];
                    if (en && typeof en.run === 'function') en.run();
                }
                if (action && action.startsWith('hw-out-')) {
                    const i = parseInt(action.replace('hw-out-', ''), 10);
                    const en = this._outputsMenuActions
                        && this._outputsMenuActions.entries
                        && this._outputsMenuActions.entries[i];
                    if (en && !en.disabled && typeof en.run === 'function') {
                        en.run();
                    }
                }
                // "Copy cable pattern from" (app-cable-copy.js): the one
                // match's own row, or a row of the list, armed at open time.
                const cc = action && /^cable-copy-(one|\d+)$/.exec(action);
                if (cc) this.runCableCopyMenu(cc[1]);
                // "Put on beach" submenu (app-beaches.js): beach-new makes
                // one and puts the selection on it; beach-<n> is the n-th
                // beach armed at open time. 'beach-menu' itself is the
                // submenu's parent and never reaches here.
                if (action === 'beach-new') {
                    const nb = this._beachMenuActions
                        && this._beachMenuActions.newBeach;
                    if (nb && typeof nb.run === 'function') nb.run();
                } else if (action && /^beach-\d+$/.test(action)) {
                    const i = parseInt(action.replace('beach-', ''), 10);
                    const en = this._beachMenuActions
                        && this._beachMenuActions.entries
                        && this._beachMenuActions.entries[i];
                    if (en && typeof en.run === 'function') en.run();
                }
                break;
        }
    }

    openShortcutsModal() {
        var modal = document.getElementById('shortcuts-modal');
        if (!modal) return;
        // The modifier reads the way the menus print it (updateShortcutLabels):
        // every [data-sc-mod] span in the modal is Cmd on a Mac, Ctrl elsewhere.
        var mod = _tKeys(this._isMacPlatform() ? 'Cmd' : 'Ctrl');
        // The keys named are the person's (Preferences > Controls).
        if (typeof this.fillShortcutsHelp === 'function') this.fillShortcutsHelp(modal);
        modal.querySelectorAll('[data-sc-mod]').forEach(function(el) {
            el.textContent = mod;
        });
        modal.style.display = 'block';
        var closeBtn = document.getElementById('shortcuts-close');
        if (closeBtn) {
            closeBtn.onclick = function() { modal.style.display = 'none'; };
        }
        modal.onclick = function(e) {
            if (e.target === modal) modal.style.display = 'none';
        };
    }

    openAboutModal() {
        var modal = document.getElementById('about-modal');
        if (!modal) return;
        var versionEl = document.getElementById('about-version');
        if (versionEl) {
            fetch('/api/version')
                .then(function(r) { return r.json(); })
                .then(function(d) { versionEl.textContent = 'v' + (d.version || ''); })
                .catch(function() { versionEl.textContent = ''; });
        }
        modal.style.display = 'block';
        var closeBtn = document.getElementById('about-close');
        if (closeBtn) {
            closeBtn.onclick = function() { modal.style.display = 'none'; };
        }
        modal.onclick = function(e) {
            if (e.target === modal) modal.style.display = 'none';
        };
    }

    // Help > License: two tabs over one text panel - License (GET
    // /api/license) and Third-party notices (GET /api/third-party-notices),
    // both offline: the server reads the bundled files. Each tab's text is
    // fetched once and cached; a failed fetch is not cached, so the next
    // visit to that tab tries again. Every open starts on License.
    openLicenseModal() {
        var modal = document.getElementById('license-modal');
        if (!modal) return;
        var self = this;
        var contentEl = document.getElementById('license-content');
        var tabs = modal.querySelectorAll('.pm-tabstrip .view-tab');
        var sources = {
            license: { url: '/api/license',
                       missing: _t('The license file is missing from this build.') },
            notices: { url: '/api/third-party-notices',
                       missing: _t('The third-party notices are missing from this build.') }
        };
        if (!this._licenseTexts) this._licenseTexts = {};
        if (!this._licensePending) this._licensePending = {};
        var show = function(key) {
            self._licenseTab = key;
            tabs.forEach(function(t) {
                var on = t.dataset.key === key;
                t.classList.toggle('active', on);
                t.setAttribute('aria-selected', on ? 'true' : 'false');
            });
            if (!contentEl) return;
            contentEl.scrollTop = 0;
            if (self._licenseTexts[key]) {
                contentEl.textContent = self._licenseTexts[key];
                return;
            }
            contentEl.textContent = _t('Loading…');
            if (self._licensePending[key]) return;
            var src = sources[key];
            self._licensePending[key] = fetch(src.url)
                .then(function(r) {
                    if (!r.ok) throw new Error(key + ' ' + r.status);
                    return r.text();
                })
                .then(function(text) {
                    self._licenseTexts[key] = text;
                    if (self._licenseTab === key) {
                        contentEl.textContent = text;
                        contentEl.scrollTop = 0;
                    }
                })
                .catch(function() {
                    if (self._licenseTab === key) contentEl.textContent = src.missing;
                })
                .then(function() { self._licensePending[key] = null; });
        };
        tabs.forEach(function(t) {
            t.onclick = function() { show(t.dataset.key); };
        });
        show('license');
        var close = function() {
            modal.style.display = 'none';
            document.removeEventListener('keydown', onKey, true);
        };
        var onKey = function(e) {
            if (e.key === 'Escape' && !escapeCovered(modal, e)) {
                e.preventDefault();
                e.stopPropagation();
                close();
            }
        };
        modal.style.display = 'block';
        document.removeEventListener('keydown', this._licenseOnKey || onKey, true);
        this._licenseOnKey = onKey;
        document.addEventListener('keydown', onKey, true);
        var closeBtn = document.getElementById('license-close');
        if (closeBtn) {
            closeBtn.onclick = close;
        }
        modal.onclick = function(e) {
            if (e.target === modal) close();
        };
    }
}

for (const k of Object.getOwnPropertyNames(_MenuBar.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_MenuBar.prototype, k));
    }
}
