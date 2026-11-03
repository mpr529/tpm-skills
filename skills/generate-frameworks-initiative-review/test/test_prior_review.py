import json
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile

SCRIPT = os.path.join(os.path.dirname(__file__), "..", "scripts", "prior_review.py")


def cell(text):
    runs = "".join(f"<a:p><a:r><a:t>{line}</a:t></a:r></a:p>" for line in text.split("\n"))
    return f"<a:tc><a:txBody>{runs}</a:txBody></a:tc>"


def slide(title, rows):
    body = "".join("<a:tr>" + "".join(cell(c) for c in row) + "</a:tr>" for row in rows)
    return f"<p:sld><a:p><a:r><a:t>{title}</a:t></a:r></a:p><a:tbl>{body}</a:tbl></p:sld>"


def write_deck(path, slides):
    with zipfile.ZipFile(path, "w") as z:
        for i, xml in enumerate(slides, 1):
            z.writestr(f"ppt/slides/slide{i}.xml", xml)


def run(path):
    return subprocess.run([sys.executable, "-I", SCRIPT, path], capture_output=True, text=True)


class PriorReviewTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.deck = os.path.join(self.tmp.name, "deck.pptx")

    def test_reads_the_edited_rows_and_carried_counts(self):
        header = ["Type", "When", "Likely focus · draft from Jira", "Who"]
        rows = [
            header,
            ["Decision", "This week", "TPMO-9101 confirm the start date", "Alex Rivera"],
            [
                "Check-in",
                "11/10",
                "TPMO-9108 schedule the security review  [Carried over]",
                "Sam Chen",
            ],
            ["Decision", "No date", "TPMO-9103 confirm QA sign-off  [Carried over 3x]", "–"],
            ["Customer", "", "", ""],
        ]
        other = slide("Concerns, asks and FYIs", [["Type", "x", "y", "z"]])
        write_deck(self.deck, [other, slide("Where will your focus be in the next 2 weeks?", rows)])
        result = run(self.deck)
        self.assertEqual(result.returncode, 0, result.stderr)
        got = json.loads(result.stdout)["rows"]
        self.assertEqual([r["carried"] for r in got], [0, 1, 3])
        self.assertEqual(got[1]["focus"], "TPMO-9108 schedule the security review")
        self.assertEqual(
            got[0],
            {
                "type": "Decision",
                "when": "This week",
                "focus": "TPMO-9101 confirm the start date",
                "who": "Alex Rivera",
                "carried": 0,
            },
        )

    def test_unescapes_xml_entities(self):
        rows = [["Type", "When", "Focus", "Who"], ["Decision", "Now", "Review A &amp; B", "Sam"]]
        write_deck(self.deck, [slide("Where will your focus be in the next 2 weeks?", rows)])
        self.assertEqual(json.loads(run(self.deck).stdout)["rows"][0]["focus"], "Review A & B")

    def test_deck_without_the_focus_slide_exits_4(self):
        write_deck(self.deck, [slide("Concerns, asks and FYIs", [["Type", "x", "y", "z"]])])
        result = run(self.deck)
        self.assertEqual(result.returncode, 4)
        self.assertIn("no slide titled", result.stderr)

    def test_not_a_pptx_exits_2(self):
        with open(self.deck, "w") as fh:
            fh.write("not a zip")
        self.assertEqual(run(self.deck).returncode, 2)


if __name__ == "__main__":
    unittest.main()
