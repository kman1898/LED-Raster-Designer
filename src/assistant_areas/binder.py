"""An assistant's tools for the binder (assistant-binder.js)."""
from assistant_schema import CURSOR, LIMIT, REF, fields, integer, one_of, refs, text, yes_no
from assistant_tools import act, change, read

PAGE = {**REF, 'description': 'The page, by its number in the binder ("3.2"), its name or its id.'}
PAGES = refs('The pages, each by its number in the binder ("3.2"), its name or its id.')
LINE = {'maxLength': 200}

TOOLS = [
    read('get_binder', 'Read the binder',
         'The binder, the PDF the crew prints. "settings": mode, colors, sheets, language, title block, paper, '
         'revisions. "pages": every page in order with number, name and id; those taken out come last. See one with '
         'get_picture.',
         part=one_of('What to read (default settings).', 'settings', 'pages'), limit=LIMIT, cursor=CURSOR),
    change('set_binder', 'Set up the binder',
           'Choose what the binder prints and fill in its title block. Example: {"set": {"mode": "simple", "sheets": '
           '{"network": false}, "venue": "Hall A"}}.',
           'set',
           set=fields(
               mode=one_of('full: every sheet with all its details. simple: one plain drawing for each job.', 'full', 'simple'),
               colors=one_of('color, or printer: light colors that save ink.', 'color', 'printer'),
               maps=one_of('Which wiring maps it has.', 'power', 'data', 'both'),
               sheets=fields(cover=yes_no('The cover.'), facts=yes_no('The facts sheet (Full only).'), pull_sheet=yes_no('The pull sheet.'),
                             hardware=yes_no('The processors and distros.'), simple_maps=yes_no('The plain maps (Simple only).'),
                             wiring=yes_no('The wiring drawings.'), fiber=yes_no('The fiber pages.'),
                             header_footer=yes_no('The header and footer bars.'), network=yes_no('The network page.')),
               language=text('The language it prints in, like "de". "" is the app\'s own.', maxLength=12),
               qr_code=yes_no('A QR code on the fiber pages that opens them on a phone.'),
               qr_address=text('The address the code carries, like "10.0.0.5". "" is this computer\'s own.', maxLength=40),
               view=one_of('Draw the walls from the front or the rear.', 'front', 'rear'),
               screen_order=one_of('Order of the screens: by name, as the Screens list (list) or from its foot up '
                                   '(list_up), by first port or first circuit.', 'name', 'list', 'list_up', 'first_port', 'first_circuit'),
               venue=text('The venue.', **LINE), dates=text('The dates.', **LINE), designer=text('The designer.', **LINE),
               drafter=text('Who drew it.', **LINE),
               project_manager=fields(name=text('Name.', **LINE), phone=text('Phone.', **LINE), email=text('Email.', **LINE)),
               group_sheets={'type': 'array', 'minItems': 1, 'maxItems': 100,
                             'description': 'For a screen group whose names are set to Both (get_binder lists them): one sheet for the '
                                            'group, or one a screen.',
                             'items': fields('group', 'side', 'prints', group={**REF, 'description': 'The group, by its name or its id.'},
                                             side=one_of('Which of its sheets.', 'power', 'data', 'header_footer'),
                                             prints=one_of('group: one sheet. screens: a sheet a screen.', 'group', 'screens'))})),
    change('set_binder_revision', 'Set the revision',
           'Put the show on a revision, like "1.1". A revision the show has not had gets a row in the binder\'s list, '
           'with today\'s date.',
           'revision',
           revision=text('The revision, like "1.1" or "B".', minLength=1, maxLength=40),
           note=text('What changed in it.', maxLength=500)),
    change('update_binder_revisions', 'Change the list of revisions',
           'Change the date, the initials or the note of rows in the binder\'s list of revisions, or take rows out.',
           'updates',
           updates={'type': 'array', 'minItems': 1, 'maxItems': 100, 'description': 'One entry a row.', 'items': fields(
               'no', no=integer('The row\'s No. from get_binder.', minimum=1, maximum=1000),
               date=text('Its date, as it prints.', maxLength=40), by=text('Whose initials.', maxLength=40),
               note=text('What changed.', maxLength=500), remove=yes_no('true takes the row out.'))}),
    change('arrange_binder_pages', 'Arrange the binder\'s pages',
           'Move pages, take them out and put them back. Pages renumber themselves; the numbers in one call are the '
           'ones before it. Example: {"moves": [{"page": "4.1", "before": "2.1"}], "remove": ["6.1"]}.',
           moves={'type': 'array', 'minItems': 1, 'maxItems': 200, 'description': 'One after another, each with one of before, after and to.',
                  'items': fields('page', page=PAGE, before={**PAGE, 'description': 'Put it right before this page.'},
                                  after={**PAGE, 'description': 'Put it right after this page.'},
                                  to=one_of('Put it first or last.', 'start', 'end'))},
           remove=refs('Pages to take out of the binder.'), put_back=refs('Pages that were taken out, to put back.'),
           reset=yes_no('true: the app\'s own order again, every page in, combined pages split.'), seconds=120.0),
    change('combine_binder_pages', 'Put binder pages on one page',
           'Put two or more drawings on one page; not lists or tables. Refused where they do not fit at their normal '
           'size, unless shrink is true.',
           'pages', pages=PAGES, shrink=yes_no('true: draw them smaller where they do not fit.'), seconds=180.0),
    change('split_binder_pages', 'Split a combined page',
           'Put the drawings of combined pages back on pages of their own.', 'pages', pages=PAGES, seconds=120.0),
    act('set_binder_paper', 'Set the binder\'s paper',
        "Paper size of every binder, and whether pages have a frame and a title block. The person's own preferences, "
        "for every show: undo does not take them back.",
        sheet=one_of('The paper size.', 'letter', 'tabloid', 'archc', 'archd', 'a4', 'a3'),
        frame=yes_no('A frame round every page, with the title block.')),
]
