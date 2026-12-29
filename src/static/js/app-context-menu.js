// app-context-menu: the canvas right-click menu for LEDRasterApp - building
// and showing it, hiding it, and the Center on Canvas verbs it offers. It
// also owns _esc, the escaping alias every sidebar panel builder passes
// user text through before interpolating it into innerHTML.
import { LEDRasterApp } from './app-core.js';
import { showLookOwn } from './helpers.js';

class _ContextMenu {

    // The soca / splitter / distro panels build their markup as strings and
    // drop it in with innerHTML, interpolating user text - screen names,
    // soca names, distro names. Every one of those sites calls _esc. It has
    // to exist: without it a screen named "Main & FOH" renders wrong, and a
    // name containing a tag injects live DOM into the sidebar.
    // _escapeAttr (app-canvas-ui.js) is this app's one escaping helper;
    // _esc is the name the panel builders ask for, so point it there rather
    // than growing a second, drifting implementation.
    _esc(s) {
        return this._escapeAttr(s);
    }

    // `show` puts the menu somewhere other than the point it speaks for: the
    // tray sweep let go off its ports (app-dock-sweep.js _traySweepMenu).
    // The pointer is on no one port then, so none is offered to clear.
    showContextMenu(x, y, show = null) {
        const menu = document.getElementById('context-menu');
        if (!menu) return;
        // A right-click on the open menu is for what lies under it, the
        // tray's chips as much as the canvas.
        menu.style.display = 'none';
        this._bindContextSubmenus(menu);
        this._closePinnedSubmenus();
        // The SURFACE under the cursor is decided before any item is: the
        // hardware dock is hardware, not layers, so a chip right-clicked
        // there gets that chip's own action and nothing else - "Delete
        // Layer" next to "Clear port 3" reads as an offer to delete the
        // chip. And a tray spot with no chip under it has no actions at
        // all, so no menu opens: an empty menu teaches nothing.
        const under = document.elementFromPoint(x, y);
        const inDock = !!(under && under.closest
            && under.closest('#hardware-dock'));
        // Assignment clears: armed only when the right-click landed on a
        // drawn port run, a power circuit, or a dock chip (app-dock.js
        // _prepareClearMenu). The label and the title are written at open
        // time because they name the thing under the cursor; an impossible
        // clear stays on the menu, disabled, with the reason as its title.
        let clear = (!show && typeof this._prepareClearMenu === 'function')
            ? this._prepareClearMenu(x, y) : null;
        this._clearMenuAction = clear;
        // The way back from a drop-implied split, offered only where a
        // stored boundary exists (app-dock.js _prepareMergeMenu): unlike the
        // clear there is no disabled state, because "nothing to merge" is
        // the ordinary condition of most multis, not a refused gesture.
        const merge = (typeof this._prepareMergeMenu === 'function')
            ? this._prepareMergeMenu(x, y) : null;
        this._mergeMenuAction = merge;
        // A hole a power source left when it was unplugged in the middle of
        // a screen (app-power-sources.js): "Reset these circuits", on the
        // canvas circuit under the cursor only.
        const resetHole = (!inDock && typeof this._prepareResetHoleMenu === 'function')
            ? this._prepareResetHoleMenu(x, y) : null;
        this._resetHoleMenuAction = resetHole;
        // The Soca two-fer (app-soca-twofer.js): Add on a Socapex output's
        // box in the tray, Remove on a two-fer. Absent everywhere else.
        const twofer = (typeof this._prepareTwoferMenu === 'function')
            ? this._prepareTwoferMenu(x, y) : null;
        this._twoferMenuAction = twofer;
        // Circuit sharing (the retired Splitters panel's manual lever):
        // armed only on a power circuit run or chip, and only while the
        // screen's splitters are on or its circuits are drawn custom
        // (app-dock.js _prepareShareMenus). Absent everywhere else.
        const sharing = (typeof this._prepareShareMenus === 'function')
            ? this._prepareShareMenus(x, y) : { share: null, unshare: null };
        this._shareMenuAction = sharing.share;
        this._unshareMenuAction = sharing.unshare;
        // "3fer it": a circuit drawn as one run across several columns,
        // split into a run per column on the same circuit (app-dock-menus.js
        // _prepareNferItMenu) - on the canvas circuit under the cursor or
        // the one an Alt pick swept; never on the tray.
        const nferIt = (typeof this._prepareNferItMenu === 'function')
            ? this._prepareNferItMenu(x, y) : null;
        this._nferItMenuAction = nferIt;
        // The batch verb (2026-08-30, "B and then right click"): with a
        // sweep selection armed the menu deals it as Nfers; with none, the
        // same entries act on the whole screen under the cursor. Canvas
        // power view only - a dock chip is hardware, not a run.
        const batch = (typeof this._prepareBatchMenu === 'function')
            ? this._prepareBatchMenu(x, y) : null;
        this._batchMenuActions = batch;
        // Per-run override: armed only on a drawn run in Data Flow / Power,
        // and never on the dock (a chip is hardware, not a run). "Back to
        // auto" appears only where an override exists to drop - the same
        // only-what-applies rule the clears follow.
        let ovr = (!inDock && typeof this._prepareOverrideMenu === 'function')
            ? this._prepareOverrideMenu(x, y) : null;
        // Several ports picked with Shift (app-merge-runs.js): "Redraw ports
        // 51-54 as one", armed on a run of the picks' screen in Data view.
        const mergeRuns = (!inDock && typeof this._prepareMergeRunsMenu === 'function')
            ? this._prepareMergeRunsMenu(x, y) : null;
        // With several ports picked the redraw is of all of them: the
        // single "Redraw port" is not offered beside it (the owner,
        // 2026-11-03: "it should only allow redraw of all selected").
        // Nor is any other item that names one port: back to auto and the
        // clear act on every picked port (_pickedPortsMenus).
        // Power (app-merge-circuits.js), with several circuits picked or
        // swept: "Redraw circuits S1-5 to S2-1 as one" and no Redraw or back
        // to auto of the one circuit under the cursor.
        if (mergeRuns && mergeRuns.kind === 'power') {
            ovr = null;
        } else if (mergeRuns) {
            const picked = this._pickedPortsMenus();
            ovr = picked.backToAuto ? { redraw: null, backToAuto: picked.backToAuto } : null;
            if (clear) {
                clear = picked.clear;
                this._clearMenuAction = clear;
            }
        }
        this._overrideMenuActions = ovr;
        this._mergeRunsMenuAction = mergeRuns;
        // Clear circuits (Power) / Clear panels of ports (Data) on an
        // automatic screen (app-clear-runs.js): beside the Redraw items, on
        // the picks or the run under the cursor. Never on whole-screen
        // custom, which has its own Clear Circuit.
        const clearRuns = (!inDock && typeof this._prepareClearRunsMenu === 'function')
            ? this._prepareClearRunsMenu(x, y) : null;
        this._clearRunsMenuAction = clearRuns;
        // Distro outputs, the click path (2026-08-31): on a screen in the
        // power view - its cabinets, or its circuit chips in the tray -
        // "Add <type> from…" opens a submenu of every distro, the ones
        // offering the screen's connector with their load, the rest grayed
        // with the reason (app-dock.js _prepareOutputsMenu).
        const outs = (typeof this._prepareOutputsMenu === 'function')
            ? this._prepareOutputsMenu(x, y) : null;
        this._outputsMenuActions = outs;
        // Data snakes (2026-09-06, "B to form it"): on a lit port chip
        // the sweep gathered, on a snake's tag, or on any port chip -
        // "Snake these N", "Set home run…", "Unsnake", "Rename", and the
        // port's own Snake list
        // (app-dock.js _prepareSnakeMenu). Tray only; absent elsewhere.
        const snake = (typeof this._prepareSnakeMenu === 'function')
            ? this._prepareSnakeMenu(x, y) : null;
        this._snakeMenuActions = snake;
        // "Export PNG of this screen" (app-screen-png.js): the screen under
        // the cursor, on the canvas, the 3D view or the Screens list.
        const screenPng = (!inDock && typeof this._prepareScreenPngMenu === 'function')
            ? this._prepareScreenPngMenu(x, y) : null;
        this._screenPngMenuLayer = screenPng ? screenPng.layer : null;
        // "Export this screen's binder..." (app-binder.js): the same screen,
        // else the selected one; never on the dock.
        this._binderMenuLayer = (!inDock && typeof this._prepareBinderMenu === 'function')
            ? this._prepareBinderMenu(x, y) : null;
        // "Put on beach" (app-beaches.js _prepareBeachMenu): a submenu of
        // the project's beaches whenever one or more screen layers are
        // selected; never on the dock. Entries act through beach-<n> and
        // beach-new, stored here at open time like the outputs'.
        const beach = (!inDock && typeof this._prepareBeachMenu === 'function')
            ? this._prepareBeachMenu(x, y) : null;
        this._beachMenuActions = beach;
        // "Change cabinet…" (2026-09-16): re-pick the cabinet of every
        // selected screen layer from the catalog or a preset, keeping the
        // rest of the screen. Armed like the beach item - one or more
        // screen layers selected, canvas or Screens panel row, never the
        // dock - and stored here at open time.
        const cabinet = !inDock ? this._prepareChangeCabinetMenu() : null;
        this._changeCabinetMenuAction = cabinet;
        // Custom mode on/off for the tab on screen: Data Flow (runs) or
        // Power (circuits), on the screen under the cursor or the selected
        // one; never on the dock or another tab.
        const customMode = !inDock ? this._prepareCustomModeMenu(x, y) : null;
        this._customModeMenuAction = customMode;
        // "Copy cable pattern from <screen>" (app-cable-copy.js): Data and
        // Power, on a screen the show has another one just like.
        const cableCopy = !inDock ? this._prepareCableCopyMenu(x, y) : null;
        this._cableCopyMenuAction = cableCopy;
        // "Remove Bar": on a header or footer bar on the Header/Footer tab
        // (app-rigging.js _prepareRiggingBarMenu, which picks the bar).
        const rigBar = !inDock && typeof this._prepareRiggingBarMenu === 'function'
            ? this._prepareRiggingBarMenu(x, y) : null;
        // Powering a breakout box (app-box-power.js): its slots and items,
        // armed here like the outputs submenu.
        const boxPower = (typeof this._prepareBoxPowerMenu === 'function')
            ? this._prepareBoxPowerMenu(x, y) : null;
        this._boxPowerMenuActions = boxPower;
        if (inDock && !clear && !merge && !sharing.share
                && !sharing.unshare && !outs && !snake && !twofer && !boxPower) {
            this.hideContextMenu();
            return;
        }
        // The layer/canvas items belong to the canvas surface only. On the
        // dock they all leave, whatever their group logic below would say.
        menu.querySelectorAll(
            '.menu-option:not(.hw-clear-only):not(.hw-merge-only):not(.hw-twofer-only)'
            + ':not(.hw-share-only):not(.hw-unshare-only):not(.hw-nfer-it-only)'
            + ':not(.hw-batch-only):not(.hw-out-only):not(.hw-snake-only):not(.hw-bp-only), '
            + '.menu-divider:not(.hw-clear-only):not(.hw-batch-only)'
            + ':not(.hw-out-only):not(.hw-snake-only):not(.hw-bp-only)')
            .forEach(el => {
                el.style.display = inDock ? 'none' : '';
            });
        // Reset position: on a label piece dragged off its default spot
        // (_prepareLabelResetMenu); the canvas only.
        const labelReset = !inDock ? this._prepareLabelResetMenu(x, y) : null;
        this._labelResetMenuAction = labelReset;
        if (!inDock) {
            menu.querySelectorAll('.label-reset-only').forEach(el => {
                el.style.display = labelReset ? '' : 'none';
            });
            // Show/hide pixel-map-only menu group based on view + selection.
            const inPixelMap = window.canvasRenderer && window.canvasRenderer.viewMode === 'pixel-map';
            const haveSelection = this.getPixelMapSelectedPanels().length > 0;
            const showPixelMapItems = inPixelMap && haveSelection;
            menu.querySelectorAll('.pixel-map-only').forEach(el => {
                el.style.display = showPixelMapItems ? '' : 'none';
            });
            // Centering only applies where screens can actually be
            // positioned: Pixel Map (processor offset) and Show Look (show
            // offset). Data and Power mirror the Show Look position, so
            // they're read-only there.
            // Offered for a locked selection too: choosing it says why a
            // locked screen does not move, rather than the item vanishing.
            const canCenter = window.canvasRenderer
                && ['pixel-map', 'show-look'].includes(window.canvasRenderer.viewMode)
                && this.getSelectedLayers().length > 0;
            menu.querySelectorAll('.movable-view-only').forEach(el => {
                el.style.display = canCenter ? '' : 'none';
            });
            // Previous/Next Port step the data walk, which means nothing on
            // the 3D tab (Matt, 2026-11-08) or on Header/Footer, where a
            // right-click is on a bar or a wall (QA, 2026-12-03): the two
            // leave there, with their divider. Every other tab keeps them.
            const noPortStep = window.canvasRenderer && ['3d', 'rigging'].includes(window.canvasRenderer.viewMode);
            menu.querySelectorAll('.port-step-only').forEach(el => {
                el.style.display = noPortStep ? 'none' : '';
            });
            menu.querySelectorAll('.screen-export-only').forEach(el => {
                el.style.display = this._binderMenuLayer ? '' : 'none';
            });
            const pngItem = menu.querySelector('[data-action="export-screen-png"]');
            if (pngItem) {
                pngItem.style.display = screenPng ? '' : 'none';
                pngItem.title = screenPng ? screenPng.title : '';
            }
            // "Output to Display…" (app-output-display.js): on the canvas
            // area only, starting on the canvas under the cursor.
            this._outputDisplayMenuCanvasId = this._prepareOutputDisplayMenu(x, y);
            menu.querySelectorAll('.output-display-only').forEach(el => {
                el.style.display = this._outputDisplayMenuCanvasId === undefined ? 'none' : '';
            });
            // v0.11.0: screen-group actions. Grouping needs 2+ screen
            // layers selected, so with fewer the item is simply not offered
            // (a group of one is not a group). Ungroup / Remove only mean
            // anything once the selection is already in a group.
            const canGroup = this.canGroupSelection();
            const inGroup = this.getSelectedGroupIds().length > 0;
            menu.querySelectorAll('.group-create-only').forEach(el => {
                el.style.display = canGroup ? '' : 'none';
            });
            menu.querySelectorAll('.group-member-only').forEach(el => {
                el.style.display = inGroup ? '' : 'none';
            });
            menu.querySelectorAll('.group-any-only').forEach(el => {
                el.style.display = (canGroup || inGroup) ? '' : 'none';
            });
            // Move to Canvas needs a layer to move and somewhere to move it
            // to. Offering it with one canvas would open a picker with
            // nothing in it.
            const canvases = (this.project && this.project.canvases) || [];
            const canMove = canvases.length > 1
                && this.getSelectedLayers().length > 0;
            menu.querySelectorAll('.move-canvas-only').forEach(el => {
                el.style.display = canMove ? '' : 'none';
            });
            menu.querySelectorAll('.beach-menu-only').forEach(el => {
                el.style.display = beach ? '' : 'none';
            });
            menu.querySelectorAll('.change-cabinet-only').forEach(el => {
                el.style.display = cabinet ? '' : 'none';
            });
            menu.querySelectorAll('.custom-mode-only').forEach(el => {
                el.style.display = customMode ? '' : 'none';
            });
            menu.querySelectorAll('.rigging-bar-only').forEach(el => {
                el.style.display = rigBar ? '' : 'none';
            });
            const rigItem = menu.querySelector('[data-action="rigging-remove-bar"]');
            if (rigItem && rigBar) rigItem.title = rigBar.title;
            const customItem = menu.querySelector('[data-action="custom-mode-toggle"]');
            if (customItem && customMode) {
                customItem.textContent = customMode.label;
                customItem.title = customMode.title;
            }
            this._fillCableCopyMenu(menu, cableCopy);
            if (typeof this._fillBeachSubmenu === 'function') {
                this._fillBeachSubmenu(menu.querySelector('#beach-submenu'), beach);
            }
        }
        menu.querySelectorAll('.hw-clear-only').forEach(el => {
            el.style.display = clear ? '' : 'none';
        });
        // The clear's divider separates it from the layer items; alone on a
        // dock menu there is nothing above it to separate from.
        const clearDivider = menu.querySelector('.menu-divider.hw-clear-only');
        if (clearDivider && inDock) clearDivider.style.display = 'none';
        const clearItem = menu.querySelector('[data-action="hw-clear"]');
        if (clearItem && clear) {
            clearItem.textContent = clear.label;
            clearItem.title = clear.title || '';
            clearItem.classList.toggle('menu-disabled', !!clear.disabled);
        }
        menu.querySelectorAll('.hw-merge-only').forEach(el => {
            el.style.display = merge ? '' : 'none';
        });
        const mergeItem = menu.querySelector('[data-action="hw-merge"]');
        if (mergeItem && merge) {
            mergeItem.textContent = merge.label;
            mergeItem.title = merge.title || '';
        }
        const resetItem = menu.querySelector('[data-action="hw-reset-hole"]');
        if (resetItem) {
            resetItem.style.display = resetHole ? '' : 'none';
            if (resetHole) {
                resetItem.textContent = resetHole.label;
                resetItem.title = resetHole.title || '';
            }
        }
        // The batch entries: up to three sizes plus the un-share, written
        // at open time like the clear - each slot names its own deal, and
        // a gated screen's entries stay on the menu disabled with the
        // reason as the title (discoverability without rule-breaking).
        menu.querySelectorAll('.hw-batch-only').forEach(el => {
            el.style.display = 'none';
        });
        const batchEntries = (batch && batch.entries) || [];
        batchEntries.slice(0, 3).forEach((en, i) => {
            const item = menu.querySelector(`[data-action="hw-batch-n${i}"]`);
            if (!item) return;
            item.style.display = '';
            item.textContent = en.label;
            item.title = en.title || '';
            item.classList.toggle('menu-disabled', !!en.disabled);
        });
        const bun = menu.querySelector('[data-action="hw-batch-unshare"]');
        if (bun && batch && batch.unshare) {
            bun.style.display = '';
            bun.textContent = batch.unshare.label;
            bun.title = batch.unshare.title || '';
            bun.classList.remove('menu-disabled');
        }
        const bdiv = menu.querySelector('.menu-divider.hw-batch-only');
        if (bdiv && (batchEntries.length || (batch && batch.unshare))) {
            bdiv.style.display = '';
        }
        // The snake entries: up to four slots written at open time like
        // the batch's; a shortcut hint (Alt+Enter) rides the first where
        // the entry carries one.
        menu.querySelectorAll('.hw-snake-only').forEach(el => {
            el.style.display = 'none';
        });
        const snakeEntries = (snake && snake.entries) || [];
        snakeEntries.slice(0, 4).forEach((en, i) => {
            const item = menu.querySelector(`[data-action="hw-snake-n${i}"]`);
            if (!item) return;
            item.style.display = '';
            item.textContent = en.shortcut
                ? `${en.label} (${en.shortcut})` : en.label;
            item.title = en.title || '';
            item.classList.toggle('menu-disabled', !!en.disabled);
        });
        // "Add to snake": a row with a list of the other snakes.
        // And the port's own list, above the divider with its Clear.
        const fillList = (id, key, list) => {
            const row = menu.querySelector(`[data-action="${id}"]`);
            const sub = row && row.querySelector('.menu-submenu');
            if (!sub || !list) return;
            row.style.display = '';
            row.title = list.title || '';
            row.querySelector('.menu-label-text').textContent = list.label;
            sub.innerHTML = '';
            sub.classList.toggle('menu-checks', list.entries.some(en => en.checked));
            list.entries.forEach((en, i) => {
                if (en.divider) {
                    const line = document.createElement('div');
                    line.className = 'menu-divider';
                    sub.appendChild(line);
                }
                const item = document.createElement('div');
                item.className = 'menu-option' + (en.checked ? ' menu-checked' : '');
                item.dataset.action = `${key}${i}`;
                item.textContent = en.label;
                item.title = en.title || '';
                sub.appendChild(item);
            });
        };
        fillList('hw-snake-join', 'hw-snake-j', snake && snake.join);
        fillList('hw-snake-port', 'hw-snake-p', snake && snake.port);
        const sdiv = menu.querySelector('.menu-divider.hw-snake-only');
        if (sdiv && snakeEntries.length && (clear || merge)) {
            sdiv.style.display = '';
        }
        // The outputs submenu: parent label names the screen's connector,
        // one entry per distro written at open time like every hw item.
        menu.querySelectorAll('.hw-out-only').forEach(el => {
            el.style.display = outs ? '' : 'none';
        });
        if (outs) {
            const lbl = menu.querySelector('#hw-outputs-label');
            if (lbl) lbl.textContent = outs.label;
            const sub = menu.querySelector('#hw-outputs-submenu');
            if (sub) {
                sub.innerHTML = '';
                outs.entries.forEach((en, i) => {
                    const item = document.createElement('div');
                    item.className = 'menu-option'
                        + (en.disabled ? ' menu-disabled' : '');
                    item.dataset.action = `hw-out-${i}`;
                    item.textContent = en.label;
                    item.title = en.title || '';
                    sub.appendChild(item);
                });
            }
        }
        this._fillBoxPowerMenu(menu, boxPower, inDock && !clear && !merge && !outs && !snake && !twofer);
        [['hw-twofer-only', 'hw-twofer', twofer],
         ['hw-share-only', 'hw-share', sharing.share],
         ['hw-unshare-only', 'hw-unshare', sharing.unshare],
         ['hw-nfer-it-only', 'hw-nfer-it', nferIt],
         ['ovr-redraw-only', 'ovr-redraw', ovr && ovr.redraw],
         ['ovr-merge-only', 'ovr-merge', mergeRuns],
         ['ovr-auto-only', 'ovr-auto', ovr && ovr.backToAuto],
         ['ovr-clear-only', 'ovr-clear', clearRuns],
        ].forEach(([cls, action, armed]) => {
            menu.querySelectorAll(`.${cls}`).forEach(el => {
                el.style.display = armed ? '' : 'none';
            });
            const item = menu.querySelector(`[data-action="${action}"]`);
            if (item && armed) {
                item.textContent = armed.label;
                item.title = armed.title || '';
                // A share the amps rule refuses stays on the menu to be
                // read, disabled with the reason (app-dock-menus.js).
                item.classList.toggle('menu-disabled', !!armed.disabled);
            }
        });

        // On a custom screen there is no Redraw item above the merge entry,
        // so it brings its own divider.
        const mergeDivider = menu.querySelector('.menu-divider.ovr-merge-div');
        if (mergeDivider) {
            mergeDivider.style.display = (mergeRuns && !(ovr && ovr.redraw)) ? '' : 'none';
        }

        // Tab steps circuits in the Power view and ports everywhere else, so
        // the two items say which.
        const inPower = !!window.canvasRenderer && window.canvasRenderer.viewMode === 'power';
        [['prev-port', inPower ? _t('Previous Circuit') : _t('Previous Port')],
         ['next-port', inPower ? _t('Next Circuit') : _t('Next Port')]].forEach(([action, words]) => {
            const item = menu.querySelector(`[data-action="${action}"]`);
            if (!item) return;
            item.setAttribute('data-label', words);
            const key = item.getAttribute(this._isMacPlatform()
                ? 'data-shortcut-mac' : 'data-shortcut-win');
            item.textContent = key ? `${words} (${_tKeys(key)})` : words;
        });
        // Delete Screen (Matt, 2026-11-08): on the canvas only on the Pixel
        // Map tab, the one tab where the Del key deletes a screen too
        // (canvas-input.js); the Screens list's own right-click offers it on
        // every tab, with the (Del) hint only where the key does it. It
        // sits among Copy, Paste and Duplicate, so no divider is left
        // hanging when it goes.
        const deleteItem = menu.querySelector('[data-action="delete"]');
        if (deleteItem) {
            const label = deleteItem.getAttribute('data-label') || _t('Delete Screen');
            const key = deleteItem.getAttribute(this._isMacPlatform()
                ? 'data-shortcut-mac' : 'data-shortcut-win');
            const pixelMap = !!(window.canvasRenderer && window.canvasRenderer.viewMode === 'pixel-map');
            const inList = !!(under && under.closest && under.closest('#layers-list'));
            deleteItem.style.display = !inDock && (pixelMap || inList) ? '' : 'none';
            deleteItem.textContent = (key && pixelMap) ? `${label} (${_tKeys(key)})` : label;
        }

        menu.style.visibility = 'hidden';
        menu.style.display = 'block';
        const menuRect = menu.getBoundingClientRect();
        const margin = 8;
        const maxX = window.innerWidth - menuRect.width - margin;
        const maxY = window.innerHeight - menuRect.height - margin;
        const clampedX = Math.max(margin, Math.min(show ? show.x : x, maxX));
        const clampedY = Math.max(margin, Math.min(show ? show.y : y, maxY));
        menu.style.left = `${clampedX}px`;
        menu.style.top = `${clampedY}px`;
        menu.style.visibility = 'visible';
    }

