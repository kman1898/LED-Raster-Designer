"""The release body is generated from src/VERSION.txt at build time.

Before this, the body came from `generate_release_notes: true`, which builds
it from the COMMIT LIST - so the notes written for users were discarded and
readers got a wall of commit subjects. Replacing that with a checked-in
RELEASE_NOTES.md fixed the output and created a quieter failure: forget to
regenerate it and the release ships the PREVIOUS version's text, which looks
completely plausible and is wrong.

So there is no checked-in notes file. These tests cover the two ways the
generator could fail silently: dropping entries (a release that under-reports
what changed) and accepting a tag that VERSION.txt disagrees with (a release
that ships the wrong version's notes entirely).
"""

import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "generate_release_notes.py"
VERSION_TXT = ROOT / "src" / "VERSION.txt"

sys.path.insert(0, str(ROOT / "scripts"))
import generate_release_notes as gen  # noqa: E402


def run(tmp_path, *args, version_file=None):
    out = tmp_path / "NOTES.md"
    cmd = [sys.executable, str(SCRIPT), "--out", str(out),
           "--version-file", str(version_file or VERSION_TXT), *args]
    proc = subprocess.run(cmd, capture_output=True, text=True, cwd=ROOT,
                          encoding='utf-8', errors='replace')
    return proc, out


def top_version():
    return gen.read_top_entry(VERSION_TXT)[0]


# ── The guard that stops the wrong version's notes shipping ───────────────

def test_refuses_a_tag_that_version_txt_disagrees_with(tmp_path):
    proc, out = run(tmp_path, "--tag", "v99.99.99")
    assert proc.returncode != 0, (
        "generator accepted a tag VERSION.txt knows nothing about - the "
        "release would have shipped the wrong version's notes")
    assert "REFUSING TO BUILD NOTES" in (proc.stdout + proc.stderr)
    assert not out.exists(), "wrote notes despite refusing"


def test_accepts_the_matching_tag(tmp_path):
    version = top_version()
    for tag in (f"v{version}", version):          # with and without the v
        proc, out = run(tmp_path, "--tag", tag)
        assert proc.returncode == 0, proc.stderr
        assert out.read_text(encoding='utf-8').startswith(f"# LED Raster Designer v{version}")


def test_a_prerelease_tag_ships_its_base_versions_notes(tmp_path):
    """v0.12.0-beta.1 IS v0.12.0, offered early - there is no separate beta
    changelog to ship, so only the base version has to match. A different
    BASE still refuses (the guard's whole point), which the wrong-tag test
    above already pins with a version no entry carries."""
    version = top_version()
    proc, out = run(tmp_path, "--tag", f"v{version}-beta.1")
    assert proc.returncode == 0, proc.stderr
    assert out.read_text(encoding='utf-8').startswith(f"# LED Raster Designer v{version}")


def test_refuses_a_version_file_with_no_entries(tmp_path):
    empty = tmp_path / "VERSION.txt"
    empty.write_text("LED RASTER DESIGNER - VERSION HISTORY\n===\n\n", encoding='utf-8')
    proc, _ = run(tmp_path, version_file=empty)
    assert proc.returncode != 0
    assert "no version entry" in (proc.stdout + proc.stderr)


# ── No entry may be dropped ──────────────────────────────────────────────

def test_every_entry_in_version_txt_reaches_the_notes(tmp_path):
    """The failure this is really guarding: a parser change quietly drops
    entries and the release under-reports what shipped. Nothing else would
    notice - the notes would still look complete."""
    version, body = gen.read_top_entry(VERSION_TXT)
    expected = [l for l in body if gen.BULLET.match(l)]
    proc, out = run(tmp_path, "--tag", version)
    assert proc.returncode == 0, proc.stderr

    text = out.read_text(encoding='utf-8')
    rendered = len(re.findall(r"^- ", text, re.M))
    assert rendered == len(expected), (
        f"{len(expected)} entries in VERSION.txt but {rendered} in the notes")

    # and each one is present by its opening words, not merely by count
    for line in expected:
        opening = gen.BULLET.match(line).group(3)[:38]
        flat = " ".join(text.split())
        assert " ".join(opening.split()) in flat, f"entry missing: {opening!r}"


