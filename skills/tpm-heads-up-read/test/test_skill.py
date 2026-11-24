"""tpm-heads-up-read contract: the computed rules are exact, the skill stays read-only, and the
vocabularies agree across its reference files."""

from __future__ import annotations

import re
import unittest

import skill_smoke
from skill_smoke import clean, section, table_with

SKILL = skill_smoke.Skill(__file__)
RULES = SKILL.read("references/computed_rules.md")
MODEL = SKILL.read("references/data_model.md")
DEFINITIONS = SKILL.read("references/definitions.md")
CONFIG = SKILL.read("references/heads_up_config.md")
SEVERITY = ["Minor", "Moderate", "Major", "Critical"]
LIKELIHOOD = ["Unlikely", "Possible", "Likely", "Almost certain"]
RANK = {"High": 3, "Medium": 2, "Low": 1}


def priority_matrix() -> dict[tuple[str, str], str]:
    rows = table_with(section(RULES, "Priority"), "Unlikely", "Almost certain")
    matrix = {}
    for row in rows:
        severity = clean(next(iter(row.values())))
        for likelihood in LIKELIHOOD:
            matrix[(severity, likelihood)] = clean(row[likelihood])
    return matrix


def priority(severity: str, likelihood: str) -> str:
    """The documented rule: Unrated when either is blank, else the matrix cell."""
    if not severity or not likelihood:
        return "Unrated"
    return priority_matrix()[(severity, likelihood)]


def thresholds() -> dict[str, int]:
    line = re.search(r"\*\*High 7 · Medium 14 · Low 30 · Unrated 7\*\*", RULES)
    assert line, "stale thresholds line changed; update the contract with the rule"
    return {name: int(days) for name, days in re.findall(r"(\w+) (\d+)", line.group(0))}


def update_due(days_since_update: int, level: str) -> bool:
    """Exactly the threshold is not due; one more day is."""
    return days_since_update > thresholds()[level]


def display_name(email: str) -> str:
    """The shared 'names from email' rule in references/data_model.md."""
    local = email.split("@")[0]
    words = [w for w in re.split(r"[._]", local) if w]
    return " ".join(_capitalize(w) for w in words)


def _capitalize(word: str) -> str:
    return "-".join(part.capitalize() for part in re.sub(r"\d+$", "", word).split("-"))


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class PriorityTests(unittest.TestCase):
    def test_matrix_is_four_by_four_over_the_stored_severity_and_likelihood_values(self) -> None:
        matrix = priority_matrix()
        self.assertEqual({k[0] for k in matrix}, set(SEVERITY))
        self.assertEqual({k[1] for k in matrix}, set(LIKELIHOOD))
        self.assertEqual(set(matrix.values()), set(RANK))

    def test_matrix_matches_the_published_cells(self) -> None:
        expected = {
            "Critical": ["Medium", "High", "High", "High"],
            "Major": ["Low", "Medium", "High", "High"],
            "Moderate": ["Low", "Low", "Medium", "Medium"],
            "Minor": ["Low", "Low", "Low", "Low"],
        }
        for severity, cells in expected.items():
            self.assertEqual([priority(severity, lk) for lk in LIKELIHOOD], cells, severity)

    def test_priority_never_drops_as_severity_or_likelihood_rises(self) -> None:
        for s, severity in enumerate(SEVERITY):
            for lk, likelihood in enumerate(LIKELIHOOD):
                here = RANK[priority(severity, likelihood)]
                if s + 1 < len(SEVERITY):
                    self.assertGreaterEqual(RANK[priority(SEVERITY[s + 1], likelihood)], here)
                if lk + 1 < len(LIKELIHOOD):
                    self.assertGreaterEqual(RANK[priority(severity, LIKELIHOOD[lk + 1])], here)

    def test_blank_severity_or_likelihood_is_unrated(self) -> None:
        self.assertEqual(priority("", "Likely"), "Unrated")
        self.assertEqual(priority("Major", ""), "Unrated")
        self.assertIn("Unrated** if either is blank", RULES.replace("It is **", "**"))

    def test_likelihood_bands_are_contiguous(self) -> None:
        line = re.search(
            r"Unlikely \(under (\d+)%\) · Possible \((\d+) to (\d+)%\) · Likely "
            r"\((\d+) to (\d+)%\) · Almost certain \(over (\d+)%\)",
            DEFINITIONS,
        )
        self.assertTrue(line)
        a, b, c, d, e, f = map(int, line.groups())
        self.assertEqual((a, b, c, d, e, f), (20, 20, 50, 50, 80, 80))

    def test_severity_table_has_every_severity_for_every_impact(self) -> None:
        rows = table_with(section(DEFINITIONS, "Severity"), "Severity", "Timeline & Delivery")
        self.assertEqual([r["Severity"] for r in rows], SEVERITY)