    // The box-power slots and items (app-box-power.js _prepareBoxPowerMenu),
    // made at open time right after their divider - as many as apply, so a
    // circuit's start, end and fan-out and every box on it are all on the
    // menu - each slot a submenu of entries. `alone`: nothing above them on
    // a tray menu, so no divider.
    _fillBoxPowerMenu(menu, bp, alone) {
        menu.querySelectorAll('.hw-bp-gen').forEach(el => el.remove());
        menu.querySelectorAll('.hw-bp-only').forEach(el => { el.style.display = 'none'; });
        if (!bp) return;
        const div = menu.querySelector('.menu-divider.hw-bp-only');
        if (!div) return;
        if (!alone) div.style.display = '';
        let at = div;
        const put = (el) => { at.after(el); at = el; };
        (bp.slots || []).forEach((slot, k) => {
            const el = document.createElement('div');
            el.className = 'menu-option menu-has-submenu hw-bp-only hw-bp-slot hw-bp-gen';
            el.dataset.action = `hw-bp-s${k}`;
            const lbl = document.createElement('span');
            lbl.className = 'menu-label-text';
            lbl.textContent = slot.label;
            el.appendChild(lbl);
            const sub = document.createElement('div');
            sub.className = 'menu-submenu';
            (slot.entries || []).forEach((en, i) => {
                const item = document.createElement('div');
                item.className = 'menu-option' + (en.disabled ? ' menu-disabled' : '');
                item.dataset.action = `hw-bp-s${k}-${i}`;
                item.textContent = en.label;
                item.title = en.title || '';
                sub.appendChild(item);
            });
            el.appendChild(sub);
            put(el);
        });
        (bp.items || []).forEach((en, i) => {
            const el = document.createElement('div');
            el.className = 'menu-option hw-bp-only hw-bp-item hw-bp-gen' + (en.disabled ? ' menu-disabled' : '');
            el.dataset.action = `hw-bp-i${i}`;
            el.textContent = en.label;
            el.title = en.title || '';
            put(el);
        });
    }

