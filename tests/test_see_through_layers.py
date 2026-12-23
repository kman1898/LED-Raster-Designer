"""An image or a text layer covers the writing under it only where it is solid.

canvas.js draws every screen's writing (name plates, sizes, corner readouts,
Cabinet IDs, the data and power runs) after every cabinet, in the label pass.
An image or text layer over a screen used to cut that writing off at the edge
of its whole box, as if the box were solid: a logo with a clear background
sliced the names of the screens it touched, though the cabinets showed right
through it. Now such a layer is painted over the writing at its own place in
the order, so the writing shows wherever the layer is see-through and is
covered where it is solid, the same as the cabinets.

Most tests here compare the frame with the picture it has to be: the same
show drawn without the layer, and the layer then painted once on top by the
renderer's own painter. The two must match pixel for pixel, which also proves
that the layer is painted once, at its own strength.

The shows are SYNTHETIC (test_screen_groups_canvas's helpers) and the images
are made in the page.

Run locally:
    python -m pytest tests/test_see_through_layers.py -v -p no:cacheprovider --browser chromium
"""

import os
import sys
import xml.etree.ElementTree as ET

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'src'))

from conftest import open_app  # noqa: E402
from test_screen_groups_canvas import HELPERS_JS  # noqa: E402

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

SVG = '{http://www.w3.org/2000/svg}'

# window.__st: the logo, the text layer, and one frame of a synthetic show on
# a canvas of its own. The logo is 200 x 200: clear on the left, solid green
# on the right from x = 100.
SETUP_JS = """async () => {
    const src = document.createElement('canvas');
    src.width = 200; src.height = 200;
    const g = src.getContext('2d');
    g.fillStyle = '#00ff00';
    g.fillRect(100, 0, 100, 200);
    const data = src.toDataURL('image/png');
    const img = new Image();
    await new Promise(k => { img.onload = k; img.src = data; });
    window.__st = {
        logo(opts) {
            return Object.assign({ id: 50, name: 'Logo', type: 'image', visible: true, canvas_id: 'c1',
                imageData: data, imageWidth: 200, imageHeight: 200, imageScale: 1,
                offset_x: 28, offset_y: 28, _imageObj: img }, opts || {});
        },
        text(opts) {
            return Object.assign({ id: 51, name: 'Note', type: 'text', visible: true, canvas_id: 'c1',
                offset_x: 20, offset_y: 60, textWidth: 220, textHeight: 130, fontSize: 40,
                textContent: 'WWWW', fontColor: '#00ff00', bgColor: '#ff00ff', bgOpacity: 0,
                showBorder: true, showOnPixelMap: true, showOnCabinetId: true, showOnDataFlow: true,
                showOnPower: true, showOnShowLook: true }, opts || {});
        },
        overlay(spec) { return spec.type === 'text' ? this.text(spec) : this.logo(spec); },
        screens(spec) {
            return spec.map(o => window.__gc.screen(Object.assign({ name: 'MMMMMMM', showLabelNameCabinet: true,
                showOffsetTL: true, showOffsetBR: true }, o)));
        },
        // Run fn(frame, r, read) with a w x h canvas in the renderer's
        // hands: frame() draws the show and gives its pixels.
        with(opts, fn) {
            const r = window.canvasRenderer;
            const o = Object.assign({ w: 640, h: 480, zoom: 1, panX: 0, panY: 0, live: false }, opts);
            return window.__gc.withProject(o.layers, o.groups || [], o.view || 'pixel-map', () => {
                const c = document.createElement('canvas');
                c.width = o.w; c.height = o.h;
                const keep = { canvas: r.canvas, ctx: r.ctx, exportMode: r.exportMode, stages: r.renderStages,
                               clear: r.exportTransparentBg, grid: r.showGrid };
                r.canvas = c;
                r.ctx = c.getContext('2d', { willReadFrequently: true });
                r.exportMode = !o.live;
                r.exportTransparentBg = false;
                r.showGrid = false;
                r.zoom = o.zoom; r.panX = o.panX; r.panY = o.panY;
                if (o.names) window.app.project.groupNameDisplay = o.names;
                const read = () => r.ctx.getImageData(0, 0, o.w, o.h).data;
                try {
                    return fn(() => { r.render(); return read(); }, r, read);
                } finally {
                    r.canvas = keep.canvas; r.ctx = keep.ctx; r.exportMode = keep.exportMode;
                    r.renderStages = keep.stages; r.exportTransparentBg = keep.clear; r.showGrid = keep.grid;
                }
            });
        },
        // `layer` painted on what the canvas holds, by the renderer's painter
        paint(r, layer) {
            const o = r.getLayerRenderOffset(layer);
            r.ctx.save();
            r.ctx.setTransform(r.zoom, 0, 0, r.zoom, r.panX, r.panY);
            r.ctx.translate(o.dx, o.dy);
            r.ctx.imageSmoothingEnabled = false;
            if (layer.type === 'text') r.renderTextLayer(layer);
            else r.renderImageLayer(layer);
            r.ctx.restore();
        },
        // the box of a screen's name plate, which only a live frame notes
        plate(r, layer) {
            const was = [r.exportMode, r.renderStages];
            r.exportMode = false; r.renderStages = null;
            r.render();
            const h = Object.assign({}, layer._screenNameHitRect);
            [r.exportMode, r.renderStages] = was;
            return h;
        },
        // how many pixels differ, and the first of them
        diff(a, b, w, inside) {
            let n = 0, worst = 0, first = null;
            for (let i = 0; i < a.length; i += 4) {
                const x = (i / 4) % w, y = Math.floor(i / 4 / w);
                if (inside && !inside(x, y)) continue;
                const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
                if (d > 1) { n++; if (!first) first = [x, y, [a[i], a[i + 1], a[i + 2]], [b[i], b[i + 1], b[i + 2]]]; }
                if (d > worst) worst = d;
            }
            return { n, worst, first };
        },
    };
}"""


