#!/usr/bin/env python3
"""Turn the top entry of src/VERSION.txt into the GitHub release body.

WHY THIS EXISTS
    release.yml used to publish with generate_release_notes: true, which
    builds the body from the COMMIT LIST - so the notes written for users in
    VERSION.txt were thrown away and readers got a wall of commit subjects.
    Replacing that with a hand-maintained RELEASE_NOTES.md fixed the output
    but created a new way to rot: forget to regenerate it and the next
    release ships the previous version's text, silently and plausibly.

    So the release body is generated from VERSION.txt at build time. There is
    one source of truth, and it is the file the changelog already lives in.

WHAT IT GUARANTEES
    --tag makes the build FAIL if the top entry of VERSION.txt is not the
    version being tagged. Shipping v0.12.0 with v0.11.0's notes is exactly
    the mistake this is here to prevent, and a failed build is a much
    cheaper way to find out than a published release.

FORMAT IT EXPECTS (VERSION.txt)
    v0.11.0 - August 8, 2026
    ----------------------------

    SECTION HEADING IN CAPS
    - NEW: One-line summary. Then as much prose as it needs, wrapped and
      indented two spaces.
      - a sub-point, indented two, continued at four
    - FIX (IMPORTANT): ...
    - CHANGE: ...

OUTPUT
    Markdown ordered features first and fixes last, because that is the order
    a release is read in: what did I gain, what changed under me, what got
    fixed. The IMPORTANT fixes are lifted into their own section - they are
    the ones that change figures someone may have already ordered against,
    and they must not be buried among routine fixes.

A RELEASE POST (the second shape)
    A feature release reads better as a post than as a sorted list: a lede,
    then a section per thing with a paragraph or two saying what it does and
    why, then the fix list at the end. An entry that OPENS WITH PROSE - any
    line before its first heading or bullet - is rendered in that order, as
    written:

    v1.0.0 - September 16, 2026
    ----------------------------

    The lede. One or more paragraphs, blank line between them.

    THE HARDWARE TRAY
    Prose under the heading, as many paragraphs as it needs.
    - NEW: a bullet, rendered as a plain bullet (the kind is not printed)

    FIX LIST
    - FIX: one line each

    Headings are written in caps (so the parser knows them) and printed in
    sentence case, so keep product names out of them. Nothing is regrouped
    and no section is invented; what you wrote is what ships.
"""

import argparse
import re
import sys
import textwrap
from pathlib import Path

VERSION_HEADER = re.compile(r"^v(\d[\w.]*) - (.+)$")
# Deliberately NOT anchored with $: real headings carry a lowercase tail
# ("SCREEN GROUPS - one wall, however many cabinet sizes"), and anchoring
# silently matched none of them. Prose cannot match it either way - the run of
# 4+ shouty characters has to come immediately after the first, so "Five
# passes over the new group work" fails on "ive".
SECTION_HEADING = re.compile(r"^[A-Z][A-Z0-9]*[A-Z0-9 ,&/'()+-]{4,}")   # + for "CTRL+A ..."
BULLET = re.compile(r"^- (NEW|FIX|CHANGE)(?: \((IMPORTANT)\))?: (.*)$")

# An area label is only worth printing when it is short enough to read as a
# tag. "SCREEN GROUPS - one wall..." gives "Screen groups"; a heading like
# "FIXES THAT CHANGE NUMBERS ON DRAWINGS YOU ALREADY HAVE" gives nothing,
# which is correct - it describes the section, not the entry's subject.
MAX_AREA = 20

# Words a sentence-cased heading keeps in capitals.
ACRONYMS = {"SVG", "PSD", "PNG", "PDF", "XML", "CSV", "LED", "USB", "CAT", "L21-30", "L6-20",
            "CVT", "SCR", "IP", "IDM", "OBJ", "3D"}
# Product spellings a sentence-cased heading keeps as they are written -
# "TRUE1 AND POWERCON" is "True1 and powerCON", never "True1 and powercon".
PRESERVED = {"powerCON", "True1", "Edison", "Multi", "NovaStar", "Brompton", "Windows"}
_PRESERVED_BY_LOWER = {w.lower(): w for w in PRESERVED}
# The app's own feature names, spelled as the app spells them: "QUICK
# PALETTES" is "Quick Palettes", never "Quick palettes". Matched as a whole
# phrase, so "quick" or "palettes" on its own stays an ordinary word.
PRESERVED_PHRASES = ("Quick Palettes", "IDM Locator", "Swap mode", "Header/Footer",
                     "Output to Display", "Show Look", "Pixel Map", "Cabinet ID", "X and Y")
