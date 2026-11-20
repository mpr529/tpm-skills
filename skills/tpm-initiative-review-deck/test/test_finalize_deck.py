import json
import os
import subprocess
import sys
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(__file__), "..", "scripts", "finalize_deck.py")
TODO = {"red": 1.0, "green": 0.945098039, "blue": 0.749019608}
FOOTER = (
    "TPMO-1 Initiative Review · Generated 2026-11-09 · Yellow items are for the initiative "
    "leads to confirm · Italic text is drafted from Jira"
)


def text(value):
    return {"textElements": [{"textRun": {"content": value + "\n"}}]}


def size(w, h):
    return {"width": {"magnitude": w, "unit": "EMU"}, "height": {"magnitude": h, "unit": "EMU"}}


def at(x, y):
    return {"scaleX": 1, "scaleY": 1, "translateX": x, "translateY": y, "unit": "EMU"}


def shape(oid, value, fill=False, dash=False, x=0, y=0, w=1000, h=1000):
    props = {}
    if fill:
        props["shapeBackgroundFill"] = {"solidFill": {"color": {"rgbColor": TODO}}}
    if dash:
        props["outline"] = {"dashStyle": "DASH"}
    return {
        "objectId": oid,
        "size": size(w, h),
        "transform": at(x, y),
        "shape": {"shapeProperties": props, "text": text(value)},
    }


def cell(value, fill=False):
    props = {}
    if fill:
        props["tableCellBackgroundFill"] = {"solidFill": {"color": {"rgbColor": TODO}}}
    return {"text": text(value), "tableCellProperties": props}


def deck():
    return {
        "slides": [
            {
                "objectId": "s1",
                "pageElements": [
                    shape("footer1", FOOTER),
                    shape(
                        "intro-note",
                        "TO DO  Before you send: clear the yellow from each item you confirm.",
                        fill=True,
                        dash=True,
                    ),
                ],
            },
            {
                "objectId": "s2",
                "pageElements": [
                    shape("footer2", FOOTER),
                    shape("label", "Draft from Jira · confirm or delete"),
                    shape(
                        "empty-box",
                        "TO DO  [The one or two things that worry you most]",
                        fill=True,
                        dash=True,
                    ),
                    shape("written-box", "We lack a UX owner for the shell.", fill=True, dash=True),
                    shape("confirmed", "TO DO  confirm or delete\n• A draft the lead kept"),
                    shape("draft", "TO DO  confirm or delete\n• Still yellow", fill=True),
                    shape("retyped", "[Leads: still has brackets]"),
                    {
                        "objectId": "tbl",
                        "table": {
                            "tableRows": [
                                {
                                    "tableCells": [
                                        cell("Type"),
                                        cell("Likely focus · draft from Jira"),
                                    ]
                                },
                                {"tableCells": [cell("Decision"), cell("Pick a pilot", fill=True)]},
                                {"tableCells": [cell("Check-in"), cell("Confirmed row")]},
                            ]
                        },
                    },
                ],
            },
        ]
    }


def run(deck_json, *args, wrap=True):
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "deck.json")
        out = os.path.join(tmp, "cleanup.json")
        with open(path, "w") as fh:
            json.dump({"content": deck_json} if wrap else deck_json, fh)
        proc = subprocess.run(
            [sys.executable, "-I", SCRIPT, "--deck", path, "--out", out, *args],
            capture_output=True,
            text=True,
        )
        requests = None
        if os.path.exists(out):
            with open(out) as fh:
                requests = json.load(fh)
        return proc, requests


def swaps(requests):
    return {
        r["replaceAllText"]["containsText"]["text"]: r["replaceAllText"]["replaceText"]
        for r in requests
        if "replaceAllText" in r
    }