    hideContextMenu() {
        const menu = document.getElementById('context-menu');
        const wasOpen = !!menu && menu.style.display === 'block';
        if (menu) menu.style.display = 'none';
        // The tray's lit ports go with the menu that spoke for them: one
        // Esc, or one click away, ends both (owner, 2026-12-23).
        if (wasOpen && this._snakeMenuActions
                && this._snakeMenuActions.scope === 'selection') this._traySweepClear();
        if (this._dropSubmenuHold) this._dropSubmenuHold();
        this._closePinnedSubmenus();
    }

    // ---- the rows that open a list (Put on beach, Add <type> from..., the
    // box-power rows) -----------------------------------------------------
    //
    // A row's list opens on hover (style.css), and on a click, which holds
    // it open until a choice, a click on another such row, a click
    // elsewhere or Esc (owner, 2026-12-15: the click did nothing, and
    // closed the menu). A click never closes a list hover had opened.
    openContextSubmenu(row) {
        if (!row || row.classList.contains('menu-disabled')) return;
        this._closePinnedSubmenus(row);
        row.classList.add('menu-submenu-pinned');
        this._placeSubmenu(row);
    }

    _closePinnedSubmenus(except = null) {
        document.querySelectorAll('#context-menu .menu-submenu-pinned').forEach(el => {
            if (el !== except) el.classList.remove('menu-submenu-pinned');
        });
    }