def test_sections_are_features_first_fixes_last(tmp_path):
    """Uses a fixed sample, NOT the live VERSION.txt. Asserting against
    whatever happens to be at the top made this fail the moment a patch
    release (fixes only, no "What's new") landed there - the test was
    tracking today's release shape instead of the ordering rule."""
    vf = tmp_path / "VERSION.txt"
    vf.write_text(SAMPLE, encoding='utf-8')                       # NEW + CHANGE + both FIX kinds
    proc, out = run(tmp_path, "--tag", "9.9.9", version_file=vf)
    assert proc.returncode == 0, proc.stderr
    headings = re.findall(r"^## (.+)$", out.read_text(encoding='utf-8'), re.M)
    assert headings[0] == "What's new"
    assert headings[-1] == "Install"
    assert headings.index("Changes worth knowing about") < headings.index(
        "Fixes that change numbers on drawings you already have")
    # the fixes that change existing drawings must precede the routine ones
    assert headings.index(
        "Fixes that change numbers on drawings you already have") \
        < headings.index("Other fixes")


def test_the_live_version_txt_still_generates(tmp_path):
    """Whatever shape the current top entry is, it must produce notes."""
    proc, out = run(tmp_path, "--tag", top_version())
    assert proc.returncode == 0, proc.stderr
    headings = re.findall(r"^## (.+)$", out.read_text(encoding='utf-8'), re.M)
    assert headings, "no sections rendered"
    assert headings[-1] == "Install"


# ── Ordering inside an entry ─────────────────────────────────────────────

SAMPLE = """v9.9.9 - January 1, 2099
----------------------------

SCREEN GROUPS - one wall, however many cabinet sizes

- NEW: Lead sentence. Once grouped:
  - first sub point
    continued on the next line
  - second sub point
  Trailing prose that belongs AFTER the list.

- FIX (IMPORTANT): Something that changes numbers.

- CHANGE: Something deliberately different.

FIXES THAT CHANGE NUMBERS ON DRAWINGS YOU ALREADY HAVE

Intro prose that is not a bullet and must not become one.

- FIX: An ordinary fix.
"""


def test_prose_after_a_list_stays_after_the_list(tmp_path):
    """A bullet's parts must keep their order. Flattening to "all prose then
    all sub-points" stranded an "Once grouped:" lead-in from its own list."""
    vf = tmp_path / "VERSION.txt"
    vf.write_text(SAMPLE, encoding='utf-8')
    proc, out = run(tmp_path, "--tag", "9.9.9", version_file=vf)
    assert proc.returncode == 0, proc.stderr
    text = out.read_text(encoding='utf-8')
    assert text.index("Once grouped") < text.index("first sub point")
    assert text.index("second sub point") < text.index("Trailing prose")
    assert "continued on the next line" in " ".join(text.split())


def test_section_intro_prose_does_not_become_an_entry(tmp_path):
    vf = tmp_path / "VERSION.txt"
    vf.write_text(SAMPLE, encoding='utf-8')
    proc, out = run(tmp_path, "--tag", "9.9.9", version_file=vf)
    assert proc.returncode == 0, proc.stderr
    assert len(re.findall(r"^- ", out.read_text(encoding='utf-8'), re.M)) == 4


def test_area_label_only_when_it_reads_as_a_tag():
    # short heading -> label; long heading -> none, rather than a mouthful
    assert gen.area_label("SCREEN GROUPS - one wall, however many") == "Screen groups"
    assert gen.area_label("PORT MAPPING") == "Port mapping"
    assert gen.area_label(
        "FIXES THAT CHANGE NUMBERS ON DRAWINGS YOU ALREADY HAVE") is None


