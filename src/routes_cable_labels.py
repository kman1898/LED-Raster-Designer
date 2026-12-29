"""
Cable label routes: the sheets as they will print, for the window's preview,
and the two files it saves.

The labels come from the client (app-cable-labels.js reads them off the pull
list's own cables); cable_labels.py lays them out. The preview and the PDF are
one layout. The files stream back the way the pull sheet's workbook does, so
the client saves them through saveBlobWithPicker like every other export.
"""
import io

from flask import Blueprint, request, jsonify, send_file

import cable_labels
import i18n
import pull_sheet
from app import log_event

cable_labels_bp = Blueprint('cable_labels', __name__)


def _asked():
    """(labels, sheet id, start, the paper's language) off the request, or an
    error to say."""
    data = request.get_json(silent=True)
    labels = data.get('labels') if isinstance(data, dict) else None
    if not isinstance(labels, list) or not all(isinstance(x, dict) for x in labels):
        return None, 'labels must be a list of labels'
    lang = i18n.known(data.get('lang')) or i18n.page_language()
    return (labels, data.get('sheet'), data.get('start'), lang), None


@cable_labels_bp.route('/api/cable-labels/sheets', methods=['GET'])
def cable_label_sheets():
    """The sheets the window offers: [{ id, name, per_page }]."""
    return jsonify([{'id': s['id'], 'name': s['name'], 'per_page': cable_labels.per_page(s)}
                    for s in cable_labels.SHEETS])


@cable_labels_bp.route('/api/cable-labels/layout', methods=['POST'])
def cable_label_layout():
    asked, error = _asked()
    if error:
        return jsonify({'error': error}), 400
    return jsonify(cable_labels.lay_out(*asked, page=i18n.page_language()))


@cable_labels_bp.route('/api/export/cable-labels', methods=['POST'])
def export_cable_labels():
    asked, error = _asked()
    if error:
        return jsonify({'error': error}), 400
    labels, sheet, start, lang = asked
    data = request.get_json(silent=True)
    if not labels:
        return jsonify({'error': i18n.say('There are no cables to label')}), 400
    name = str(data.get('project_name') or 'Project').strip() or 'Project'
    is_csv = data.get('format') == 'csv'
    details = {'name': name, 'format': 'csv' if is_csv else 'pdf', 'cables': len(labels),
               'labels': len(labels) * cable_labels.PER_CABLE}
    if is_csv:
        body = cable_labels.render_csv(labels)
    else:
        body, laid = cable_labels.render_pdf(labels, sheet, start,
                                             title=i18n.t('{name} cable labels', lang, name=name), lang=lang,
                                             page=i18n.page_language())
        details.update(sheet=laid['sheet']['id'], start=laid['start'], pages=len(laid['pages']))
    details['bytes'] = len(body)
    log_event('export_cable_labels', details)
    return send_file(
        io.BytesIO(body),
        mimetype='text/csv' if is_csv else 'application/pdf',
        as_attachment=True,
        download_name=f"{pull_sheet.safe_filename(name)}-cable-labels.{'csv' if is_csv else 'pdf'}",
    )
