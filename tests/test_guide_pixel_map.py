"""The Pixel Map guide (Help > Guides > Pixel Map): it starts on its own demo
show, every step takes by Next, and Go to lands on every step.

The guide's demo show is the scratch show: one wall, nothing on it yet.
tests/guide_suite.py says what each check proves;
tests/test_guide_windows.py holds the guide's shared windows open.

Run locally (each session takes its own free port):
    python -m pytest tests/test_guide_pixel_map.py -n 4 --dist loadfile
"""

import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(__file__))

pytest.importorskip("playwright.sync_api", reason="playwright not installed")

from guide_suite import (page, _restore_server_project, _guide_closed,  # noqa: E402,F401
                         check_screens_stand, check_start, drive_whole_guide, go_to_step, step_count)

GUIDE = 'pixelMap'
# The guide's steps, its intro and outro among them. A step added or taken
# away changes this; the parametrized Go to below covers every one.
STEPS = 38
DEMO_SHOW = dict(name='New Show', screens=['DEMO WALL'], processors=0, distros=0, services=0, beaches=0, groups=0)


def test_the_guide_has_its_steps(page):
    assert step_count(page, GUIDE) == STEPS, f'the {GUIDE} guide has another step count; update STEPS'


def test_it_starts_on_its_own_demo_show(page):
    check_start(page, GUIDE, DEMO_SHOW, via='scratch')


def test_every_step_takes_by_next(page):
    drive_whole_guide(page, GUIDE)


@pytest.mark.parametrize('i', range(1, STEPS))
def test_go_to_every_step_lands_on_the_snapshot(page, i):
    go_to_step(page, GUIDE, i)


def test_every_screen_stands_whole_on_its_canvas(page):
    # Canvas Size leaves the canvas smaller than the screens, for Match
    # Screens to make it fit them.
    check_screens_stand(page, GUIDE, adds=('DEMO WALL 2',), but=('matchScreens',))