@pytest.fixture(scope="module", autouse=True)
def _guard(server_project_guard):
    """Leave the shared server project the way this module found it."""


@pytest.fixture(scope="module")
def page(e2e_server, pw_browser):
    context = pw_browser.new_context(viewport={'width': 1500, 'height': 900})
    context.add_init_script(
        "try{localStorage.setItem('lrd_quickstart_disabled','1');}catch(e){}")
    pg = context.new_page()
    errors = []
    pg.on('pageerror', lambda err: errors.append(str(err)))
    open_app(pg, e2e_server)
    pg.evaluate(HELPERS_JS)
    pg.evaluate(SETUP_JS)
    yield pg
    assert errors == [], errors
    context.close()


# The frame against the picture it has to be: the show without the layer,
# with the layer painted once on top. `writing` counts the pixels the
# screens' writing has under the layer's box, so a case with nothing under
# the layer cannot pass by saying nothing.
STACK_JS = """([view, over, extra]) => {
    const st = window.__st;
    const screens = st.screens(extra.screens || [{ id: 1, columns: 2, rows: 2 }]);
    const layer = st.overlay(over);
    const groups = extra.group ? [window.__gc.group(screens)] : [];
    const w = 640;
    const o = Object.assign({ view, layers: screens.concat(layer), groups, w }, extra.opts || {});
    return st.with(o, (frame, r, read) => {
        const got = frame();
        layer.visible = false;
        const bare = frame();
        r._renderLayerWriting = () => {};
        r.renderLayerOffsets = () => {};
        let blank;
        try { blank = frame(); } finally { delete r._renderLayerWriting; delete r.renderLayerOffsets; }
        const p = r._layerTurnCorners(layer, r.getLayerBoundsInActiveView(layer));
        const xs = p.map(q => q.x * r.zoom + r.panX), ys = p.map(q => q.y * r.zoom + r.panY);
        const box = (x, y) => x > Math.min(...xs) && x < Math.max(...xs) && y > Math.min(...ys) && y < Math.max(...ys);
        const writing = st.diff(bare, blank, w, box).n;
        frame();
        layer.visible = true;
        st.paint(r, layer);
        return Object.assign(st.diff(got, read(), w), { writing });
    });
}"""


