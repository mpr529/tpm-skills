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


class FinalizeDeckTest(unittest.TestCase):
    def test_reports_each_kind_of_open_item_by_slide(self):
        proc, _ = run(deck())
        self.assertEqual(proc.returncode, 0, proc.stderr)
        out = proc.stdout
        self.assertIn("slide 1: note (will delete)", out)
        self.assertIn("slide 2: placeholder (will delete): [The one or two things", out)
        self.assertIn("slide 2: draft (needs a lead): We lack a UX owner", out)
        self.assertIn("slide 2: draft (needs a lead): TO DO confirm or delete • Still yellow", out)
        self.assertIn("slide 2: bracket (needs a lead): [Leads: still has brackets]", out)
        self.assertIn("slide 2: draft (needs a lead): Pick a pilot", out)

    def test_leaves_confirmed_text_alone(self):
        proc, requests = run(deck())
        self.assertNotIn("A draft the lead kept", proc.stdout)
        self.assertNotIn("Confirmed row", proc.stdout)
        deleted = [r["deleteObject"]["objectId"] for r in requests if "deleteObject" in r]
        for oid in ("confirmed", "written-box", "draft", "retyped", "tbl"):
            self.assertNotIn(oid, deleted)

    def test_deletes_only_unfilled_boxes_and_the_intro_note(self):
        _, requests = run(deck())
        deleted = sorted(r["deleteObject"]["objectId"] for r in requests if "deleteObject" in r)
        self.assertEqual(deleted, ["empty-box", "intro-note"])

    def test_replaces_template_wording_once_each_across_the_deck(self):
        _, requests = run(deck())
        swaps = {
            r["replaceAllText"]["containsText"]["text"]: r["replaceAllText"]["replaceText"]
            for r in requests
            if "replaceAllText" in r
        }
        self.assertEqual(
            swaps[
                " · Yellow items are for the initiative leads to confirm · Italic text is drafted from Jira"
            ],
            "",
        )
        self.assertEqual(swaps["Draft from Jira · confirm or delete"], "From Jira")
        self.assertEqual(swaps["Likely focus · draft from Jira"], "Likely focus")
        self.assertNotIn("Question to raise · draft", swaps)

    def test_clear_yellow_whitens_drafts_and_drops_the_tag_but_not_text(self):
        proc, requests = run(deck(), "--clear-yellow")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("will clear", proc.stdout)
        fills = [r["updateShapeProperties"] for r in requests if "updateShapeProperties" in r]
        ids = {f["objectId"] for f in fills}
        self.assertEqual(ids, {"written-box", "draft"})
        outline = [f for f in fills if "outline" in f["fields"]]
        self.assertEqual([f["objectId"] for f in outline], ["written-box"])
        cells = [
            r["updateTableCellProperties"] for r in requests if "updateTableCellProperties" in r
        ]
        where = [
            (c["tableRange"]["location"]["rowIndex"], c["tableRange"]["location"]["columnIndex"])
            for c in cells
        ]
        self.assertEqual(where, [(1, 1)])
        self.assertTrue(
            any(
                r.get("replaceAllText", {}).get("containsText", {}).get("text")
                == "TO DO  confirm or delete\n"
                for r in requests
            )
        )
        deleted = {r["deleteObject"]["objectId"] for r in requests if "deleteObject" in r}
        self.assertFalse(deleted & ids)

    def test_clear_yellow_leaves_bracket_text_for_a_lead(self):
        proc, _ = run(deck(), "--clear-yellow", "--strict")
        self.assertEqual(proc.returncode, 3)
        self.assertIn("bracket (needs a lead)", proc.stdout)

    def test_clear_yellow_is_off_by_default(self):
        _, requests = run(deck())
        self.assertFalse(any("updateShapeProperties" in r for r in requests))

    def test_a_finished_deck_has_nothing_to_report_and_passes_strict(self):
        done = {
            "slides": [
                {"objectId": "s1", "pageElements": [shape("t", "Concerns, asks and FYIs")]},
            ]
        }
        proc, requests = run(done, "--strict")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("0 unresolved item(s)", proc.stdout)
        self.assertEqual(requests, [])

    def test_strict_exits_3_while_a_lead_item_remains(self):
        proc, _ = run(deck(), "--strict")
        self.assertEqual(proc.returncode, 3)

    def test_accepts_a_deck_without_the_content_wrapper(self):
        proc, _ = run(deck(), wrap=False)
        self.assertEqual(proc.returncode, 0, proc.stderr)

    def test_rejects_input_with_no_slides(self):
        proc, _ = run({"nothing": []})
        self.assertEqual(proc.returncode, 2)
        self.assertIn("no slides", proc.stderr)


if __name__ == "__main__":
    unittest.main()