class FinalizeDeckTest(unittest.TestCase):
    def test_unanswered_brackets_stay_yellow_and_unfilled_in_the_report(self):
        _, requests = run(deck())
        touched = {
            r["updateShapeProperties"]["objectId"] for r in requests if "updateShapeProperties" in r
        }
        self.assertNotIn("empty-box", touched)

    def test_clears_the_yellow_by_default_and_keeps_every_box(self):
        proc, requests = run(deck())
        self.assertEqual(proc.returncode, 0, proc.stderr)
        fills = [r["updateShapeProperties"] for r in requests if "updateShapeProperties" in r]
        ids = {f["objectId"] for f in fills}
        self.assertEqual(ids, {"written-box", "draft"})
        outlined = sorted(f["objectId"] for f in fills if "outline" in f["fields"])
        self.assertEqual(outlined, ["written-box"])
        cells = [
            r["updateTableCellProperties"] for r in requests if "updateTableCellProperties" in r
        ]
        where = [
            (c["tableRange"]["location"]["rowIndex"], c["tableRange"]["location"]["columnIndex"])
            for c in cells
        ]
        self.assertEqual(where, [(1, 1)])

    def test_deletes_only_the_intro_note(self):
        _, requests = run(deck())
        deleted = [r["deleteObject"]["objectId"] for r in requests if "deleteObject" in r]
        self.assertEqual(deleted, ["intro-note"])

    def test_drops_the_tags_and_leaves_the_text(self):
        _, requests = run(deck())
        s = swaps(requests)
        self.assertEqual(s["TO DO  confirm or delete\n"], "")
        self.assertEqual(s["TO DO  "], "")
        order = [
            r["replaceAllText"]["containsText"]["text"] for r in requests if "replaceAllText" in r
        ]
        self.assertLess(order.index("TO DO  confirm or delete\n"), order.index("TO DO  "))
        self.assertFalse(any("deleteText" in r or "insertText" in r for r in requests))

    def test_replaces_template_wording_once_each_across_the_deck(self):
        _, requests = run(deck())
        s = swaps(requests)
        self.assertEqual(
            s[
                " · Yellow items are for the initiative leads to confirm · Italic text is drafted from Jira"
            ],
            "",
        )
        self.assertEqual(s["Draft from Jira · confirm or delete"], "From Jira")
        self.assertEqual(s["Likely focus · draft from Jira"], "Likely focus")
        self.assertNotIn("Question to raise · draft", s)

    def test_clears_the_asks_slide_talking_points_and_their_column_label(self):
        d = deck()
        d["slides"].append(
            {
                "objectId": "s2",
                "pageElements": [
                    {
                        "objectId": "asks",
                        "table": {
                            "tableRows": [
                                {"tableCells": [cell("Ask"), cell("Talking point · draft")]},
                                {
                                    "tableCells": [
                                        cell("CUBE-11 Cube support"),
                                        cell("Bring a start date", fill=True),
                                    ]
                                },
                            ]
                        },
                    }
                ],
            }
        )
        proc, requests = run(d)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(swaps(requests)["Talking point · draft"], "Talking point")
        cleared = [
            r["updateTableCellProperties"]["objectId"]
            for r in requests
            if "updateTableCellProperties" in r
        ]
        self.assertIn("asks", cleared)

    def test_reports_what_was_uncertain_in_two_lists(self):
        proc, _ = run(deck())
        out = proc.stdout
        self.assertIn("Cleared without a sign-off", out)
        self.assertIn("slide 2: Still yellow", out)
        self.assertIn("Pick a pilot", out)
        self.assertIn("Left for a lead", out)
        self.assertIn("[The one or two things", out)
        self.assertIn("[Leads: still has brackets]", out)
        self.assertNotIn("We lack a UX owner", out)

    def test_bracketed_text_is_never_deleted(self):
        _, requests = run(deck())
        deleted = {r["deleteObject"]["objectId"] for r in requests if "deleteObject" in r}
        self.assertFalse(deleted & {"empty-box", "retyped"})

    def test_strict_exits_3_while_bracketed_text_remains(self):
        proc, _ = run(deck(), "--strict")
        self.assertEqual(proc.returncode, 3)

    def test_a_finished_deck_has_nothing_to_report_and_passes_strict(self):
        done = {
            "slides": [
                {
                    "objectId": "s1",
                    "pageElements": [
                        shape("t", "Concerns, asks and FYIs"),
                        shape("f", "TPMO-1 Initiative Review · Generated 2026-11-09"),
                    ],
                },
            ]
        }
        proc, requests = run(done, "--strict")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(requests, [])

    def test_deletes_the_intro_note_even_if_its_tag_was_removed(self):
        d = deck()
        d["slides"][0]["pageElements"][1] = shape(
            "intro-note", "Before you send: fill the brackets.", fill=True
        )
        _, requests = run(d)
        deleted = [r["deleteObject"]["objectId"] for r in requests if "deleteObject" in r]
        self.assertEqual(deleted, ["intro-note"])

    def test_refuses_a_deck_that_is_not_an_initiative_review(self):
        other = {"slides": [{"objectId": "s1", "pageElements": [shape("t", "Quarterly plan")]}]}
        proc, requests = run(other)
        self.assertEqual(proc.returncode, 4)
        self.assertIsNone(requests)
        self.assertIn("does not look like an initiative review deck", proc.stderr)
        forced, _ = run(other, "--force")
        self.assertEqual(forced.returncode, 0, forced.stderr)

    def test_refuses_a_deck_whose_title_is_not_a_review_title(self):
        d = deck()
        d["title"] = "Quarterly plan"
        proc, _ = run(d)
        self.assertEqual(proc.returncode, 4)
        d["title"] = "TPMO-1 Initiative Review 2026-11-09"
        proc, _ = run(d)
        self.assertEqual(proc.returncode, 0, proc.stderr)

    def test_a_heads_up_gap_cell_stays_yellow_and_is_left_for_a_lead(self):
        d = deck()
        d["slides"][1]["pageElements"][-1]["table"]["tableRows"].append(
            {
                "tableCells": [
                    cell("TPMO-9 Capability"),
                    cell(
                        "AT RISK · EXTERNAL\nVendor is late.\nTO DO  [Not in Heads Up yet: log it there, or delete this reason]",
                        fill=True,
                    ),
                ]
            }
        )
        proc, requests = run(d)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        where = [
            (c["tableRange"]["location"]["rowIndex"], c["tableRange"]["location"]["columnIndex"])
            for c in (
                r["updateTableCellProperties"] for r in requests if "updateTableCellProperties" in r
            )
        ]
        self.assertNotIn((3, 1), where)
        self.assertIn("[Not in Heads Up yet", proc.stdout)
        strict, _ = run(d, "--strict")
        self.assertEqual(strict.returncode, 3)

    def test_accepts_a_deck_without_the_content_wrapper(self):
        proc, _ = run(deck(), wrap=False)
        self.assertEqual(proc.returncode, 0, proc.stderr)

    def test_rejects_input_with_no_slides(self):
        proc, _ = run({"nothing": []})
        self.assertEqual(proc.returncode, 2)
        self.assertIn("no slides", proc.stderr)


if __name__ == "__main__":
    unittest.main()