def stacks(page, view, over, **extra):
    out = page.evaluate(STACK_JS, [view, over, extra])
    assert out['writing'] > 150, f'too little writing under the layer to judge: {out}'
    assert out['n'] == 0, f'the layer does not lie over the writing the way it lies over the cabinets: {out}'


VIEWS = ['pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power', 'rigging']

LAYERS = {
    'clear': {},
    'opacity': {'imageOpacity': 40},
    'shadow': {'imageShadowEnabled': True, 'imageShadowDistance': 30, 'imageShadowAngle': 0,
               'imageShadowSize': 12},
    'faded shadow': {'imageOpacity': 50, 'imageShadowEnabled': True, 'imageShadowDistance': 30,
                     'imageShadowAngle': 0, 'imageShadowSize': 12},
    'turned': {'layerAngle': 30},
    'text': {'type': 'text'},
    'text on a half clear box': {'type': 'text', 'bgOpacity': 0.5},
    'turned text': {'type': 'text', 'layerAngle': 20},
}


@pytest.mark.parametrize('view', VIEWS)
def test_the_writing_shows_through_the_clear_part_on_every_tab(page, view):
    stacks(page, view, LAYERS['clear'])


@pytest.mark.parametrize('kind', list(LAYERS)[1:])
def test_every_kind_of_see_through_layer_lies_over_the_writing(page, kind):
    stacks(page, 'pixel-map', LAYERS[kind])


@pytest.mark.parametrize('view', ['data-flow', 'power'])
def test_a_text_layer_lies_over_the_runs(page, view):
    stacks(page, view, LAYERS['text on a half clear box'])


@pytest.mark.parametrize('names', ['group', 'screens', 'both'])
@pytest.mark.parametrize('view', ['pixel-map', 'data-flow', 'power'])
def test_a_groups_writing_shows_through(page, view, names):
    """A group's one label and its members' own names, over the seam of two
    screens, on the tabs that hold the names back until the crossing runs
    are drawn too."""
    stacks(page, view, {'offset_x': 60}, group=True, opts={'names': names}, screens=[
        {'id': 1, 'columns': 1, 'rows': 2, 'group_id': 'g1'},
        {'id': 2, 'columns': 1, 'rows': 2, 'group_id': 'g1', 'offset_x': 128}])


def test_show_look_places_and_a_zoom_between_whole_numbers(page):
    """The layer and the screen moved on Show Look, at a zoom where no edge
    lands on a whole pixel."""
    stacks(page, 'show-look', {'offset_x': 11, 'showOffsetX': 131, 'showOffsetY': 71},
           screens=[{'id': 1, 'columns': 2, 'rows': 2, 'showOffsetX': 101, 'showOffsetY': 43}],
           opts={'zoom': 1.37, 'panX': -33, 'panY': -21})


def test_the_name_shows_on_the_clear_half_and_not_on_the_solid_half(page):
    """In plain numbers: the name plate runs from under the logo's clear half
    to under its solid half."""
    out = page.evaluate("""() => {
        const st = window.__st;
        const layers = st.screens([{ id: 1, columns: 2, rows: 2 }]).concat(st.logo());
        return st.with({ layers }, (frame, r) => {
            const h = st.plate(r, layers[0]);
            const d = frame();
            const row = Math.round((h.y1 + h.y2) / 2);
            let black = 0, green = 0, total = 0;
            for (let x = Math.ceil(h.x1) + 2; x < h.x2 - 2; x++) {
                const i = (row * 640 + x) * 4;
                if (x < 128 && d[i] + d[i + 1] + d[i + 2] < 60) black++;
                if (x >= 128) { total++; if (d[i] === 0 && d[i + 1] === 255 && d[i + 2] === 0) green++; }
            }
            return { black, green, total, plate: [h.x1, h.x2] };
        });
    }""")
    assert out['black'] > 5, f'the name is cut off under the clear half: {out}'
    assert out['green'] == out['total'] > 10, f'the name is drawn over the solid half: {out}'


