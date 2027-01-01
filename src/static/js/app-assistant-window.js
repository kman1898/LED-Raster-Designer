// app-assistant-window: Help > Connect an assistant. Turns the connection
// on and off, saves the connector file, and shows the address and the key
// for a program set up by hand (routes_mcp.py /api/assistant). What an
// assistant may do is in app-assistant.js.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog } from './helpers.js';

const el = (id) => document.getElementById(id);
const ASK_AGAIN_MS = 3000;       // "last used by" follows while the window is open

class _AssistantWindow {
    async openAssistantWindow() {
        const modal = el('assistant-modal');
        if (!modal) return;
        const state = await this._assistantState();
        if (!state) return;
        this._wireAssistantWindow();
        this._showAssistantState(state);
        modal.style.display = 'block';
        el('assistant-on').focus();
        clearInterval(this._assistantTimer);
        this._assistantTimer = setInterval(async () => {
            if (modal.style.display === 'none') { clearInterval(this._assistantTimer); return; }
            const now = await this._assistantState(null, true);
            if (now && modal.style.display !== 'none') this._showAssistantState(now);
        }, ASK_AGAIN_MS);
    }

    // Reads the connection, or changes it ({on}, {every_tool} or {new_key}); null and said
    // when the app would not (a page on another computer).
    async _assistantState(change = null, quiet = false) {
        try {
            const res = await fetch('/api/assistant', change ? {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change),
            } : undefined);
            const state = await res.json();
            if (res.ok) {
                if (state.written === false) this._toast(_t('The app could not write its settings file, so this lasts until you quit.'), true, 8000);
                return state;
            }
            if (!quiet) this._toast(_tError(state), true, 6000);
        } catch (_) {
            if (!quiet) this._toast(_t('The app did not answer. Check that it is still running.'), true, 6000);
        }
        return null;
    }

    _wireAssistantWindow() {
        if (this._assistantWindowWired) return;
        this._assistantWindowWired = true;
        const modal = el('assistant-modal');
        const close = () => { modal.style.display = 'none'; clearInterval(this._assistantTimer); };
        el('assistant-close').onclick = close;
        modal.onclick = (e) => { if (e.target === modal) close(); };
        el('assistant-on').addEventListener('change', async (e) => {
            const box = e.target;
            const state = await this._assistantState({ on: box.checked });
            if (state) this._showAssistantState(state); else box.checked = !box.checked;
        });
        el('assistant-every-tool').addEventListener('change', async (e) => {
            const box = e.target;
            const state = await this._assistantState({ every_tool: box.checked });
            if (state) this._showAssistantState(state); else box.checked = !box.checked;
        });
        el('assistant-save').onclick = () => this.saveAssistantConnector();
        el('assistant-new-key').onclick = async () => {
            const yes = await this.appAsk({
                title: _t('New key'),
                message: _t('Every program you set up with this key has to be given the new one. The connector file finds it by itself.'),
                buttons: [{ label: _t('Cancel'), value: false }, { label: _t('New key'), value: true }], cancel: false,
            });
            if (!yes) return;
            const state = await this._assistantState({ new_key: true });
            if (!state) return;
            this._showAssistantState(state);
            this._toast(_t('The old key no longer works.'), false, 4000);
        };
        modal.querySelectorAll('[data-assistant-copy]').forEach(b => {
            b.onclick = () => this._copyAssistantText(el(b.dataset.assistantCopy), b);
        });
        el('assistant-show-key').onclick = () => {
            const key = el('assistant-key'), command = el('assistant-command');
            const show = key.type === 'password';
            key.type = command.type = show ? 'text' : 'password';
            el('assistant-show-key').textContent = show ? _t('Hide key') : _t('Show key');
        };
    }

    _showAssistantState(state) {
        el('assistant-on').checked = state.on;
        el('assistant-every-tool').checked = state.every_tool;
        el('assistant-set-up').style.display = state.on ? '' : 'none';
        const last = state.on && state.last;
        const name = (last && last.name) || _t('An assistant');
        const minutes = last ? Math.floor(last.seconds / 60) : 0;
        el('assistant-status').textContent = !state.on ? _t('Off. Nothing can connect.')
            : !last ? _t('On. Nothing has connected yet.')
                : minutes < 1 ? _t('Connected: {name}, just now.', { name })
                    : _tn('On. Last used by {name}, {n} minute ago.', 'On. Last used by {name}, {n} minutes ago.', minutes, { name });
        el('assistant-status').classList.toggle('on', !!last && minutes < 1);
        // (not while the person has the text of one picked)
        const put = (id, text) => { if (el(id).value !== text) el(id).value = text; };
        put('assistant-url', state.on ? state.url : '');
        put('assistant-key', state.key || '');
        put('assistant-command', state.key
            ? `claude mcp add --transport http led-raster-designer ${state.url} --header "Authorization: Bearer ${state.key}"` : '');
    }

    async _copyAssistantText(field, button) {
        let done = false;
        try {
            await navigator.clipboard.writeText(field.value);
            done = true;
        } catch (_) {
            // (a page with no clipboard of its own)
            const was = field.type;
            field.type = 'text';
            field.select();
            try { done = document.execCommand('copy'); } catch (__) { done = false; }
            field.type = was;
        }
        if (!done) { this._toast(_t('This browser did not copy it. Select the text and copy it yourself.'), true, 6000); return; }
        const label = _t('Copy');
        button.textContent = _t('Copied ✓');
        setTimeout(() => { button.textContent = label; }, 1500);
    }

    async saveAssistantConnector() {
        let blob;
        try {
            const res = await fetch('/api/assistant/connector');
            if (!res.ok) throw new Error(`${res.status}`);
            blob = await res.blob();
        } catch (err) {
            sendClientLog('assistant_connector_failed', { error: String(err) }, { level: 'error' });
            this._toast(_t('The connector file could not be made. Nothing was saved.'), true, 7000);
            return;
        }
        const name = 'LED Raster Designer.mcpb';
        const saved = await this.saveBlobWithPicker(blob, name, 'application/zip');
        if (saved.saved) this._toast(_t('Saved. Open the file to add it to your assistant.'), false, 7000);
        else if (!saved.cancelled) this._toast(_t('The connector file could not be saved.'), true, 7000);
        sendClientLog('assistant_connector', { saved: saved.saved, how: saved.how, path: saved.path, bytes: blob.size }, { area: 'export' });
    }
}

for (const k of Object.getOwnPropertyNames(_AssistantWindow.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_AssistantWindow.prototype, k));
    }
}
