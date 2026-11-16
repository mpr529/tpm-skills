"""tpm-critique contract: the rating scale is a total function of the score, every persona prompt
asks for the same review shape, and the artifact types the skill detects all have calibrations."""

from __future__ import annotations

import re
import unittest

import skill_smoke
from skill_smoke import clean, headings, section, table_with

SKILL = skill_smoke.Skill(__file__)
BODY = SKILL.read()
REFERENCE = SKILL.read("references/tpm_critique_references.md")
PERSONAS = [
    "Engineering Manager",
    "Product Manager",
    "UX Designer",
    "Technical Program Manager",
    "VP / Project Sponsor",
]
REVIEW_FIELDS = [
    "**Overall Rating:**",
    "**What's Working:**",
    "**What Needs Improvement:**",
    "**Specific Suggested Edits:**",
]


def scale() -> list[tuple[range, str]]:
    rows = table_with(section(REFERENCE, "Rating Scale"), "Score", "Letter")
    bands = []
    for row in rows:
        score = clean(row["Score"])
        if "or below" in score:
            bands.append(
                (range(0, int(re.match(r"\d+", score).group(0)) + 1), clean(row["Letter"]))
            )
        else:
            low, high = (int(n) for n in re.split(r"[–-]", score))
            bands.append((range(low, high + 1), clean(row["Letter"])))
    return bands


def grade(score: int) -> str:
    matches = [letter for band, letter in scale() if score in band]
    assert len(matches) == 1, f"{score} maps to {matches}"
    return matches[0]


def synthesis_priority(flags: dict[str, str]) -> str:
    """The documented priority derivation; flags map persona to red, yellow, or clear."""
    red = [p for p, f in flags.items() if f == "red"]
    yellow = [p for p, f in flags.items() if f == "yellow"]
    if len(red) >= 2 or "VP" in red:
        return "High"
    if len(red) == 1 or len(yellow) >= 2:
        return "Med"
    return "Low"


def persona_prompt(name: str) -> str:
    return section(section(REFERENCE, "Persona Prompt Templates"), f"{name} Prompt", level=3)


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class RatingScaleTests(unittest.TestCase):
    def test_every_score_from_zero_to_one_hundred_has_exactly_one_grade(self) -> None:
        for score in range(0, 101):
            self.assertIn(
                grade(score), {"A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D", "D-", "F"}
            )

    def test_band_edges(self) -> None:
        edges = {100: "A", 95: "A", 94: "A-", 90: "A-", 89: "B+", 87: "B+", 86: "B", 83: "B",
                 82: "B-", 80: "B-", 79: "C+", 77: "C+", 76: "C", 73: "C", 72: "C-", 70: "C-",
                 69: "D", 65: "D", 64: "D-", 60: "D-", 59: "F", 0: "F"}  # fmt: skip
        for score, letter in edges.items():
            self.assertEqual(grade(score), letter, score)

    def test_grades_never_improve_as_the_score_drops(self) -> None:
        order = ["A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D", "D-", "F"]
        letters = [order.index(grade(s)) for s in range(100, -1, -1)]
        self.assertEqual(letters, sorted(letters))

    def test_inline_scale_in_the_output_template_matches_the_table(self) -> None:
        inline = re.search(r"using ONLY this scale: ([^\]]+)\]", REFERENCE).group(1)
        pairs = [
            (range(int(a), int(b) + 1), g)
            for a, b, g in re.findall(r"(\d+)-(\d+)=([A-F][+-]?)", inline)
        ]
        low, letter = re.search(r"(\d+) or below=([A-F])", inline).groups()
        pairs.append((range(0, int(low) + 1), letter))
        self.assertEqual(pairs, scale())


class PersonaTests(unittest.TestCase):
    def test_five_persona_prompts_exist_and_each_names_its_review_heading(self) -> None:
        for name in PERSONAS:
            prompt = persona_prompt(name)
            self.assertTrue(prompt, name)
            self.assertIn(f"## {name} Review", prompt)

    def test_every_prompt_requires_the_same_four_review_fields_in_order(self) -> None:
        for name in PERSONAS:
            prompt = persona_prompt(name)
            positions = [prompt.index(f) for f in REVIEW_FIELDS]
            self.assertEqual(positions, sorted(positions), name)

    def test_the_skill_calls_a_review_usable_only_with_those_fields(self) -> None:
        usable = re.search(r"A review is usable when it contains (.+?)\.", BODY).group(1)
        for field in (
            "Overall Rating",
            "What's Working",
            "What Needs Improvement",
            "Specific Suggested Edits",
        ):
            self.assertIn(field, usable)

    def test_every_prompt_has_the_four_placeholders_and_artifact_fence(self) -> None:
        for name in PERSONAS:
            prompt = persona_prompt(name)
            for placeholder in (
                "[ARTIFACT]",
                "[AUDIENCE]",
                "[PURPOSE]",
                "[CONCERNS]",
                "[ARTIFACT_TYPE_CALIBRATION]",
            ):
                self.assertIn(placeholder, prompt, name)
            self.assertIn("=== ARTIFACT START ===", prompt)
            self.assertIn("=== ARTIFACT END ===", prompt)

    def test_scores_are_independent_per_persona(self) -> None:
        self.assertIn(
            "Each persona assigns their own rating independently", section(BODY, "Quality rules")
        )
        for name in PERSONAS:
            self.assertIn("independent", persona_prompt(name).lower(), name)


