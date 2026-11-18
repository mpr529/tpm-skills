import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(__file__)
SCRIPT = os.path.join(HERE, "..", "scripts", "heads_up.py")
LEDGERS = os.path.join(HERE, "fixtures", "heads_up_ledgers.json")
RISKS = os.path.join(HERE, "fixtures", "heads_up_risks.json")
APP = "https://app.example.com/exec"


def run(key="TPMO-9001", ledgers=LEDGERS, risks=RISKS, extra=()):
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "hu.json")
        proc = subprocess.run(
            [
                sys.executable,
                "-I",
                SCRIPT,
                "--l1-key",
                key,
                "--app-url",
                APP,
                "--ledgers",
                ledgers,
                "--risks",
                risks,
                "--today",
                "2026-11-18",
                "--out",
                out,
                *extra,
            ],
            capture_output=True,
            text=True,
        )
        data = None
        if os.path.exists(out):
            with open(out) as fh:
                data = json.load(fh)
        return proc, data


class HeadsUpTest(unittest.TestCase):
    def test_counts_only_open_live_risks_of_this_initiative(self):
        _, d = run()
        self.assertTrue(d["enrolled"])
        self.assertEqual(d["counts"], {"open": 11, "raised": 1, "materialized": 1, "high": 3})

    def test_l1_view_is_own_plus_raised_in_app_order_and_capped(self):
        _, d = run()
        ids = [r["id"] for r in d["l1_view"]]
        self.assertEqual(ids[:2], ["R-0102", "R-0101"])
        self.assertEqual(len(ids), 5)
        self.assertEqual(d["l1_more"], 2)
        self.assertTrue(d["l1_view"][0]["raised"])
        self.assertNotIn("R-0103", ids)

    def test_capability_risks_are_grouped_per_l2_with_counts_and_a_link(self):
        _, d = run()
        dr = d["by_l2"]["TPMO-9101"]
        self.assertEqual((dr["open"], dr["high"]), (4, 1))
        self.assertEqual([r["id"] for r in dr["shown"]], ["R-0102", "R-0110"])
        self.assertEqual(dr["link"], f"{APP}?l2=TPMO-9101")
        self.assertEqual(d["by_l2"]["TPMO-9102"]["shown"][0]["materialized"], True)

    def test_skips_closed_deleted_archived_and_other_initiatives(self):
        _, d = run()
        shown = {r["id"] for e in d["by_l2"].values() for r in e["shown"]}
        shown |= {r["id"] for r in d["l1_view"]}
        self.assertFalse(shown & {"R-0105", "R-0106", "R-0107", "R-0109"})
        self.assertNotIn("TPMO-9199", d["by_l2"])

    def test_priority_comes_from_severity_and_likelihood(self):
        _, d = run()
        by_id = {r["id"]: r for e in d["by_l2"].values() for r in e["shown"]}
        by_id.update({r["id"]: r for r in d["l1_view"]})
        self.assertEqual(by_id["R-0101"]["priority"], "High")
        self.assertEqual(by_id["R-0102"]["priority"], "Medium")
        self.assertEqual(by_id["R-0111"]["priority"], "Low")

    def test_stale_risks_are_marked_update_due(self):
        _, d = run()
        by_id = {r["id"]: r for e in d["by_l2"].values() for r in e["shown"]}
        self.assertTrue(by_id["R-0110"]["update_due"])
        self.assertFalse(by_id["R-0102"]["update_due"])

    def test_owners_become_names_and_free_text_is_kept(self):
        _, d = run()
        self.assertEqual(d["l1_view"][0]["owners"], ["Elena Fischer", "Platform team"])
        by_id = {r["id"]: r for e in d["by_l2"].values() for r in e["shown"]}
        self.assertEqual(by_id["R-0104"]["owners"], ["Tom Becker"])

    def test_open_risks_lists_every_kept_risk_for_matching(self):
        _, d = run()
        ids = [r["id"] for r in d["open_risks"]]
        self.assertEqual(len(ids), d["counts"]["open"])
        self.assertIn("R-0103", ids)
        self.assertNotIn("R-0105", ids)
        self.assertEqual(
            set(d["open_risks"][0]), {"id", "key", "title", "status", "priority", "raised", "link"}
        )

    def test_links_use_the_app_url(self):
        _, d = run()
        self.assertEqual(d["l1_link"], f"{APP}?l1=TPMO-9001")
        self.assertEqual(d["l1_view"][0]["link"], f"{APP}?risk=R-0102")

    def test_an_initiative_without_an_active_ledger_is_not_enrolled(self):
        for key in ("TPMO-9100", "TPMO-1"):
            proc, d = run(key=key)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertFalse(d["enrolled"])
            self.assertEqual(d["l1_view"], [])
            self.assertEqual(d["by_l2"], {})

    def test_rejects_a_bad_key_url_and_missing_columns(self):
        proc, _ = run(key="not a key")
        self.assertEqual(proc.returncode, 2)
        proc, _ = run(extra=("--app-url", "http://x"))
        self.assertNotEqual(proc.returncode, 0)
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as fh:
            json.dump({"values": [["a", "b"], ["1", "2"]]}, fh)
        proc, _ = run(risks=fh.name)
        os.unlink(fh.name)
        self.assertEqual(proc.returncode, 2)
        self.assertIn("missing columns", proc.stderr)

    def test_accepts_a_content_wrapper_and_a_bare_list(self):
        with open(RISKS) as fh:
            values = json.load(fh)["values"]
        for payload in ({"content": {"values": values}}, values):
            with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as fh:
                json.dump(payload, fh)
            proc, d = run(risks=fh.name)
            os.unlink(fh.name)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual(d["counts"]["open"], 11)


if __name__ == "__main__":
    unittest.main()
