import json
import os
import subprocess
import sys
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(__file__), "..", "scripts", "prior_review.py")


def text(value):
    return {"textElements": [{"textRun": {"content": value if value else "\n"}}]}


def slide(title, rows):
    table = {"tableRows": [{"tableCells": [{"text": text(cell)} for cell in row]} for row in rows]}
    return {
        "objectId": "review01",
        "pageElements": [{"shape": {"text": text(title)}}, {"table": table}],
    }


def run(path):
    return subprocess.run([sys.executable, "-I", SCRIPT, path], capture_output=True, text=True)


class PriorReviewTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = os.path.join(self.tmp.name, "prior.json")

    def write(self, slides, wrap=True):
        body = {"content": {"slides": slides}} if wrap else {"slides": slides}
        with open(self.path, "w") as fh:
            json.dump(body, fh)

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
        self.write([other, slide("Where will your focus be in the next 2 weeks?", rows)])
        result = run(self.path)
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

    def test_accepts_a_result_without_the_content_wrapper(self):
        rows = [["Type", "When", "Focus", "Who"], ["Decision", "Now", "Review A & B", "Sam"]]
        self.write([slide("Where will your focus be in the next 2 weeks?", rows)], wrap=False)
        self.assertEqual(json.loads(run(self.path).stdout)["rows"][0]["focus"], "Review A & B")

    def test_reads_the_title_the_builder_writes(self):
        rows = [["Type", "When", "Focus", "Who"], ["Decision", "Now", "Pick a pilot", "Sam"]]
        self.write([slide("Focus for the next 2 weeks", rows)])
        self.assertEqual(json.loads(run(self.path).stdout)["rows"][0]["focus"], "Pick a pilot")

    def test_deck_without_the_focus_slide_exits_4(self):
        self.write([slide("Concerns, asks and FYIs", [["Type", "x", "y", "z"]])])
        result = run(self.path)
        self.assertEqual(result.returncode, 4)
        self.assertIn("no slide titled", result.stderr)

    def test_not_a_presentation_exits_2(self):
        with open(self.path, "w") as fh:
            fh.write("not json")
        self.assertEqual(run(self.path).returncode, 2)
        with open(self.path, "w") as fh:
            fh.write('{"nothing": 1}')
        self.assertEqual(run(self.path).returncode, 2)


if __name__ == "__main__":
    unittest.main()
