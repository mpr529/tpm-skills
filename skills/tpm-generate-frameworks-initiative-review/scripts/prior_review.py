#!/usr/bin/env python3
"""Read the "next 2 weeks" focus rows out of a previous review deck.

  prior_review.py DECK.pptx

DECK.pptx is the previous review exported from Google Slides (drive_folder.py fetch). The
leads edited that slide, so its rows are what they committed to, not what the skill drafted.
Prints {"rows": [{"type", "when", "focus", "who", "carried"}]}, where `carried` counts how many
reviews the row has been carried over (0 when the row is new).

Exit codes: 2 bad input, 4 the focus slide or its table was not found.
"""

import json
import re
import sys
import zipfile

HEADING = re.compile(r"where will your focus be in the next 2 weeks", re.I)
CARRIED = re.compile(r"\s*\[Carried over(?: (\d+)x)?\]\s*", re.I)
SLIDE_RE = re.compile(r"^ppt/slides/slide(\d+)\.xml$")


def fail(code, msg):
    print(f"prior_review: {msg}", file=sys.stderr)
    sys.exit(code)


def cell_text(cell_xml):
    paragraphs = re.findall(r"<a:p>.*?</a:p>|<a:p .*?</a:p>", cell_xml, re.S)
    lines = ["".join(re.findall(r"<a:t>([^<]*)</a:t>", p)) for p in paragraphs] or [
        "".join(re.findall(r"<a:t>([^<]*)</a:t>", cell_xml))
    ]
    text = " ".join(line.strip() for line in lines if line.strip())
    return (
        text.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", '"')
        .replace("&apos;", "'")
    )


def table_rows(slide_xml):
    rows = []
    for tr in re.findall(r"<a:tr\b.*?</a:tr>", slide_xml, re.S):
        cells = [cell_text(tc) for tc in re.findall(r"<a:tc\b.*?</a:tc>", tr, re.S)]
        if cells:
            rows.append(cells)
    return rows


def focus_rows(path):
    try:
        archive = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as e:
        fail(2, f"cannot open {path}: {e}")
    slides = sorted((int(m.group(1)), n) for n in archive.namelist() if (m := SLIDE_RE.match(n)))
    for _, name in slides:
        xml = archive.read(name).decode("utf-8", "replace")
        if not HEADING.search(" ".join(re.findall(r"<a:t>([^<]*)</a:t>", xml))):
            continue
        rows = table_rows(xml)
        if not rows:
            continue
        out = []
        for cells in rows[1:]:  # first row is the header
            if len(cells) < 4 or not cells[2].strip():
                continue
            focus = cells[2]
            m = CARRIED.search(focus)
            carried = (int(m.group(1)) if m and m.group(1) else 1) if m else 0
            out.append(
                {
                    "type": cells[0].strip(),
                    "when": cells[1].strip(),
                    "focus": CARRIED.sub(" ", focus).strip(),
                    "who": cells[3].strip(),
                    "carried": carried,
                }
            )
        return out
    fail(
        4, "no slide titled 'Where will your focus be in the next 2 weeks?' with a table was found"
    )


def main():
    if len(sys.argv) != 2:
        fail(2, "usage: prior_review.py DECK.pptx")
    print(json.dumps({"rows": focus_rows(sys.argv[1])}))


if __name__ == "__main__":
    main()
