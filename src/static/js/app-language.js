// app-language: Help > Language. The list is the languages the app is ready
// to show (static/i18n/languages.json), each by its own name, with a check
// mark on the one this page is in and "New" beside one nobody has checked
// yet. While English is the only one, the row is not there.
//
// The pick is this browser's own (routes_language.py): each computer and
// phone on a show has its language, and the show itself is not touched. It
// is applied by loading the page again, which keeps the place it was on
// (app-start-page.js _saveReloadPlace); the show is on the server, so
// nothing is lost once what this page still had to send has landed.
import { LEDRasterApp, LIVE_WRITES, SERVER_LINK } from './app-core.js';
import { sendClientLog } from './helpers.js';

// How long a change on its way may take before the page goes anyway, as a
// person's own reload would.
const LAND_MS = 5000;

// What the app keeps from one draw to the next that has words in it: worked
// out again when the binder's language takes over and when it gives the
// page's back (lrdI18n.within). A new cache with words in it goes here, or
// has lrdI18n.lang() in its key.
lrdI18n.onSwitch(() => {
    const app = window.app;
    if (app) {
        app._circuitTailCache = null;
        app._displayNumCache = null;
        app._pullMultiLabelCache = null;
        app._distroFaceMemo = null;
    }
    if (window.canvasRenderer) window.canvasRenderer._dataPlanWorldMemo = null;
});

class _Language {
    // setupMenuBar: the row and its list.
    initLanguageMenu() {
        const row = document.getElementById('menu-language');
        const box = document.getElementById('language-submenu');
        if (!row || !box) return;
        const offered = lrdI18n.offered();
        row.style.display = offered.length > 1 ? '' : 'none';
        // Somebody in a language they cannot read still finds the row.
        const word = _t('Language');
        row.querySelector('.menu-label-text').textContent = word === 'Language' ? word : `${word} (Language)`;
        box.innerHTML = '';
        for (const l of offered) {
            const el = document.createElement('div');
            el.className = `menu-option${l.code === lrdI18n.page() ? ' menu-checked' : ''}`;
            el.dataset.action = `language-${l.code}`;
            el.lang = l.code;
            el.textContent = l.name;
            if (l.new) {
                const mark = document.createElement('span');
                mark.className = 'menu-note';
                mark.textContent = _tc('New', 'a language');
                mark.title = _t('This translation is new. Nobody has checked it yet.');
                el.appendChild(mark);
            }
            box.appendChild(el);
        }
    }

    // A language picked in the menu.
    async changeLanguage(code) {
        if (code === lrdI18n.page() || this._languageChanging) return;
        if (SERVER_LINK.working > 0 || this._binderExporting) {
            this._toast(_t('An export is still being made. Change the language once it is saved.'), true);
            return;
        }
        this._languageChanging = true;
        try {
            // A field still being typed in, and an edit waiting on its undo
            // step, land first.
            const field = document.activeElement;
            if (field && field !== document.body && typeof field.blur === 'function') field.blur();
            this._flushPendingSaveState();
            const until = Date.now() + LAND_MS;
            let quiet = 0;
            while (quiet < 2 && Date.now() < until) {
                await new Promise(done => setTimeout(done, 60));
                quiet = LIVE_WRITES.out === 0 ? quiet + 1 : 0;
            }
            if (!(await lrdI18n.choose(code))) {
                this._toast(_t('The language could not be changed.'), true);
                return;
            }
            sendClientLog('language_changed', { from: lrdI18n.page(), to: code });
            this._reloadPage();
        } finally {
            this._languageChanging = false;
        }
    }

    // (a ?lang= in the address, a look at one language, would win over
    // the pick)
    _reloadPage() {
        const at = new URL(window.location.href);
        if (at.searchParams.has('lang')) {
            at.searchParams.delete('lang');
            window.history.replaceState(window.history.state, '', at.href);
        }
        window.__lrdLeaving = true;     // the app's own: nothing to ask about
        window.location.reload();
    }
}

for (const k of Object.getOwnPropertyNames(_Language.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_Language.prototype, k));
    }
}
