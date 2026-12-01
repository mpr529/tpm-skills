#!/usr/bin/env python3
"""Read the "next 2 weeks" focus rows out of a previous review deck.

  prior_review.py PRESENTATION.json

PRESENTATION.json is the Google Slides MCP `read_presentation` result for the previous review,
requested with `fields` of `slides.objectId`,
`slides.pageElements.shape.text.textElements.textRun.content` and
`slides.pageElements.table.tableRows.tableCells.text.textElements.textRun.content`. The leads
edited that slide, so its rows are what they committed to, not what the skill drafted.
Prints {"rows": [{"type", "when", "focus", "who", "carried"}]}, where `carried` counts how many
reviews the row has been carried over (0 when the row is new).

Exit codes: 2 bad input, 4 the focus slide or its table was not found.
"""

import json
import re
import sys

HEADING = re.compile(
    r"where will your focus be in the next 2 weeks|focus for the next 2 weeks", re.I
)
CARRIED = re.compile(r"\s*\[Carried over(?: (\d+)x)?\]\s*", re.I)

EXIT_BAD_INPUT = 2
EXIT_NOT_FOUND = 4
COL_TYPE, COL_WHEN, COL_FOCUS, COL_WHO = 0, 1, 2, 3
MIN_ROW_CELLS = COL_WHO + 1


def fail(code, msg):
    print(f"prior_review: {msg}", file=sys.stderr)
    sys.exit(code)


def runs_text(text):
    elements = (text or {}).get("textElements") or []
    joined = "".join((e.get("textRun") or {}).get("content", "") for e in elements)
    return " ".join(joined.split())


def slide_text(slide):
    parts = []
    for element in slide.get("pageElements") or []:
        parts.append(runs_text((element.get("shape") or {}).get("text")))
    return " ".join(parts)


def table_rows(slide):
    for element in slide.get("pageElements") or []:
        table = element.get("table")
        if not table:
            continue
        rows = [
            [runs_text(cell.get("text")) for cell in (row.get("tableCells") or [])]
            for row in (table.get("tableRows") or [])
        ]
        if rows and rows[0][:2] == ["Type", "When"]:
            return rows
    return []


def focus_rows(presentation):
    root = presentation.get("content", presentation) if isinstance(presentation, dict) else None
    if not isinstance(root, dict) or not isinstance(root.get("slides"), list):
        fail(EXIT_BAD_INPUT, "input is not a read_presentation result with a slides list")
    for slide in root["slides"]:
        if not HEADING.search(slide_text(slide)):
            continue
        rows = table_rows(slide)
        if not rows:
            continue
        out = []
        for cells in rows[1:]:
            if len(cells) < MIN_ROW_CELLS or not cells[COL_FOCUS].strip():
                continue
            focus = cells[COL_FOCUS]
            m = CARRIED.search(focus)
            carried = (int(m.group(1)) if m and m.group(1) else 1) if m else 0
            out.append(
                {
                    "type": cells[COL_TYPE].strip(),
                    "when": cells[COL_WHEN].strip(),
                    "focus": CARRIED.sub(" ", focus).strip(),
                    "who": cells[COL_WHO].strip(),
                    "carried": carried,
                }
            )
        return out
    fail(
        EXIT_NOT_FOUND,
        "no slide titled 'Focus for the next 2 weeks' (or the older 'Where will your focus be in the next 2 weeks?') with a table was found",
    )


def main():
    if len(sys.argv) != 2:
        fail(EXIT_BAD_INPUT, "usage: prior_review.py PRESENTATION.json")
    try:
        with open(sys.argv[1], encoding="utf-8") as fh:
            presentation = json.load(fh)
    except (OSError, ValueError) as e:
        fail(EXIT_BAD_INPUT, f"cannot read {sys.argv[1]}: {e}")
    print(json.dumps({"rows": focus_rows(presentation)}))


if __name__ == "__main__":
    main()