    // Every list is placed as it opens, whichever row it belongs to.
    _bindContextSubmenus(menu) {
        if (menu._lrdSubmenusBound) return;
        menu._lrdSubmenusBound = true;
        menu.addEventListener('mouseover', (e) => {
            const row = e.target.closest('.menu-has-submenu');
            if (row && !(e.relatedTarget && row.contains(e.relatedTarget))) this._placeSubmenu(row);
        });
    }

    // Hold a row's open list inside the window: right of the menu, or left
    // of it where the right has no room (the Hardware tray docked on the
    // right, owner 2026-12-15), lifted off the bottom, scrolling where it is
    // taller than the window. It touches its row, so the pointer never
    // crosses a gap that would close it. In a window too narrow for either
    // side it opens under the row (or over it), never on top of it: there
    // the click that opens it would land on its first entry.
    _placeSubmenu(row) {
        const sub = row.querySelector(':scope > .menu-submenu');
        if (!sub) return;
        const st = sub.style;
        for (const k of ['left', 'top', 'minWidth', 'maxWidth', 'maxHeight', 'overflowX', 'overflowY']) st[k] = '';
        const margin = 8;
        const W = window.innerWidth, H = window.innerHeight;
        let r = sub.getBoundingClientRect();
        if (!r.height) return;
        const at = row.getBoundingClientRect();
        const fitHeight = (room) => {
            if (r.height <= room) return;
            st.maxHeight = `${Math.max(0, room)}px`;
            st.overflowY = 'auto';
            st.boxSizing = 'border-box';
            r = sub.getBoundingClientRect();
        };
        if (r.width > W - 2 * margin) {
            st.minWidth = '0';
            st.maxWidth = `${W - 2 * margin}px`;
            st.overflowX = 'auto';
            st.boxSizing = 'border-box';
            r = sub.getBoundingClientRect();
        }
        const fitsRight = at.right + r.width <= W - margin;
        if (!fitsRight && at.left - r.width < margin) {
            const below = H - margin - at.bottom, above = at.top - margin;
            const under = r.height <= below || below >= above;
            fitHeight(under ? below : above);
            const x = Math.max(margin, Math.min(at.left, W - margin - r.width));
            st.left = `${x - at.left}px`;
            st.top = `${under ? at.height : -r.height}px`;
            return;
        }
        fitHeight(H - 2 * margin);
        st.left = `${fitsRight ? at.width : -r.width}px`;
        const top = Math.max(margin, Math.min(at.top - 6, H - margin - r.height));
        st.top = `${top - at.top}px`;
    }

