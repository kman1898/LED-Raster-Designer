"""An assistant's tools for the show itself (assistant-show.js)."""
from assistant_schema import CURSOR, DRY_RUN, LIMIT, REF, fields, integer, text
from assistant_tools import CHANGE, Tool, act, read

TOOLS = [
    read('get_show', 'Read the show',
         'The open show: name, file, unsaved changes, canvases, screen groups, processors and distros by name, how '
         'many screens, its cable length unit, and the tab and screens the person has picked. Start here.'),
    read('list_recent_shows', 'List the recent shows',
         'The shows in the app\'s Recent Files, the latest first. open_recent_show opens one.', limit=LIMIT, cursor=CURSOR),
    act('open_recent_show', 'Open a recent show',
        'Open a show from Recent Files in place of this one. Any other file is opened by the person, with File, '
        'Open.',
        'show', destructive=True, seconds=120.0,
        show={**REF, 'description': 'The show, by its name or its id from list_recent_shows.'}),
    act('start_new_show', 'Start a new show',
        'Start an empty show with one screen in place of this one.', destructive=True, seconds=120.0),
    act('save_show', 'Save the show',
        'Save the show over its file. One that has no file yet is saved by the person, once, with File, Save.'),
    Tool('run_batch', 'Run several tools as one change',
         'Run tools in order as ONE undo step, all or nothing. Reading tools may be in the list. With dry_run every '
         'step is planned on the show as it is now, so one that needs an earlier one may be refused. Undo, save and '
         'locking are calls of their own.',
         fields('calls',
                calls={'type': 'array', 'minItems': 1, 'maxItems': 200,
                       'description': 'The tools to run, in order.',
                       'items': fields('tool', tool=text('The name of the tool.', minLength=1, maxLength=80),
                                       arguments={'type': 'object', 'description': 'What the tool is sent.'})},
                name=text('What the batch does, for the undo history: "Prepare the pull sheet".',
                          minLength=1, maxLength=80),
                dry_run=DRY_RUN),
         # (a deletion may be one of them)
         CHANGE, batch=False, idempotent=False, destructive=True, seconds=180.0),
    act('undo', 'Undo',
        "Take back the last steps of the undo history, the person's own included: look at get_history first. It "
        "stops at a step that locked a screen.",
        steps=integer('How many steps (default 1).', minimum=1, maximum=50)),
    act('redo', 'Redo', 'Put back steps that were undone, as long as nothing was changed since.',
        steps=integer('How many steps (default 1).', minimum=1, maximum=50)),
    read('get_history', 'Read the undo history',
         'The undo history, newest first, and which steps are undone now. An assistant\'s start with "Assistant:".',
         limit=integer('How many to answer with (default 20).', minimum=1, maximum=50)),
]
