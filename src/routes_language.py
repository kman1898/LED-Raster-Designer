"""
The app's languages (i18n.py has the rules, static/js/i18n.js the page's
side).

  GET  /api/language/<code>.js    a page's language, as the script that
                                  hands it to i18n.js; the page names its
                                  version, so the browser keeps it
  GET  /api/language/<code>       the same texts, for a page that prints in
                                  another language than its own (the binder)
  POST /api/language {lang}       the language picked in Help > Language,
                                  kept in that browser alone: every computer
                                  and phone on the show has its own, and the
                                  show itself is not touched. A pick on the
                                  computer the app runs on is the launcher's
                                  language too
"""
import json

from flask import Blueprint, Response, jsonify, request

import i18n
from app import log_event
from routes_dialog import _is_same_machine

language_bp = Blueprint('language', __name__)


def _texts(code):
    """The texts of CODE; for the pretend language, the list of every key,
    so a text the list lacks can be told apart."""
    return list(i18n._load('strings.json')) if code == i18n.PRETEND else i18n.catalog(code)


@language_bp.route('/api/language/<code>.js')
def language_script(code):
    if not i18n.known(code):
        return Response('', status=404, content_type='text/javascript; charset=utf-8')
    body = f'lrdI18n.add({json.dumps(code)}, {json.dumps(_texts(code), ensure_ascii=False)});\n'
    response = Response(body, content_type='text/javascript; charset=utf-8')
    fresh = request.args.get('v') == i18n.catalog_version(code)
    response.headers['Cache-Control'] = 'private, max-age=31536000, immutable' if fresh else 'no-store'
    return response


@language_bp.route('/api/language/<code>')
def language_texts(code):
    if not i18n.known(code):
        return jsonify({'error': 'The app has no such language.'}), 404
    response = jsonify(_texts(code))
    response.headers['Cache-Control'] = 'no-store'
    return response


@language_bp.route('/api/language', methods=['POST'])
def pick_language():
    data = request.get_json(silent=True)
    code = data.get('lang') if isinstance(data, dict) else None
    if code not in [x['code'] for x in i18n.offered()]:
        return jsonify({'error': 'The app has no such language.'}), 400
    log_event('language_picked', {'lang': code})
    if _is_same_machine(request.remote_addr):
        try:
            i18n.picked_here(code)      # the launcher follows
        except Exception as exc:
            log_event('launcher_language_failed', {'error': f'{type(exc).__name__}: {exc}'})
    response = jsonify({'ok': True, 'lang': code})
    i18n.remember(response, code)
    return response
