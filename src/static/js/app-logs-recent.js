// app-logs-recent: feature methods for LEDRasterApp (verbatim from the old
// monolithic app.js), attached to the prototype via the carrier class.
import { LEDRasterApp } from './app-core.js';
import { sendClientLog, escapeCovered } from './helpers.js';

// The most the copies kept in Recent Files may take together, in
// characters (about 3 MB of localStorage, which counts UTF-16), so other
// writes always have room (saveRecentFiles).
const RECENT_COPY_BUDGET = 1500000;

// The log viewer's readable view (2026-11-19): one line an event, "time
// LEVEL AREA message", warnings amber, errors red, debug hidden until
// asked for. The filters go to the server (GET /api/logs area / lvl / q /
// layer), so a long log is never all loaded at once. Raw shows the file's
// own lines, as the viewer always did.
const LOG_LEVELS = [
    { id: 'error', label: _tk('Errors'), color: '#ff6b6b' },
    { id: 'warn', label: _tk('Warnings'), color: '#f0ad4e' },
    { id: 'info', label: _tk('Info'), color: '#dddddd' },
    { id: 'debug', label: _tk('Debug'), color: '#8a8a8a' },
];
const LOG_AREAS = ['pixelmap', 'cabinet', 'data', 'power', 'rigging', '3d', 'idm', 'phone', 'pad',
    'output', 'binder', 'export', 'processor', 'fiber', 'distro', 'history', 'sync',
    'file', 'prefs', 'guide', 'render', 'app'];
const LOG_AREA_NAMES = { pixelmap: _tk('Pixel Map'), cabinet: _tk('Cabinet ID'), data: _tk('Data'), power: _tk('Power'),
    rigging: _tk('Header/Footer'), '3d': _tk('3D'), idm: 'IDM', phone: _tk('Phone'), pad: _tk('Controller'),
    output: _tk('Output'), binder: _tk('Binder'), export: _tk('Export'), processor: _tk('Processors'), fiber: _tk('Fiber'),
    distro: _tk('Distros'), history: _tk('Undo'), sync: _tk('Sync'), file: _tk('File'), prefs: _tk('Preferences'),
    guide: _tk('Guides'), render: _tk('Drawing'), app: _tk('App') };
const LOG_VIEW_KEY = 'lrd_logs_viewer';

// A date as the page's language writes it: English keeps the computer's own
// way of writing one.
const dateLocale = () => lrdI18n.dateLocale();

class _LogsRecent {
    // ── Logs Viewer (Help → Show Logs…) ──
    openLogsModal() {
        const modal = document.getElementById('logs-modal');
        if (!modal) return;
        modal.style.display = 'block';
        this._ensureLogsModalWired();
        this._syncLogViewControls();
        this._logsUserScrolledUp = false;
        this.refreshLogs(true);
    }

    closeLogsModal() {
        const modal = document.getElementById('logs-modal');
        if (modal) modal.style.display = 'none';
        this._stopLogsAutoRefresh();
        // v0.10.8: a debounced filter fetch must not fire after the close
        if (this._logsFilterTimer) {
            clearTimeout(this._logsFilterTimer);
            this._logsFilterTimer = null;
        }
    }

    _ensureLogsModalWired() {
        if (this._logsModalWired) return;
        this._logsModalWired = true;
        const modal = document.getElementById('logs-modal');
        const closeBtn = document.getElementById('logs-close');
        const refreshBtn = document.getElementById('logs-refresh');
        const copyBtn = document.getElementById('logs-copy');
        const revealBtn = document.getElementById('logs-reveal');
        const clearBtn = document.getElementById('logs-clear');
        const linesSel = document.getElementById('logs-lines');
        const autoCb = document.getElementById('logs-autorefresh');
        const wrapCb = document.getElementById('logs-wrap');
        const sinceInput = document.getElementById('logs-since');
        const untilInput = document.getElementById('logs-until');
        const sinceUnit = document.getElementById('logs-since-unit');
        const untilUnit = document.getElementById('logs-until-unit');
        const filterClearBtn = document.getElementById('logs-filter-clear');
        const pre = document.getElementById('logs-content');

        if (closeBtn) closeBtn.addEventListener('click', () => this.closeLogsModal());
        if (refreshBtn) refreshBtn.addEventListener('click', () => this.refreshLogs(true));
        if (copyBtn) copyBtn.addEventListener('click', () => this.copyLogs());
        const reportBtn = document.getElementById('logs-copy-report');
        if (reportBtn) reportBtn.addEventListener('click', () => this.copyLogsForReport());
        this._wireLogViewFilters();
        if (revealBtn) revealBtn.addEventListener('click', () => this.revealLogsFolder());
        if (clearBtn) clearBtn.addEventListener('click', () => this.clearLogs());
        if (linesSel) linesSel.addEventListener('change', () => this.refreshLogs(true));
        if (autoCb) autoCb.addEventListener('change', () => {
            if (autoCb.checked) this._startLogsAutoRefresh();
            else this._stopLogsAutoRefresh();
        });
        if (wrapCb && pre) {
            wrapCb.addEventListener('change', () => {
                pre.style.whiteSpace = wrapCb.checked ? 'pre-wrap' : 'pre';
                const readable = document.getElementById('logs-readable');
                if (readable) readable.style.whiteSpace = wrapCb.checked ? 'pre-wrap' : 'pre';
            });
        }
        // Filter inputs: re-fetch through the current window (the bounds are
        // applied server-side now, so a filter change needs a new request).
        // v0.10.8: typing used to filter on every keystroke, so a half-typed
        // "2026" briefly emptied the pane. Debounce the keystroke path;
        // change/blur (and Clear filter) apply immediately.
        const applyFilter = () => this._debouncedLogFilter();
        const applyFilterNow = () => {
            if (this._logsFilterTimer) {
                clearTimeout(this._logsFilterTimer);
                this._logsFilterTimer = null;
            }
            this.refreshLogs(true);
        };
        if (sinceInput) {
            sinceInput.addEventListener('input', applyFilter);
            sinceInput.addEventListener('change', applyFilterNow);
        }
        if (untilInput) {
            untilInput.addEventListener('input', applyFilter);
            untilInput.addEventListener('change', applyFilterNow);
        }
        // Unit dropdowns: switching a unit re-shapes the field (number vs
        // Date… free text) and re-filters immediately - the number in the
        // box means something different now.
        if (sinceUnit) sinceUnit.addEventListener('change', () => {
            this._syncLogFilterFieldMode('logs-since');
            applyFilterNow();
        });
        if (untilUnit) untilUnit.addEventListener('change', () => {
            this._syncLogFilterFieldMode('logs-until');
            applyFilterNow();
        });
        if (filterClearBtn) {
            filterClearBtn.addEventListener('click', () => {
                if (sinceInput) sinceInput.value = '';
                if (untilInput) untilInput.value = '';
                if (sinceUnit) sinceUnit.value = 'min';
                if (untilUnit) untilUnit.value = 'min';
                this._syncLogFilterFieldMode('logs-since');
                this._syncLogFilterFieldMode('logs-until');
                applyFilterNow();
            });
        }
        const onScroll = (el) => () => {
            // If user scrolls away from the bottom, stop auto-scrolling on refresh
            const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 16;
            this._logsUserScrolledUp = !atBottom;
        };
        if (pre) pre.addEventListener('scroll', onScroll(pre));
        const readableEl = document.getElementById('logs-readable');
        if (readableEl) {
            readableEl.addEventListener('scroll', onScroll(readableEl));
            // A line opens to its details, and closes again.
            readableEl.addEventListener('click', (e) => {
                const row = e.target.closest('.logs-row');
                if (!row || e.target.closest('.logs-row-details')) return;
                this._toggleLogRow(row);
            });
        }
        if (modal) {
            modal.addEventListener('click', (e) => {
                if (e.target === modal) this.closeLogsModal();
            });
        }
    }

