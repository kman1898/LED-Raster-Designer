"""
The connector file (Help > Connect an assistant > Save connector file): a
.mcpb, which is a zip with manifest.json at its root and one small Node
script that hands a program's requests on to the app.

Made on the spot from assistant_connector/ and the tools this copy of the
app has, so it always matches the app. There is no key in it: the script
reads the key from the app's settings folder (assistant_link.py).
"""
import io
import json
import os
import sys
import zipfile

import assistant_finder
import assistant_guide
import assistant_tools
import mcp_server
from launcher_settings import APP_NAME
from routes_version import _license_path

FILE_NAME = 'LED Raster Designer.mcpb'
SCRIPT = 'server/index.js'


def _file(*parts):
    """A file beside this one, in the installed app as in the source (the
    spec's datas)."""
    base = sys._MEIPASS if getattr(sys, 'frozen', False) else os.path.dirname(os.path.abspath(__file__))
    return os.path.join(base, *parts)


def _semver(version):
    """The app's version as the three numbers a manifest must have."""
    core, dash, rest = version.partition('-')
    numbers = (core.split('.') + ['0', '0', '0'])[:3]
    return '.'.join(n if n.isdigit() else '0' for n in numbers) + (f'-{rest}' if dash and rest else '')


def manifest():
    info = mcp_server.server_info()
    return {
        'manifest_version': '0.3',
        'name': info['name'],
        'display_name': info['title'],
        'version': _semver(info['version']),
        'description': 'Read and change the LED wall show open in LED Raster Designer on this computer.',
        'long_description': (
            'Works with the show that is open in LED Raster Designer: screens, data, power, fiber and paperwork.\n\n'
            'Turn the connection on in the app first: Help, Connect an assistant. Every change shows in the app as it '
            'happens and is one undo step. Locked screens are left alone.'),
        'author': {'name': 'Matt Knotts', 'url': 'https://github.com/kman1898/LED-Raster-Designer'},
        'icon': 'icon.png',
        'server': {
            'type': 'node',
            'entry_point': SCRIPT,
            'mcp_config': {'command': 'node', 'args': ['${__dirname}/' + SCRIPT], 'env': {}},
        },
        'tools': [{'name': t['name'], 'description': t['description']} for t in assistant_tools.listed()],
        'tools_generated': True,
        'prompts_generated': True,
        'keywords': ['led', 'video wall', 'pixel map', 'pull sheet'],
        'license': 'SEE LICENSE IN LICENSE',
        'compatibility': {'platforms': ['darwin', 'win32', 'linux'], 'runtimes': {'node': '>=18.0.0'}},
    }


def offline():
    """What the script answers by itself while the app is closed."""
    return {
        'settingsFolder': APP_NAME,
        'modern': list(mcp_server.MODERN), 'legacy': list(mcp_server.LEGACY),
        'serverInfo': mcp_server.server_info(), 'capabilities': mcp_server._capabilities(),
        'instructions': assistant_guide.INSTRUCTIONS,
        # (the script reads which of the two the person wants)
        'tools': assistant_finder.listed(False), 'everyTool': assistant_finder.listed(True), 'resources': assistant_guide.resources(),
        'prompts': assistant_guide.prompts(),
    }


def build():
    """The .mcpb, as bytes."""
    def text(value):
        return json.dumps(value, ensure_ascii=False, indent=1).encode('utf-8')
    with open(_file('assistant_connector', 'index.js'), 'rb') as f:
        script = f.read().replace(b'\r\n', b'\n')
    with open(_file('icon.png'), 'rb') as f:
        icon = f.read()
    with open(_license_path(), 'rb') as f:
        terms = f.read()
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        for name, body in (('manifest.json', text(manifest())), (SCRIPT, script), ('server/offline.json', text(offline())),
                           ('icon.png', icon), ('LICENSE', terms)):
            z.writestr(name, body)
    return out.getvalue()
