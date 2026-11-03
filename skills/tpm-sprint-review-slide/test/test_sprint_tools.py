import contextlib
import io
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import sprint_tools  # noqa: E402

ACTIVE = (
    "com.atlassian.greenhopper.service.sprint.Sprint@3be2764[activatedDate=2026-10-14T15:02:27.177Z,"
    "autoStartStop=false,completeDate=<null>,endDate=2026-10-28T15:40:00.000Z,"
    "goal=Ship export, CSV writer\nHarden prod, id=7 in text,id=49124,incompleteIssuesDestinationId=<null>,"
    "name=Cube 10/14/26 - 10/28/26,rapidViewId=23122,sequence=49124,startDate=2026-10-14T15:40:00.000Z,"
    "state=ACTIVE,synced=false]"
)
CLOSED = (
    "com.atlassian.greenhopper.service.sprint.Sprint@1[activatedDate=2026-09-30T15:00:00.000Z,"
    "autoStartStop=false,completeDate=2026-10-14T15:00:00.000Z,endDate=2026-10-14T15:00:00.000Z,"
    "goal=<null>,id=48761,incompleteIssuesDestinationId=<null>,name=9/30/26 - 10/14/26,"
    "rapidViewId=23123,sequence=48761,startDate=2026-09-30T15:00:00.000Z,state=CLOSED,synced=false]"
)


def status(cat):
    return {"name": cat.title(), "statusCategory": {"key": cat}}


def issue(key, itype, cat, epic=None, parent=None, points=None, sprints=None):
    fields = {
        "issuetype": {"name": itype},
        "status": status(cat),
        "summary": f"{key} summary",
        "customfield_13721": epic,
        "customfield_10214": points,
        "customfield_12020": sprints,
    }
    if parent:
        fields["parent"] = {"key": parent}
    return {"key": key, "fields": fields}


def run(argv):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        sprint_tools.main(argv)
    return json.loads(out.getvalue())


class ParseSprintTest(unittest.TestCase):
    def test_goal_with_commas_and_newlines(self):
        s = sprint_tools.parse_sprint(ACTIVE)
        self.assertEqual(s["id"], "49124")
        self.assertEqual(s["board"], "23122")
        self.assertEqual(s["state"], "ACTIVE")
        self.assertEqual(s["name"], "Cube 10/14/26 - 10/28/26")
        self.assertEqual(s["goal"], "Ship export, CSV writer\nHarden prod, id=7 in text")
        self.assertIsNone(s["complete"])

    def test_null_goal_is_empty(self):
        self.assertEqual(sprint_tools.parse_sprint(CLOSED)["goal"], "")

    def test_goal_containing_field_names(self):
        raw = ACTIVE.replace("goal=Ship export", "goal=Ship export,id=7,name=Bogus,rapidViewId=1")
        s = sprint_tools.parse_sprint(raw)
        self.assertEqual(
            (s["id"], s["name"], s["board"]), ("49124", "Cube 10/14/26 - 10/28/26", "23122")
        )
        self.assertTrue(
            s["goal"].startswith("Ship export,id=7,name=Bogus,rapidViewId=1, CSV writer")
        )

    def test_object_form_without_id(self):
        self.assertIsNone(sprint_tools.parse_sprint({"name": "S", "state": "future"})["id"])

    def test_object_form(self):
        s = sprint_tools.parse_sprint(
            {"id": 5, "name": "S5", "state": "active", "boardId": 9, "goal": None}
        )
        self.assertEqual((s["id"], s["board"], s["state"], s["goal"]), ("5", "9", "ACTIVE", ""))


class CommandsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def write(self, issues, wrap=True):
        path = os.path.join(self.tmp.name, f"r{len(os.listdir(self.tmp.name))}.json")
        with open(path, "w") as fh:
            json.dump({"issues": issues} if wrap else issues, fh)
        return path

    def test_sprints_dedupes_and_puts_active_first(self):
        path = self.write(
            [
                issue("A-1", "Task", "done", sprints=[CLOSED, ACTIVE]),
                issue("A-2", "Task", "new", sprints=[ACTIVE]),
            ]
        )
        rows = run(["sprints", path])
        self.assertEqual([r["id"] for r in rows], ["49124", "48761"])
        self.assertEqual(rows[0]["issues"], 2)

    def test_sprints_custom_field(self):
        item = issue("A-1", "Task", "new")
        item["fields"]["customfield_1"] = [ACTIVE]
        rows = run(["sprints", "--sprint-field", "customfield_1", self.write([item])])
        self.assertEqual(rows[0]["board"], "23122")

    def test_summarize_groups_by_epic(self):
        first = self.write(
            [
                issue("C-1", "Task", "done", epic="C-100", points=3),
                issue("C-2", "Task", "indeterminate", epic="C-100", points=2),
                issue("C-3", "Sub-task", "done", parent="C-1", points=1),
                issue("C-50", "Epic", "indeterminate"),
            ]
        )
        second = self.write(
            [
                issue("C-4", "Sub-task", "new", parent="C-999"),
                issue("C-5", "Bug", "new"),
            ],
            wrap=False,
        )
        result = run(["summarize", first, second])
        self.assertEqual((result["tickets"], result["done"]), (6, 2))
        epics = {e["epic"]: e for e in result["epics"]}
        self.assertEqual(set(epics), {"C-100", "C-50", "parent:C-999", "no-epic"})
        c100 = epics["C-100"]
        self.assertEqual((c100["total"], c100["done"], c100["in_progress"]), (3, 2, 1))
        self.assertEqual((c100["points_total"], c100["points_done"], c100["pointed"]), (6, 4, 3))
        self.assertEqual(result["epics"][0]["epic"], "C-100")

    def test_sprints_tolerates_a_sprint_without_id(self):
        path = self.write(
            [issue("A-1", "Task", "new", sprints=[{"name": "No id", "state": "active"}, ACTIVE])]
        )
        self.assertEqual(len(run(["sprints", path])), 2)

    def test_rows_without_key_or_fields_fail_clearly(self):
        for row in ({"fields": {}}, {"key": "A-1"}):
            with self.assertRaises(SystemExit) as ctx:
                run(["summarize", self.write([row])])
            self.assertIn("has no key or fields", str(ctx.exception.code))

    def test_summarize_groups_children_of_an_epic_parent(self):
        epic_parent = {"key": "E-1", "fields": {"issuetype": {"name": "Epic"}}}
        child = issue("E-2", "Task", "done")
        child["fields"]["parent"] = epic_parent
        story = issue("E-3", "Story", "new", parent="E-1")
        subtask = issue("E-4", "Sub-task", "done", parent="E-3")
        story["fields"]["parent"] = epic_parent
        result = run(
            [
                "summarize",
                self.write([issue("E-1", "Epic", "indeterminate"), child, story, subtask]),
            ]
        )
        self.assertEqual(
            [(e["epic"], e["total"], e["done"]) for e in result["epics"]], [("E-1", 4, 2)]
        )

    def test_summarize_epic_parent_outside_the_sprint(self):
        child = issue("F-2", "Task", "done")
        child["fields"]["parent"] = {"key": "F-1", "fields": {"issuetype": {"name": "Epic"}}}
        result = run(["summarize", self.write([child])])
        self.assertEqual(result["epics"][0]["epic"], "F-1")

    def test_summarize_dedupes_across_pages(self):
        page = self.write([issue("D-1", "Task", "done", epic="D-9")])
        result = run(["summarize", page, page])
        self.assertEqual(result["tickets"], 1)


if __name__ == "__main__":
    unittest.main()