class CalibrationTests(unittest.TestCase):
    def detected_types(self) -> list[str]:
        step = (
            section(BODY, "Task 1")
            .split("3. Classify the artifact type")[1]
            .split("Output the detected type")[0]
        )
        return re.findall(r"- \*\*(.+?)\*\*", step)

    def test_every_type_the_skill_can_detect_has_a_calibration_block(self) -> None:
        calibrations = headings(section(REFERENCE, "Artifact Type Calibrations"), level=3)
        detected = self.detected_types()
        self.assertEqual(len(detected), 14)
        for artifact_type in detected:
            self.assertTrue(
                any(c.startswith(artifact_type) for c in calibrations),
                f"no calibration for {artifact_type!r}",
            )

    def test_there_is_no_calibration_the_skill_cannot_reach(self) -> None:
        calibrations = headings(section(REFERENCE, "Artifact Type Calibrations"), level=3)
        self.assertEqual(len(calibrations), len(self.detected_types()))

    def test_general_is_the_default_and_calibrates_nothing(self) -> None:
        general = section(section(REFERENCE, "Artifact Type Calibrations"), "General", level=3)
        self.assertIn("No artifact-type-specific calibration applies", general)


class SynthesisTests(unittest.TestCase):
    def test_synthesis_table_has_one_column_per_persona_plus_priority(self) -> None:
        block = skill_smoke.fenced_blocks(section(REFERENCE, "Cross-Persona Synthesis Format"))[0]
        header = skill_smoke.table_header(block, "Theme", "Priority")
        self.assertEqual(header, ["Theme", "EM", "PM", "UX", "VP", "TPM", "Priority"])

    def test_priority_derivation(self) -> None:
        clear = dict.fromkeys(["EM", "PM", "UX", "VP", "TPM"], "clear")
        self.assertEqual(synthesis_priority({**clear, "EM": "red", "PM": "red"}), "High")
        self.assertEqual(synthesis_priority({**clear, "VP": "red"}), "High")
        self.assertEqual(synthesis_priority({**clear, "EM": "red"}), "Med")
        self.assertEqual(synthesis_priority({**clear, "UX": "yellow", "PM": "yellow"}), "Med")
        self.assertEqual(synthesis_priority({**clear, "UX": "yellow"}), "Low")

    def test_priority_rules_text_matches_the_function(self) -> None:
        rules = section(REFERENCE, "Cross-Persona Synthesis Format")
        self.assertIn(
            "flagged 🔴 by 2 or more personas, OR flagged 🔴 by the VP/Sponsor alone", rules
        )
        self.assertIn("flagged 🔴 by exactly 1 persona (non-VP), OR flagged 🟡 by 2 or more", rules)
        self.assertIn("flagged 🟡 by exactly 1 persona only", rules)

    def test_action_list_is_ordered_by_priority_then_persona_count(self) -> None:
        text = section(REFERENCE, "Prioritized Action List Format")
        self.assertIn("ordered strictly by priority", text)
        self.assertIn("number of personas that flagged the issue", text)
        self.assertIn(
            "The action list is ordered by impact and urgency", section(BODY, "Quality rules")
        )

    def test_action_list_names_every_persona_in_bold(self) -> None:
        text = section(REFERENCE, "Prioritized Action List Format")
        for name in PERSONAS:
            self.assertIn(f"- **{name}**", text)


class TaskRoutingTests(unittest.TestCase):
    def test_single_persona_review_task_exists(self) -> None:
        self.assertRegex(BODY, r"(?m)^## Task 2: Single-persona review")

    def test_a_missing_artifact_is_asked_for_never_invented(self) -> None:
        self.assertIn("never review a placeholder", section(BODY, "Quality rules"))
        self.assertIn("Please share the artifact to review", BODY)


if __name__ == "__main__":
    unittest.main()
