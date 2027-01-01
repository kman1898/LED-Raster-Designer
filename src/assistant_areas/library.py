"""An assistant's tools for what the person keeps for every show
(assistant-library.js): presets, favorite panels, palettes and gradients."""
from assistant_schema import REF, SCREENS, WHERE, integer, one_of, text, yes_no
from assistant_tools import act, change, read

NAME = text('The name of the preset.', minLength=1, maxLength=100)
WHAT = one_of('screen: all the settings of a screen, its panel too, to make others like it. gradient: only its gradient.',
              'screen', 'gradient')

TOOLS = [
    read('get_palettes', 'Read the palettes',
         'The color pairs of Quick Palettes now, by number, and the gradient presets, for apply_palette.'),
    change('apply_palette', 'Put a palette on screens',
           'Put a quick palette or a gradient preset on screens. Example: where: {"name": "SL *"}, gradient: '
           '"Sunset". For your own colors use set_looks.',
           screens=SCREENS, where=WHERE, quick=integer('The number of the pair in get_palettes.', minimum=1, maximum=100),
           gradient=text('The name of a gradient preset, or its id.', minLength=1, maxLength=200)),
    act('save_preset', 'Save a preset',
        'Save a screen\'s settings, or its gradient, as a preset for every show (the person is asked). create_screens '
        'and change_panel take a saved screen as panel "saved|NAME"; search_panels with saved lists them.',
        'screen', 'name', screen={**REF, 'description': 'The screen, by its name or its id.'}, name=NAME, what=WHAT),
    act('delete_preset', 'Delete a preset',
        'Delete a saved preset. The person is asked first, and nothing brings it back. Screens made from it stay as they are.',
        'name', 'what', destructive=True, name=NAME, what=WHAT),
    act('set_favorite_panels', 'Set the favorite panels',
        'Put panels on the favorites of the Add Screen list, or take them off (the person is asked). search_panels '
        'with favorites lists them.',
        'panels', 'favorite', idempotent=True,
        panels={'type': 'array', 'minItems': 1, 'maxItems': 50, 'description': 'Their ids from search_panels.',
                'items': {'type': 'string', 'minLength': 3, 'maxLength': 300}},
        favorite=yes_no('true: a favorite. false: not one.')),
]
