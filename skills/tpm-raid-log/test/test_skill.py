"""tpm-raid-log contract: the priority matrix, entry schemas, and write gate stay consistent."""

from __future__ import annotations

import re
import unittest

import skill_smoke
from skill_smoke import clean, section, table_with

SKILL = skill_smoke.Skill(__file__)
REFERENCE = SKILL.read("references/raid_references.md")
LEVELS = ["Low", "Medium", "High"]


def priority_matrix() -> dict[tuple[str, str], str]:
    """(probability, impact) -> P1/P2/P3 from the Risk Priority Matrix table."""
    rows = table_with(section(REFERENCE, "Risk Priority Matrix"), "Low impact", "High impact")
    matrix = {}
    for row in rows:
        probability = clean(row[""]).split()[0]
        for impact in LEVELS:
            matrix[(probability, impact)] = clean(row[f"{impact} impact"])
    return matrix


def entry_fields(heading: str) -> dict[str, dict[str, str]]:
    rows = table_with(section(REFERENCE, heading, level=3), "Field", "Required")
    return {clean(r["Field"]): r for r in rows}


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class PriorityMatrixTests(unittest.TestCase):
    def test_matrix_covers_every_probability_and_impact(self) -> None:
        matrix = priority_matrix()
        self.assertEqual(len(matrix), 9)
        self.assertEqual({v for v in matrix.values()}, {"P1", "P2", "P3"})

    def test_only_high_probability_and_high_impact_is_p1(self) -> None:
        matrix = priority_matrix()
        self.assertEqual([k for k, v in matrix.items() if v == "P1"], [("High", "High")])

    def test_priority_never_drops_as_probability_or_impact_rises(self) -> None:
        matrix = priority_matrix()
        rank = {"P1": 1, "P2": 2, "P3": 3}
        for i, level in enumerate(LEVELS[:-1]):
            higher = LEVELS[i + 1]
            for other in LEVELS:
                self.assertLessEqual(rank[matrix[(higher, other)]], rank[matrix[(level, other)]])
                self.assertLessEqual(rank[matrix[(other, higher)]], rank[matrix[(other, level)]])

    def test_priority_levels_are_defined_with_an_action(self) -> None:
        for level in ("P1", "P2", "P3"):
            self.assertRegex(section(REFERENCE, "Risk Priority Matrix"), rf"\*\*{level}\*\* —")


class EntrySchemaTests(unittest.TestCase):
    def test_risk_priority_is_derived_never_overridden(self) -> None:
        offered = entry_fields("Risk entry")["Priority"]["Acceptable values / format"]
        self.assertEqual(set(re.findall(r"P\d", offered)), set(priority_matrix().values()))
        self.assertIn("never manually overridden", offered)

    def test_risk_levels_use_the_matrix_vocabulary(self) -> None:
        fields = entry_fields("Risk entry")
        for name in ("Probability", "Impact"):
            offered = [v.strip() for v in fields[name]["Acceptable values / format"].split("·")]
            self.assertEqual(offered, LEVELS)

    def test_owner_is_a_named_person_and_dates_are_never_tbd(self) -> None:
        fields = entry_fields("Risk entry")
        self.assertIn("Never a team name", fields["Owner"]["Acceptable values / format"])
        self.assertIn('Never "TBD"', fields["Target resolution date"]["Acceptable values / format"])

    def test_each_entry_type_has_its_own_id_prefix(self) -> None:
        for heading, prefix in (
            ("Risk entry", "R-001"),
            ("Issue entry", "I-001"),
            ("Assumption entry", "A-001"),
            ("Decision entry", "D-001"),
        ):
            body = section(REFERENCE, heading, level=3)
            self.assertIn(prefix, body, heading)

    def test_issue_entry_differs_from_risk_in_the_documented_ways(self) -> None:
        body = section(REFERENCE, "Issue entry", level=3)
        for phrase in ("No `Probability` field", "Resolution plan", "Date materialized"):
            self.assertIn(phrase, body)

    def test_decision_entries_capture_options_and_rationale(self) -> None:
        names = set(entry_fields("Decision entry"))
        self.assertLessEqual({"Options considered", "Rationale", "Revisit trigger"}, names)

    def test_every_schema_field_is_marked_required_or_optional(self) -> None:
        for heading in ("Risk entry", "Assumption entry", "Decision entry"):
            for row in entry_fields(heading).values():
                self.assertIn(row["Required"], {"Yes", "No"}, heading)


class EscalationTests(unittest.TestCase):
    def test_escalation_list_has_five_criteria(self) -> None:
        body = section(REFERENCE, "Escalation Criteria")
        self.assertEqual(skill_smoke.numbered_items(body), [1, 2, 3, 4, 5])

    def test_p1_without_a_mitigation_plan_escalates_in_skill_and_reference(self) -> None:
        self.assertIn("Priority is P1 and no mitigation plan", REFERENCE)
        self.assertIn("P1 items with no mitigation plan", SKILL.read())

    def test_skill_tasks_point_at_the_reference_for_the_matrix(self) -> None:
        self.assertIn("Risk Priority Matrix", SKILL.read())


class WriteGateTests(unittest.TestCase):
    def test_write_gate_names_google_drive_and_waits_for_confirmation(self) -> None:
        gate = section(SKILL.read(), "Write gate")
        self.assertIn("Google Drive", gate)
        self.assertRegex(gate, r"after the user confirms|when the user accepts")

    def test_confluence_and_markdown_are_never_written_by_the_skill(self) -> None:
        gate = section(SKILL.read(), "Write gate")
        self.assertIn("Confluence and Markdown output are never written by the skill", gate)


if __name__ == "__main__":
    unittest.main()