# A screen with writing, a logo at 40 % over it, and a later screen lying over
# both.
LATER = """
    const st = window.__st;
    const plain = { showLabelName: false, showLabelSizePx: false, showLabelInfo: false,
                    showOffsetTL: false, showOffsetBR: false, show_circle_with_x: false };
    const under = st.screens([{ id: 1, columns: 2, rows: 2 }])[0];
    const logo = st.logo({ imageOpacity: 40 });
    const red = { r: 200, g: 0, b: 0 };
    const top = st.screens([Object.assign({ id: 2, name: 'Top', columns: 2, rows: 1, offset_x: 97, offset_y: 90,
        cabinet_width: 90, cabinet_height: 90, color1: red, color2: red }, plain)])[0];
"""


def test_a_later_screen_still_covers_the_writing_and_the_image(page):
    out = page.evaluate("""() => {""" + LATER + """
        const layers = [under, logo, top];
        return st.with({ layers }, (frame) => {
            const inTop = (x, y) => x >= 97 && x < 277 && y >= 90 && y < 180;
            const got = frame();
            top.visible = false;
            const without = frame();              // the logo over the writing, no later screen
            top.visible = true;
            Object.assign(under, plain);
            const quiet = frame();                // no writing at all
            return { inside: st.diff(got, quiet, 640, inTop),
                     outside: st.diff(got, without, 640, (x, y) => !inTop(x, y)),
                     writing: st.diff(got, quiet, 640, (x, y) => !inTop(x, y)).n };
        });
    }""")
    assert out['writing'] > 150, out
    assert out['inside']['n'] == 0, f'writing shows through the later screen: {out}'
    assert out['outside']['n'] == 0, f'the later screen changed the picture around it: {out}'


@pytest.mark.parametrize('blank', [False, True])
@pytest.mark.parametrize('clear', [False, True])
@pytest.mark.parametrize('zoom', [1, 1.37])
def test_an_image_under_a_later_screen_is_painted_once(page, zoom, blank, clear):
    """The cabinets, the logo at 40 % and the later screen's cabinets, each
    painted once and in that order, by hand and by the frame: no seam, no
    second coat, the logo under the later screen's cabinets and still there
    behind a blank cabinet or see-through ones."""
    out = page.evaluate("""([zoom, blank, clear]) => {""" + LATER + """
        Object.assign(under, plain);
        top.panels[0].hidden = blank;
        top.transparentFill = clear;
        const layers = [under, logo, top];
        return st.with({ layers, zoom, panX: 7, panY: 5 }, (frame, r, read) => {
            const got = frame();
            logo.visible = top.visible = false;
            frame();
            logo.visible = top.visible = true;
            st.paint(r, logo);
            r.ctx.save();
            r.ctx.setTransform(r.zoom, 0, 0, r.zoom, r.panX, r.panY);
            r._activeRenderCanvas = window.app.project.canvases[0];
            try { top.panels.forEach(p => r.renderPanel(p, top)); } finally { r._activeRenderCanvas = null; }
            r.ctx.restore();
            return st.diff(got, read(), 640);
        });
    }""", [zoom, blank, clear])
    assert out['n'] == 0, out


def test_what_a_later_screen_hangs_outside_itself_stays_over_the_image(page):
    """A tag or bracket that hangs outside its screen: under the logo for the
    screen below it, over the logo for the screen above it."""
    out = page.evaluate("""() => {
        const st = window.__st;
        const bare = { showOffsetTL: false, showOffsetBR: false };
        const [under, top] = st.screens([Object.assign({ id: 1, columns: 2, rows: 2 }, bare),
                                         Object.assign({ id: 2, columns: 1, rows: 1, offset_x: 256 }, bare)]);
        const layers = [under, st.logo(), top];
        return st.with({ layers }, (frame, r) => {
            r._renderLayerWriting = function (layer) {
                this.ctx.fillStyle = layer === under ? '#ff00ff' : '#00ffff';
                if (layer === under) this.ctx.fillRect(40, 40, 170, 20);
                else this.ctx.fillRect(140, 80, 170, 20);
            };
            try {
                const d = frame();
                const at = (x, y) => Array.from(d.slice((y * 640 + x) * 4, (y * 640 + x) * 4 + 3));
                return { clear: at(60, 50), solid: at(160, 50), later: at(160, 90), beside: at(300, 90) };
            } finally { delete r._renderLayerWriting; }
        });
    }""")
    assert out == {'clear': [255, 0, 255], 'solid': [0, 255, 0],
                   'later': [0, 255, 255], 'beside': [0, 255, 255]}, out