def test_headings_with_a_lowercase_tail_are_still_headings():
    """Anchoring this pattern with $ silently matched no real heading, which
    cost every area label without failing anything."""
    assert gen.SECTION_HEADING.match("SCREEN GROUPS - one wall, however many")
    assert gen.SECTION_HEADING.match("EXPORT, AND THE APP OPENING IN A BROWSER")
    assert gen.post_heading("CTRL+A SELECTS ALL SCREENS")
    blocks = gen.parse_post(["CTRL+A SELECTS ALL SCREENS", "- FIX: x."])
    assert blocks[0]["text"] == "Ctrl+A selects all screens"
    blocks = gen.parse_post(["SVG EXPORT", "PSD LAYERS FOR EVERY ELEMENT", "- FIX: x."])
    assert [b["text"] for b in blocks if b["type"] == "h"] == ["SVG export", "PSD layers for every element"]
    assert not gen.SECTION_HEADING.match("Five passes over the group work")
    assert not gen.SECTION_HEADING.match("These were found by going back over")


def test_no_checked_in_release_notes_file():
    """A checked-in copy is the thing this replaced; if one comes back it will
    be stale within a release and nothing else will say so."""
    tracked = subprocess.run(["git", "ls-files", "RELEASE_NOTES.md"],
                             capture_output=True, text=True, cwd=ROOT).stdout
    assert not tracked.strip(), (
        "RELEASE_NOTES.md is tracked again - the release body is generated "
        "from src/VERSION.txt, so a checked-in copy can only go stale")


# ── A patch release is fixes and nothing else ────────────────────────────

PATCH_ONLY = """v9.9.9 - January 1, 2099
----------------------------

- FIX: One thing that was wrong.

- FIX: Another thing that was wrong.
"""

MIXED = """v9.9.9 - January 1, 2099
----------------------------

- FIX (IMPORTANT): A figure on your drawing changed.

- FIX: Something ordinary.
"""


def test_a_fixes_only_release_does_not_say_other_fixes(tmp_path):
    """"Other fixes" has nothing to be other THAN on a patch release, and
    reads as though the real list is somewhere further up the page."""
    vf = tmp_path / "VERSION.txt"
    vf.write_text(PATCH_ONLY, encoding='utf-8')
    proc, out = run(tmp_path, "--tag", "9.9.9", version_file=vf)
    assert proc.returncode == 0, proc.stderr
    text = out.read_text(encoding='utf-8')
    assert "## Fixes" in text
    assert "## Other fixes" not in text
    assert "Everything else that was wrong" not in text


def test_other_fixes_survives_when_it_is_doing_real_work(tmp_path):
    """With the important-fixes section present, "other" distinguishes the
    two - renaming there would lose that."""
    vf = tmp_path / "VERSION.txt"
    vf.write_text(MIXED, encoding='utf-8')
    proc, out = run(tmp_path, "--tag", "9.9.9", version_file=vf)
    assert proc.returncode == 0, proc.stderr
    text = out.read_text(encoding='utf-8')
    assert "## Other fixes" in text
    assert "## Fixes that change numbers on drawings you already have" in text


# ── A feature release is a post, not a sorted list ───────────────────────

POST = """v9.9.9 - January 1, 2099
----------------------------

The lede, first paragraph.

LED Raster Designer 1.0 is the lede's second paragraph, and SR - 400 A is
prose too.

THE FIRST THING - and a tail on its heading

Prose under the heading.
Continued on the next line.

- NEW: A bullet under the first thing.
  - a sub point

Prose after the bullet.

FIX LIST

- FIX: One line.
- FIX (IMPORTANT): Another line.
"""