    // Parse one filter TEXT into an epoch-ms bound. The UI now feeds this
    // either a composed "<n> <unit>" from the number + unit dropdown, or
    // the raw text of a field in Date… mode; the full grammar stays so
    // both paths (and anything pasted into Date… mode) keep working.
    // Accepts relative
    // ("10 min ago", "2h ago", "30s", "1d ago"), the words now / today /
    // yesterday, and absolute "YYYY-MM-DD[ HH:MM[:SS]]".
    // v0.11.x: a bare number means MINUTES ("1" = 1 min ago). It used to
    // fall through both grammars (relative required a unit, absolute a full
    // date) and flag the field invalid, forcing "1 m" for the most common
    // filter of all. Minutes is the unit the log window is actually read
    // in, and the tradeoff is tiny: a year being typed toward an absolute
    // date ("2026") now transiently reads as ~1.4 days of minutes instead
    // of transiently invalid - benign either way, and the keystroke path is
    // debounced. The first "-" makes it invalid-until-complete as before.
    // `bound` is 'start' or 'end'. v0.10.8: an absolute value is snapped to the
    // precision the user actually typed so BOTH ends of the range are
    // inclusive - "To: 2026-07-25" means through 23:59:59.999 that day, and
    // "To: 2026-07-25 20:14" means through 20:14:59.999. The old code took
    // "20:14" to mean 20:14:00 and then compared exclusively, dropping
    // everything in the minute the user asked for.
    // Returns null for empty/unparseable input.
    parseLogFilterTime(input, bound = 'start') {
        if (!input) return null;
        const trimmed = String(input).trim();
        if (!trimmed) return null;
        const lower = trimmed.toLowerCase();
        const end = bound === 'end';
        // Word forms
        if (lower === 'now') return Date.now();
        if (lower === 'today' || lower === 'yesterday') {
            const d = new Date();
            if (lower === 'yesterday') d.setDate(d.getDate() - 1);
            return end
                ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime()
                : new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
        }
        // Relative: "<n> <unit> ago" or just "<n><unit>" / "<n> <unit>",
        // with the unit optional - a bare number defaults to minutes.
        const relMatch = lower
            .replace(/\s+ago\s*$/, '')  // strip trailing "ago"
            .trim()
            .match(/^(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)?$/);
        if (relMatch) {
            const n = parseFloat(relMatch[1]);
            const unit = relMatch[2] || 'min';
            let ms;
            if (/^s(ec(ond)?s?)?$/.test(unit)) ms = n * 1000;
            else if (/^m(in(ute)?s?)?$/.test(unit)) ms = n * 60 * 1000;
            else if (/^h(r|rs|our|ours)?$/.test(unit)) ms = n * 60 * 60 * 1000;
            else if (/^d(ay|ays)?$/.test(unit)) ms = n * 24 * 60 * 60 * 1000;
            else return null;
            return Date.now() - ms;
        }
        // Absolute. v0.10.8: built field-by-field as LOCAL time instead of
        // handed to Date.parse. The spec reads a bare "2026-07-25" as UTC but
        // "2026-07-25T20:14:16" as local, so a date-only bound was skewed by
        // the UTC offset (4h in EDT) and "To: 2026-07-25" hid the whole day.
        // The regex also refuses partial input ("2026"), which Date.parse
        // happily turned into a valid-but-wrong instant while the user typed.
        const abs = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
        if (!abs) return null;
        const y = parseInt(abs[1], 10);
        const mo = parseInt(abs[2], 10);
        const day = parseInt(abs[3], 10);
        const hasTime = abs[4] !== undefined;
        const hasSec = abs[6] !== undefined;
        const h = hasTime ? parseInt(abs[4], 10) : (end ? 23 : 0);
        const mi = hasTime ? parseInt(abs[5], 10) : (end ? 59 : 0);
        const s = hasSec ? parseInt(abs[6], 10) : (end ? 59 : 0);
        const ms = end ? 999 : 0;
        if (mo < 1 || mo > 12 || day < 1 || day > 31) return null;
        if (h > 23 || mi > 59 || s > 59) return null;
        const dt = new Date(y, mo - 1, day, h, mi, s, ms);
        // Reject dates that rolled over ("2026-02-30" would land in March)
        if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== day) return null;
        return dt.getTime();
    }

    // Extract the log line's timestamp in epoch ms. Log lines are JSON with a
    // "timestamp": "YYYY-MM-DD HH:MM:SS" field. Returns null if not parseable.
    parseLogLineTime(line) {
        if (!line) return null;
        // Fast path: pull out the first "timestamp": "..." occurrence. The
        // outer timestamp is always first; details.clientTime is UTC and is
        // deliberately never what this matches.
        const m = line.match(/"timestamp"\s*:\s*"([^"]+)"/);
        if (!m) return null;
        // v0.10.8: built as LOCAL time to match the writer, rather than relying
        // on Date.parse's format-dependent UTC/local behavior.
        const p = m[1].match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/);
        if (!p) return null;
        return new Date(+p[1], +p[2] - 1, +p[3], +p[4], +p[5], +p[6]).getTime();
    }

    // v0.11.x: the From/To fields are a number plus a unit dropdown
    // (Sec / Min / Hours / Days, default Min) - no typing conventions to
    // learn. The Date… unit swaps the field to free text and hands it to
    // parseLogFilterTime unchanged, so the old grammar (absolute
    // "YYYY-MM-DD[ HH:MM[:SS]]", now / today / yesterday, "2h ago")
    // survives behind an explicit choice instead of being removed.

    _logFilterUnit(inputId) {
        const sel = document.getElementById(inputId + '-unit');
        return (sel && sel.value) || 'min';
    }

    // Read one field (input + unit) into epoch ms. Returns { text, ms };
    // ms is null for blank or unparseable input. The number path composes
    // "<n> <unit>" and reuses parseLogFilterTime, so the dropdown and the
    // Date… text path can never disagree about the arithmetic.
    _readLogFilterField(inputId, bound) {
        const input = document.getElementById(inputId);
        const text = ((input && input.value) || '').trim();
        if (!text) return { text: '', ms: null };
        const unit = this._logFilterUnit(inputId);
        if (unit === 'date') return { text, ms: this.parseLogFilterTime(text, bound) };
        return { text, ms: this.parseLogFilterTime(text + ' ' + unit, bound) };
    }

    // Re-shape a filter input to match its unit: a number box for the time
    // units, the old free-text box for Date…. Placeholder/title follow so
    // the hint always describes what the field currently accepts.
    _syncLogFilterFieldMode(inputId) {
        const input = document.getElementById(inputId);
        if (!input) return;
        const from = inputId === 'logs-since';
        if (this._logFilterUnit(inputId) === 'date') {
            input.type = 'text';
            input.style.width = '160px';
            input.placeholder = 'YYYY-MM-DD HH:MM';
            // (the words parseLogFilterTime reads, in English everywhere)
            const typed = { today: 'today', yesterday: 'yesterday', now: 'now' };
            input.title = from
                ? _t('Start of range, included. YYYY-MM-DD, YYYY-MM-DD HH:MM[:SS], {today}, {yesterday}, or {now}. A date with no time starts at 00:00:00. Blank = no start bound.', typed)
                : _t('End of range, included. YYYY-MM-DD covers that whole day; HH:MM covers that whole minute. Also {today} / {yesterday} / {now}. Blank = now.', typed);
        } else {
            const unit = this._logFilterUnit(inputId);
            const start = {
                s: () => _t('Start of range, included: this many seconds ago. Pick a unit next to it, or Date… to type an absolute date. Blank = no start bound.'),
                min: () => _t('Start of range, included: this many minutes ago. Pick a unit next to it, or Date… to type an absolute date. Blank = no start bound.'),
                h: () => _t('Start of range, included: this many hours ago. Pick a unit next to it, or Date… to type an absolute date. Blank = no start bound.'),
                d: () => _t('Start of range, included: this many days ago. Pick a unit next to it, or Date… to type an absolute date. Blank = no start bound.'),
            };
            const finish = {
                s: () => _t('End of range, included: this many seconds ago. Same units as From. Blank = now.'),
                min: () => _t('End of range, included: this many minutes ago. Same units as From. Blank = now.'),
                h: () => _t('End of range, included: this many hours ago. Same units as From. Blank = now.'),
                d: () => _t('End of range, included: this many days ago. Same units as From. Blank = now.'),
            };
            const words = from ? start : finish;
            input.type = 'number';
            input.step = 'any';
            input.min = '0';
            input.style.width = '70px';
            input.placeholder = from ? '10' : '5';
            input.title = (words[unit] || words.min)();
        }
    }

    // v0.10.8: single reader for both fields, so the fetch query and the
    // client-side pass can never disagree about the window.
    _logFilterBounds() {
        const since = this._readLogFilterField('logs-since', 'start');
        const until = this._readLogFilterField('logs-until', 'end');
        const bad = [];
        if (since.text && since.ms === null) bad.push('From');
        if (until.text && until.ms === null) bad.push('To');
        return {
            sinceMs: since.ms,
            untilMs: until.ms,
            bad,
            hasText: !!(since.text || until.text),
            valid: bad.length === 0
        };
    }

    _filterLogLines(lines, meta) {
        const statusEl = document.getElementById('logs-filter-status');
        const { sinceMs, untilMs, bad, hasText, valid } = this._logFilterBounds();
        if (!hasText) {
            if (statusEl) { statusEl.style.color = '#888'; statusEl.textContent = ''; }
            return { lines, sinceMs: null, untilMs: null, valid: true };
        }
        if (!valid) {
            // v0.10.8: an unparseable field used to fall open and quietly show
            // the whole unfiltered log behind a vague "invalid" note. Say
            // plainly that no filtering happened.
            if (statusEl) {
                statusEl.style.color = '#f0ad4e';
                statusEl.textContent = bad.length > 1 ? _t('From and To unrecognized, so the filter is not applied')
                    : bad[0] === 'From' ? _t('From unrecognized, so the filter is not applied')
                        : _t('To unrecognized, so the filter is not applied');
            }
            return { lines, sinceMs, untilMs, valid: false };
        }
        // Second pass over lines the server already filtered: same bounds and
        // same timestamp parsing, so it normally changes nothing. It exists to
        // catch anything the server could not read and to keep the count right
        // when a response arrives after the fields moved on.
        const filtered = lines.filter(line => {
            const t = this.parseLogLineTime(line);
            if (t === null) return false;  // drop lines without a timestamp
            if (sinceMs !== null && t < sinceMs) return false;
            if (untilMs !== null && t > untilMs) return false;
            return true;
        });
        if (statusEl) {
            statusEl.style.color = '#888';
            // v0.10.8: the server knows how many lines in the WHOLE file match;
            // say so instead of implying the capped page is the whole answer.
            const total = meta && typeof meta.matched_count === 'number'
                ? meta.matched_count
                : filtered.length;
            statusEl.textContent = total > filtered.length
                ? _t('showing most recent {n} of {total} matching entries', { n: filtered.length, total })
                : _tn('{n} matching entry', '{n} matching entries', filtered.length);
        }
        return { lines: filtered, sinceMs, untilMs, valid: true };
    }

    _debouncedLogFilter(delay = 300) {
        if (this._logsFilterTimer) clearTimeout(this._logsFilterTimer);
        this._logsFilterTimer = setTimeout(() => {
            this._logsFilterTimer = null;
            this.refreshLogs(true);
        }, delay);
    }

    _startLogsAutoRefresh() {
        this._stopLogsAutoRefresh();
        this._logsAutoInterval = setInterval(() => this.refreshLogs(false), 2000);
    }

    _stopLogsAutoRefresh() {
        if (this._logsAutoInterval) {
            clearInterval(this._logsAutoInterval);
            this._logsAutoInterval = null;
        }
    }

    // ── Readable view: filters, rows, copy ──
    _logView() {
        if (!this._logViewState) {
            let saved = null;
            try { saved = JSON.parse(localStorage.getItem(LOG_VIEW_KEY) || 'null'); } catch (e) { saved = null; }
            const ok = (list, all) => Array.isArray(list) ? list.filter(x => all.includes(x)) : null;
            this._logViewState = {
                levels: ok(saved && saved.levels, LOG_LEVELS.map(l => l.id)) || ['error', 'warn', 'info'],
                areas: ok(saved && saved.areas, LOG_AREAS) || [],
                raw: !!(saved && saved.raw),
                q: (saved && typeof saved.q === 'string') ? saved.q : '',
                thisScreen: false,
                seenAreas: new Set(),
                expanded: new Set(),
            };
        }
        return this._logViewState;
    }

    _saveLogView() {
        const v = this._logView();
        try {
            localStorage.setItem(LOG_VIEW_KEY, JSON.stringify({ levels: v.levels, areas: v.areas, raw: v.raw, q: v.q }));
        } catch (e) { /* the filters are not remembered: fine */ }
    }

    _wireLogViewFilters() {
        const v = this._logView();
        const levelsEl = document.getElementById('logs-levels');
        if (levelsEl && !levelsEl.childElementCount) {
            for (const lvl of LOG_LEVELS) {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'logs-chip';
                b.dataset.lvl = lvl.id;
                b.textContent = _t(lvl.label);
                b.addEventListener('click', () => {
                    const on = v.levels.includes(lvl.id);
                    v.levels = on ? v.levels.filter(x => x !== lvl.id) : v.levels.concat(lvl.id);
                    this._saveLogView();
                    this._syncLogViewControls();
                    this.refreshLogs(true);
                });
                levelsEl.appendChild(b);
            }
        }
        const search = document.getElementById('logs-search');
        if (search) {
            search.addEventListener('input', () => {
                v.q = search.value;
                this._saveLogView();
                this._debouncedLogFilter();
            });
        }
        const thisScreen = document.getElementById('logs-this-screen');
        if (thisScreen) thisScreen.addEventListener('change', () => {
            v.thisScreen = thisScreen.checked;
            this.refreshLogs(true);
        });
        const raw = document.getElementById('logs-raw');
        if (raw) raw.addEventListener('change', () => {
            v.raw = raw.checked;
            this._saveLogView();
            this._syncLogViewControls();
            this.refreshLogs(true);
        });
    }

    // The chips, boxes and the two views as the state says.
    _syncLogViewControls() {
        const v = this._logView();
        document.querySelectorAll('#logs-levels .logs-chip').forEach(b => {
            const on = v.levels.includes(b.dataset.lvl);
            b.classList.toggle('on', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        const areasEl = document.getElementById('logs-areas');
        if (areasEl) {
            const show = LOG_AREAS.filter(a => v.seenAreas.has(a) || v.areas.includes(a));
            const have = [...areasEl.querySelectorAll('.logs-chip')].map(b => b.dataset.area).join(',');
            if (have !== show.join(',')) {
                areasEl.textContent = '';
                for (const a of show) {
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'logs-chip';
                    b.dataset.area = a;
                    // (IDM reads the same in every language)
                    b.textContent = a === 'idm' ? LOG_AREA_NAMES.idm : _t(LOG_AREA_NAMES[a] || a);
                    b.title = _t('Show only these areas (none picked: every area)');
                    b.addEventListener('click', () => {
                        const on = v.areas.includes(a);
                        v.areas = on ? v.areas.filter(x => x !== a) : v.areas.concat(a);
                        this._saveLogView();
                        this._syncLogViewControls();
                        this.refreshLogs(true);
                    });
                    areasEl.appendChild(b);
                }
            }
            areasEl.querySelectorAll('.logs-chip').forEach(b => {
                const on = v.areas.includes(b.dataset.area);
                b.classList.toggle('on', on);
                b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
        }
        const search = document.getElementById('logs-search');
        if (search && search.value !== v.q && document.activeElement !== search) search.value = v.q;
        const raw = document.getElementById('logs-raw');
        if (raw) raw.checked = v.raw;
        const thisScreen = document.getElementById('logs-this-screen');
        if (thisScreen) {
            thisScreen.disabled = !this.currentLayer;
            if (!this.currentLayer) { thisScreen.checked = false; v.thisScreen = false; }
        }
        const pre = document.getElementById('logs-content');
        const readable = document.getElementById('logs-readable');
        if (pre) pre.style.display = v.raw ? '' : 'none';
        if (readable) readable.style.display = v.raw ? 'none' : '';
        const filters = document.getElementById('logs-view-filters');
        if (filters) filters.classList.toggle('logs-raw-mode', v.raw);
    }

    // The request for what the viewer shows (`extra`: more params).
    _logsUrl(extra = '') {
        const linesSel = document.getElementById('logs-lines');
        const lines = linesSel ? parseInt(linesSel.value, 10) || 500 : 500;
        // v0.10.8: the window goes to the server as epoch ms so the WHOLE log
        // file is searched. Filtering only the fetched tail meant "From: 1d
        // ago" could never reach anything older than the last N lines. Bounds
        // are sent only when every filled-in field parses; a bad field means
        // "not filtering" on both sides.
        const { sinceMs, untilMs, valid } = this._logFilterBounds();
        let url = `/api/logs?lines=${lines}`;
        if (valid) {
            if (sinceMs !== null) url += `&since=${Math.floor(sinceMs)}`;
            if (untilMs !== null) url += `&until=${Math.floor(untilMs)}`;
        }
        const v = this._logView();
        if (!v.raw) {
            url += '&fill=1';
            if (v.levels.length < LOG_LEVELS.length) url += `&lvl=${encodeURIComponent(v.levels.join(',') || 'none')}`;
            if (v.areas.length) url += `&area=${encodeURIComponent(v.areas.join(','))}`;
            if (v.q.trim()) url += `&q=${encodeURIComponent(v.q.trim())}`;
            if (v.thisScreen && this.currentLayer) url += `&layer=${encodeURIComponent(this.currentLayer.id)}`;
        }
        return url + extra;
    }

    // Parsed lines in time order (a folded run's line is written when the
    // run ends, carrying the time it began).
    _parseLogEntries(lines) {
        const out = [];
        lines.forEach((line, i) => {
            let e = null;
            try { e = JSON.parse(line); } catch (err) { e = null; }
            if (!e || typeof e !== 'object') e = { timestamp: '', lvl: 'info', area: 'app', msg: String(line), action: '' };
            e._i = i;
            out.push(e);
        });
        out.sort((a, b) => (String(a.timestamp) < String(b.timestamp) ? -1
            : String(a.timestamp) > String(b.timestamp) ? 1 : a._i - b._i));
        return out;
    }

    _logEntryText(e, full = false) {
        const ts = String(e.timestamp || '');
        const time = full ? ts : (ts.length > 11 ? ts.slice(11) : ts);
        const lvl = String(e.lvl || 'info').toUpperCase().padEnd(5);
        const area = String(e.area || 'app').toUpperCase().padEnd(9);
        return `${time} ${lvl} ${area} ${e.msg || e.action || ''}`;
    }

    _renderReadableLogs(lines) {
        const el = document.getElementById('logs-readable');
        if (!el) return;
        const v = this._logView();
        const entries = this._parseLogEntries(lines);
        entries.forEach(e => { if (e.area) v.seenAreas.add(e.area); });
        this._logEntriesShown = entries;
        el.textContent = '';
        const frag = document.createDocumentFragment();
        for (const e of entries) {
            const row = document.createElement('div');
            row.className = `logs-row lvl-${e.lvl || 'info'}`;
            const key = `${e.timestamp}|${e.action}|${e.msg}`;
            row.dataset.key = key;
            const head = document.createElement('div');
            head.className = 'logs-row-head';
            head.textContent = this._logEntryText(e);
            head.title = _t('{when} {action} (click for details)', { when: e.timestamp, action: e.action || '' });
            row.appendChild(head);
            row._entry = e;
            if (v.expanded.has(key)) this._toggleLogRow(row, true);
            frag.appendChild(row);
        }
        el.appendChild(frag);
        if (!entries.length) {
            const none = document.createElement('div');
            none.className = 'logs-empty';
            none.textContent = _t('No lines match these filters.');
            el.appendChild(none);
        }
        this._syncLogViewControls();
    }

    _toggleLogRow(row, open) {
        const v = this._logView();
        const have = row.querySelector('.logs-row-details');
        const want = open === undefined ? !have : open;
        if (!want) {
            if (have) have.remove();
            v.expanded.delete(row.dataset.key);
            return;
        }
        if (have) return;
        const e = row._entry || {};
        const det = document.createElement('pre');
        det.className = 'logs-row-details';
        const shown = { action: e.action, source: e.source, details: e.details };
        det.textContent = JSON.stringify(shown, null, 2);
        row.appendChild(det);
        v.expanded.add(row.dataset.key);
    }

    refreshLogs(force) {
        const url = this._logsUrl();
        fetch(url)
            .then(r => {
                // The log is read only on the computer running the app; a
                // joined tablet says so once instead of asking every 2 s.
                if (r.status === 403) {
                    this._stopLogsAutoRefresh();
                    return null;
                }
                return r.json();
            })
            .then(data => {
                if (data === null) {
                    const pre = document.getElementById('logs-content');
                    if (pre) pre.textContent = _t('The log can be viewed only on the computer running the app.');
                    return;
                }
                this._renderLogs(data, force);
            })
            .catch(err => this._renderLogsError(err));
    }

    _renderLogs(data, force) {
        const pre = document.getElementById('logs-content');
        const meta = document.getElementById('logs-meta');
        if (!pre) return;
        const rawLines = Array.isArray(data.lines) ? data.lines : [];
        const { lines: visibleLines } = this._filterLogLines(rawLines, data);
        const v = this._logView();
        const sig = `${v.raw}|${visibleLines.length}|${visibleLines[visibleLines.length - 1] || ''}|${visibleLines[0] || ''}`;
        const unchanged = !force && sig === this._logsLastSig;
        this._logsLastSig = sig;
        if (!unchanged) {
            pre.textContent = visibleLines.join('\n');
            if (!v.raw) this._renderReadableLogs(visibleLines);
        }
        if (meta) {
            const sizeKB = (data.file_size_bytes || 0) / 1024;
            const sizeStr = sizeKB >= 1024
                ? `${(sizeKB / 1024).toFixed(1)} MB`
                : `${sizeKB.toFixed(1)} KB`;
            const archives = data.archive_count || 0;
            meta.textContent = [_t('{n} lines loaded', { n: rawLines.length }), sizeStr]
                .concat(archives > 0 ? _t('{n} archived', { n: archives }) : []).join(' · ');
        }
        // Auto-scroll to bottom unless the user scrolled up
        if (force || !this._logsUserScrolledUp) {
            pre.scrollTop = pre.scrollHeight;
            const readable = document.getElementById('logs-readable');
            if (readable) readable.scrollTop = readable.scrollHeight;
            this._logsUserScrolledUp = false;
        }
    }

    _renderLogsError(err) {
        const pre = document.getElementById('logs-content');
        if (pre) pre.textContent = _t('Failed to load logs: {why}', { why: err && err.message || err });
    }

    // What Copy takes: the lines as shown, the readable ones with their
    // full date and time.
    _logsShownText() {
        const v = this._logView();
        if (!v.raw && Array.isArray(this._logEntriesShown)) {
            return this._logEntriesShown.map(e => this._logEntryText(e, true)).join('\n');
        }
        const pre = document.getElementById('logs-content');
        return pre ? (pre.textContent || '') : '';
    }

    // Copy for a bug report: the same lines, with emails, phone numbers,
    // network addresses and the user name in file paths masked by the
    // server (log_diff.redact), for pasting where anyone can read it.
    copyLogsForReport() {
        const v = this._logView();
        fetch(this._logsUrl('&redact=1'))
            .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
            .then(data => {
                const lines = Array.isArray(data.lines) ? data.lines : [];
                const text = v.raw ? lines.join('\n')
                    : this._parseLogEntries(lines).map(e => this._logEntryText(e, true)).join('\n');
                this._copyLogText(text, 'logs-copy-report');
            })
            .catch(err => this._toast(_t('The log was not copied: {why}', { why: err && err.message || _t('unknown error') }), true, 6000));
    }

    copyLogs() {
        this._copyLogText(this._logsShownText(), 'logs-copy');
    }

    _copyLogText(text, buttonId) {
        // Fallback: a temporary textarea and execCommand. Also taken when
        // the clipboard API refuses - the Mac app's web view rejects
        // writeText now and then (the owner's log, 2026-09-25, showed an
        // unhandled rejection and a Copy that needed a second click).
        const viaTextarea = () => {
            const ta = document.createElement('textarea');
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); } catch (e) { /* ignore */ }
            document.body.removeChild(ta);
            this._flashCopyButton(buttonId);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text)
                .then(() => this._flashCopyButton(buttonId), viaTextarea);
        } else {
            viaTextarea();
        }
    }

    _flashCopyButton(buttonId = 'logs-copy') {
        const btn = document.getElementById(buttonId);
        if (!btn) return;
        const orig = btn.textContent;
        btn.textContent = _t('Copied ✓');
        setTimeout(() => { btn.textContent = orig; }, 1200);
    }

    revealLogsFolder() {
        fetch('/api/logs/reveal', { method: 'POST' })
            .then(r => {
                if (!r.ok) return r.json().then(e => Promise.reject(e));
            })
            .catch(err => this._toast(_t('The logs folder did not open: {why}', { why: _tError(err, _t('unknown error')) }), true, 6000));
    }

    async clearLogs() {
        const yes = await this.appConfirm(_t('Clear the current log file? Archived (rotated) logs are kept.'),
            { id: 'logs-clear-modal', title: _t('Clear Log'), okLabel: _t('Clear') });
        if (!yes) return;
        fetch('/api/logs', { method: 'DELETE' })
            .then(r => {
                if (!r.ok) return r.json().then(e => Promise.reject(e));
                return r.json();
            })
            .then(() => this.refreshLogs(true))
            .catch(err => this._toast(_t('The log was not cleared: {why}', { why: _tError(err, _t('unknown error')) }), true, 6000));
    }

    // ── Recent Files ──────────────────────────────────────────────
    //
    // The list lives in this browser's localStorage (per machine). Since
    // 1.6.0 an entry made where the file's path is known (the host's own
    // Save and Open dialogs) keeps only the path, the show's name, its
    // screen count and when it was last used, and opening it reads the
    // FILE again (openProjectFromPath): the show on disk, as last saved
    // on any machine. Before that, every entry held a whole copy of the
    // show, and the copy went stale: a full localStorage (about 5 MB on
    // the Mac) made the update throw after the file was written, a show
    // saved on the other machine opened as this machine's copy, two files
    // of one name shared one entry, and a canceled save still updated it.
    //
    // An entry whose path is not known (a browser download, or a remote
    // client's save, or an entry from before 1.6.0) still keeps its copy,
    // and opening it says so. Entries are keyed by path, else by name.

    getRecentFiles() {
        try {
            const list = JSON.parse(localStorage.getItem('ledRasterRecentFiles') || '[]');
            return Array.isArray(list) ? list.filter(e => e && (e.path || e.name)) : [];
        } catch (e) {
            return [];
        }
    }

    // Write the list. Never throws: a full localStorage drops the oldest
    // stored copies (path entries cost almost nothing) and tries again.
    // The kept copies together stay under RECENT_COPY_BUDGET characters
    // (the newest copy is always kept), so Recent Files can no longer fill
    // localStorage on its own. Returns whether the list was written.
    //
    // Storage filled by something else (QA round 3: a save then went
    // unlisted, the log said recent_files_write_failed and the window said
    // nothing): with no copies left to drop, the oldest entries go, one at
    // a time, the newest kept, the way the list's 20th entry falls off.
    // If even the newest alone cannot be written, the person is told.
    saveRecentFiles(files) {
        const list = this._withinCopyBudget(Array.isArray(files) ? files.slice() : []);
        let dropped = 0;
        for (;;) {
            try {
                localStorage.setItem('ledRasterRecentFiles', JSON.stringify(list));
                if (dropped) sendClientLog('recent_files_quota_trimmed', { dropped, kept: list.length });
                return true;
            } catch (e) {
                const quota = e && (e.name === 'QuotaExceededError'
                    || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
                let oldest = -1;
                if (quota) {
                    for (let i = list.length - 1; i >= 0; i--) {
                        if (list[i] && list[i].data) { oldest = i; break; }
                    }
                    if (oldest < 0 && list.length > 1) oldest = list.length - 1;
                }
                if (oldest < 0) {
                    sendClientLog('recent_files_write_failed', {
                        name: e && e.name, message: e && e.message, entries: list.length, dropped
                    });
                    if (typeof this._toast === 'function') {
                        this._toast(quota
                            ? _t('Recent Files could not be updated: the storage this app keeps in the browser is full.')
                            : _t('Recent Files could not be updated.'), true, 8000);
                    }
                    return false;
                }
                list.splice(oldest, 1);
                dropped += 1;
            }
        }
    }

    // The list with the oldest kept copies dropped until the copies fit
    // the budget; path entries are never dropped here.
    _withinCopyBudget(list) {
        let used = 0, first = true;
        return list.filter(e => {
            if (!e || !e.data) return true;
            let size = 0;
            try { size = JSON.stringify(e.data).length; } catch (_) { return false; }
            if (!first && used + size > RECENT_COPY_BUDGET) return false;
            first = false;
            used += size;
            return true;
        });
    }

    // Make room in localStorage for another write: drop the oldest kept
    // copy from Recent Files. True when one went.
    pruneRecentCopies() {
        const list = this.getRecentFiles();
        for (let i = list.length - 1; i >= 0; i--) {
            if (!list[i] || !list[i].data) continue;
            const name = list[i].name;
            list.splice(i, 1);
            try {
                localStorage.setItem('ledRasterRecentFiles', JSON.stringify(list));
            } catch (e) {
                // Still too big to write back: take the whole list out.
                try { localStorage.removeItem('ledRasterRecentFiles'); } catch (_) { return false; }
                sendClientLog('recent_files_cleared_for_space', { entries: list.length + 1 });
                return true;
            }
            sendClientLog('recent_files_copy_dropped_for_space', { name });
            try { this.updateRecentFilesMenu(); } catch (_) { /* the list is still written */ }
            return true;
        }
        return false;
    }

    // A path as a key: one spelling per file (Windows paths and drive
    // letters are case-blind, and take either slash).
    _recentPathKey(path) {
        const p = String(path || '').replace(/\\/g, '/');
        return /^[a-z]:\//i.test(p) || p.startsWith('//') ? p.toLowerCase() : p;
    }

    recentFileKey(entry) {
        if (!entry) return '';
        return entry.path ? 'path:' + this._recentPathKey(entry.path) : 'name:' + (entry.name || '');
    }

    _recentScreenCount(projectData) {
        const layers = projectData && Array.isArray(projectData.layers) ? projectData.layers : [];
        return layers.filter(l => l && (l.type || 'screen') === 'screen').length;
    }

    // List the show at the top of Recent Files: by its path when the
    // file's path is known (no copy of the show is kept), else as a copy
    // under its name. Never throws, so a save or an open never fails on
    // its account.
    addToRecentFiles(projectData, opts = {}) {
        try {
            if (!projectData || !projectData.name) return false;
            const path = opts.path || null;
            const now = Date.now();
            const entry = path
                ? { name: projectData.name, path, timestamp: now,
                    screenCount: this._recentScreenCount(projectData) }
                : { name: projectData.name, timestamp: now, savedAt: now,
                    screenCount: this._recentScreenCount(projectData),
                    data: JSON.parse(JSON.stringify(projectData)) };
            const key = this.recentFileKey(entry);
            // The same file goes; so does a kept copy under the same name,
            // which this listing supersedes (an older copy of the same show
            // is what reopened stale).
            const rest = this.getRecentFiles().filter(f => this.recentFileKey(f) !== key
                && !(!f.path && f.name === entry.name));
            rest.unshift(entry);
            const ok = this.saveRecentFiles(rest.slice(0, 20));
            this.updateRecentFilesMenu();
            return ok;
        } catch (e) {
            sendClientLog('recent_files_add_failed', { message: e && e.message });
            return false;
        }
    }

    // A reopened entry moves to the top as it is (a kept copy is not
    // re-copied, so its date stays the date of the copy).
    touchRecentFile(key) {
        try {
            const list = this.getRecentFiles();
            const i = list.findIndex(f => this.recentFileKey(f) === key);
            if (i < 0) return false;
            const [entry] = list.splice(i, 1);
            entry.timestamp = Date.now();
            list.unshift(entry);
            const ok = this.saveRecentFiles(list);
            this.updateRecentFilesMenu();
            return ok;
        } catch (e) {
            sendClientLog('recent_files_touch_failed', { message: e && e.message });
            return false;
        }
    }

    removeRecentFile(key) {
        try {
            const list = this.getRecentFiles().filter(f => this.recentFileKey(f) !== key);
            const ok = this.saveRecentFiles(list);
            this.updateRecentFilesMenu();
            return ok;
        } catch (e) {
            return false;
        }
    }

    // What a row says: the file's name when the path is known, else the
    // show's name; under it the date and the screen count.
    recentFileLabel(entry) {
        if (entry && entry.path) {
            const base = String(entry.path).split(/[\\/]/).pop() || entry.path;
            return base.replace(/\.json$/i, '');
        }
        return (entry && entry.name) || _t('Untitled');
    }

    // The labels of a whole list: two files of one name (two folders)
    // each say their folder too, "Show A (Tour)" and "Show A (Backup)".
    recentFileLabels(list) {
        const labels = (list || []).map(e => this.recentFileLabel(e));
        const counts = {};
        labels.forEach(l => { counts[l] = (counts[l] || 0) + 1; });
        return labels.map((l, i) => {
            const e = list[i];
            if (counts[l] < 2 || !e || !e.path) return l;
            const parts = String(e.path).split(/[\\/]/).filter(Boolean);
            return parts.length >= 2 ? `${l} (${parts[parts.length - 2]})` : l;
        });
    }

    recentFileDetail(entry) {
        const date = new Date(entry.timestamp);
        const dateStr = isNaN(date.getTime()) ? ''
            : date.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
        let n = entry.screenCount;
        if (typeof n !== 'number') {
            n = entry.data ? this._recentScreenCount(entry.data) : (entry.layerCount || 0);
        }
        const screens = _tn('{n} screen', '{n} screens', n);
        return dateStr ? `${dateStr} · ${screens}` : screens;
    }

    updateRecentFilesMenu() {
        // The start page shows the same list (app-start-page.js).
        if (typeof this.renderStartPageRecent === 'function') this.renderStartPageRecent();
        const list = document.getElementById('recent-files-list');
        const divider = document.getElementById('recent-files-divider');
        if (!list) return;
        list.innerHTML = '';
        const recent = this.getRecentFiles();
        if (recent.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'recent-files-empty';
            empty.textContent = _t('No recent files');
            list.appendChild(empty);
            if (divider) divider.style.display = 'none';
            return;
        }
        if (divider) divider.style.display = '';
        const labels = this.recentFileLabels(recent);
        recent.forEach((file, idx) => {
            const item = document.createElement('div');
            item.className = 'menu-option';
            item.setAttribute('data-action', `recent-file-${idx}`);
            if (file.path) item.title = file.path;
            item.innerHTML = `<div class="recent-file-item"><span class="recent-file-name">${this.escapeHtml(labels[idx])}</span><span class="recent-file-date">${this.escapeHtml(this.recentFileDetail(file))}</span></div>`;
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                // Hide all menus
                document.querySelectorAll('.menu-dropdown').forEach(m => m.style.display = 'none');
                document.querySelectorAll('#menu-bar .menu-item').forEach(m => m.classList.remove('active'));
                this.loadRecentFile(idx);
            });
            list.appendChild(item);
        });
    }

    // The one escapeHtml on the prototype (a second, in app-presets.js, was
    // silently overwritten by this one). Escapes quotes too, so it is safe
    // inside an attribute value as well as in text.
    escapeHtml(s) {
        if (s == null) return '';
        return String(s).replace(/[&<>"']/g, ch => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
        ));
    }

    // Open entry `idx`. An entry with a path reads the file from disk;
    // one without opens the copy it kept and says so. Both open through
    // _openProjectData, File > Open's own path. Resolves true when the
    // show opened.
    async loadRecentFile(idx) {
        const recent = this.getRecentFiles();
        if (idx < 0 || idx >= recent.length) return false;
        // Unsaved work is asked about first, as File > Open and New do.
        if (!(await this.confirmUnsavedChanges('open'))) return false;
        return this.openRecentFile(recent[idx]);
    }

    // ...with nothing left to ask.
    async openRecentFile(file) {
        if (file && file.path) {
            sendClientLog('recent_file_open', { path: file.path });
            return this.openProjectFromPath(file.path, { source: 'recent' });
        }
        if (!file || !file.data) {
            this._toast(_t('This Recent Files entry has no copy of the show to open.'), true, 6000);
            return false;
        }
        const when = new Date(file.savedAt || file.timestamp);
        const whenStr = isNaN(when.getTime()) ? ''
            : when.toLocaleString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
        sendClientLog('recent_file_open_copy', { name: file.name, savedAt: file.savedAt || file.timestamp || null });
        const opened = await this._openProjectData(JSON.parse(JSON.stringify(file.data)),
            { source: 'recent', recentKey: this.recentFileKey(file) });
        if (opened && typeof this._toast === 'function') {
            this._toast(whenStr
                ? _t('This is the copy of {name} kept in Recent Files from {when}, not the file itself. Use File > Open to open the file.', { name: file.name, when: whenStr })
                : _t('This is the copy of {name} kept in Recent Files from an earlier session, not the file itself. Use File > Open to open the file.', { name: file.name }), false, 9000);
        }
        return opened;
    }

    // A listed file that is no longer on disk: say so, and offer to take
    // it off the list. Never opens anything in its place. Resolves true
    // when the entry was removed.
    recentFileMissing(path) {
        const key = this.recentFileKey({ path });
        const listed = this.getRecentFiles().some(f => this.recentFileKey(f) === key);
        const name = this.recentFileLabel({ path });
        const modal = document.createElement('div');
        modal.id = 'recent-missing-modal';
        modal.className = 'modal';
        modal.style.display = 'block';
        modal.innerHTML = `<div class="modal-content recent-missing-content">
            <h2>${_h('File not found')}</h2>
            <p class="recent-missing-text"></p>
            <div class="recent-missing-path"></div>
            <div class="recent-missing-buttons"></div>
        </div>`;
        modal.querySelector('.recent-missing-text').textContent =
            _t('{name} is no longer where it was saved. It may have been moved, renamed or deleted.', { name })
            + (listed ? ` ${_t('Remove it from Recent Files?')}` : '');
        modal.querySelector('.recent-missing-path').textContent = path;
        const buttons = modal.querySelector('.recent-missing-buttons');
        return new Promise(resolve => {
            const done = (remove) => {
                document.removeEventListener('keydown', onKey, true);
                modal.remove();
                if (remove) this.removeRecentFile(key);
                sendClientLog('recent_file_missing_answered', { path, removed: !!remove });
                resolve(!!remove);
            };
            const onKey = (e) => {
                if (e.key === 'Escape' && !escapeCovered(modal, e)) {
                    e.preventDefault(); e.stopPropagation(); done(false);
                }
            };
            const button = (label, primary, remove) => {
                const b = document.createElement('button');
                b.className = primary ? 'btn btn-primary' : 'btn';
                b.textContent = label;
                b.addEventListener('click', () => done(remove));
                buttons.appendChild(b);
                return b;
            };
            if (listed) {
                button(_t('Keep in list'), false, false);
                button(_t('Remove'), true, true).id = 'recent-missing-remove';
            } else {
                button(_t('OK'), true, false);
            }
            document.addEventListener('keydown', onKey, true);
            document.body.appendChild(modal);
        });
    }

    // ── End Recent Files ─────────────────────────────────────────
}

for (const k of Object.getOwnPropertyNames(_LogsRecent.prototype)) {
    if (k !== 'constructor') {
        Object.defineProperty(LEDRasterApp.prototype, k,
            Object.getOwnPropertyDescriptor(_LogsRecent.prototype, k));
    }
}
