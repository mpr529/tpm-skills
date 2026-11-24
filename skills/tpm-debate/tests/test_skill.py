"""tpm-debate contract: the persona table, the cost rule, the transcript rules, and the
synthesizer's required sections."""

from __future__ import annotations

import re
import unittest

import skill_smoke
from skill_smoke import headings, numbered_items, section, table_with

SKILL = skill_smoke.Skill(__file__)
BODY = SKILL.read()
REFERENCE = SKILL.read("references/debate_references.md")
PROCESS = SKILL.read("references/process-reference.md")
DEFAULT_N = DEFAULT_R = 3
MAX_N = 5


def personas() -> list[dict[str, str]]:
    return table_with(section(REFERENCE, "Personas"), "Order", "agent_id", "Label", "Directive")


def call_count(n: int, r: int) -> int:
    """N persona calls per round for R rounds, plus one synthesis call."""
    return n * r + 1


def strict_majority(agree: int, polled: int) -> bool:
    return agree * 2 > polled


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class PersonaTests(unittest.TestCase):
    def test_table_has_five_ordered_unique_personas(self) -> None:
        rows = personas()
        self.assertEqual([r["Order"] for r in rows], ["1", "2", "3", "4", "5"])
        self.assertEqual(len({r["agent_id"] for r in rows}), 5)
        self.assertEqual(len({r["Label"] for r in rows}), 5)
        self.assertEqual(len(rows), MAX_N)

    def test_agent_ids_are_snake_case_in_backticks(self) -> None:
        for row in personas():
            self.assertRegex(row["agent_id"], r"^`[a-z]+(?:_[a-z]+)*`$")

    def test_default_personas_are_the_first_three_rows(self) -> None:
        labels = [r["Label"] for r in personas()][:DEFAULT_N]
        self.assertEqual(labels, ["Systems thinker", "Pragmatist", "Edge-case finder"])
        intro = section(REFERENCE, "Personas")
        self.assertIn("default N=3: Systems thinker, Pragmatist, Edge-case finder", intro)

    def test_cap_matches_the_number_of_personas(self) -> None:
        self.assertIn("**maximum 5**", BODY)
        self.assertIn("the persona table has five rows", BODY)
        self.assertIn("N is capped at 5", REFERENCE)

    def test_every_persona_has_a_directive_sentence(self) -> None:
        for row in personas():
            self.assertTrue(row["Directive"].endswith("."), row["Label"])

    def test_the_contrarian_is_always_available_as_the_last_persona(self) -> None:
        self.assertEqual(personas()[-1]["Label"], "Contrarian")
        self.assertIn("avoid false consensus", personas()[-1]["Directive"])


class CostTests(unittest.TestCase):
    def test_documented_example_is_correct(self) -> None:
        self.assertEqual(call_count(5, 5), 26)
        self.assertIn("`5 × 5 + 1 = 26`", BODY)

    def test_default_run_needs_no_confirmation_and_larger_runs_do(self) -> None:
        self.assertEqual(call_count(DEFAULT_N, DEFAULT_R), 10)
        self.assertIn("If N or R is above 3", section(BODY, "Quality rules"))
        self.assertIn("**default 3**", BODY)

    def test_process_reference_states_the_same_formula(self) -> None:
        self.assertIn("N × R + 1", PROCESS)


class TranscriptTests(unittest.TestCase):
    def test_transcript_rules_are_numbered(self) -> None:
        self.assertEqual(numbered_items(section(REFERENCE, "Transcript rules")), [1, 2, 3, 4])

    def test_same_round_output_is_hidden_until_the_round_ends(self) -> None:
        rules = section(REFERENCE, "Transcript rules")
        self.assertIn("never another persona's round-_k_ output", rules)
        self.assertIn("in persona table order", rules)
        self.assertIn("same for parallel and sequential runs", rules)

    def test_sequential_fallback_uses_the_same_n_and_r(self) -> None:
        fallback = section(REFERENCE, "Sequential fallback pattern")
        self.assertIn("same N and R as a parallel run (defaults N=3, R=3)", fallback)
        self.assertIn("**Sequential fallback:** use the same N and R", BODY)

    def test_steering_is_authoritative_but_arguable(self) -> None:
        self.assertIn("`user_steering` block", REFERENCE)
        self.assertIn("may still disagree", REFERENCE)


class SynthesizerTests(unittest.TestCase):
    def test_six_required_sections_in_order(self) -> None:
        body = section(REFERENCE, "Synthesizer output")
        titles = re.findall(r"`# ([^`]+)`", body)
        self.assertEqual(
            [t.split(" (")[0].split(" /")[0] for t in titles],
            [
                "Executive summary",
                "Agreements",
                "Disagreements and judgment calls",
                "Recommended path",
                "Open questions",
                "Interesting moments",
            ],
        )

    def test_agreement_means_strict_majority_of_n(self) -> None:
        body = section(REFERENCE, "Synthesizer output")
        for agree, polled in re.findall(r"(\d) of (\d)", body):
            self.assertTrue(strict_majority(int(agree), int(polled)))
        self.assertIn("more than N/2", body)

    def test_the_synthesizer_is_neutral_and_cannot_invent_facts(self) -> None:
        self.assertIn("must not invent facts absent from the transcript", REFERENCE)

    def test_quality_rules_make_positions_attributable(self) -> None:
        rules = section(BODY, "Quality rules")
        self.assertEqual(numbered_items(rules), list(range(1, 10)))
        self.assertIn("Name the persona behind every position", rules)
        self.assertIn("never overwrite a prior synthesis", rules)

    def test_saved_file_name_is_dated(self) -> None:
        self.assertIn("tpm-debate-[YYYY-MM-DD].md", BODY)

    def test_reference_headings_cover_what_the_skill_loads_it_for(self) -> None:
        names = headings(REFERENCE, level=2)
        for expected in ("Personas", "Transcript rules", "Synthesizer output"):
            self.assertTrue(any(n.startswith(expected) for n in names), expected)


class ChooserTests(unittest.TestCase):
    def test_which_skill_table_routes_rebuttal_rounds_here(self) -> None:
        rows = table_with(section(BODY, "Which skill?"), "Skill", "Use it to")
        debate = next(r for r in rows if r["Skill"] == "`tpm-debate`")
        self.assertIn("rebuttal rounds", debate["Use it to"])


if __name__ == "__main__":
    unittest.main()
