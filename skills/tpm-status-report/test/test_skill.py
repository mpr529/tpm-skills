"""tpm-status-report contract: RAG criteria, the overall derivation rule, and the report schema."""

from __future__ import annotations

import re
import unittest

import skill_smoke
from skill_smoke import clean, headings, section, table_with

SKILL = skill_smoke.Skill(__file__)
REFERENCE = SKILL.read("references/status_references.md")
DIMENSIONS = ["Schedule", "Scope", "Quality", "Resources", "Dependencies", "Risks"]
RANK = {"Green": 0, "Amber": 1, "Red": 2}


def colour(cell: str) -> str:
    return next(name for name in RANK if name in cell)


def derive_overall(statuses: list[str]) -> str:
    """The documented rule: Overall is the worst of the six dimensions."""
    return max(statuses, key=RANK.__getitem__)


def criteria_table(dimension: str) -> list[dict[str, str]]:
    spec = section(REFERENCE, "RAG Criteria")
    return table_with(section(spec, dimension, level=3), "Status", "Criteria")


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class RagCriteriaTests(unittest.TestCase):
    def test_six_dimensions_each_define_green_amber_and_red(self) -> None:
        spec = section(REFERENCE, "RAG Criteria")
        self.assertEqual(headings(spec, level=3), [*DIMENSIONS, "Overall RAG Derivation Rule"])
        for dimension in DIMENSIONS:
            self.assertEqual(
                [colour(r["Status"]) for r in criteria_table(dimension)],
                ["Green", "Amber", "Red"],
                dimension,
            )

    def test_every_criterion_is_filled_in(self) -> None:
        for dimension in DIMENSIONS:
            for row in criteria_table(dimension):
                self.assertGreater(len(clean(row["Criteria"])), 20, dimension)

    def test_skill_assigns_all_six_dimensions(self) -> None:
        self.assertIn("six dimensions", SKILL.read())


class OverallRagTests(unittest.TestCase):
    def test_derivation_follows_the_worst_dimension(self) -> None:
        self.assertEqual(derive_overall(["Green"] * 6), "Green")
        self.assertEqual(derive_overall(["Green"] * 5 + ["Amber"]), "Amber")
        self.assertEqual(
            derive_overall(["Amber", "Amber", "Green", "Green", "Green", "Red"]), "Red"
        )

    def test_rule_text_states_the_same_derivation(self) -> None:
        rule = section(REFERENCE, "Overall RAG Derivation Rule", level=3)
        self.assertIn("worst of all six dimension RAGs", rule)
        self.assertRegex(rule, r"any dimension is Red.*Overall is Red")
        self.assertRegex(rule, r"at least one is Amber.*Overall is Amber")
        self.assertRegex(rule, r"all six dimensions are Green.*Overall is Green")

    def test_dashboard_example_covers_the_same_dimensions(self) -> None:
        example = table_with(section(REFERENCE, "RAG dashboard", level=3), "Dimension", "Status")
        self.assertEqual([r["Dimension"] for r in example], DIMENSIONS)
        statuses = [colour(r["Status"]) for r in example]
        self.assertEqual(derive_overall(statuses), "Amber")

    def test_skill_makes_the_worst_dimension_win(self) -> None:
        body = SKILL.read()
        self.assertIn("worst dimension wins", body)
        self.assertIn("more optimistic than the worst dimension", body)


class ReportSchemaTests(unittest.TestCase):
    def test_report_sections_are_numbered_and_start_with_the_header_and_dashboard(self) -> None:
        sections = section(REFERENCE, "Report sections", level=3)
        self.assertEqual(skill_smoke.numbered_items(sections), list(range(1, 9)))
        self.assertRegex(sections, r"1\. \*\*Header\*\*")
        self.assertRegex(sections, r"2\. \*\*RAG dashboard\*\*")

    def test_header_fields_include_overall_rag_and_trend(self) -> None:
        fields = [
            r["Field"] for r in table_with(section(REFERENCE, "Header fields", level=3), "Field")
        ]
        self.assertIn("Overall RAG", fields)
        self.assertIn("Trend", fields)

    def test_milestone_statuses_are_a_closed_set(self) -> None:
        rows = table_with(
            section(REFERENCE, "Milestone tracker fields", level=3), "Field", "Values"
        )
        status = next(r for r in rows if r["Field"] == "Status")["Values"]
        self.assertEqual(
            [s.strip() for s in status.split("·")],
            ["✅ Done", "🟢 On track", "🟡 At risk", "🔴 Slipped"],
        )

    def test_milestone_example_only_uses_documented_statuses(self) -> None:
        example = table_with(
            section(REFERENCE, "Milestone tracker (example)", level=3), "Milestone"
        )
        allowed = {"✅ Done", "🟢 On track", "🟡 At risk", "🔴 Slipped"}
        self.assertLessEqual({r["Status"] for r in example}, allowed)

    def test_trend_arrows_are_defined(self) -> None:
        row = next(
            r
            for r in table_with(section(REFERENCE, "Header fields", level=3), "Field")
            if r["Field"] == "Trend"
        )
        for arrow in ("↑ Improving", "→ Stable", "↓ Declining"):
            self.assertIn(arrow, row["Description"])


class EscalationAndTasksTests(unittest.TestCase):
    def test_escalation_criteria_have_five_numbered_items(self) -> None:
        body = section(REFERENCE, "RAID escalation criteria")
        self.assertEqual(skill_smoke.numbered_items(body), [1, 2, 3, 4, 5])
        self.assertIn("tpm-raid-log", body)

    def test_six_tasks_cover_the_documented_deliverables(self) -> None:
        titles = re.findall(r"(?m)^## Task \d+: (.+)$", SKILL.read())
        self.assertEqual(len(titles), 6)
        self.assertIn("Executive Summary", titles[4])


if __name__ == "__main__":
    unittest.main()
