import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import date

HERE = os.path.dirname(__file__)
SCRIPT = os.path.join(HERE, "..", "scripts", "extract_asks.py")
spec = importlib.util.spec_from_file_location("extract_asks", SCRIPT)
ea = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ea)

TODAY = date(2026, 11, 18)


def dump(obj, path):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(obj, fh)


def load(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


EXTRACT = {
    "initiative": {"key": "TPMO-9001"},
    "generated": "2026-11-18",
    "capabilities": [{"key": "TPMO-9101"}, {"key": "TPMO-9102"}],
}
HEADER = [
    "Quarter",
    "Ask Status",
    "Asking Pillar",
    "Initiative L1 Jira Key",
    "Initiative L1 Name",
    "Capability L2 Jira Key",
    "Capability L2 Name",
    "Dependency (what we need)",
    "Why / Impact",
    "Need-By (date)",
    "Priority",
    "Dependent Team",
    "Dependent Pillar",
    "Pillar Product Lead",
    "Dependency Ticket (team L3 epic)",
    "Linked in Jira?",
]


def row(**kw):
    base = {
        "Quarter": "Q4 2026",
        "Ask Status": "Committed",
        "Asking Pillar": "Data Foundation",
        "Initiative L1 Jira Key": "TPMO-9001",
        "Initiative L1 Name": "Sample",
        "Capability L2 Jira Key": "TPMO-9101",
        "Capability L2 Name": "Sample L2",
        "Dependency (what we need)": "Something we need",
        "Why / Impact": "Because",
        "Need-By (date)": "2026-12-31",
        "Priority": "High",
        "Dependent Team": "Auth",
        "Dependent Pillar": "Frameworks",
        "Pillar Product Lead": "Pat Lee",
        "Dependency Ticket (team L3 epic)": "AUTH-1",
        "Linked in Jira?": "Yes",
    }
    base.update(kw)
    return [base[h] for h in HEADER]


def tab(*rows):
    return {"values": [HEADER, *rows]}


def issue(key, cat="indeterminate", status="In Progress", labels=()):
    return {
        "key": key,
        "fields": {
            "summary": f"{key} work",
            "labels": list(labels),
            "status": {"name": status, "statusCategory": {"key": cat}},
            "issuelinks": [],
        },
    }


def run(rows, issues=(), teams=(), label=None, pillar="Data Foundation"):
    with tempfile.TemporaryDirectory() as d:
        p = os.path.join(d, "asks.json")
        dump(tab(*rows), p)
        parsed = ea.read_asks(p)
        j = os.path.join(d, "jira.json")
        dump({"issues": list(issues)}, j)
        found = ea.jira_issues([j])
    return ea.summarize(EXTRACT, parsed, found, pillar, list(teams), label, TODAY, 45, None)


class Direction(unittest.TestCase):
    def test_our_pillar_asking_for_our_l2_is_we_need(self):
        out = run([row()])
        self.assertEqual([a["id"] for a in out["outbound"]], ["A2"])
        self.assertEqual(out["inbound"], [])

    def test_asked_of_us_by_l2_ticket_or_named_team(self):
        asked = {"Asking Pillar": "Sustainability", "Initiative L1 Jira Key": "TPMO-5"}
        of_us = {"Dependent Pillar": "Data Foundation"}
        out = run(
            [
                row(**asked, **of_us, **{"Capability L2 Jira Key": "TPMO-9102"}),
                row(
                    **asked,
                    **of_us,
                    **{
                        "Capability L2 Jira Key": "TPMO-50",
                        "Dependency Ticket (team L3 epic)": "TPMO-9101",
                    },
                ),
                row(
                    **of_us,
                    **{
                        "Asking Pillar": "Frameworks",
                        "Initiative L1 Jira Key": "TPMO-6",
                        "Capability L2 Jira Key": "TPMO-60",
                        "Dependent Team": "Fact Repo",
                        "Dependency Ticket (team L3 epic)": "FR-1",
                    },
                ),
            ],
            teams=["Fact Repo"],
        )
        self.assertEqual(sorted(a["id"] for a in out["inbound"]), ["A2", "A3", "A4"])

    def test_other_asks_of_the_pillar_are_counted_not_shown(self):
        other = {
            "Asking Pillar": "Frameworks",
            "Initiative L1 Jira Key": "TPMO-6",
            "Capability L2 Jira Key": "TPMO-60",
            "Dependent Team": "Cube",
            "Dependent Pillar": "Data Foundation",
        }
        out = run([row(**other)])
        self.assertEqual((out["outbound"], out["inbound"]), ([], []))
        self.assertEqual(out["counts"]["other_inbound"], 1)
        self.assertEqual(out["other_inbound_teams"], ["Cube"])

    def test_a_team_cell_matches_when_one_named_part_is_ours(self):
        asked = {
            "Asking Pillar": "Frameworks",
            "Initiative L1 Jira Key": "TPMO-6",
            "Capability L2 Jira Key": "TPMO-60",
            "Dependent Pillar": "Data Foundation",
            "Dependent Team": "Fact Repo / Data Modeling & Extensibility",
            "Dependency Ticket (team L3 epic)": "FR-1",
        }
        out = run([row(**asked)], teams=["Fact Repo"])
        self.assertEqual([a["id"] for a in out["inbound"]], ["A2"])

    def test_another_pillar_named_for_our_l2_is_owner_unclear(self):
        fr = {"Asking Pillar": "Financial Reporting", "Initiative L1 Jira Key": "TPMO-28"}
        out = run([row(**fr, **{"Dependent Pillar": "AI & Automation"})])
        self.assertIn("OWNER UNCLEAR", out["inbound"][0]["flags"])
        rp = {"Asking Pillar": "Reports and Productivity", "Initiative L1 Jira Key": "TPMO-28"}
        blank = run([row(**rp, **{"Dependent Pillar": ""})])
        self.assertNotIn("OWNER UNCLEAR", blank["inbound"][0]["flags"])

    def test_intra_pillar_and_completed_rows_are_left_out(self):
        out = run(
            [row(**{"Ask Status": "Not an Ask - Intra-Pillar"}), row(**{"Ask Status": "Completed"})]
        )
        self.assertEqual(out["outbound"], [])
        self.assertEqual(out["counts"]["completed"], 1)

    def test_a_row_asked_and_delivered_by_our_pillar_is_skipped(self):
        out = run(
            [
                row(
                    **{
                        "Dependent Pillar": "Data Foundation",
                        "Ask Status": "New",
                        "Need-By (date)": "2026-12-01",
                    }
                )
            ]
        )
        self.assertEqual((out["outbound"], out["inbound"]), ([], []))
        self.assertEqual(out["counts"]["other_inbound"], 0)


class Flags(unittest.TestCase):
    def flags(self, issues=(), **kw):
        return run([row(**kw)], issues=issues)["outbound"][0]["flags"]

    def test_list_statuses_that_mean_no_longer_committed(self):
        self.assertEqual(self.flags(**{"Ask Status": "Not Committed"}), ["NOT COMMITTED"])
        self.assertEqual(self.flags(**{"Ask Status": "Deferred"}), ["DEFERRED"])
        self.assertEqual(self.flags(**{"Ask Status": "Flagged"}), ["FLAGGED"])
        self.assertEqual(self.flags(**{"Ask Status": "Previously Committed"}), ["RE-CONFIRM"])

    def test_past_need_by_unless_the_ticket_is_done(self):
        self.assertIn("PAST NEED-BY", self.flags(**{"Need-By (date)": "2026-11-1"}))
        done = self.flags(
            issues=[issue("AUTH-1", cat="done", status="Closed")],
            **{"Need-By (date)": "2026-11-01"},
        )
        self.assertEqual(done, ["DONE IN JIRA"])

    def test_not_started_only_when_the_need_by_is_close(self):
        todo = [issue("AUTH-1", cat="new", status="New")]
        close = {"Need-By (date)": "2026-12-31"}
        later = {"Need-By (date)": "2027-03-31"}
        self.assertEqual(self.flags(issues=todo, **close), ["NOT STARTED"])
        self.assertEqual(self.flags(issues=todo, **later), [])

    def test_a_late_ask_whose_ticket_is_not_started_shows_both_flags(self):
        todo = [issue("AUTH-1", cat="new", status="New")]
        late = {"Need-By (date)": "2026-11-01"}
        self.assertEqual(self.flags(issues=todo, **late), ["PAST NEED-BY", "NOT STARTED"])
        started = [issue("AUTH-1", cat="indeterminate", status="In Progress")]
        self.assertEqual(self.flags(issues=started, **late), ["PAST NEED-BY"])

    def test_uncommitted_with_a_close_need_by(self):
        scoping = {"Ask Status": "Needs Scoping"}
        self.assertEqual(
            self.flags(**scoping, **{"Need-By (date)": "2026-12-15"}), ["NOT COMMITTED YET"]
        )
        self.assertEqual(self.flags(**scoping, **{"Need-By (date)": "2027-03-31"}), [])

    def test_hygiene_flags_do_not_ask_for_a_talking_point(self):
        out = run([row(**{"Dependency Ticket (team L3 epic)": "N/A", "Need-By (date)": ""})])
        a = out["outbound"][0]
        self.assertEqual(a["flags"], ["NOT LINKED", "NO NEED-BY"])
        self.assertFalse(a["needs_point"])

    def test_asap_is_kept_as_text_and_not_flagged_as_missing(self):
        a = run([row(**{"Need-By (date)": "ASAP"})])["outbound"][0]
        self.assertEqual((a["need_by"], a["need_by_text"]), (None, "ASAP"))
        self.assertNotIn("NO NEED-BY", a["flags"])

    def test_sheet_date_formats_still_flag_a_past_need_by(self):
        self.assertIn("PAST NEED-BY", self.flags(**{"Need-By (date)": "11/1/2026"}))
        self.assertIn("PAST NEED-BY", self.flags(**{"Need-By (date)": "Nov 1, 2026"}))
        self.assertIn("PAST NEED-BY", self.flags(**{"Need-By (date)": "11/1/26"}))

    def test_text_that_is_not_a_date_is_warned_and_shown_as_written(self):
        out = run([row(**{"Need-By (date)": "end of sprint"})])
        a = out["outbound"][0]
        self.assertEqual((a["need_by"], a["need_by_text"]), (None, "end of sprint"))
        self.assertNotIn("NO NEED-BY", a["flags"])
        self.assertTrue(any("end of sprint" in w for w in out["warnings"]))
        quarter = run([row(**{"Need-By (date)": "Q1 2027"})])
        self.assertEqual(quarter["warnings"], [])

    def test_a_blank_dependency_shows_the_ticket_summary_or_a_placeholder(self):
        blank = {"Dependency (what we need)": ""}
        with_ticket = run([row(**blank)], issues=[issue("AUTH-1")])
        self.assertEqual(with_ticket["outbound"][0]["need"], "AUTH-1 work")
        self.assertTrue(any("no Dependency text" in w for w in with_ticket["warnings"]))
        self.assertFalse(with_ticket["outbound"][0]["need_missing"])
        without = run([row(**blank)])
        self.assertEqual(without["outbound"][0]["need"], ea.NO_NEED_TEXT)
        self.assertTrue(without["outbound"][0]["need_missing"])
        written = run([row()])
        self.assertFalse(written["outbound"][0]["need_missing"])
        self.assertTrue(all(a["need"] for a in without["outbound"] + without["inbound"]))

    def test_the_placeholder_stays_bracketed_so_finalize_keeps_it_for_the_leads(self):
        finalize_spec = importlib.util.spec_from_file_location(
            "finalize_deck", os.path.join(HERE, "..", "scripts", "finalize_deck.py")
        )
        fd = importlib.util.module_from_spec(finalize_spec)
        finalize_spec.loader.exec_module(fd)
        cell = {
            "text": {"textElements": [{"textRun": {"content": f"{ea.NO_NEED_TEXT}  CUBE-11\n"}}]}
        }
        items = []
        fd.scan_cell(7, {"objectId": "asks_tb"}, 1, 0, cell, items, [])
        self.assertEqual([item["kind"] for item in items], ["bracket"])

    def test_the_first_key_in_a_ticket_cell_is_the_ticket(self):
        cell = "https://jira.example.com/browse/CUBE-1105 (epic)"
        out = run(
            [row(**{"Dependency Ticket (team L3 epic)": cell})],
            issues=[issue("CUBE-1105", cat="done", status="Closed")],
        )
        a = out["outbound"][0]
        self.assertEqual(a["ticket"], "CUBE-1105")
        self.assertEqual(a["flags"], ["DONE IN JIRA"])


class Output(unittest.TestCase):
    def test_slipping_asks_come_first_then_by_need_by(self):
        out = run(
            [
                row(**{"Need-By (date)": "2027-01-31"}),
                row(**{"Ask Status": "Not Committed", "Need-By (date)": "2027-02-15"}),
                row(**{"Need-By (date)": "2026-12-15"}),
            ]
        )
        self.assertEqual([a["id"] for a in out["outbound"]], ["A3", "A4", "A2"])
        self.assertEqual(out["counts"]["needs_point"], 1)

    def test_label_finds_jira_asks_missing_from_the_list(self):
        labelled = [issue("AUTH-1", labels=["df-ask"]), issue("CUBE-9", labels=["df-ask"])]
        out = run([row()], issues=labelled, label="df-ask")
        self.assertEqual([x["key"] for x in out["label_not_on_list"]], ["CUBE-9"])

    def test_a_labelled_issue_linked_to_our_l2_is_shown_as_not_on_list(self):
        linked = issue("SUS-9", labels=["df-ask"])
        linked["fields"]["issuelinks"] = [{"outwardIssue": {"key": "TPMO-9102"}}]
        out = run([row()], issues=[linked], label="df-ask")
        shown = [(a["id"], a["flags"]) for a in out["inbound"]]
        self.assertEqual(shown, [("SUS-9", ["NOT ON LIST"])])
        self.assertEqual(out["label_not_on_list"], [])

    def test_flag_meanings_cover_every_flag_used(self):
        out = run([row(**{"Ask Status": "Deferred"})])
        self.assertEqual(list(out["flag_meanings"]), ["DEFERRED"])


class Cli(unittest.TestCase):
    def write(self, d, name, payload):
        p = os.path.join(d, name)
        dump(payload, p)
        return p

    def test_columns_by_name_and_the_pillar_inferred_from_the_list(self):
        with tempfile.TemporaryDirectory() as d:
            header = list(reversed(HEADER))
            values = [header, list(reversed(row()))]
            asks = self.write(d, "asks.json", {"values": values})
            ex = self.write(d, "extract.json", EXTRACT)
            out = os.path.join(d, "out.json")
            r = subprocess.run(
                [sys.executable, SCRIPT, "--extract", ex, "--asks", asks, "--out", out],
                capture_output=True,
                text=True,
            )
            self.assertEqual(r.returncode, 0, r.stderr)
            data = load(out)
            self.assertEqual((data["pillar"], data["counts"]["outbound"]), ("Data Foundation", 1))

    def test_list_tickets_names_what_to_fetch(self):
        with tempfile.TemporaryDirectory() as d:
            tbd = row(**{"Dependency Ticket (team L3 epic)": "TBD"})
            asks = self.write(d, "asks.json", tab(row(), tbd))
            ex = self.write(d, "extract.json", EXTRACT)
            args = ["--extract", ex, "--asks", asks, "--label", "df-ask", "--list-tickets"]
            r = subprocess.run([sys.executable, SCRIPT, *args], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(json.loads(r.stdout), {"keys": ["AUTH-1"], "jql": 'labels = "df-ask"'})

    def test_missing_column_or_unknown_pillar_exits_2(self):
        with tempfile.TemporaryDirectory() as d:
            ex = self.write(d, "extract.json", EXTRACT)
            bad = self.write(d, "bad.json", {"values": [["Quarter"]]})
            r = subprocess.run(
                [sys.executable, SCRIPT, "--extract", ex, "--asks", bad],
                capture_output=True,
                text=True,
            )
            self.assertEqual(r.returncode, 2)
            self.assertIn("missing columns", r.stderr)
            other = self.write(d, "other.json", tab(row(**{"Initiative L1 Jira Key": "TPMO-1"})))
            r = subprocess.run(
                [sys.executable, SCRIPT, "--extract", ex, "--asks", other],
                capture_output=True,
                text=True,
            )
            self.assertEqual(r.returncode, 2)
            self.assertIn("pass --pillar", r.stderr)

    def test_a_bad_today_exits_2(self):
        with tempfile.TemporaryDirectory() as d:
            asks = self.write(d, "asks.json", tab(row()))
            ex = self.write(d, "extract.json", EXTRACT)
            r = subprocess.run(
                [sys.executable, SCRIPT, "--extract", ex, "--asks", asks, "--today", "11/18/2026"],
                capture_output=True,
                text=True,
            )
            self.assertEqual(r.returncode, 2)
            self.assertIn("YYYY-MM-DD", r.stderr)


if __name__ == "__main__":
    unittest.main()