    // "Reset position" (owner, 2026-11-27): armed when the right-click
    // lands on a screen's name, its group's headline ('both'), the lines
    // under the name or Pixel Map's info bar, and that piece has been
    // dragged off its default spot on this tab (canvas-input.js
    // labelPieceAt). Null anywhere else, so the item is not offered.
    _prepareLabelResetMenu(x, y) {
        const r = window.canvasRenderer;
        if (!r || !r.canvas || typeof r.labelPieceAt !== 'function') return null;
        if (document.elementFromPoint(x, y) !== r.canvas) return null;
        const rect = r.canvas.getBoundingClientRect();
        const worldY = ((y - rect.top) - r.panY) / r.zoom;
        const worldX = r._unmirrorWorldX(((x - rect.left) - r.panX) / r.zoom, worldY);
        const piece = r.labelPieceAt(worldX, worldY);
        return piece && piece.moved ? piece : null;
    }

    // The item's click: the piece goes back to its default spot on this
    // tab, one undo step, saved the way its drag is. A name or headline
    // goes back to the middle; a block goes back to following the name.
    // A locked screen's label stays where it is and the error says why;
    // a group's headline rides the group, which no lock holds.
    runLabelResetMenu() {
        const armed = this._labelResetMenuAction;
        this._labelResetMenuAction = null;
        this.hideContextMenu();
        if (!armed || !armed.fields) return;
        const f = armed.fields;
        const r = window.canvasRenderer;
        if (armed.kind === 'headline') {
            armed.owner[f.x] = 0;
            armed.owner[f.y] = 0;
            this.saveState('Reset Label Position');
            if (typeof this.saveProject === 'function') this.saveProject();
            if (r) r.render();
            return;
        }
        const layer = ((this.project && this.project.layers) || [])
            .find(l => l.id === armed.owner.id) || null;
        if (!layer) return;
        if (this._layerLocked(layer)) {
            this._showLockedError([layer]);
            return;
        }
        const home = armed.kind === 'name' ? 0 : null;
        layer[f.x] = home;
        layer[f.y] = home;
        this.saveState('Reset Label Position');
        this.updateLayers([layer], false);
        this.saveClientSideProperties();
        if (r) r.render();
    }

