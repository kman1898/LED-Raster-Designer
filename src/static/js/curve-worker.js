// curve-worker: the Curve's calculator, off the page's thread. A module
// worker (app-curve.js starts it): each message is { id, input, lang } for
// curve-math.js screenCurve, and the answer goes back as { id, out }, or
// { id, error } when the math threw. The page never waits on it: a wall of
// forty panels and four lit sizes takes a second or two to fit.
// The answer holds sentences: `lang` is the page's language, whose texts
// are fetched once, here (i18n.js gives a worker its _t too).
import './i18n.js';
import { screenCurve } from './curve-math.js';

self.onmessage = async (event) => {
    const { id, input, lang } = event.data || {};
    await lrdI18n.ready(lang);
    try {
        self.postMessage({ id, out: lrdI18n.within(lang, () => screenCurve(input)) });
    } catch (err) {
        self.postMessage({ id, error: String((err && err.message) || err) });
    }
};
