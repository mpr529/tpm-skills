#!/usr/bin/env python3
"""Read the "next 2 weeks" focus rows out of a previous review deck.

  prior_review.py PRESENTATION.json

PRESENTATION.json is the Google Slides MCP `read_presentation` result for the previous review,
requested with `fields` of `slides.objectId`, `slides.pageElements.transform` and
`slides.pageElements.shape.text.textElements.textRun.content`. The leads edited that slide, so
its rows are what they committed to, not what the skill drafted.

The slide is a grid of text boxes (one per cell), not a Slides table. The header row (Type,
When, ...) fixes the column positions; every row of boxes below it is one focus row.
Prints {"rows": [{"type", "when", "focus", "who", "carried"}]}, where `carried` counts how many
reviews the row has been carried over (0 when the row is new).

Exit codes: 2 bad input, 4 the focus slide or its rows were not found.
"""

import json
import re
import sys

HEADING = re.compile(r"where will your focus be in the next 2 weeks", re.I)
CARRIED = re.compile(r"\s*\[Carried over(?: (\d+)x)?\]\s*", re.I)
X_TOLERANCE = 40000  # EMU: cells in one column share a left edge to within a hair
Y_TOLERANCE = 20000  # EMU: cells in one row share a top edge


def fail(code, msg):
    print(f"prior_review: {msg}", file=sys.stderr)
    sys.exit(code)


def element_text(element):
    runs = (((element.get("shape") or {}).get("text") or {}).get("textElements")) or []
    text = "".join((r.get("textRun") or {}).get("content", "") for r in runs)
    return " ".join(text.split())


def boxes(slide):
    out = []
    for element in slide.get("pageElements") or []:
        transform = element.get("transform") or {}
        text = element_text(element)
        if "translateX" not in transform and not text:
            continue
        out.append((transform.get("translateX", 0), transform.get("translateY", 0), text))
    return out


def rows_of(slide):
    items = boxes(slide)
    header = sorted(
        (b for b in items if b[2] == "Type"),
        key=lambda b: b[1],
    )
    for type_box in header:
        same_row = sorted(
            (b for b in items if abs(b[1] - type_box[1]) <= Y_TOLERANCE), key=lambda b: b[0]
        )
        cols = [b[0] for b in same_row]
        if len(cols) < 4 or [b[2] for b in same_row[:2]] != ["Type", "When"]:
            continue
        cols = cols[:4]
        below = sorted((b for b in items if b[1] > type_box[1] + Y_TOLERANCE), key=lambda b: b[1])
        rows = []
        for x, y, text in below:
            col = next((i for i, cx in enumerate(cols) if abs(x - cx) <= X_TOLERANCE), None)
            if col is None:
                continue
            if rows and abs(rows[-1]["y"] - y) <= Y_TOLERANCE:
                rows[-1]["cells"][col] = text
            else:
                rows.append({"y": y, "cells": [""] * 4})
                rows[-1]["cells"][col] = text
        return [r["cells"] for r in rows]
    return []


def focus_rows(presentation):
    root = presentation.get("content", presentation) if isinstance(presentation, dict) else None
    if not isinstance(root, dict) or not isinstance(root.get("slides"), list):
        fail(2, "input is not a read_presentation result with a slides list")
    for slide in root["slides"]:
        heading = " ".join(text for _, _, text in boxes(slide))
        if not HEADING.search(heading):
            continue
        cells = rows_of(slide)
        if not cells:
            continue
        out = []
        for row in cells:
            if not row[2].strip():
                continue
            focus = row[2]
            m = CARRIED.search(focus)
            carried = (int(m.group(1)) if m and m.group(1) else 1) if m else 0
            out.append(
                {
                    "type": row[0].strip(),
                    "when": row[1].strip(),
                    "focus": CARRIED.sub(" ", focus).strip(),
                    "who": row[3].strip(),
                    "carried": carried,
                }
            )
        return out
    fail(4, "no slide titled 'Where will your focus be in the next 2 weeks?' with rows was found")


def main():
    if len(sys.argv) != 2:
        fail(2, "usage: prior_review.py PRESENTATION.json")
    try:
        with open(sys.argv[1], encoding="utf-8") as fh:
            presentation = json.load(fh)
    except (OSError, ValueError) as e:
        fail(2, f"cannot read {sys.argv[1]}: {e}")
    print(json.dumps({"rows": focus_rows(presentation)}))


if __name__ == "__main__":
    main()
