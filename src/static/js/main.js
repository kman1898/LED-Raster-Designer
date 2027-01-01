// Entry module: assembles LEDRasterApp from its feature modules, then boots.
// Load order matters only in that app-core must come first; the feature
// modules each attach their methods to LEDRasterApp.prototype on import.
import { LEDRasterApp } from './app-core.js';
// First of the mixins: its input guard has to see every key and click
// before any handler the app adds (app-server-link.js).
import './app-server-link.js';
// Next: a key being recorded in Preferences > Controls is taken ahead of
// every other key handler (app-controls.js).
import './app-controls.js';
import './app-wiring.js';
// Rotation of image and text layers (the fields and their quick buttons).
import './app-layer-turn.js';
// A screen's Show Look rotation, and the Match Show Look checkbox on Cabinet ID and
// the IDM Locator.
import './app-look-turn.js';
import './app-dialogs.js';
import './app-client-props.js';
import './app-presets.js';
import './app-colors.js';
import './app-quick-palettes.js';
import './app-selection.js';
import './app-screen-info.js';
import './app-capacity.js';
import './app-export-io.js';
import './app-export-svg.js';
import './app-port-routing.js';
import './app-preferences.js';
import './app-menubar.js';
import './app-language.js';
import './app-logs-recent.js';
import './app-start-page.js';
import './app-power.js';
import './app-rigging.js';
import './app-curve.js';
import './app-corners.js';
import './app-bends.js';
import './app-context-menu.js';
import './app-distros.js';
import './app-distro-systems.js';
import './app-power-sources.js';
import './app-soca-twofer.js';
import './app-box-power.js';
// A power change that re-plans a screen's circuits unplugs its multis.
import './app-replan-multis.js';
import './app-neutral.js';
import './app-services.js';
import './app-phase-balance.js';
import './app-naming.js';
import './app-pixel-select.js';
import './app-cross-layer-paths.js';
import './app-run-overrides.js';
import './app-merge-runs.js';
import './app-merge-circuits.js';
// Clear circuits / Clear panels of ports on an automatic screen.
import './app-clear-runs.js';
import './app-custom-runs.js';
import './app-layers-panel.js';
import './app-pull-list.js';
import './app-jumpers.js';
import './app-cable-units.js';
import './app-cable-stock.js';
import './app-beaches.js';
import './app-cable-copy.js';
import './app-pull-sheet-editor.js';
import './app-cable-labels.js';
import './app-binder.js';
import './app-binder-wiring.js';
import './app-binder-fiber.js';
import './app-binder-overlays.js';
// Several binder sheets on one page (Show Paperwork's Combine).
import './app-binder-combine.js';
import './app-canvas-ui.js';
import './app-project-io.js';
import './app-screen-groups.js';
import './app-processors.js';
import './app-fiber.js';
import './app-fiber-plan.js';
import './app-fiber-cat.js';
import './app-paperwork.js';
import './app-strands.js';
import './app-port-assignment.js';
import './app-mirror-screens.js';
import './app-dock.js';
import './app-dock-cable-sheets.js';
import './app-dock-sweep.js';
import './app-dock-drag.js';
import './app-dock-menus.js';
import './app-history.js';
import './app-clipboard.js';
import './app-stage3d.js';
import './app-stage3d-nav.js';
import './app-stage3d-handles.js';
import './app-stage3d-panel.js';
import './app-obj-export.js';
import './app-stage3d-png.js';
import './app-screen-png.js';
import './app-idm-locator.js';
import './app-idm-gamepad.js';
import './app-idm-phone.js';
import './app-fiber-phone.js';
import './app-fiber-code.js';
import './app-idm-native-pad.js';
import './app-output-display.js';
import './app-notes-checklist.js';
import './app-network.js';
import './app-model-swap.js';
// What an assistant on this computer asks of the show.
import './app-assistant.js';
import './app-assistant-window.js';
import { registerGlobalClientLogging, sendClientLog, installFieldGuard } from './helpers.js';

document.addEventListener('DOMContentLoaded', () => {
    // First, so it has seen every value the app writes from here on.
    installFieldGuard(document);
    registerGlobalClientLogging();
    sendClientLog('client_ready', { ua: navigator.userAgent });
    window.app = new LEDRasterApp();
    // The page's start guard (the first script in index.html) stands down:
    // without this call, the page says the app didn't finish loading.
    if (typeof window.lrdAppStarted === 'function') window.lrdAppStarted();

    // Help tooltip panel: describes whatever the pointer is over
    const helpBody = document.getElementById('help-tooltip-body');
    const helpDefaultText = _t('Move your mouse over the interface element that you would like more info about.');
    if (helpBody) {
        document.addEventListener('mouseover', (e) => {
            const tip = e.target.closest('[data-tooltip]');
            if (tip) {
                // A tooltip that names a key says the person's key
                // (Preferences > Controls, app-controls.js).
                helpBody.textContent = tip.hasAttribute('data-control-tip') && window.app.controlTipText
                    ? window.app.controlTipText(tip) : tip.dataset.tooltip;
            }
        });
        document.addEventListener('mouseout', (e) => {
            const tip = e.target.closest('[data-tooltip]');
            if (tip) {
                helpBody.textContent = helpDefaultText;
            }
        });
    }
});