# A figure with its unit keeps the unit's capital: 110V, 30A, 200W.
UNIT_TOKEN = re.compile(r"^\d+[VAW]$", re.I)
# The token the case rules run over: a run of letters, digits and hyphens,
# so "L21-30" and "powerCON" are each one token.
_TOKEN = re.compile(r"\b([A-Za-z0-9-]+)\b")


def keep_case(token):
    """The spelling a heading token keeps after sentence-casing."""
    upper = token.upper()
    if upper in ACRONYMS or UNIT_TOKEN.match(token):
        return upper
    return _PRESERVED_BY_LOWER.get(token.lower(), token)


def sentence_case(head):
    """An ALL-CAPS heading head as a sentence: first letter, the rest lower,
    then the tokens the product spells its own way put back."""
    if not head:
        return head
    text = head[0].upper() + head[1:].lower()
    # a key name after "+" keeps its capital: "Ctrl+A", not "Ctrl+a"
    text = re.sub(r"\+([a-z])\b", lambda m: "+" + m.group(1).upper(), text)
    text = _TOKEN.sub(lambda m: keep_case(m.group(1)), text)
    for phrase in PRESERVED_PHRASES:
        text = re.sub(r"\b%s\b" % re.escape(phrase), phrase, text, flags=re.I)
    return text


def area_label(heading):
    head = heading.split(" - ")[0].split(",")[0].strip()
    if not head or len(head) > MAX_AREA:
        return None
    return sentence_case(head)


def derive_summary(lines):
    """A lede from the first section heading, so CI needs no extra file.

    "SCREEN GROUPS - one wall, however many cabinet sizes" becomes
    "Screen groups: one wall, however many cabinet sizes." A heading with no
    descriptive tail gives nothing, and the notes simply open at the first
    section - better than inventing a sentence.
    """
    for raw in lines:
        line = raw.rstrip()
        if not line.strip() or line.startswith(("-", " ")):
            continue
        if SECTION_HEADING.match(line) and " - " in line:
            head, tail = line.split(" - ", 1)
            return f"{sentence_case(head)}: {tail.strip()}."
        if SECTION_HEADING.match(line):
            return None
    return None


def parse_entry(lines):
    """Parse one version entry into ordered items.

    Each item keeps its parts IN ORDER - prose, list, prose - because the
    prose after a list is not a footnote, it is the rest of the sentence.
    Flattening it to "all text then all bullets" scrambles the reading order
    (it stranded an "Once grouped:" lead-in from its own list).
    """
    items, section, cur = [], "", None
    for raw in lines:
        line = raw.rstrip()
        if not line.strip():
            continue
        m = BULLET.match(line)
        if m:
            cur = {
                "kind": m.group(1),
                "important": bool(m.group(2)),
                "area": area_label(section),
                "parts": [{"type": "p", "text": m.group(3)}],
            }
            items.append(cur)
        elif line.startswith("  - "):
            if cur is None:
                continue
            if not cur["parts"] or cur["parts"][-1]["type"] != "ul":
                cur["parts"].append({"type": "ul", "items": []})
            cur["parts"][-1]["items"].append(line[4:])
        elif line.startswith("    ") and cur and cur["parts"] \
                and cur["parts"][-1]["type"] == "ul":
            cur["parts"][-1]["items"][-1] += " " + line.strip()
        elif line.startswith("  "):
            if cur is None:
                continue
            if cur["parts"][-1]["type"] == "p":
                cur["parts"][-1]["text"] += " " + line.strip()
            else:
                cur["parts"].append({"type": "p", "text": line.strip()})
        elif SECTION_HEADING.match(line):
            section, cur = line, None
        else:
            cur = None          # section intro prose; not part of any bullet
    return items


