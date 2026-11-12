#!/usr/bin/env python3
"""Find what an initiative lead still has to resolve in a review deck and build the cleanup.

Input is a `read_presentation` result for the deck (the JSON the Slides MCP returns, with or
without its `content` wrapper). The deck marks every open item in the same way: a pale yellow
fill (the `todo` tint) and a purple `TO DO` tag on the bracketed boxes. A lead clears the fill
when they confirm a draft.

Report: for each slide, every unresolved item, as one of
  placeholder  a bracketed box nobody filled in (tag `TO DO` and the template text unchanged;
               the builder draws it as one yellow, dashed shape, so one id is deleted)
  draft        yellow fill still on a drafted box or table cell
  bracket      text that still starts with `[`
  note         the "Before you send" box on the intro slide

Cleanup (--out): Slides batchUpdate requests that
  - delete each unfilled placeholder together with its dashed outline, and the intro note
  - replace the footer and column wording that only explains the template
It never deletes a draft or any text a lead wrote. Send the requests only after the user says yes.

--clear-yellow also clears the yellow: every draft box and cell is set to white, its dashed outline
is removed, and the "TO DO  confirm or delete" tag is dropped, so the end user does not clear each
one by hand. It is for when the leads have confirmed everything. It keeps the text, so anything a
lead never looked at stays in the deck, and that is why the report lists every item first and the
request is sent only after the user says yes. Bracketed text is never cleared.

Exit codes: 0 report written (or, with --strict, nothing unresolved), 2 bad input,
3 --strict and something is still unresolved after the planned cleanup.

Usage: finalize_deck.py --deck deck.json [--out cleanup.json] [--report report.json]
                        [--clear-yellow] [--strict]
"""

import argparse
import json
import re
import sys

# The yellow the builder uses for open items (slides_requests.js, C.todo = FFF1BF).
TODO_RGB = (1.0, 0xF1 / 255, 0xBF / 255)
TOLERANCE = 0.02
TODO_TAG = "TO DO"
INTRO_NOTE_START = "Before you send"
WHITE = {"red": 1.0, "green": 1.0, "blue": 1.0}
DRAFT_TAG = f"{TODO_TAG}  confirm or delete\n"

# Wording that only explains the template. Replaced everywhere in the deck after the leads finish.
REPLACEMENTS = [
    (
        " · Yellow items are for the initiative leads to confirm · Italic text is drafted from Jira",
        "",
    ),
    ("Draft from Jira · confirm or delete", "From Jira"),
    ("Mitigation / question to raise · draft", "Mitigation / question to raise"),
    ("Question to raise · draft", "Question to raise"),
    ("Likely focus · draft from Jira", "Likely focus"),
    ("Likely focus · draft", "Likely focus"),
]


def fail(code, msg):
    print(f"finalize_deck: {msg}", file=sys.stderr)
    sys.exit(code)


def load(path):
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, json.JSONDecodeError) as e:
        fail(2, f"cannot read {path}: {e}")
    data = data.get("content", data) if isinstance(data, dict) else {}
    if not isinstance(data.get("slides"), list):
        fail(2, "the file has no slides; save the result of read_presentation for the deck")
    return data


def is_todo_fill(fill):
    color = ((fill or {}).get("solidFill") or {}).get("color", {}).get("rgbColor")
    if color is None:
        return False
    rgb = (color.get("red", 0.0), color.get("green", 0.0), color.get("blue", 0.0))
    return all(abs(a - b) <= TOLERANCE for a, b in zip(rgb, TODO_RGB))


def text_of(text_block):
    runs = (text_block or {}).get("textElements", [])
    return "".join(r.get("textRun", {}).get("content", "") for r in runs).strip()


def snippet(text, n=70):
    one = re.sub(r"\s+", " ", text)
    return one if len(one) <= n else one[: n - 1] + "…"


def scan(deck):
    """Returns (items, deletions, texts). Items are dicts; deletions are object ids."""
    items, deletions, texts = [], [], []
    for number, slide in enumerate(deck["slides"], start=1):
        elements = slide.get("pageElements", [])
        for el in elements:
            shape, table = el.get("shape"), el.get("table")
            if shape:
                text = text_of(shape.get("text"))
                texts.append(text)
                fill = is_todo_fill((shape.get("shapeProperties") or {}).get("shapeBackgroundFill"))
                if text.startswith(TODO_TAG):
                    body = text[len(TODO_TAG) :].strip()
                    if body.startswith(INTRO_NOTE_START):
                        items.append(_item(number, "note", text, el["objectId"], True))
                        deletions.append(el["objectId"])
                        continue
                    if body.startswith("[") and body.endswith("]"):
                        items.append(_item(number, "placeholder", body, el["objectId"], True))
                        deletions.append(el["objectId"])
                        continue
                if fill:
                    outline = (shape.get("shapeProperties") or {}).get("outline", {})
                    dashed = outline.get("dashStyle")
                    item = _item(number, "draft", text, el["objectId"], False)
                    item["shape"] = {"id": el["objectId"], "dashed": dashed not in (None, "SOLID")}
                    items.append(item)
                elif text.startswith("["):
                    items.append(_item(number, "bracket", text, el["objectId"], False))
            elif table:
                for r, row in enumerate(table.get("tableRows", [])):
                    for c, cell in enumerate(row.get("tableCells", [])):
                        text = text_of(cell.get("text"))
                        texts.append(text)
                        where = f"{el['objectId']} r{r + 1}c{c + 1}"
                        props = cell.get("tableCellProperties") or {}
                        if is_todo_fill(props.get("tableCellBackgroundFill")):
                            item = _item(number, "draft", text, where, False)
                            item["cell"] = {"id": el["objectId"], "row": r, "col": c}
                            items.append(item)
                        elif text.startswith("["):
                            items.append(_item(number, "bracket", text, where, False))
    return items, list(dict.fromkeys(deletions)), texts