class StaleTests(unittest.TestCase):
    def test_thresholds_follow_priority_urgency(self) -> None:
        t = thresholds()
        self.assertEqual(t, {"High": 7, "Medium": 14, "Low": 30, "Unrated": 7})
        self.assertLess(t["High"], t["Medium"])
        self.assertLess(t["Medium"], t["Low"])

    def test_exactly_the_threshold_is_not_due(self) -> None:
        for level, days in thresholds().items():
            self.assertFalse(update_due(days, level), level)
            self.assertTrue(update_due(days + 1, level), level)

    def test_dates_are_counted_in_chicago_calendar_days(self) -> None:
        self.assertIn("America/Chicago", RULES)
        self.assertIn("whole calendar days", RULES)

    def test_closed_risks_never_count_as_open_stale_or_missing_a_next_step(self) -> None:
        self.assertIn("never include Closed or deleted risks", RULES)

    def test_urgency_order_is_documented_most_urgent_first(self) -> None:
        order = section(RULES, "Order")
        positions = [
            order.index(w) for w in ("Materialized", "Raised to L1", "Priority", "oldest first")
        ]
        self.assertEqual(positions, sorted(positions))


class VocabularyTests(unittest.TestCase):
    def test_stored_values_in_the_data_model_match_the_matrix_axes(self) -> None:
        rows = {
            clean(r["Column"]): r for r in table_with(section(MODEL, "Stored values"), "Column")
        }

        def values(name: str) -> list[str]:
            return [v.strip().split(" (")[0] for v in rows[name]["Values and notes"].split("·")]

        self.assertEqual(values("severity")[:4], SEVERITY)
        self.assertEqual(values("likelihood")[:4], LIKELIHOOD)

    def test_impact_and_source_values_match_the_definitions(self) -> None:
        rows = {
            clean(r["Column"]): r for r in table_with(section(MODEL, "Stored values"), "Column")
        }
        source = [s.strip() for s in rows["source"]["Values and notes"].split("·")]
        self.assertEqual(len(source), 6)
        for name in source:
            self.assertIn(f"**{name}**", DEFINITIONS)
        for impact in ("Timeline", "Customer", "Cost"):
            self.assertIn(impact, rows["impact"]["Values and notes"])

    def test_statuses_are_the_four_the_write_side_accepts(self) -> None:
        statuses = [
            s.strip()
            for s in clean(
                {
                    clean(r["Column"]): r
                    for r in table_with(section(MODEL, "Stored values"), "Column")
                }["status"]["Values and notes"]
            ).split("·")
        ]
        self.assertEqual(statuses, ["Open", "Responding", "Monitoring", "Closed"])


class NamesFromEmailTests(unittest.TestCase):
    def test_documented_examples(self) -> None:
        self.assertEqual(display_name("jordan.avery@example.com"), "Jordan Avery")
        self.assertEqual(display_name("kaylen.williams-henry@example.com"), "Kaylen Williams-Henry")
        self.assertEqual(display_name("jdoe2@example.com"), "Jdoe")

    def test_examples_appear_in_the_skill_reference(self) -> None:
        for example in ("Jordan Avery", "Kaylen Williams-Henry", '"Jdoe"'):
            self.assertIn(example, MODEL)


class ReadOnlyTests(unittest.TestCase):
    def test_only_the_two_read_tools_are_named(self) -> None:
        body = SKILL.read()
        tools = set(re.findall(r"`((?:get|append|update|batch|insert|copy)_[a-z_]+)`", body))
        self.assertEqual(tools, {"get_spreadsheet", "get_values"})

    def test_rules_forbid_changes_credentials_and_emails(self) -> None:
        rules = section(SKILL.read(), "Rules")
        self.assertIn("Never call a tool that changes the spreadsheet", rules)
        self.assertIn("Do not read tokens or credentials", rules)
        self.assertIn("never an email address", rules)

    def test_change_requests_are_handed_to_the_write_skill(self) -> None:
        self.assertIn("`tpm-heads-up-write`", section(SKILL.read(), "Rules"))

    def test_skill_declares_itself_read_only_in_its_frontmatter_tags(self) -> None:
        self.assertIn("read-only", SKILL.frontmatter()["metadata.tags"])


class ConfigTests(unittest.TestCase):
    def test_spreadsheet_id_looks_like_a_sheet_id_not_a_placeholder(self) -> None:
        match = re.search(r"`SPREADSHEET_ID`[^|]*\|\s*`([^`]+)`", CONFIG)
        self.assertTrue(match)
        self.assertRegex(match.group(1), r"^[A-Za-z0-9_-]{30,}$")

    def test_app_url_ends_at_exec_so_links_can_append_a_query(self) -> None:
        match = re.search(r"`APP_URL`\s*\|\s*`([^`]+)`", CONFIG)
        self.assertTrue(match)
        self.assertTrue(match.group(1).endswith("/exec"))
        self.assertIn("already ends in `/exec`", CONFIG)


if __name__ == "__main__":
    unittest.main()