def test_two_images_keep_their_order(page):
    """The lower logo, then the upper one over it, and the writing under
    both."""
    out = page.evaluate("""() => {
        const st = window.__st;
        const a = st.logo({ id: 50, imageOpacity: 60 });
        const b = st.logo({ id: 52, offset_x: 70, offset_y: 60, imageOpacity: 60 });
        const layers = st.screens([{ id: 1, columns: 2, rows: 2 }]).concat(a, b);
        return st.with({ layers }, (frame, r, read) => {
            const got = frame();
            a.visible = b.visible = false;
            frame();
            a.visible = b.visible = true;
            st.paint(r, a);
            st.paint(r, b);
            return st.diff(got, read(), 640);
        });
    }""")
    assert out['n'] == 0, out


def test_a_text_layer_hidden_on_this_tab_cuts_nothing(page):
    """Unchecked for a tab, a text layer draws nothing there; the screen's
    writing used to be cut off at its box all the same."""
    out = page.evaluate("""() => {
        const st = window.__st;
        const note = st.text({ showOnPixelMap: false });
        const layers = st.screens([{ id: 1, columns: 2, rows: 2 }]).concat(note);
        return st.with({ layers }, (frame) => {
            const got = frame();
            note.visible = false;
            return st.diff(got, frame(), 640);
        });
    }""")
    assert out['n'] == 0, out


@pytest.mark.parametrize('view', ['pixel-map', 'rigging'])
def test_the_lines_drawn_over_an_image_stay_over_it(page, view):
    """What is drawn over an image still is, once each: the dashed box of the
    selected screen and of the logo, the canvas's outline and the
    Header/Footer bars. With no writing in the show the frame is the plain
    order: cabinets, logo, then the lines."""
    out = page.evaluate("""(view) => {
        const st = window.__st, app = window.app;
        const screen = st.screens([{ id: 1, columns: 2, rows: 2, show_circle_with_x: false,
                                     riggingBars: [1, 1], riggingBarStarts: [0, 1] }])[0];
        const logo = st.logo({ offset_x: -60, offset_y: -40, imageScale: 1.5, imageOpacity: 70 });
        return st.with({ layers: [screen, logo], live: true, view, panX: 90, panY: 90, zoom: 1.37 }, (frame, r, read) => {
            app.currentLayer = logo;
            app.selectedLayerIds = new Set([1, 50]);
            r._renderLayerWriting = () => {};
            r.renderLayerOffsets = () => {};
            try {
                const got = frame();
                const hits = (r._riggingHits || []).length;
                // the plain order: with no image waiting for the label
                // pass, it is painted where it stands in the loop
                const real = r._planOverlays;
                if (real) r._planOverlays = () => new Map();
                let want;
                try { want = frame(); } finally { if (real) delete r._planOverlays; }
                logo.visible = false;
                const bare = frame();
                return Object.assign(st.diff(got, want, 640),
                    { logo: st.diff(want, bare, 640).n, hits: [hits, (r._riggingHits || []).length] });
            } finally {
                delete r._renderLayerWriting;
                delete r.renderLayerOffsets;
                app.currentLayer = null;
            }
        });
    }""", view)
    assert out['logo'] > 1000, out
    assert out['n'] == 0, out
    assert out['hits'][0] == out['hits'][1], f'the bars can be grabbed twice: {out}'