def _item(slide, kind, text, where, deletable):
    return {
        "slide": slide,
        "kind": kind,
        "where": where,
        "text": snippet(text),
        "deletable": deletable,
    }


def clear_requests(items):
    """Requests that turn each yellow draft white and drop its dashed outline."""
    reqs = []
    white = {"solidFill": {"color": {"rgbColor": WHITE}}}
    for item in items:
        if "shape" in item:
            oid = item["shape"]["id"]
            reqs.append(
                {
                    "updateShapeProperties": {
                        "objectId": oid,
                        "shapeProperties": {"shapeBackgroundFill": white},
                        "fields": "shapeBackgroundFill.solidFill.color",
                    }
                }
            )
            if item["shape"]["dashed"]:
                reqs.append(
                    {
                        "updateShapeProperties": {
                            "objectId": oid,
                            "shapeProperties": {"outline": {"propertyState": "NOT_RENDERED"}},
                            "fields": "outline.propertyState",
                        }
                    }
                )
        elif "cell" in item:
            c = item["cell"]
            reqs.append(
                {
                    "updateTableCellProperties": {
                        "objectId": c["id"],
                        "tableRange": {
                            "location": {"rowIndex": c["row"], "columnIndex": c["col"]},
                            "rowSpan": 1,
                            "columnSpan": 1,
                        },
                        "tableCellProperties": {"tableCellBackgroundFill": white},
                        "fields": "tableCellBackgroundFill.solidFill.color",
                    }
                }
            )
    return reqs


def requests_for(deletions, texts, items=None, clear=False):
    blob = "\n".join(texts)
    reqs = [{"deleteObject": {"objectId": oid}} for oid in deletions]
    if clear:
        reqs += clear_requests(items or [])
    for old, new in REPLACEMENTS:
        if old in blob:
            reqs.append(
                {
                    "replaceAllText": {
                        "containsText": {"text": old, "matchCase": True},
                        "replaceText": new,
                    }
                }
            )
    if clear and any(DRAFT_TAG.strip() in t for t in texts):
        reqs.append(
            {
                "replaceAllText": {
                    "containsText": {"text": DRAFT_TAG, "matchCase": True},
                    "replaceText": "",
                }
            }
        )
    return reqs


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--deck", required=True, help="read_presentation JSON for the deck")
    ap.add_argument("--out", help="write the cleanup batchUpdate requests here")
    ap.add_argument("--report", help="write the report as JSON here")
    ap.add_argument(
        "--clear-yellow",
        action="store_true",
        help="also turn every remaining yellow draft white and drop its TO DO tag",
    )
    ap.add_argument("--strict", action="store_true", help="exit 3 if anything stays unresolved")
    args = ap.parse_args()

    deck = load(args.deck)
    items, deletions, texts = scan(deck)
    reqs = requests_for(deletions, texts, items, args.clear_yellow)

    cleared = [i for i in items if args.clear_yellow and i["kind"] == "draft"]
    open_items = [i for i in items if not i["deletable"] and i not in cleared]
    for i in items:
        mark = "will delete" if i["deletable"] else "will clear" if i in cleared else "needs a lead"
        print(f"slide {i['slide']}: {i['kind']} ({mark}): {i['text']}")
    wording = [r for r in reqs if "replaceAllText" in r]
    print(
        f"{len(items)} unresolved item(s): {len(open_items)} need a lead, "
        f"{len(cleared)} yellow drafts the cleanup clears, "
        f"{len(items) - len(open_items) - len(cleared)} unfilled boxes or notes it deletes; "
        f"{len(wording)} template wording change(s)"
    )
    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            json.dump(reqs, fh, indent=2, ensure_ascii=False)
        print(args.out)
    if args.report:
        with open(args.report, "w", encoding="utf-8") as fh:
            json.dump({"items": items, "requests": len(reqs)}, fh, indent=2, ensure_ascii=False)
    if args.strict and open_items:
        sys.exit(3)


if __name__ == "__main__":
    main()