    // "Change cabinet…": armed when the selection holds at least one screen
    // layer - an image or text layer has no cabinet, and a selection of
    // only those offers nothing. Returns the screens the pick will apply
    // to (the right-clicked one included: the canvas and the Screens panel
    // both put an unselected target into the selection before the menu
    // opens), or null.
    _prepareChangeCabinetMenu() {
        const screens = (this.getSelectedLayers() || [])
            .filter(l => l && (l.type || 'screen') === 'screen');
        return screens.length > 0 ? { layers: screens } : null;
    }

    // "Custom runs: Off" / "Custom circuits: On" - the custom mode of the
    // tab on screen, for the screen the right-click landed on (hit-tested,
    // because the wiring views do not select on right-click), else the
    // shown screen. A screen in a group answers for the group: the pattern
    // is a shared field. Null on any other tab, or with no screen.
    _prepareCustomModeMenu(x, y) {
        const r = window.canvasRenderer;
        const view = r && r.viewMode;
        if (view !== 'data-flow' && view !== 'power') return null;
        const isScreen = l => !!l && (l.type || 'screen') === 'screen';
        let layer = null;
        if (r.canvas && document.elementFromPoint(x, y) === r.canvas) {
            const rect = r.canvas.getBoundingClientRect();
            const worldY = ((y - rect.top) - r.panY) / r.zoom;
            const worldX = r._unmirrorWorldX(((x - rect.left) - r.panX) / r.zoom, worldY);
            let hit = r.getLayerAt(worldX, worldY);
            if (!isScreen(hit) && typeof r.getPanelAt === 'function') {
                const p = r.getPanelAt(worldX, worldY);
                hit = p ? ((this.project && this.project.layers) || [])
                    .find(l => l.id === p.layerId) || null : null;
            }
            if (isScreen(hit)) layer = hit;
        }
        if (!layer && isScreen(this.currentLayer)) layer = this.currentLayer;
        if (!layer) return null;
        const kind = view === 'power' ? 'power' : 'data';
        const on = kind === 'power' ? this.isCustomPower(layer) : this.isCustomFlow(layer);
        // The title names exactly what the item changes: the screen, or the
        // group and every screen in it - the right-clicked screen and its
        // group are all it acts on (runCustomModeMenu).
        const group = typeof this.getGroupOfLayer === 'function' ? this.getGroupOfLayer(layer) : null;
        const members = group && typeof this.groupMembersOf === 'function'
            ? this.groupMembersOf(layer) : [];
        const names = members.map(m => m.name || _t('Screen {n}', { n: m.id }));
        const list = _tList(names);
        const who = group ? (list ? `${group.name} (${list})` : group.name) : layer.name;
        // (whole sentences, one for each case: no language can be put
        // together from the words)
        const power = kind === 'power';
        return {
            kind, layer, on,
            label: power ? (on ? _t('Custom circuits: On') : _t('Custom circuits: Off'))
                : (on ? _t('Custom runs: On') : _t('Custom runs: Off')),
            title: power
                ? (on ? _t('Turn custom circuits off for {name}', { name: who }) : _t('Turn custom circuits on for {name}', { name: who }))
                : (on ? _t('Turn custom runs off for {name}', { name: who }) : _t('Turn custom runs on for {name}', { name: who })),
        };
    }

