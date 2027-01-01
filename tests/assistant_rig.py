"""An assistant for the tests: a small MCP client on the app's own /mcp, and
a show for it to work on.

    a = Assistant(e2e_server)                     # turns the connection on
    a.call('update_screens', updates=[...])       # the tool's answer, a dict
    a.refused('update_screens', updates=[...])    # the text of its error
    later = a.start('save_show')                  # in the background, for a
    page.click('...'); later.result(30)           #   call that waits on the page

`make_screens(page, specs)` puts a show of plain screens in place, each spec
{'name': 'SL 1', 'columns': 4, ...} with any field of a screen, and the
distros it is plugged into.
"""
import json
import threading
import urllib.error
import urllib.request
from concurrent.futures import Future

import assistant_link
import assistant_schema
import assistant_tools
from conftest import replaces_show


class ToolError(AssertionError):
    """The tool answered with an error (isError)."""


class Assistant:
    def __init__(self, url):
        self.url = url
        assistant_link.set_on(True)
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        self.n = 0

    def request(self, method, params=None):
        """One request of the 2025-11-25 kind; its answer's body."""
        self.n += 1
        req = urllib.request.Request(self.url + '/mcp', method='POST', headers={
            'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream',
            'MCP-Protocol-Version': '2025-11-25', 'Authorization': 'Bearer ' + assistant_link.key()},
            data=json.dumps({'jsonrpc': '2.0', 'id': self.n, 'method': method, 'params': params or {}}).encode())
        try:
            with self.opener.open(req, timeout=200) as res:
                return json.loads(res.read())
        except urllib.error.HTTPError as err:
            return json.loads(err.read())

    def result(self, name, args):
        body = self.request('tools/call', {'name': name, 'arguments': args})
        assert 'result' in body, body
        return body['result']

    def call(self, name, /, **args):
        out = self.result(name, args)
        if out['isError']:
            raise ToolError(out['content'][0]['text'])
        return out['structuredContent']

    def refused(self, name, /, **args):
        out = self.result(name, args)
        assert out['isError'], out
        return out['content'][0]['text']

    def start(self, name, /, **args):
        """The same call on its own thread: a Future of its tools/call result."""
        future = Future()

        def run():
            try:
                future.set_result(self.result(name, args))
            except BaseException as err:   # handed to whoever reads it
                future.set_exception(err)
        threading.Thread(target=run, daemon=True).start()
        return future


class ByTheShortList(Assistant):
    """One that goes by the list it was given: a tool that is not on it is
    found in plain words (assistant_searches.py), and run as it is told."""

    def __init__(self, url):
        super().__init__(url)
        self.listed = {t['name'] for t in self.request('tools/list')['result']['tools']}
        self.found = {}

    def result(self, name, args):
        if name in self.listed:
            return super().result(name, args)
        if name not in self.found:
            from assistant_searches import SEARCHES
            got = super().result('find_tools', {'words': SEARCHES[name][0]})['structuredContent']
            if name in got.get('more', ()):
                got = super().result('find_tools', {'words': name, 'limit': 20})['structuredContent']
            self.found[name] = [t for t in got['tools'] if t['name'] == name][0]
        assert assistant_schema.problem(args, self.found[name]['inputSchema']) is None, (name, args)
        return super().result(self.found[name]['call'], {'tool': name, 'arguments': args})


def reset():
    """The connection as a fresh run of the app has it, the pages that are
    open still known."""
    assistant_link._allowed.clear()
    assistant_tools._minute.clear()


MAKE = replaces_show("""async ([specs, distros]) => {
    const j = (method, url, body) => fetch(url, {method, headers: {'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body)}).then(r => r.json());
    const proj = await j('GET', '/api/project');
    proj.layers = []; proj.groups = []; proj.processors = []; proj.distros = distros; proj.beaches = [];
    for (const k of ['port_assignments', 'pullSheet', 'fiberCables', 'fiberSignals', 'fiberPlan', 'pullSheetEdits', 'services', 'boxPower']) delete proj[k];
    await j('PUT', '/api/project', proj);
    for (const s of specs) {
        const made = await j('POST', '/api/layer/add', {columns: 4, rows: 3, cabinet_width: 128, cabinet_height: 128, ...s});
        await j('PUT', `/api/layer/${made.id}`, s);
    }
    const app = window.app;
    app.project = await j('GET', '/api/project');
    app.dedupeProjectLayers('assistant_rig');
    app.selectedLayerIds = new Set(); app.currentLayer = null;
    await app.refreshProcessors();
    app.renderLayers();
    app.resetHistory('Initial State');
    window.canvasRenderer.render();
    return app.project.layers.map(l => l.id);
}""")


def make_screens(page, specs, distros=()):
    return page.evaluate(MAKE, [specs, list(distros)])


PLUG = """async ([deviceId, name, ids]) => {
    const j = (method, url, body) => fetch(url, {method, headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body)}).then(r => r.json());
    const app = window.app;
    const had = new Set((app._processorsResolved || []).map(p => p.id));
    await j('POST', '/api/processors', {deviceId, name});
    await app.refreshProcessors(); await app.refreshPortAssignment();
    const proc = app._processorsResolved.find(p => !had.has(p.id));
    const card = proc.slots[0].card;
    for (const id of ids) {
        const said = await j('POST', '/api/port-assignments/place-overflow',
            {layerId: String(id), cardId: card.id, screens: app._assignmentScreens()});
        if (said.error) throw new Error(said.error);
    }
    app.project = await fetch('/api/project').then(r => r.json());
    await app.refreshProcessors(); await app.refreshPortAssignment();
    await app._assistantSettled();
    app.resetHistory('Initial State');
    return proc.id;
}"""


def plug_in(page, device, name, layer_ids=()):
    """A one-piece processor with these screens on its first free ports, as
    the show was opened with it: no undo step. Its id."""
    return page.evaluate(PLUG, [device, name, list(layer_ids)])


def show_json(page):
    """The show as the page and as the server hold it, screens only."""
    return page.evaluate("""async () => {
        await window.app._assistantSettled();
        const drop = (k, v) => (k.length > 1 && k[0] === '_' ? undefined : v);
        const page = JSON.parse(JSON.stringify(window.app.project.layers, drop));
        const server = await fetch('/api/project').then(r => r.json());
        return { page, server: JSON.parse(JSON.stringify(server.layers, drop)) };
    }""")


def hardware(page):
    """What the server holds of the hardware: processors, what is plugged
    in, snakes."""
    return page.evaluate("""async () => {
        await window.app._assistantSettled();
        const p = await fetch('/api/project').then(r => r.json());
        return { processors: p.processors || [], pins: (p.port_assignments || {}).pins || [], snakes: p.snakes || [] };
    }""")


def steps(page):
    """The undo history's steps by name, up to the one in force."""
    return page.evaluate("() => window.app.history.slice(1, window.app.historyIndex + 1).map(h => h.action)")
