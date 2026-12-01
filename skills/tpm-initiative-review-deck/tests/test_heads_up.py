import datetime
import importlib.util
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


def load_heads_up():
    spec = importlib.util.spec_from_file_location("heads_up", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def run(key="TPMO-9001", ledgers=LEDGERS, risks=RISKS, extra=(), today="2026-11-18"):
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
                *([ledgers] if isinstance(ledgers, str) else ledgers),
                "--risks",
                *([risks] if isinstance(risks, str) else risks),
                *(["--today", today] if today else []),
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

    def test_capability_risks_are_counted_per_l2_with_a_link(self):
        _, d = run()
        dr = d["by_l2"]["TPMO-9101"]
        self.assertEqual((dr["open"], dr["high"], dr["raised"]), (4, 1, 1))
        self.assertEqual(dr["link"], f"{APP}?l2=TPMO-9101")
        self.assertEqual(set(dr), {"open", "high", "raised", "link"})
        self.assertEqual(d["by_l2"]["TPMO-9102"]["open"], 1)

    def test_skips_closed_deleted_archived_and_other_initiatives(self):
        _, d = run()
        ids = {r["id"] for r in d["open_risks"]}
        self.assertFalse(ids & {"R-0105", "R-0106", "R-0107", "R-0109"})
        self.assertNotIn("TPMO-9199", d["by_l2"])

    def test_priority_comes_from_severity_and_likelihood(self):
        _, d = run()
        by_id = {r["id"]: r for r in d["open_risks"]}
        self.assertEqual(by_id["R-0101"]["priority"], "High")
        self.assertEqual(by_id["R-0102"]["priority"], "Medium")
        self.assertEqual(by_id["R-0111"]["priority"], "Low")
        self.assertEqual(by_id["R-0108"]["priority"], "Unrated")

    def test_stale_risks_are_marked_update_due(self):
        _, d = run()
        by_id = {r["id"]: r for r in d["open_risks"]}
        self.assertTrue(by_id["R-0110"]["update_due"])
        self.assertFalse(by_id["R-0102"]["update_due"])

    def test_output_has_only_what_the_deck_reads(self):
        _, d = run()
        self.assertEqual(
            set(d),
            {
                "l1_key",
                "enrolled",
                "l1_link",
                "counts",
                "l1_view",
                "l1_more",
                "by_l2",
                "open_risks",
            },
        )
        self.assertNotIn("owners", d["l1_view"][0])

    def test_open_risks_lists_every_kept_risk_for_matching(self):
        _, d = run()
        ids = [r["id"] for r in d["open_risks"]]
        self.assertEqual(len(ids), d["counts"]["open"])
        self.assertIn("R-0103", ids)
        self.assertNotIn("R-0105", ids)
        self.assertEqual(
            set(d["open_risks"][0]),
            {"id", "key", "title", "status", "priority", "raised", "update_due", "link"},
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

    def test_a_tab_read_in_blocks_is_joined(self):
        with open(RISKS) as fh:
            values = json.load(fh)["values"]
        header, rows = values[0], values[1:]
        files = []
        for block in ([header] + rows[:5], rows[5:]):
            fh = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False)
            json.dump({"values": block}, fh)
            fh.close()
            files.append(fh.name)
        proc, d = run(risks=files)
        for f in files:
            os.unlink(f)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(d["counts"]["open"], 11)

    def test_a_missing_flag_or_priority_column_is_refused(self):
        with open(RISKS) as fh:
            values = json.load(fh)["values"]
        for drop in ("raised_to_l1", "severity", "title"):
            col = values[0].index(drop)
            cut = [[c for i, c in enumerate(row) if i != col] for row in values]
            with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as fh:
                json.dump({"values": cut}, fh)
            proc, _ = run(risks=fh.name)
            os.unlink(fh.name)
            self.assertEqual(proc.returncode, 2, drop)
            self.assertIn(drop, proc.stderr)

    def test_an_unparseable_last_updated_is_refused(self):
        with open(RISKS) as fh:
            values = json.load(fh)["values"]
        col = values[0].index("last_updated")
        values[1][col] = "11/17/2026 14:03:00"
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as fh:
            json.dump({"values": values}, fh)
        proc, _ = run(risks=fh.name)
        os.unlink(fh.name)
        self.assertEqual(proc.returncode, 2)
        self.assertIn("not an ISO 8601", proc.stderr)

    def test_today_defaults_without_a_flag(self):
        proc, d = run(today=None)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertTrue(d["enrolled"])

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


class ChicagoDateTest(unittest.TestCase):
    def setUp(self):
        self.hu = load_heads_up()

    def test_summer_timestamps_use_central_daylight_time(self):
        # 05:30 UTC is 00:30 CDT on July 10, but 23:30 CST on January 9.
        self.assertEqual(str(self.hu.chicago_date("2026-07-10T05:30:00Z")), "2026-07-10")
        self.assertEqual(str(self.hu.chicago_date("2026-01-10T05:30:00Z")), "2026-01-09")

    def test_daylight_time_starts_and_ends_at_two_in_the_morning_local(self):
        cases = {
            "2026-03-08T07:59:00Z": -6,  # 01:59 CST, second Sunday in March
            "2026-03-08T08:00:00Z": -5,  # 03:00 CDT
            "2026-11-01T06:59:00Z": -5,  # 01:59 CDT, first Sunday in November
            "2026-11-01T07:00:00Z": -6,  # 01:00 CST
        }
        for stamp, hours in cases.items():
            utc = datetime.datetime.fromisoformat(stamp.replace("Z", "+00:00"))
            self.assertEqual(self.hu.chicago_offset(utc), datetime.timedelta(hours=hours), stamp)

    def test_other_offsets_and_naive_timestamps_are_handled(self):
        self.assertEqual(str(self.hu.chicago_date("2026-07-10T00:30:00-05:00")), "2026-07-10")
        self.assertEqual(str(self.hu.chicago_date("2026-07-10T05:30:00")), "2026-07-10")

    def test_unrated_has_its_own_stale_threshold(self):
        self.assertEqual(self.hu.STALE_DAYS["Unrated"], self.hu.STALE_DAYS_UNRATED)


if __name__ == "__main__":
    unittest.main()