    // The item's click goes through the SAME path as the Enable Custom Mode
    // box: the box is set to the new state and its own change handler runs
    // the idempotent toggle, so the box, the custom panels and the model
    // cannot disagree, and it is one undo step.
    //
    // It acts on the right-clicked screen and its group ONLY - what the
    // item's title names. The box acts on the whole selection, so when the
    // selection is anything wider (or does not hold the screen at all) it is
    // first narrowed to that screen and its group, the way a canvas click
    // selects (1.5 audit: with a wider selection the item turned custom mode
    // on or off for screens its title never named).
    runCustomModeMenu() {
        const armed = this._customModeMenuAction;
        this._customModeMenuAction = null;
        this.hideContextMenu();
        if (!armed || !armed.layer) return;
        const layer = ((this.project && this.project.layers) || [])
            .find(l => l.id === armed.layer.id) || null;
        if (!layer) return;
        const ids = this.selectedLayerIds;
        const wanted = new Set([layer.id].concat(typeof this.groupMembersOf === 'function'
            ? this.groupMembersOf(layer).map(m => m.id) : []));
        const narrow = !!ids && ids.has(layer.id) && [...ids].every(id => wanted.has(id));
        if (!narrow) {
            const r = window.canvasRenderer;
            if (r && typeof r._selectLayerFromCanvas === 'function') r._selectLayerFromCanvas(layer);
            else this.selectLayer(layer);
        }
        const box = document.getElementById(armed.kind === 'power'
            ? 'power-custom-toggle' : 'custom-flow-toggle');
        const on = armed.kind === 'power' ? this.isCustomPower(layer) : this.isCustomFlow(layer);
        if (!box) {
            if (armed.kind === 'power') this.toggleCustomPowerMode(!on);
            else this.toggleCustomFlowMode(!on);
            return;
        }
        box.checked = !on;
        box.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // The item's click. handleMenuAction (app-menubar.js) is the menu's
    // dispatcher, but it takes no case for this verb: the item carries its
    // own listener instead, bound once at setup (setupPresetModals calls
    // this). The click still bubbles to the menu's handler, which finds no
    // case and does nothing, and to the document's, which closes the menu.
    _wireChangeCabinetMenuItem() {
        const item = document.querySelector('#context-menu [data-action="change-cabinet"]');
        if (!item || item._changeCabinetWired) return;
        item._changeCabinetWired = true;
        item.addEventListener('click', () => this.runChangeCabinetMenu());
    }

    runChangeCabinetMenu() {
        const armed = this._changeCabinetMenuAction;
        this.hideContextMenu();
        if (!armed || !armed.layers || armed.layers.length === 0) return;
        this.openChangeCabinet(armed.layers);
    }

    /**
     * v0.10.4: center the selected screens on their canvas's raster, on one
     * axis or both. Pixel Map writes offset_x/offset_y against the canvas's
     * pixel raster; Show Look writes showOffsetX/showOffsetY against the show
     * raster. Data and Power mirror Show Look, so the menu hides there.
     *
     * Each screen centers on ITS OWN canvas, so a multi-select spanning two
     * canvases does the right thing per screen. Rotated screens center by
     * their visible footprint (getLayerBounds is the rotated box).
     */
    centerLayersOnCanvas(axis = 'both') {
        const cr = window.canvasRenderer;
        if (!cr || !['pixel-map', 'show-look'].includes(cr.viewMode)) return;
        // A locked screen stays where it is (the owner's ruling,
        // 2026-10-16) and is named - when centering would have moved it.
        const layers = (this.getSelectedLayers() || []).filter(Boolean);
        if (layers.length === 0) return;

        const useShow = cr.viewMode === 'show-look';
        const canvases = (this.project && this.project.canvases) || [];
        const moved = [];
        const lockedMet = [];

        layers.forEach(layer => {
            const canvasId = useShow ? (layer.show_canvas_id || layer.canvas_id) : layer.canvas_id;
            const canvas = canvases.find(c => c.id === canvasId);
            if (!canvas) return;
            const rasterW = (useShow && canvas.show_raster_width) || canvas.raster_width || 0;
            const rasterH = (useShow && canvas.show_raster_height) || canvas.raster_height || 0;
            if (rasterW <= 0 || rasterH <= 0) return;

            // The visible footprint: a 90/270 screen's box swapped, a turned
            // image or text layer's the box around it. The stored offset is
            // the unturned top-left, so subtract the footprint delta to turn a desired
            // footprint position back into an offset.
            // The turn of the position being set: the Show Look rotation
            // for the show position, the Pixel Map rotation otherwise.
            const look = useShow ? 'hung' : 'pixel';
            const fpBox = typeof cr._withTurn === 'function'
                ? cr._withTurn(look, () => cr.getLayerFootprintBounds(layer)) : cr.getLayerFootprintBounds(layer);
            const fpW = fpBox.width;
            const fpH = fpBox.height;
            const fp = cr.getLayerFootprintOffset(layer, useShow ? 'show' : 'pixel');
            const centeredX = Math.round((rasterW - fpW) / 2 - fp.dx);
            const centeredY = Math.round((rasterH - fpH) / 2 - fp.dy);

            if (this._layerLocked(layer)) {
                const curX = Number(useShow ? (layer.showOffsetX ?? layer.offset_x) : layer.offset_x) || 0;
                const curY = Number(useShow ? (layer.showOffsetY ?? layer.offset_y) : layer.offset_y) || 0;
                const wouldMove = ((axis === 'x' || axis === 'both') && curX !== centeredX)
                    || ((axis === 'y' || axis === 'both') && curY !== centeredY);
                if (wouldMove) lockedMet.push(layer);
                return;
            }

            if (useShow) {
                const wasX = Number(layer.showOffsetX ?? layer.offset_x) || 0;
                const wasY = Number(layer.showOffsetY ?? layer.offset_y) || 0;
                if (axis === 'x' || axis === 'both') layer.showOffsetX = centeredX;
                if (axis === 'y' || axis === 'both') layer.showOffsetY = centeredY;
                // centered on Show Look: set on its own there
                if (Number(layer.showOffsetX) !== wasX || Number(layer.showOffsetY) !== wasY) layer.showLookMoved = true;
            } else {
                // Keep Show Look following the move unless it was set on
                // its own (helpers.js showLookOwn; the rule the Screen Info
                // offset fields use).
                const linkedX = !showLookOwn(layer);
                const linkedY = linkedX;
                if (axis === 'x' || axis === 'both') {
                    layer.offset_x = centeredX;
                    if (linkedX) layer.showOffsetX = centeredX;
                }
                if (axis === 'y' || axis === 'both') {
                    layer.offset_y = centeredY;
                    if (linkedY) layer.showOffsetY = centeredY;
                }
            }
            moved.push(layer);
        });

        this._showLockedError(lockedMet);
        if (moved.length === 0) return;
        // (an undo step's name is kept in English: app-history.js)
        const label = axis === 'x' ? 'Center on Canvas X'
            : axis === 'y' ? 'Center on Canvas Y' : 'Center on Canvas';
        this.saveState(label);
        this.updateLayers(moved);
        this.loadLayerToInputs();
        cr.render();
    }
}

for (const k of Object.getOwnPropertyNames(_ContextMenu.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_ContextMenu.prototype, k));
    }
}
