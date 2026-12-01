"""tpm-consensus contract: the strict-majority arithmetic, the framing presets, and the output
schema every agent must return."""

from __future__ import annotations

import re
import unittest

import skill_smoke
from skill_smoke import section, table_with

SKILL = skill_smoke.Skill(__file__)
BODY = SKILL.read()
REFERENCE = SKILL.read("references/consensus_references.md")
PROCESS = SKILL.read("references/process-reference.md")
SCHEMA_SECTIONS = ["## Structured findings", "## Confidence", "## If wrong"]


def strict_majority(agree: int, polled: int) -> bool:
    return agree * 2 > polled


def framing_for(index: int) -> int:
    """Agent indexes past 5 start the presets again (an explicit cap override)."""
    return (index - 1) % 5 + 1


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class MajorityTests(unittest.TestCase):
    def test_strict_majority_is_more_than_half(self) -> None:
        self.assertTrue(all(strict_majority(a, n) for a, n in [(2, 2), (2, 3), (3, 4), (3, 5)]))
        self.assertFalse(any(strict_majority(a, n) for a, n in [(1, 2), (2, 4), (1, 3), (2, 5)]))

    def test_consensus_examples_in_the_skill_are_all_strict_majorities(self) -> None:
        definition = next(
            line for line in BODY.split("\n") if line.startswith("- **Consensus (mode)**")
        )
        pairs = re.findall(r"(\d) of (\d)", definition)
        self.assertEqual(pairs, [("2", "2"), ("2", "3"), ("3", "4"), ("3", "5")])
        for agree, polled in pairs:
            self.assertTrue(strict_majority(int(agree), int(polled)), definition)

    def test_consensus_examples_in_the_reference_are_all_strict_majorities(self) -> None:
        table = table_with(
            section(REFERENCE, "Aggregation definitions"), "Concept", "Operational rule"
        )
        rule = next(r["Operational rule"] for r in table if "Consensus" in r["Concept"])
        for agree, polled in re.findall(r"(\d)/(\d)", rule):
            self.assertTrue(strict_majority(int(agree), int(polled)), rule)
        checklist = next(line for line in REFERENCE.split("\n") if "strict majority only" in line)
        for agree, polled in re.findall(r"(\d)/(\d)", checklist):
            self.assertTrue(strict_majority(int(agree), int(polled)), checklist)

    def test_split_examples_are_never_a_strict_majority(self) -> None:
        split = next(line for line in BODY.split("\n") if line.startswith("- **Split**"))
        for agree, polled in re.findall(r"(\d) of (\d)", split):
            self.assertFalse(strict_majority(int(agree), int(polled)), split)

    def test_outlier_means_exactly_one_run(self) -> None:
        self.assertIn("**exactly one** run", BODY)
        self.assertIn("**exactly 1/N**", REFERENCE)


class FramingTests(unittest.TestCase):
    def test_five_presets_are_numbered_and_distinct(self) -> None:
        rows = table_with(section(REFERENCE, "Framing variants"), "Agent index", "Framing line")
        self.assertEqual([r["Agent index"] for r in rows], ["1", "2", "3", "4", "5"])
        self.assertEqual(len({r["Framing line"] for r in rows}), 5)

    def test_every_preset_is_a_role_line_with_no_facts(self) -> None:
        rows = table_with(section(REFERENCE, "Framing variants"), "Agent index", "Framing line")
        for row in rows:
            self.assertRegex(row["Framing line"], r"^You are the \*\*[a-z-]+\*\* reviewer: ")
            self.assertNotRegex(row["Framing line"], r"\d")

    def test_presets_start_again_above_five(self) -> None:
        self.assertEqual([framing_for(i) for i in range(1, 8)], [1, 2, 3, 4, 5, 1, 2])
        self.assertIn("agent 6 uses framing 1", REFERENCE)

    def test_default_and_cap_agree_across_files(self) -> None:
        self.assertIn("**default N=3**", BODY)
        self.assertIn("**maximum N=5**", BODY)
        self.assertIn("Never exceed N=5", section(BODY, "Quality rules"))
        self.assertRegex(REFERENCE, r"Default \*\*3\*\*")


class OutputSchemaTests(unittest.TestCase):
    def test_every_agent_returns_the_same_three_sections_in_order(self) -> None:
        schema = section(REFERENCE, "Required structured output")
        positions = [schema.index(s) for s in SCHEMA_SECTIONS]
        self.assertEqual(positions, sorted(positions))
        for heading in SCHEMA_SECTIONS:
            self.assertIn(f"`{heading}`", BODY)

    def test_report_section_order_is_the_same_in_skill_and_checklist(self) -> None:
        order = [
            "Executive synthesis",
            "Consensus",
            "Splits",
            "Outliers",
            "Metrics line",
            "Recommended next steps",
        ]
        step = next(line for line in BODY.split("\n") if "Write the merged report" in line)
        positions = [step.index(f"**{name}**") for name in order]
        self.assertEqual(positions, sorted(positions))
        checklist = section(REFERENCE, "Final report checklist")
        for name in (
            "Consensus",
            "Splits",
            "Outliers",
            "Executive synthesis",
            "Recommended next steps",
        ):
            self.assertIn(f"**{name}**", checklist)

    def test_metrics_line_has_one_documented_shape(self) -> None:
        line = "Agents polled: N | Raw ideas:"
        self.assertIn(line, BODY)
        self.assertIn(line, REFERENCE)

    def test_saved_report_never_overwrites_an_earlier_one(self) -> None:
        self.assertIn("tpm-consensus-[YYYY-MM-DD].md", BODY)
        self.assertIn("never overwrite a prior report", BODY)

    def test_failed_runs_are_counted_out_of_completed_runs(self) -> None:
        self.assertIn("Count agreement against **completed** runs", section(BODY, "Quality rules"))
        self.assertIn("N: 5 requested, 4 completed", BODY)


class ChooserTests(unittest.TestCase):
    def test_which_skill_table_names_all_three_judgment_skills(self) -> None:
        rows = table_with(section(BODY, "Which skill?"), "Skill", "Use it to")
        self.assertEqual(
            [r["Skill"].strip("`") for r in rows], ["tpm-critique", "tpm-consensus", "tpm-debate"]
        )

    def test_process_reference_names_the_same_cap(self) -> None:
        self.assertRegex(PROCESS, r"(?i)max(imum)?.{0,40}5|5.{0,40}max")


if __name__ == "__main__":
    unittest.main()
