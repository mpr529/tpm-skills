#!/usr/bin/env python3
"""Clean up a review deck once its leads are done and say what was uncertain.

Input is a `read_presentation` result for the deck (the JSON the Slides MCP returns, with or
without its `content` wrapper). The deck marks every open item with a pale yellow fill (the
`todo` tint) and a purple `TO DO` tag. The leads' text is theirs: this never deletes or rewrites it.

Cleanup (--out): Slides batchUpdate requests that
  - clear the yellow everywhere: each marked box or cell goes white and loses its dashed outline
  - drop every `TO DO` tag (and the "confirm or delete" line) and leave the text in place
  - delete the intro "Before you send" note
  - replace the footer and column wording that only explains the template
Bracketed text is never cleared or deleted, and its box keeps the yellow so it does not look
finished; it stays so the lead can still fill it in.

Report (stdout, for the person running the skill, not the deck): what was cleared, and what was
uncertain, in two lists:
  cleared without a sign-off  drafts that still carried the "confirm or delete" tag, so nobody
                              marked them confirmed, plus drafted table cells, which carry no tag
  left for a lead             bracketed text that was never filled in

Exit codes: 0 report written (or, with --strict, no bracketed text left), 2 bad input,
3 --strict and bracketed text is still in the deck, 4 the deck is not an initiative review deck
(its title or footers do not match; --force skips that check).

Usage: finalize_deck.py --deck deck.json [--out cleanup.json] [--report report.json] [--strict] [--force]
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
FOOTER_MARK = re.compile(r"TPMO-\d+ Initiative Review · Generated \d{4}-\d{2}-\d{2}")
TITLE_MARK = re.compile(r"^TPMO-\d+ Initiative Review \d{4}-\d{2}-\d{2}$")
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
        for el in slide.get("pageElements", []):
            shape, table = el.get("shape"), el.get("table")
            if shape:
                text = text_of(shape.get("text"))
                texts.append(text)
                props = shape.get("shapeProperties") or {}
                body = text[len(TODO_TAG) :].strip() if text.startswith(TODO_TAG) else text
                if body.startswith(INTRO_NOTE_START):
                    items.append(_item(number, "note", text, el["objectId"]))
                    deletions.append(el["objectId"])
                    continue
                fill = is_todo_fill(props.get("shapeBackgroundFill"))
                kind = "bracket" if body.startswith("[") else "draft" if fill else None
                if kind is None:
                    continue
                shown = body.removeprefix("confirm or delete").strip().lstrip("•").strip()
                item = _item(number, kind, shown or body, el["objectId"])
                if fill:
                    dashed = (props.get("outline") or {}).get("dashStyle")
                    item["shape"] = {"id": el["objectId"], "dashed": dashed not in (None, "SOLID")}
                item["tagged"] = DRAFT_TAG.strip() in text
                items.append(item)
            elif table:
                for r, row in enumerate(table.get("tableRows", [])):
                    for c, cell in enumerate(row.get("tableCells", [])):
                        text = text_of(cell.get("text"))
                        texts.append(text)
                        where = f"{el['objectId']} r{r + 1}c{c + 1}"
                        props = cell.get("tableCellProperties") or {}
                        fill = is_todo_fill(props.get("tableCellBackgroundFill"))
                        kind = "bracket" if text.startswith("[") else "draft" if fill else None
                        if kind is None:
                            continue
                        item = _item(number, kind, text, where)
                        if fill:
                            item["cell"] = {"id": el["objectId"], "row": r, "col": c}
                        item["tagged"] = False
                        items.append(item)
    return items, list(dict.fromkeys(deletions)), texts


def _item(slide, kind, text, where):
    return {"slide": slide, "kind": kind, "where": where, "text": snippet(text)}


def clear_requests(items):
    """Requests that turn each yellow box or cell white and drop its dashed outline."""
    reqs = []
    white = {"solidFill": {"color": {"rgbColor": WHITE}}}
    for item in items:
        if item["kind"] == "bracket":
            continue  # an unanswered placeholder stays yellow so it does not look finished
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


def check_review_deck(deck, texts):
    """A message when this is not an initiative review deck built by this skill, else None."""
    title = deck.get("title")
    if isinstance(title, str) and not TITLE_MARK.match(title.strip()):
        return f'the deck title "{title}" is not "<KEY> Initiative Review <YYYY-MM-DD>"'
    if not FOOTER_MARK.search("\n".join(texts)):
        return 'no slide footer reads "<KEY> Initiative Review · Generated <date>"'
    return None


def replace_all(old, new):
    return {
        "replaceAllText": {
            "containsText": {"text": old, "matchCase": True},
            "replaceText": new,
        }
    }


def requests_for(deletions, texts, items):
    blob = "\n".join(texts)
    reqs = [{"deleteObject": {"objectId": oid}} for oid in deletions]
    reqs += clear_requests(items)
    # The "confirm or delete" line goes whole; every other tag loses only its label.
    if DRAFT_TAG.strip() in blob:
        reqs.append(replace_all(DRAFT_TAG, ""))
    if TODO_TAG in blob:
        reqs.append(replace_all(f"{TODO_TAG}  ", ""))
    reqs += [replace_all(old, new) for old, new in REPLACEMENTS if old in blob]
    return reqs


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    ap.add_argument("--deck", required=True, help="read_presentation JSON for the deck")
    ap.add_argument("--out", help="write the cleanup batchUpdate requests here")
    ap.add_argument("--report", help="write the report as JSON here")
    ap.add_argument("--strict", action="store_true", help="exit 3 if bracketed text remains")
    ap.add_argument(
        "--force", action="store_true", help="skip the check that this is a review deck"
    )
    args = ap.parse_args()

    deck = load(args.deck)
    items, deletions, texts = scan(deck)
    problem = None if args.force else check_review_deck(deck, texts)
    if problem:
        fail(
            4,
            f"this does not look like an initiative review deck: {problem}. Nothing was changed.",
        )
    reqs = requests_for(deletions, texts, items)

    drafts = [i for i in items if i["kind"] == "draft"]
    unsigned = [i for i in drafts if i["tagged"] or "cell" in i]
    brackets = [i for i in items if i["kind"] == "bracket"]
    notes = [i for i in items if i["kind"] == "note"]
    cleared = [i for i in items if ("shape" in i or "cell" in i) and i["kind"] != "bracket"]
    print(
        f"Cleared the yellow on {len(cleared)} item(s), "
        f"dropped the TO DO tags, deleted {len(notes)} intro note(s)."
    )
    if unsigned:
        print("Cleared without a sign-off (nobody marked these confirmed):")
        for i in unsigned:
            print(f"  slide {i['slide']}: {i['text']}")
    if brackets:
        print("Left for a lead (bracketed text, still yellow):")
        for i in brackets:
            print(f"  slide {i['slide']}: {i['text']}")
    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            json.dump(reqs, fh, indent=2, ensure_ascii=False)
        print(args.out)
    if args.report:
        with open(args.report, "w", encoding="utf-8") as fh:
            json.dump(
                {"items": items, "unsigned": unsigned, "brackets": brackets, "requests": len(reqs)},
                fh,
                indent=2,
                ensure_ascii=False,
            )
    if args.strict and brackets:
        sys.exit(3)


if __name__ == "__main__":
    main()