def test_an_entry_that_opens_with_prose_is_a_post_in_document_order(tmp_path):
    """A post keeps the order it was written in: lede, headings as written,
    prose, bullets - nothing regrouped into What's new / Other fixes."""
    vf = tmp_path / "VERSION.txt"
    vf.write_text(POST, encoding='utf-8')
    proc, out = run(tmp_path, "--tag", "9.9.9", version_file=vf)
    assert proc.returncode == 0, proc.stderr
    text = out.read_text(encoding='utf-8')
    headings = re.findall(r"^## (.+)$", text, re.M)
    assert headings == ["The first thing", "Fix list", "Install"], (
        "a prose line that opens with capitals is not a heading in a post")
    flat = " ".join(text.split())
    for a, b in [("The lede, first", "1.0 is the lede's second paragraph"),
                 ("1.0 is the lede's second paragraph, and SR - 400 A is prose too.",
                  "## The first thing"),
                 ("and a tail on its heading", "Prose under the heading. Continued"),
                 ("Prose under the heading", "- A bullet under the first thing"),
                 ("a sub point", "Prose after the bullet"),
                 ("Prose after the bullet", "## Fix list"),
                 ("- One line.", "- Another line.")]:
        assert flat.index(a) < flat.index(b), (a, b)
    # the kind is not printed in a post, and IMPORTANT is not either
    assert "NEW:" not in text and "FIX:" not in text and "IMPORTANT" not in text
    # every bullet still renders as one bullet
    assert len(re.findall(r"^- ", text, re.M)) == 3


def test_a_list_entry_is_not_mistaken_for_a_post(tmp_path):
    """SAMPLE opens with a heading, so it keeps the sorted shape."""
    vf = tmp_path / "VERSION.txt"
    vf.write_text(SAMPLE, encoding='utf-8')
    proc, out = run(tmp_path, "--tag", "9.9.9", version_file=vf)
    assert proc.returncode == 0, proc.stderr
    assert "## What's new" in out.read_text(encoding='utf-8')
    assert not gen.has_lede(SAMPLE.splitlines()[2:])
    assert gen.has_lede(POST.splitlines()[2:])


# ── Product spellings and units survive the sentence-casing ──────────────

def test_sentence_case_keeps_product_spellings_and_units():
    """An ALL-CAPS heading is sentence-cased, but the tokens the product
    spells its own way keep that spelling, and a figure keeps its unit's
    capital: 'True1 and powerCON on 110V and 120V', never 'powercon' and
    '110v'."""
    assert gen.sentence_case("TRUE1 AND POWERCON ON 110V AND 120V") == \
        "True1 and powerCON on 110V and 120V"
    assert gen.sentence_case("EDISON, L6-20 AND L21-30 ON A MULTI") == \
        "Edison, L6-20 and L21-30 on a Multi"
    assert gen.sentence_case("NOVASTAR AND BROMPTON AT 30A AND 200W") == \
        "NovaStar and Brompton at 30A and 200W"
    assert gen.sentence_case("SVG EXPORT, PSD LAYERS") == "SVG export, PSD layers"
    assert gen.sentence_case("CTRL+A SELECTS ALL") == "Ctrl+A selects all"
    assert gen.sentence_case("SCREEN GROUPS") == "Screen groups"
    # a word that only starts like a unit or a product is not one
    assert gen.sentence_case("A VAN WITH 5 WALLS") == "A van with 5 walls"
    # the app's own words keep their spelling: acronyms and feature names
    # (the 1.7.0 post printed "Ip addresses" and "Quick palettes")
    assert gen.sentence_case("IP ADDRESSES ON THE PROCESSORS") == "IP addresses on the processors"
    assert gen.sentence_case("QUICK PALETTES") == "Quick Palettes"
    assert gen.sentence_case("THE IDM LOCATOR, OBJ AND 3D") == "The IDM Locator, OBJ and 3D"
    assert gen.sentence_case("A QUICK LOOK AT THE PALETTES") == "A quick look at the palettes"
    # every reader of a heading uses the same rule
    assert gen.area_label("TRUE1 ON 120V - the tail") == "True1 on 120V"
    assert gen.derive_summary(["POWERCON AT 110V - one wall"]) == "powerCON at 110V: one wall."