def test_the_pixel_grid_is_drawn_once_over_the_layer(page):
    """Zoomed in, the screen's pixel grid runs on through the logo, over its
    clear part and its solid part, one coat of it."""
    out = page.evaluate("""() => {
        const st = window.__st;
        const layers = st.screens([{ id: 1, columns: 2, rows: 2 }]).concat(st.logo({ offset_x: 28.5 }));
        return st.with({ layers, live: true, zoom: 12, panX: -1300, panY: -1300 }, (frame, r, read) => {
            const got = frame();
            r.renderPixelGrid = () => {};
            const none = frame();
            delete r.renderPixelGrid;
            r.ctx.save();
            r.ctx.setTransform(r.zoom, 0, 0, r.zoom, r.panX, r.panY);
            r._activeRenderCanvas = window.app.project.canvases[0];
            r.renderPixelGrid(layers[0]);
            r._activeRenderCanvas = null;
            r.ctx.restore();
            return Object.assign(st.diff(got, read(), 640), { grid: st.diff(got, none, 640).n });
        });
    }""")
    assert out['grid'] > 1000, out
    assert out['n'] == 0, out


def test_each_layer_is_drawn_once_a_frame(page):
    """No second drawing of the writing or of the logo, so a frame costs what
    it did."""
    out = page.evaluate("""() => {
        const st = window.__st;
        const layers = st.screens([{ id: 1, columns: 2, rows: 2 }, { id: 2, columns: 2, rows: 2, offset_x: 300 }])
            .concat(st.logo());
        return st.with({ layers }, (frame, r) => {
            const n = {};
            const names = ['renderImageLayer', 'renderLayerLabels', 'renderLayerOffsets', '_renderLayerWriting'];
            names.forEach(k => {
                const real = r[k];
                r[k] = function (...a) { n[k] = (n[k] || 0) + 1; return real.apply(this, a); };
            });
            try { frame(); } finally { names.forEach(k => { delete r[k]; }); }
            return n;
        });
    }""")
    assert out == {'renderImageLayer': 1, 'renderLayerLabels': 2, 'renderLayerOffsets': 2,
                   '_renderLayerWriting': 2}, out


# ── exports ─────────────────────────────────────────────────────────────

SVG_JS = """async (back) => {
    const st = window.__st, app = window.app;
    const layers = (back ? [st.logo({ id: 60, name: 'Backdrop', offset_x: 300 })] : [])
        .concat(st.screens([{ id: 1, name: 'WALL', columns: 2, rows: 2 }]), st.logo());
    const made = st.with({ layers }, (frame, r) => {
        const h = st.plate(r, layers.find(l => l.id === 1));
        const rec = app.createSvgRecorder(r.ctx);
        r.ctx = rec.ctx;
        rec.begin();
        const px = frame();
        return { svg: app.buildSvgFromRecording(rec, 640, 480, {}), bad: rec.unsupported.slice(), px, h };
    });
    const img = new Image();
    await new Promise((k, no) => {
        img.onload = k; img.onerror = no;
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(made.svg);
    });
    const c = document.createElement('canvas');
    c.width = 640; c.height = 480;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const got = x.getImageData(0, 0, 640, 480).data;
    // the plate's box, a pixel in: type may land a hair apart, so only
    // pixels that are far off count
    let far = 0, n = 0;
    for (let yy = Math.ceil(made.h.y1) + 1; yy < made.h.y2 - 1; yy++) {
        for (let xx = Math.ceil(made.h.x1) + 1; xx < made.h.x2 - 1; xx++) {
            const i = (yy * 640 + xx) * 4;
            n++;
            if (Math.abs(got[i] - made.px[i]) + Math.abs(got[i + 1] - made.px[i + 1])
                    + Math.abs(got[i + 2] - made.px[i + 2]) > 240) far++;
        }
    }
    return { svg: made.svg, bad: made.bad, far, n };
}"""


@pytest.mark.parametrize('back', [False, True])
def test_the_svg_keeps_the_name_as_whole_text_under_the_logo(page, back):
    """The SVG's labels stay text, whole and unclipped, with the logo's group
    after the screen's. A picture under the screens (`back`) keeps its place
    under them and does not take the logo down with it."""
    out = page.evaluate(SVG_JS, back)
    assert out['bad'] == []
    root = ET.fromstring(out['svg'])
    names = [g.get('data-name') for g in root if g.tag == SVG + 'g']
    assert names[-2:] == ['WALL', 'Images'] and names.count('Images') == (2 if back else 1), names
    wall = [g for g in root if g.get('data-name') == 'WALL'][0]
    assert [t.text for t in wall.iter(SVG + 'text')].count('WALL') == 1
    assert [e for e in wall.iter() if e.get('clip-path')] == [], 'the writing is cut by a clip'
    assert not list(wall.iter(SVG + 'image')), 'the writing went in as a picture'
    assert out['far'] <= out['n'] * 0.02, (out['far'], out['n'])