def read_top_entry(version_txt):
    lines = Path(version_txt).read_text(encoding="utf-8").splitlines()
    starts = [i for i, l in enumerate(lines) if VERSION_HEADER.match(l)]
    if not starts:
        raise SystemExit(f"{version_txt}: no version entry found")
    first = starts[0]
    end = starts[1] if len(starts) > 1 else len(lines)
    version = VERSION_HEADER.match(lines[first]).group(1)
    return version, lines[first + 2:end]


def wrap(text, indent="", first=None):
    return textwrap.fill(text, width=92, initial_indent=first if first is not None
                         else indent, subsequent_indent=indent,
                         break_long_words=False, break_on_hyphens=False)


def render_item(item):
    out, first = [], True
    for part in item["parts"]:
        if part["type"] == "p":
            if first:
                lead = f'**{item["area"]}:** ' if item["area"] else ""
                out.append(wrap(lead + part["text"], indent="  ", first="- "))
                first = False
            else:
                out.append("")
                out.append(wrap(part["text"], indent="  "))
        else:
            out.extend(wrap(s, indent="    ", first="  - ") for s in part["items"])
    return "\n".join(out)


SECTIONS = [
    ("What's new", "The headline of this release.",
     lambda i: i["kind"] == "NEW"),
    ("Changes worth knowing about",
     "Behaviour that is deliberately different from the last version.",
     lambda i: i["kind"] == "CHANGE"),
    ("Fixes that change numbers on drawings you already have",
     "These correct figures you may have already read off a drawing and "
     "ordered against. Worth a minute before your next show.",
     lambda i: i["kind"] == "FIX" and i["important"]),
    ("Other fixes", "Everything else that was wrong and now is not.",
     lambda i: i["kind"] == "FIX" and not i["important"]),
]

INSTALL = """## Install

**macOS:** download the `.dmg` and drag the app to Applications. The first time you open
it, go to System Settings > Privacy & Security and click Open Anyway.

**Windows:** download the file ending in `_windows_setup.exe` and run it. If Windows
shows "Windows protected your PC", click More info, then Run anyway. It installs for you
alone, so it does not ask for an administrator password, and adds LED Raster Designer to
the Start menu and to Settings > Apps. A new version installs over the old one and keeps
your presets and settings.

If you ran the app from the `.zip` before, you can delete that folder once setup is done.
Your presets and settings are kept. The `.zip` is still attached to this release if you
would rather run the app without installing it.

SHA-256 checksums for every file are attached as `checksums.txt`.
"""


def build(version, items, summary=None):
    md = [f"# LED Raster Designer v{version}", ""]
    if summary:
        md += [wrap(summary), ""]

    groups = [(title, blurb, [i for i in items if matches(i)])
              for title, blurb, matches in SECTIONS]
    groups = [g for g in groups if g[2]]

    # A patch release is fixes and nothing else, and then "Other fixes"
    # has nothing to be other THAN - it reads as though the real list is
    # somewhere further up the page. Only rename when it stands alone; when
    # the important-fixes section is also present, "other" is doing real work.
    if len(groups) == 1 and groups[0][0] == "Other fixes":
        # No blurb: "## Fixes" followed by "What this release fixes." says
        # the same thing twice, and a patch release should be quick to read.
        groups = [("Fixes", "", groups[0][2])]

    for title, blurb, group in groups:
        md += [f"## {title}", ""]
        if blurb:
            md += [wrap(blurb), ""]
        for item in group:
            md += [render_item(item), ""]
    md.append(INSTALL)
    return "\n".join(md)


def post_heading(line):
    """In a post a heading is a line whose head is written wholly in caps.

    The list shape's looser rule (a run of capitals, then anything) reads
    "LED Raster Designer 1.0 is the release..." as a heading and cut a lede
    in half; prose in a post starts with product names and "SR - 400 A"
    often enough that only an all-caps head can be a heading.
    """
    head = line.partition(" - ")[0]
    return bool(SECTION_HEADING.match(line)) and head == head.upper()


def has_lede(lines):
    """True when the entry opens with prose: a release post, not a list."""
    for raw in lines:
        line = raw.rstrip()
        if not line.strip():
            continue
        if BULLET.match(line) or SECTION_HEADING.match(line) or line.startswith(" "):
            return False
        return True
    return False


