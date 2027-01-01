"""An assistant's first steps on a running copy of the app.

release.yml runs this against the packaged app its smoke test started:

    python scripts/assistant_smoke.py http://127.0.0.1:18750

It turns the connection on, connects with the key, and proves the package
has what the source has, where a file left out would show nowhere else:

* the short list of tools and the full one, every tool of every area
  (src/assistant_areas), word for word;
* each area's page file (src/static/js/assistant-<area>.js);
* the connector file with its script, its icon and the same tools in it,
  and, where there is Node, that script run as a program runs it.

The connection is off again after it, and the list the short one. Exit 1 and a line for each thing that
is missing. tests/test_assistant_connector.py runs it against the source on every
CI run, so it cannot drift from the app.
"""
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VERSION = '2025-11-25'
_open = urllib.request.build_opener(urllib.request.ProxyHandler({})).open


def ask(url, body=None, key=None):
    """(status, bytes) of one request."""
    headers = {'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream'}
    if key:
        headers.update({'Authorization': f'Bearer {key}', 'MCP-Protocol-Version': VERSION})
    data = None if body is None else json.dumps(body).encode('utf-8')
    try:
        with _open(urllib.request.Request(url, data=data, headers=headers), timeout=30) as res:
            return res.status, res.read()
    except urllib.error.HTTPError as err:
        return err.code, err.read()


def messages():
    about = {'protocolVersion': VERSION, 'capabilities': {}, 'clientInfo': {'name': 'smoke', 'version': '1'}}
    return [{'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': about},
            {'jsonrpc': '2.0', 'id': 2, 'method': 'tools/list'},
            {'jsonrpc': '2.0', 'id': 3, 'method': 'tools/call', 'params': {'name': 'get_show', 'arguments': {}}}]


def by_the_script(connector):
    """{id: what the connector's own script answers}, started as a program
    starts it, or None where there is no Node to start it with."""
    node = shutil.which('node')
    if not node:
        return None
    with tempfile.TemporaryDirectory() as folder:
        connector.extractall(folder)
        out = subprocess.run([node, os.path.join(folder, 'server', 'index.js')], capture_output=True, timeout=60,
                             input=''.join(json.dumps(m) + '\n' for m in messages()).encode('utf-8'))
    return {a.get('id'): a.get('result') for a in map(json.loads, out.stdout.decode('utf-8').splitlines())}


def check(base, lists, areas):
    """[what is missing] from the app at `base`, next to `lists` ({False:
    the short list of tools, True: every tool}) and the names of the areas."""
    wrong = []

    def same(name, every, got):
        name, tools = f'{name}, {"full" if every else "short"} list', lists[every]
        got = {t['name']: t for t in got}
        for t in tools:
            if t['name'] not in got:
                wrong.append(f'{name}: no {t["name"]}')
            elif got[t['name']].get('description') != t['description']:
                wrong.append(f'{name}: {t["name"]} says something else')
        print(f'{name}: {len(got)} tools')

    status, body = ask(f'{base}/mcp', messages()[0])
    if status != 403:
        wrong.append(f'the connection is not off to begin with: {status}')
    key = json.loads(ask(f'{base}/api/assistant', {'on': True})[1])['key']
    try:
        for area in areas:
            status, body = ask(f'{base}/static/js/assistant-{area}.js')
            if status != 200 or b'export const tools' not in body:
                wrong.append(f'assistant-{area}.js: {status}')
        print(f'page files: {len(areas)}')
        connector = zipfile.ZipFile(io.BytesIO(ask(f'{base}/api/assistant/connector')[1]))
        names = set(connector.namelist())
        wrong.extend(f'the connector file has no {n}' for n in ('manifest.json', 'server/index.js', 'server/offline.json', 'icon.png', 'LICENSE')
                     if n not in names)
        offline = json.loads(connector.read('server/offline.json'))
        for every in (False, True):
            ask(f'{base}/api/assistant', {'every_tool': every})
            answers = {}
            for m in messages():
                status, body = ask(f'{base}/mcp', m, key)
                if status != 200:
                    wrong.append(f'{m["method"]}: {status} {body[:200]!r}')
                    return wrong
                answers[m['id']] = json.loads(body)['result']
            same('the app', every, answers[2]['tools'])
            same('the connector file', every, offline['everyTool' if every else 'tools'])
            by_script = by_the_script(connector)
            if by_script is None:
                print('the connector script: no Node here to run it')
            elif by_script[3] != answers[3]:
                # (it finds the running app, and its key, by itself)
                wrong.append(f'the connector script does not reach the app: {str(by_script[3])[:200]}')
            else:
                same('the connector script', every, by_script[2]['tools'])
    finally:
        ask(f'{base}/api/assistant', {'every_tool': False})
        ask(f'{base}/api/assistant', {'on': False})
    return wrong


def main():
    sys.path.insert(0, os.path.join(ROOT, 'src'))
    import assistant_finder
    import assistant_tools
    lists = {every: assistant_finder.listed(every) for every in (False, True)}
    wrong = check(sys.argv[1].rstrip('/'), lists, sorted({t.area for t in assistant_tools.all_tools().values()}))
    for line in wrong:
        print(f'MISSING: {line}')
    return 1 if wrong else 0


if __name__ == '__main__':
    sys.exit(main())
