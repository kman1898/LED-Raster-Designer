// paper-fonts: the fonts Japanese, Chinese and Korean paper is measured and
// drawn with, from the app's own server (static/fonts, the files pdf_fonts.py
// sets the PDF in). A classic script; its global is lrdPaperFonts.
//
//   await lrdPaperFonts.ready(lang, project, ...)   the faces a paper in LANG
//                                 with these names on it needs, fetched
//   lrdPaperFonts.on(lang, build)  BUILD run, from end to end, with them in
//                                 force
//   lrdPaperFonts.list()          the faces in force as the end of a font
//                                 list: ', "LRD Noto Sans JP"', or ''
//
// ENGLISH PAPER FETCHES NOTHING and its fonts read as they always did: a face
// is fetched only for a language, or a name on the show, written in it. The
// faces stand after the font a text asks for, so they set only the characters
// that one lacks, and a build outside on() never sees them: the screen is
// drawn as before. One that cannot be fetched is logged and left out; the
// browser's own fonts stand in.
(function (root) {
    'use strict';
    const FACES = {
        'ja': { family: 'LRD Noto Sans JP', file: 'NotoSansJP' },
        'zh-CN': { family: 'LRD Noto Sans SC', file: 'NotoSansSC' },
        'ko': { family: 'LRD Noto Sans KR', file: 'NotoSansKR' },
    };
    const CODES = Object.keys(FACES);
    // (pdf_fonts.py order() reads a show's names the same way)
    const KANA = /[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/;
    const HANGUL = /[\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7ff]/;
    const ASIAN = /[\u1100-\u11ff\u2e80-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\ufe30-\ufe4f\uff01-\uffef\u{20000}-\u{3ffff}]/gu;
    const MAYBE = /[\u1100-\uffff]/;        // quick: nothing below is Asian

    // Every Asian character of these texts: strings, and the strings in lists
    // and plain objects. The page keeps things of its own on the open show
    // (keys that start with "_", a picture as its <img>): none of them is the
    // show's, and an element leads on to the whole page.
    function letters(things) {
        const found = new Set(), seen = new Set();
        const plain = (v) => Array.isArray(v) || [Object.prototype, null].includes(Object.getPrototypeOf(v));
        const see = (v) => {
            if (typeof v === 'string') {
                if (MAYBE.test(v)) for (const c of v.match(ASIAN) || []) found.add(c);
            } else if (v && typeof v === 'object' && !seen.has(v) && plain(v)) {
                seen.add(v);
                for (const k of Object.keys(v)) if (k[0] !== '_') see(v[k]);
            }
        };
        things.forEach(see);
        return found;
    }

    // The characters of a language's own writing, by the encoding made for it.
    const written = new Map();
    function used(encoding) {
        if (!written.has(encoding)) {
            const bytes = [];
            for (let a = 0x81; a <= 0xfe; a++) {
                if (encoding === 'shift_jis' && a >= 0xa0 && a <= 0xdf) continue;
                for (let b = 0x40; b <= 0xfe; b++) if (b !== 0x7f) bytes.push(a, b);
            }
            written.set(encoding, new Set(new TextDecoder(encoding).decode(new Uint8Array(bytes))));
        }
        return written.get(encoding);
    }
    const HAS = {
        'ja': (c) => KANA.test(c) || (!HANGUL.test(c) && (c > '\uff00' && c < '\uffef' || used('shift_jis').has(c))),
        'zh-CN': (c) => !HANGUL.test(c) && c.length === 1,
        'ko': (c) => HANGUL.test(c) || KANA.test(c) || used('euc-kr').has(c),
    };

    function order(lang, chars) {
        const page = root.lrdI18n.page();
        const first = [lang, page].filter(c => CODES.includes(c));
        if (!first.length && chars.size) {
            const all = [...chars];
            first.push(...(all.some(c => KANA.test(c)) ? ['ja'] : all.some(c => HANGUL.test(c)) ? ['ko']
                : all.every(HAS.ja) ? [] : ['zh-CN']));
        }
        return [...new Set([...first, ...CODES])];
    }

    // The faces these characters need, in the order they are looked in.
    function needed(lang, chars) {
        const list = order(lang, chars), out = [];
        let left = [...chars];
        for (const code of list) {
            const rest = left.filter(c => !HAS[code](c));
            if (code === lang || rest.length < left.length) out.push(code);
            left = rest;
        }
        // (a character none of them is known to have: any of them may)
        return left.length ? list : out;
    }

    // A face of the app's, both weights, fetched once: true when it is here.
    const fetched = new Map();
    function load(code) {
        if (!fetched.has(code)) {
            const { family, file } = FACES[code];
            const one = (weight, name) => {
                const face = new FontFace(family, `url("/static/fonts/${file}-${name}.ttf")`, { weight });
                return face.load().then(() => { document.fonts.add(face); });
            };
            fetched.set(code, Promise.all([one('400', 'Regular'), one('700', 'Bold')]).then(() => true, (err) => {
                fetched.delete(code);
                if (typeof sendClientLog === 'function') {
                    sendClientLog('paper_font_failed', { file, error: String((err && err.message) || err) },
                        { area: 'binder', level: 'warn', msg: `The font ${file} could not be read: paper is drawn with this computer's own` });
                }
                return false;
            }));
        }
        return fetched.get(code);
    }

    const papers = new Map();       // a paper's language: its faces
    let now = '';

    async function ready(lang, ...things) {
        const code = lang || root.lrdI18n.page();
        const want = needed(code, letters(things));
        const here = await Promise.all(want.map(load));
        papers.set(code, want.filter((c, i) => here[i]).map(c => `, "${FACES[c].family}"`).join(''));
    }

    // In force until the call it gives back is made.
    function use(lang) {
        const before = now;
        now = papers.get(lang || root.lrdI18n.page()) || '';
        return () => { now = before; };
    }
    function on(lang, build) {
        const done = use(lang);
        try {
            return build();
        } finally {
            done();
        }
    }

    root.lrdPaperFonts = { ready, on, use, needed: (lang, ...things) => needed(lang || root.lrdI18n.page(), letters(things)),
                           list: () => now, FACES };
})(typeof globalThis !== 'undefined' ? globalThis : self);