def parse_post(lines):
    """The entry as blocks IN DOCUMENT ORDER: heading, prose, item.

    Prose is a run of column-0 lines that are neither heading nor bullet,
    split into paragraphs at blank lines; an item is a bullet with its
    continuation, exactly as parse_entry reads one.
    """
    blocks, para, cur = [], [], None

    def flush():
        if para:
            blocks.append({"type": "p", "text": " ".join(para)})
            para.clear()

    for raw in lines:
        line = raw.rstrip()
        if not line.strip():
            flush()
            cur = None
            continue
        m = BULLET.match(line)
        if m:
            flush()
            cur = {"type": "item", "kind": m.group(1), "important": bool(m.group(2)),
                   "parts": [{"type": "p", "text": m.group(3)}]}
            blocks.append(cur)
        elif line.startswith("  - ") and cur:
            if cur["parts"][-1]["type"] != "ul":
                cur["parts"].append({"type": "ul", "items": []})
            cur["parts"][-1]["items"].append(line[4:])
        elif line.startswith("    ") and cur and cur["parts"][-1]["type"] == "ul":
            cur["parts"][-1]["items"][-1] += " " + line.strip()
        elif line.startswith("  ") and cur:
            if cur["parts"][-1]["type"] == "p":
                cur["parts"][-1]["text"] += " " + line.strip()
            else:
                cur["parts"].append({"type": "p", "text": line.strip()})
        elif post_heading(line):
            flush()
            cur = None
            head, _, tail = line.partition(" - ")
            # file formats stay capitals ("SVG export"), product spellings
            # and units keep theirs ("True1 and powerCON on 110V and 120V")
            blocks.append({"type": "h", "text": sentence_case(head)})
            if tail.strip():
                blocks.append({"type": "p", "text": tail.strip()})
        else:
            cur = None
            para.append(line.strip())
    flush()
    return blocks


def build_post(version, blocks):
    md = [f"# LED Raster Designer v{version}", ""]
    for b in blocks:
        if b["type"] == "h":
            md += [f"## {b['text']}", ""]
        elif b["type"] == "p":
            md += [wrap(b["text"]), ""]
        else:
            md += [render_item({"area": None, "parts": b["parts"]}), ""]
    md.append(INSTALL)
    return "\n".join(md)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--version-file", default="src/VERSION.txt")
    ap.add_argument("--out", default="RELEASE_NOTES.md")
    ap.add_argument("--tag", help="tag being built, e.g. v0.11.0 or 0.11.0. "
                                  "Build fails if VERSION.txt disagrees.")
    ap.add_argument("--summary", help="optional one-paragraph lede")
    args = ap.parse_args()

    version, body = read_top_entry(args.version_file)

    if args.tag:
        want = args.tag.lstrip("v")
        # A prerelease tag ships its base version's notes: v0.12.0-beta.1 IS
        # v0.12.0, offered early - there is no separate beta changelog to
        # ship, so only the base version has to match. A different base
        # (0.12.1 on a 0.12.0 entry) still refuses.
        want = want.split("-", 1)[0]
        if want != version:
            sys.exit(
                f"REFUSING TO BUILD NOTES: tag is v{want} but the top entry in "
                f"{args.version_file} is v{version}.\n"
                f"The release would have shipped the wrong version's notes. "
                f"Add the v{want} entry to {args.version_file}, or tag v{version}."
            )

    if has_lede(body):
        blocks = parse_post(body)
        items = [b for b in blocks if b["type"] == "item"]
        if not items:
            sys.exit(f"REFUSING TO BUILD NOTES: the v{version} post has no entries. "
                     f"Has the VERSION.txt bullet format changed?")
        Path(args.out).write_text(build_post(version, blocks), encoding="utf-8")
        shape = "post"
    else:
        summary = args.summary or derive_summary(body)
        items = parse_entry(body)
        if not items:
            sys.exit(f"REFUSING TO BUILD NOTES: no entries parsed for v{version}. "
                     f"Has the VERSION.txt bullet format changed?")
        Path(args.out).write_text(build(version, items, summary), encoding="utf-8")
        shape = "list"
    kinds = {}
    for i in items:
        kinds[i["kind"]] = kinds.get(i["kind"], 0) + 1
    print(f"wrote {args.out} for v{version} as a {shape}: {len(items)} entries "
          f"({', '.join(f'{v} {k}' for k, v in sorted(kinds.items()))})")


if __name__ == "__main__":
    main()
