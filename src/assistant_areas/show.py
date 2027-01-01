"""An assistant's tools for the show itself (assistant-show.js)."""
from assistant_schema import CURSOR, DRY_RUN, LIMIT, REF, fields, integer, text
from assistant_tools import CHANGE, CHANGED, Tool, act, read

TOOLS = [
    read('get_show', 'Read the show',
         'The show open in the app: its name and file, whether it has unsaved changes, its canvases, screen groups, '
         'processors and distros by name, how many screens it has, its cable length unit, and the tab and screens '
         'the person has picked. Start here.'),
    read('list_recent_shows', 'List the recent shows',
         'The shows in the app\'s Recent Files, the latest first. open_recent_show opens one.', limit=LIMIT, cursor=CURSOR),
    act('open_recent_show', 'Open a recent show',
        'Open a show from Recent Files in place of the one that is open. The person is asked in the app first, and is '
        'offered a save of changes that are not saved. Any other show file is opened by the person, with File, Open.',
        'show', destructive=True, seconds=120.0,
        show={**REF, 'description': 'The show, by its name or its id from list_recent_shows.'}),
    act('start_new_show', 'Start a new show',
        'Start an empty show with one screen in place of the one that is open. The person is asked in the app first, and '
        'is offered a save of changes that are not saved.', destructive=True, seconds=120.0),
    act('save_show', 'Save the show',
        'Save the show over the file it was opened from or last saved to. The person is asked in the app first, and has '
        'a minute to answer. A show that has no file yet is saved by the person, once, with File, Save.'),
    Tool('run_batch', 'Run several tools as one change',
         'Run a list of tools in order as ONE undo step, all or nothing: if one is refused, everything before it is put '
         'back. Reading tools may stand in the list too. With dry_run every step is planned on the show as it is now, '
         'so a step that needs an earlier one may be refused there. Undo, save and locking are calls of their own.',
         fields('calls',
                calls={'type': 'array', 'minItems': 1, 'maxItems': 200,
                       'description': 'The tools to run, in order.',
                       'items': fields('tool', tool=text('The name of the tool.', minLength=1, maxLength=80),
                                       arguments={'type': 'object', 'description': 'What the tool is sent.'})},
                name=text('What the batch does, for the undo history: "Prepare the pull sheet".',
                          minLength=1, maxLength=80),
                dry_run=DRY_RUN),
         CHANGE, batch=False, idempotent=False, seconds=180.0, output=CHANGED),
    act('undo', 'Undo',
        'Take back the last steps of the undo history, the same history as the person\'s own Undo, so look at '
        'get_history first: the last step may be the person\'s own. It stops at a step that locked a screen.',
        steps=integer('How many steps (default 1).', minimum=1, maximum=50)),
    act('redo', 'Redo', 'Put back steps that were undone, as long as nothing was changed since.',
        steps=integer('How many steps (default 1).', minimum=1, maximum=50)),
    read('get_history', 'Read the undo history',
         'The undo history, the newest step first: what each step did and when, and which ones are undone now. Steps '
         'an assistant made start with "Assistant:".',
         limit=integer('How many to answer with (default 20).', minimum=1, maximum=50)),
]