def _entry_of(version):
    """The v<version> entry of the live VERSION.txt, as its own version file
    text, so the generator can be run for that tag whatever entry is on top."""
    lines = VERSION_TXT.read_text(encoding='utf-8').splitlines()
    starts = [i for i, l in enumerate(lines) if gen.VERSION_HEADER.match(l)]
    for n, i in enumerate(starts):
        if gen.VERSION_HEADER.match(lines[i]).group(1) == version:
            end = starts[n + 1] if n + 1 < len(starts) else len(lines)
            return "\n".join(lines[i:end]) + "\n"
    raise AssertionError(f"no v{version} entry in {VERSION_TXT}")


def test_the_1_3_0_notes_read_true1_and_powercon_on_110v_and_120v(tmp_path):
    version_file = tmp_path / "VERSION.txt"
    version_file.write_text(_entry_of("1.3.0"), encoding='utf-8')
    proc, out = run(tmp_path, "--tag", "v1.3.0", version_file=version_file)
    assert proc.returncode == 0, proc.stderr
    headings = re.findall(r"^## (.+)$", out.read_text(encoding='utf-8'), re.M)
    assert "True1 and powerCON on 110V and 120V" in headings, headings
    assert not any(re.search(r"powercon|true1|\b\d+[vaw]\b", h) for h in headings), headings


def test_no_live_heading_loses_a_product_spelling(tmp_path):
    """Whatever entry is on top, no rendered heading carries a lower-cased
    product name or unit."""
    proc, out = run(tmp_path, "--tag", top_version())
    assert proc.returncode == 0, proc.stderr
    headings = re.findall(r"^## (.+)$", out.read_text(encoding='utf-8'), re.M)
    bad = [h for h in headings
           if re.search(r"\b(powercon|true1|edison|novastar|brompton|l6-20|l21-30)\b|\b\d+[vaw]\b", h)
           or re.search(r"\b(Ip|Idm|Obj|3d)\b|Quick palettes", h)]
    assert not bad, bad


# ── Fixes that change counts keep their heading ──────────────────────────

_NUMBER_WORDS = {"two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7,
                 "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12}


def test_count_changing_fixes_keep_a_heading_of_their_own(tmp_path):
    """A post prints its bullets without their kind, so a FIX (IMPORTANT)
    is marked only by the heading over it. In the live top entry every
    important fix sits under a heading with no ordinary fix beside it, the
    way v1.5.0 put them under "Opening a 1.4 show", and the rendered post
    keeps that heading. A lede that counts them ("Three of the fixes")
    must count right."""
    version, body = gen.read_top_entry(VERSION_TXT)
    if not gen.has_lede(body):
        pytest.skip("the top entry is a list; build() lifts IMPORTANT fixes itself")
    blocks = gen.parse_post(body)
    sections, heading, lede = {}, None, []
    for b in blocks:
        if b["type"] == "h":
            heading = b["text"]
        elif b["type"] == "item":
            sections.setdefault(heading, []).append(b["important"])
        elif heading is None:
            lede.append(b["text"])
    important = sum(sum(flags) for flags in sections.values())
    for h, flags in sections.items():
        if any(flags):
            assert h is not None, "an important fix sits in the lede"
            assert all(flags), f"heading {h!r} mixes important and ordinary fixes"
    proc, out = run(tmp_path, "--tag", version)
    assert proc.returncode == 0, proc.stderr
    rendered = re.findall(r"^## (.+)$", out.read_text(encoding="utf-8"), re.M)
    for h, flags in sections.items():
        if any(flags):
            assert h in rendered, (h, rendered)
    m = re.search(r"\b(\d+|%s) of the fixes\b" % "|".join(_NUMBER_WORDS), " ".join(lede), re.I)
    if m:
        said = m.group(1).lower()
        assert int(_NUMBER_WORDS.get(said, said)) == important, (
            f"the lede says {m.group(0)!r} but the entry has {important} important fixes")
