"""An assistant's tools that save files (assistant-exports.js)."""
from assistant_schema import SCREENS, WHERE, integer, one_of, refs, text, yes_no
from assistant_tools import act

NAME = text('What the file is called before its ending (default the show\'s name). Not a folder.', minLength=1, maxLength=120)
WHERE_IT_GOES = ('It goes into the folder this show is exported to, and no other can be picked. Before a file there is '
                 'written over the person is asked in the app. Answers with the file names.')

TOOLS = [
    act('export_files', 'Export the paperwork',
        'Save one of the show\'s files: the pull sheet (a workbook), the binder (a PDF, as set_binder has it), the cable '
        'labels (a PDF, or the list of them as a spreadsheet), the 3D model with its textures, or the mapping file of the '
        'canvases. ' + WHERE_IT_GOES, 'what', seconds=180.0,
        what=one_of('What to save.', 'pull_sheet', 'binder', 'cable_labels', 'cable_labels_sheet', 'obj', 'resolume-xml'),
        name=NAME),
    act('export_pictures', 'Export pictures',
        'Save pictures of the canvases at their own pixel size, one for each canvas and view, or of single screens, one '
        'file each. ' + WHERE_IT_GOES + ' To only look at something, use get_picture.', seconds=180.0,
        views={'type': 'array', 'minItems': 1, 'maxItems': 6, 'description': 'What to draw (default pixel-map). rigging is '
               'Header/Footer. 3d goes by itself.',
               'items': one_of('A view.', 'pixel-map', 'cabinet-id', 'show-look', 'data-flow', 'power', 'rigging', '3d')},
        canvases=refs('These canvases, each by its name or its id (default every canvas that is shown).'),
        screens={**SCREENS, 'description': 'Instead of canvases: these screens, each in a file of its own.'},
        where={**WHERE, 'description': 'Instead of canvases: a file for each screen that fits this.'},
        format=one_of('The kind of file (default png).', 'png', 'pdf', 'svg', 'psd'),
        transparent=yes_no('true: nothing behind the screens. false: the background too (default as the Export window has it).'),
        scale=integer('For psd: how many times the pixel size (default 1).', minimum=1, maximum=8),
        psd_elements=yes_no('For psd: true gives each screen\'s parts layers of their own.'),
        look_from=one_of('For 3d: where from (default how the person has it now).', 'current', 'front', 'back', 'left', 'right', 'top', 'iso'),
        width=integer('For 3d: pixels across (default 1920).', minimum=100, maximum=8192),
        height=integer('For 3d: pixels down (default 1080).', minimum=100, maximum=8192), name=NAME),
]