def test_the_svg_writes_each_bar_number_once(page):
    """A Header/Footer bar beside a logo: the bar is drawn over the logo, and
    the file still holds each piece of its text once."""
    out = page.evaluate("""() => {
        const st = window.__st, app = window.app;
        const layers = st.screens([{ id: 1, name: 'WALL', columns: 2, rows: 2, offset_y: 100,
                                     riggingBars: [1, 1], riggingBarStarts: [0, 1] }]).concat(st.logo());
        return st.with({ layers, view: 'rigging', panX: 60, panY: 60 }, (frame, r) => {
            const texts = (withLogo) => {
                layers[1].visible = withLogo;
                const rec = app.createSvgRecorder(r.ctx);
                const real = r.ctx;
                r.ctx = rec.ctx;
                rec.begin();
                try { frame(); } finally { r.ctx = real; }
                const doc = new DOMParser().parseFromString(app.buildSvgFromRecording(rec, 640, 480, {}), 'image/svg+xml');
                return Array.from(doc.querySelectorAll('text')).map(t => t.textContent).sort();
            };
            return { with: texts(true), without: texts(false) };
        });
    }""")
    assert len(out['without']) >= 2, out
    assert out['with'] == out['without'], out


def test_the_binders_plate_leaves_the_logo_on_top(page):
    """The binder's show map lays the name plates over the map in a pass of
    their own: they are cut to the logo's shape there, not to its box."""
    out = page.evaluate("""() => {
        const st = window.__st, app = window.app;
        const layers = st.screens([{ id: 1, columns: 2, rows: 2 }]).concat(st.logo());
        return st.with({ layers, view: 'show-look' }, (frame, r) => {
            r.exportTransparentBg = true;
            const stages = new Set(window.CanvasRenderer.RENDER_STAGES
                .filter(n => !['Screen name', 'Canvas outline', 'Background'].includes(n)));
            r.renderStages = stages;
            const h = st.plate(r, layers[0]);
            const map = frame();
            const out = app._bPlatePass({}, r.canvas, stages);
            const plate = out.canvas.getContext('2d').getImageData(0, 0, 640, 480).data;
            const y = Math.round((h.y1 + h.y2) / 2);
            const at = (d, x, k) => d[(y * 640 + x) * 4 + k];
            return { clear: at(plate, 122, 3), solid: at(plate, 134, 3), map: at(map, 134, 1), whole: out.whole,
                     ink: out.ink.map(Math.round), plate: [h.x1, h.x2] };
        });
    }""")
    assert out['plate'][0] < 118 and out['plate'][1] > 138, out
    assert out['clear'] > 0 and out['solid'] == 0 and out['map'] == 255, out
    # the plate is still laid cut to its ink, not as a picture of the sheet
    assert out['whole'] is False and out['ink'][2] < 300, out


def test_a_psd_element_carries_the_whole_name(page):
    """The PSD's Elements export draws each part alone, one layer each: the
    names are whole there, to be seen or hidden with the logo's own layer."""
    out = page.evaluate("""() => {
        const st = window.__st;
        const logo = st.logo();
        const layers = st.screens([{ id: 1, columns: 2, rows: 2 }]).concat(logo);
        return st.with({ layers }, (frame, r) => {
            r.exportTransparentBg = true;
            r.renderStages = new Set(['Screen name']);
            const got = frame();
            logo.visible = false;
            const alone = frame();
            logo.visible = true;
            r.renderStages = new Set(['Image']);
            const image = frame();
            let green = 0;
            for (let i = 0; i < image.length; i += 4) if (image[i + 1] === 255 && image[i + 3] === 255) green++;
            return Object.assign(st.diff(got, alone, 640), { green });
        });
    }""")
    assert out['n'] == 0, out
    assert out['green'] == 100 * 200, out
