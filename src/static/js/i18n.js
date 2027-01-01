// i18n: the app's languages, on the page. A classic script, loaded ahead of
// every other one, so each script and module has these as globals:
//
//   _t('Export PNG')                          a text
//   _t('Move {name} to {place}', { name, place })     with values in it
//   _h('Move {name} here', { name })          the same for innerHTML: text and
//                                             values escaped, <b> kept
//   _tn('{n} page', '{n} pages', n)           a plural; more values last
//   _tc('Open', 'verb')                       a word two languages split
//   _tk('Whole binder')                       a text kept in a constant:
//                                             English, for _t() to translate
//                                             where it is shown
//   _tList(['A', 'B', 'C'])                   "A, B and C"
//   _tError(data, 'Could not save')           a server's error, for display
//   _tErrors(data, 'warnings')                a list of a server's texts
//   _tKeys('Ctrl+Shift+Z')                    a printed key
//   lrdI18n.names(_t('Press {Fit}.'))         a sentence that names the app's
//                                             own buttons, each as it reads
//
// THE ENGLISH TEXT IS THE KEY (src/i18n.py): in English each gives back the
// very text it was given, and a text a language lacks shows in English.
//
// Never through these: what a person typed, model and connector names,
// file formats, and any value that is stored or compared. A default name
// the app makes ("Screen1") is stored, so it stays English too.
//
// THE BINDER'S LANGUAGE (lrdI18n.within): the paperwork can print in
// another language than the app's. within(code, build) runs a build that is
// synchronous from end to end with that language in force and puts the
// page's back before it returns, so nothing on the page can ever be drawn
// in the wrong one: no other code runs while it is in force. It refuses a
// build that returns a promise. What is fetched is fetched before
// (lrdI18n.ready). Text kept from one draw to the next is dropped as the
// language changes hands (lrdI18n.onSwitch).
//
// A text at the top of a module, outside every function, is read once as
// the page loads, in the page's language, and would print so in the
// binder: mark it with _tk there and call _t where it is shown.
(function (root) {
    'use strict';
    const PRETEND = 'qps';
    const PLURAL_SEP = ' || ', CONTEXT_SEP = ' @@ ';
    // (a key without the meaning at its end; the one of a name inside a
    // sentence, {New @@ a language}, stays)
    const textOf = (key) => key.replace(/ @@ [^{}]*$/, '');
    const settings = root.LRD_LANG || { lang: 'en', offered: [] };
    const page = settings.lang || 'en';

    // One language in force: its texts by their English (null in English),
    // its plural rule.
    const loaded = new Map([['en', { code: 'en', texts: null, rule: null }]]);
    const pretending = { code: PRETEND, texts: null, rule: null, known: null };
    let now = loaded.get('en');
    let shown = false;              // the page's own scripts have started
    const switches = [];
    // For the pretend language's tests: texts asked for that the source
    // list lacks, and texts read before the app started.
    const seen = { unlisted: new Set(), early: new Set() };

    function add(code, texts) {
        if (code === PRETEND) {
            pretending.known = new Set(texts);
            loaded.set(code, pretending);
        } else {
            loaded.set(code, { code, texts: new Map(Object.entries(texts || {})),
                               rule: new Intl.PluralRules(code) });
        }
        // (the page's own language, from the script after this one)
        if (code === page && now.code === 'en') now = loaded.get(code);
    }

    // i18n.py pretend(), the same.
    const MARK = /\{[^{}]+\}|<\/?(?:\d+|b|strong|i|em|kbd|code|br|sub|sup|small|span|a|u)\s*\/?>/g;
    const FROM = 'aeiouAEOUnc', TO = 'áéíöüÅÉØÜñç';
    const accent = (s) => s.replace(/[aeiouAEOUnc]/g, c => TO[FROM.indexOf(c)]);
    function pretend(text) {
        let out = '', pos = 0;
        for (const m of text.matchAll(MARK)) {
            out += accent(text.slice(pos, m.index)) + m[0];
            pos = m.index + m[0].length;
        }
        out += accent(text.slice(pos));
        const pad = Math.max(1, Math.ceil(text.replace(MARK, '').length * 2 / 5));
        const tail = [];
        for (let i = 0; i < pad; i += 6) tail.push('~'.repeat(Math.min(6, pad - i)));
        return `«${out} ${tail.join(' ')}»`;
    }

    function fill(text, values) {
        return text.replace(/\{([A-Za-z_]\w*)\}/g, (m, k) => (k in values ? String(values[k]) : m));
    }

    function look(key, english) {
        if (now === pretending) {
            if (!shown) seen.early.add(key);
            if (pretending.known && !pretending.known.has(key)) seen.unlisted.add(key);
            return pretend(english);
        }
        const hit = now.texts.get(key);
        return typeof hit === 'string' && hit ? hit : english;
    }

    // THE LOG IS IN ENGLISH (sendClientLog, helpers.js). A refusal reaches it
    // as the sentence the reader got, so the last texts made in another
    // language are kept with what they were made from: toEnglish(text) says
    // one again, also where two were put together.
    const made = new Map(), MADE = 1500;
    function keep(out, text, values) {
        if (now.texts === null && now !== pretending) return out;
        made.delete(out);
        made.set(out, { text, values });
        if (made.size > MADE) made.delete(made.keys().next().value);
        return out;
    }
    // (what the page came with, a button's words, by its translation)
    let template = null;
    function fromTemplate(text) {
        if (page === 'en' || !loaded.has(page)) return undefined;
        if (!template) {
            const words = loaded.get(page);
            const whole = (words === pretending ? [...words.known] : [...words.texts.keys()])
                .filter(k => !k.includes(PLURAL_SEP));
            template = new Map(whole.map(k => [k, { text: textOf(k) }])
                .map(([k, hit]) => [words === pretending ? pretend(hit.text) : words.texts.get(k), hit]));
        }
        return template.get(text);
    }
    function toEnglish(text, deep = 0) {
        if (page === 'en' && !made.size || typeof text !== 'string' || !text || deep > 4) return text;
        const hit = made.get(text) || fromTemplate(text);
        if (hit) {
            const values = {};
            for (const k of Object.keys(hit.values || {})) values[k] = toEnglish(hit.values[k], deep + 1);
            return hit.values ? fill(hit.text, values) : hit.text;
        }
        if (deep) return text;
        let out = text;
        for (const s of [...made.keys()].filter(s => s.length > 5 && text.includes(s)).sort((a, b) => b.length - a.length)) {
            if (out.includes(s)) out = out.split(s).join(toEnglish(s, 1));
        }
        return out;
    }

    // (English is the quick way out: the canvas asks on every draw)
    function _t(text, values) {
        if (now.code === 'en' || !text) return values ? fill(text, values) : text;
        const s = look(text, text);
        return keep(values ? fill(s, values) : s, text, values);
    }

    // For markup: a translation may hold a quote or an ampersand as well as
    // a name may. The tags written in the text itself (<b>, <br>) stand.
    const escape = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;')
        .replace(/</g, '&lt;').replace(/>/g, '&gt;');
    function _h(text, values) {
        const s = escape(_t(text)).replace(/&lt;(\/?(?:b|strong|i|em|kbd|code|br|sub|sup|small))&gt;/g, '<$1>');
        if (!values) return s;
        const safe = {};
        for (const k of Object.keys(values)) safe[k] = escape(values[k]);
        return fill(s, safe);
    }

    function _tc(text, context, values) {
        if (now.code === 'en') return values ? fill(text, values) : text;
        const s = look(text + CONTEXT_SEP + context, text);
        return keep(values ? fill(s, values) : s, text, values);
    }

    function _tn(one, other, n, values) {
        const english = Number(n) === 1 ? one : other;
        let s = english;
        if (now === pretending) s = look(one + PLURAL_SEP + other, english);
        else if (now.texts) {
            const hit = now.texts.get(one + PLURAL_SEP + other);
            const form = hit && typeof hit === 'object' && (hit[now.rule.select(Math.abs(Number(n)) || 0)] || hit.other);
            if (form && typeof form === 'string') s = form;
        }
        const all = values ? { n, ...values } : { n };
        return keep(fill(s, all), english, all);
    }

    const _tk = (text) => text;

    // THE APP'S OWN WORDS IN A SENTENCE (the guides, What's New): {Auto},
    // {+ Box}, {Top @@ view}, a name in braces that no value has filled. Each
    // is said as its button, tab or menu says it. A button's "+ " and an
    // item's "…" or ":" may be left out: {Show Logs} is 'Show Logs…'.
    const NAMES = /\{([^{}]+?)(?: @@ ([^{}]+))?\}/g;
    const AROUND = [['', ''], ['+ ', ''], ['', '…'], ['+ ', '…'], ['', ':']];
    function name(whole, word, context) {
        if (now.code === 'en') return word;
        const has = (key) => (now === pretending ? !pretending.known || pretending.known.has(key) : now.texts.has(key));
        const at = context ? null : AROUND.find(([before, after]) => has(before + word + after));
        if (context || !at) return context ? _tc(word, context) : look(word, word);
        if (now === pretending) return pretend(word);
        const s = look(at[0] + word + at[1], word);
        return (at[0] ? s.replace(/^[+＋]\s*/, '') : s).replace(at[1] ? /\s*(?:…|\.\.\.|[:：])$/ : /$^/, '');
    }
    function names(text) {
        if (!text || !text.includes('{')) return text;
        const out = text.replace(NAMES, name);
        return keep(out, toEnglish(text, 1).replace(NAMES, '$1'), null);
    }

    // Names in a sentence, each as it is.
    const lists = new Map();
    function _tList(items) {
        const all = items.map(String);
        const english = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
        if (now.texts) {
            if (!lists.has(now.code)) lists.set(now.code, new Intl.ListFormat(now.code, { type: 'conjunction' }));
            return keep(lists.get(now.code).format(all), english(all.map(s => toEnglish(s, 1))));
        }
        return english(all);
    }

    // An error the server answered with, data.error (or another field of the
    // answer, `key`): from its parts where it came with them (i18n.py say),
    // else the sentence it sent, translated where the list has it whole.
    // `otherwise`: for an answer with no such text.
    function said(p) {
        const values = {};
        const one = (v) => (v && typeof v === 'object' && typeof v.text === 'string' ? said(v) : v);
        // (i18n.py chain: whole texts one after another)
        if (Array.isArray(p.chain)) return p.chain.map(one).join('');
        for (const k of Object.keys(p.values || {})) {
            const v = p.values[k];
            values[k] = Array.isArray(v) ? _tList(v.map(one)) : one(v);
        }
        // (values alone, "{n} {color}": nothing to look up)
        if (!/\p{L}/u.test(p.text.replace(/\{\w+\}/g, ''))) return fill(p.text, values);
        return typeof p.other === 'string' ? _tn(p.text, p.other, values.n, values) : _t(p.text, values);
    }
    function _tError(data, otherwise, key = 'error') {
        const d = data || {}, parts = d[`${key}_said`];
        if (parts && typeof parts.text === 'string') return said(parts);
        return typeof d[key] === 'string' && d[key] ? _t(d[key]) : (otherwise || '');
    }

    // A list of the server's texts, each as _tError has one.
    function _tErrors(data, key) {
        const all = (data || {})[key], parts = (data || {})[`${key}_said`] || [];
        return Array.isArray(all) ? all.map((text, i) => _tError({ text, text_said: parts[i] }, '', 'text')) : [];
    }

    // The keys as a keyboard prints them, "Ctrl+Shift+Z": the letters stay.
    const KEY_NAMES = new Set([_tk('Ctrl'), _tk('Cmd'), _tk('Alt'), _tk('Option'), _tk('Shift'), _tk('Tab'), _tk('Esc'),
                               _tk('Del'), _tk('Enter'), _tk('Backspace'), _tk('Click'), _tk('Space'), _tk('Control'), _tk('Win'),
                               _tk('Page Up'), _tk('Page Down')]);
    // (words that mean something else away from a keyboard)
    const KEY_WORDS = new Map([['Up', () => _tc('Up', 'key')], ['Down', () => _tc('Down', 'key')], ['Left', () => _tc('Left', 'key')],
                               ['Right', () => _tc('Right', 'key')], ['Home', () => _tc('Home', 'key')], ['End', () => _tc('End', 'key')],
                               ['Insert', () => _tc('Insert', 'key')], ['Delete', () => _tc('Delete', 'key')]]);
    function _tKeys(keys) {
        if (now.code === 'en' || !keys) return keys;
        return String(keys).split('+').map(k => (KEY_WORDS.has(k) ? KEY_WORDS.get(k)() : KEY_NAMES.has(k) ? _t(k) : k)).join('+');
    }

    // LINES IN TEXT WITHOUT SPACES. Japanese and Chinese run on with none, so
    // what is wrapped by hand (the binder) breaks between their characters
    // too: never before a closing mark or a small kana, never after an
    // opening one, never between a figure and what it counts. A word of up
    // to four characters (数量, 長さなし) stays whole, and a longer one never
    // leaves one character alone. Latin words stay whole, and Korean wraps
    // at its spaces. Text with none of these characters comes back as it
    // went in.
    //   pieces('電源ケーブル')      one word as the parts a line may end at
    //   breaks(words)              a sentence's words, each in its parts
    //   join(line, word)           a word of breaks() put on a line
    //   joinLines(lines)           lines put back on one
    const WIDE = /[\u2e80-\u312f\u3190-\u9fff\uf900-\ufaff\ufe30-\ufe4f\uff01-\uff9f\uffe0-\uffe6\u{20000}-\u{3ffff}]/u;
    const NO_START = new Set('、。，．・：；？！）」』】〕〉》］｝ー々…‥％゛゜ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ,.;:!?)]}%·');
    const NO_END = new Set('（「『【〔〈《［｛([{');
    const POINT = /[\u3000-\u3004\u3008-\u301f\u30fb\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/;
    const TIGHT = '\u0001';       // no space before this part
    function pieces(word) {
        if (!WIDE.test(word)) return [word];
        const chars = [...word], letter = chars.map(c => WIDE.test(c) && !POINT.test(c));
        // inside a word: too short to end a line in, or one character left alone
        const held = (i) => {
            if (!letter[i - 1] || !letter[i]) return false;
            let a = i, b = i;
            while (a > 0 && letter[a - 1]) a--;
            while (b < chars.length && letter[b]) b++;
            return b - a <= 4 || i - a < 2 || b - i < 2;
        };
        // (the 1 of a name, TRUE1, counts nothing)
        const figure = (i) => /(^|[^A-Za-z\d.,])[\d.,]*\d$/.test(chars.slice(0, i).join(''));
        const out = [];
        let last = '';
        chars.forEach((ch, i) => {
            if (last && (WIDE.test(last) || WIDE.test(ch)) && !NO_START.has(ch) && !NO_END.has(last)
                && !/\s/.test(ch) && !figure(i) && !held(i)) out.push(ch);
            else if (last) out[out.length - 1] += ch;
            else out.push(ch);
            last = ch;
        });
        return out;
    }
    const breaks = (words) => (words.some(w => WIDE.test(w))
        ? words.flatMap(w => pieces(w).map((p, i) => (i ? TIGHT + p : p))) : words);
    function join(line, word) {
        const tight = word[0] === TIGHT, w = tight ? word.slice(1) : word;
        return !line ? w : tight ? line + w : `${line} ${w}`;
    }
    const joinLines = (lines) => lines.reduce((all, l) => (!all ? l
        : WIDE.test(all[all.length - 1]) && WIDE.test(l[0] || '') ? all + l : `${all} ${l}`), '');

    // BUILD run with CODE in force (see the top). A language not fetched
    // yet is English: ready() first.
    function within(code, build) {
        const next = !code ? now : loaded.get(code) || loaded.get('en');
        if (next === now) return build();
        const before = now;
        const hand = (to) => {
            now = to;
            for (const fn of switches) { try { fn(to.code); } catch (_) { /* its cache is its own */ } }
        };
        hand(next);
        let out;
        try {
            out = build();
        } finally {
            hand(before);
        }
        if (out && typeof out.then === 'function') {
            throw new Error('lrdI18n.within runs a build that finishes at once; this one returned a promise');
        }
        return out;
    }

    // BUILD run in English whatever is in force: a word that is stored,
    // compared, keyed on or logged, made by code that also shows it (a pull
    // sheet row's type). Nothing shown, and nothing that keeps text.
    function english(build) {
        const before = now;
        now = loaded.get('en');
        try {
            return build();
        } finally {
            now = before;
        }
    }

    // A language's texts fetched, for within(): true once they are here.
    async function ready(code) {
        if (!code || loaded.has(code)) return true;
        try {
            const r = await fetch(`/api/language/${encodeURIComponent(code)}`);
            if (!r.ok) return false;
            add(code, await r.json());
            return true;
        } catch (_) {
            return false;
        }
    }

    // The page in another language: kept in this browser, then the page
    // again. Resolves false, with nothing changed, where it could not be.
    async function choose(code) {
        const r = await fetch('/api/language', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lang: code }),
        }).catch(() => null);
        return !!(r && r.ok);
    }

    root.lrdI18n = {
        add, within, english, toEnglish, ready, choose, names,
        page: () => page,                       // the page's language
        lang: () => now.code,                   // the one in force, for a cache's key
        offered: () => settings.offered || [],
        // for toLocaleDateString: a date the app writes, as the language in
        // force has it; in English as the computer has it
        dateLocale: () => (now.code === 'en' ? undefined : now.code),
        onSwitch: (fn) => { switches.push(fn); },
        pieces, breaks, join, joinLines,        // lines in text without spaces
        seen, pretend,
    };
    Object.assign(root, { _t, _h, _tn, _tc, _tk, _tList, _tError, _tErrors, _tKeys });

    if (root.document && root.document.addEventListener) {
        root.document.addEventListener('DOMContentLoaded', () => { shown = true; });
    }
})(typeof window !== 'undefined' ? window : globalThis);
