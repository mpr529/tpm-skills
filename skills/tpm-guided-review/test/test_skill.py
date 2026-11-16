"""tpm-guided-review contract: the severity ladder, the shape every posted comment must have,
merge-state reporting, the posting body order, and the rules that keep the review honest."""

from __future__ import annotations

import re
import unittest

import skill_smoke
from skill_smoke import clean, fenced_blocks, numbered_items, section, table_with

SKILL = skill_smoke.Skill(__file__)
BODY = SKILL.read()
CONTRACT = SKILL.read("references/finding_contract.md")
POSTING = SKILL.read("references/posting_format.md")
MERGE = SKILL.read("references/merge_state.md")
SURFACE_LIMIT = 600
MAX_POSTED = 12
LABELS = {"Blocker", "Suggestion", "Nit", "Info"}
PERMALINK = re.compile(
    r"https://github\.com/[\w.-]+/[\w.-]+/blob/([0-9a-f]{7,40})/\S+#L\d+(?:-L\d+)?"
)


def ladder() -> dict[str, str]:
    rows = table_with(section(CONTRACT, "Severity ladder"), "Icon", "Tier", "Label in the comment")
    return {r["Icon"]: clean(r["Label in the comment"]) for r in rows}


def comment_problems(draft: str, reviewed_sha: str) -> list[str]:
    """Everything the contract forbids in one posted comment."""
    problems = []
    first = draft.splitlines()[0]
    match = re.match(r"^(\S+) \*\*([A-Z]{2}-\d{3}) · (\w+):\*\* \S", first)
    if not match:
        return ["first line is not `<icon> **<ID> · <Label>:** <claim>`"]
    icon, _, label = match.groups()
    if ladder().get(icon) != label:
        problems.append(f"icon {icon} does not map to {label}")
    surface = draft.split("<details>")[0]
    if len(surface) > SURFACE_LIMIT:
        problems.append("surface text is over the limit")
    if draft.count("<details>") > 1:
        problems.append("more than one fold")
    if "```suggestion" in draft:
        problems.append("suggestion block")
    if "**Impact:**" not in draft:
        problems.append("no impact line")
    links = PERMALINK.findall(draft)
    if not links:
        problems.append("no permalink")
    if any(not reviewed_sha.startswith(sha) for sha in links):
        problems.append("permalink is not at the reviewed SHA")
    return problems


def mergeability_report(mergeable: str, state: str, draft: bool) -> dict[str, bool | str]:
    """What merge_state.md allows the setup summary to claim."""
    return {
        "conflict": mergeable == "CONFLICTING" or state.upper() == "DIRTY",
        "checked": mergeable != "UNKNOWN",
        "draft": draft,
    }


def cap_findings(findings: list[tuple[str, str]], cap: int = MAX_POSTED) -> list[tuple[str, str]]:
    """Cut from the bottom severity tier up; ties keep their original order."""
    order = list(ladder())
    return sorted(findings, key=lambda f: order.index(f[0]))[:cap]


def worked_example_draft() -> str:
    block = fenced_blocks(section(CONTRACT, "The finding record"))[0]
    lines = block.split("draft:", 1)[1].split("\nevidence:", 1)[0].splitlines()
    unindented = [lines[0].strip()] + [line[14:] for line in lines[1:]]
    return "\n".join(unindented).replace("<ID>", "BK-001")


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class SeverityLadderTests(unittest.TestCase):
    def test_five_icons_map_onto_exactly_the_four_legal_labels(self) -> None:
        mapping = ladder()
        self.assertEqual(list(mapping), ["🔴", "🟠", "🟡", "🟢", "🔵"])
        self.assertEqual(set(mapping.values()), LABELS)

    def test_only_the_red_tier_blocks(self) -> None:
        self.assertEqual([i for i, label in ladder().items() if label == "Blocker"], ["🔴"])
        self.assertIn("**Only this tier blocks**", CONTRACT)

    def test_a_blocker_must_name_what_it_blocks(self) -> None:
        self.assertIn("A 🔴 must name what it blocks", CONTRACT)
        rows = table_with(section(CONTRACT, "The finding record"), "Field", "Required")
        self.assertEqual(next(r for r in rows if r["Field"] == "`blocks`")["Required"], "🔴 only")

    def test_every_verification_field_is_required(self) -> None:
        rows = table_with(section(CONTRACT, "`verification`"), "Sub-field")
        self.assertEqual(
            [clean(r["Sub-field"]) for r in rows], ["command", "output", "on base", "wrong if:"]
        )

    def test_the_skill_and_contract_agree_on_the_labels(self) -> None:
        self.assertIn("`Blocker`, `Suggestion`, `Nit`, or `Info`", BODY)


class CommentShapeTests(unittest.TestCase):
    SHA = "8fc21ab5d0000000000000000000000000000000"

    def test_the_worked_example_passes_its_own_contract(self) -> None:
        self.assertEqual(comment_problems(worked_example_draft(), self.SHA), [])

    def good(self) -> str:
        return (
            "🔴 **BK-002 · Blocker:** the gate never runs.\n\n"
            "**Impact:** CI passes on broken input. "
            f"[ci.yml:9](https://github.com/example/repo/blob/{self.SHA[:7]}/ci.yml#L9)"
        )

    def test_a_conforming_comment_has_no_problems(self) -> None:
        self.assertEqual(comment_problems(self.good(), self.SHA), [])

    def test_each_rule_is_caught(self) -> None:
        cases = {
            "icon 🔴 does not map to Nit": self.good().replace("Blocker", "Nit"),
            "no permalink": re.sub(r"\[ci.yml.*", "", self.good()),
            "permalink is not at the reviewed SHA": self.good().replace(self.SHA[:7], "master"),
            "suggestion block": self.good() + "\n```suggestion\nx\n```",
            "surface text is over the limit": self.good() + " word" * 200,
            "no impact line": self.good().replace("**Impact:**", "Why:"),
            "more than one fold": self.good() + "<details>a</details><details>b</details>",
        }
        for expected, draft in cases.items():
            found = comment_problems(draft, self.SHA)
            if expected == "permalink is not at the reviewed SHA":
                self.assertIn("no permalink", found)
            else:
                self.assertIn(expected, found, draft[:40])

    def test_text_below_a_fold_does_not_count_against_the_surface_limit(self) -> None:
        folded = self.good() + "\n<details><summary>cost</summary>" + "x" * 2000 + "</details>"
        self.assertEqual(comment_problems(folded, self.SHA), [])

    def test_the_draft_shape_in_the_contract_uses_the_id_placeholder(self) -> None:
        shape = fenced_blocks(section(CONTRACT, "Comment draft shape"))[0]
        self.assertIn("<icon> **<ID> · <Blocker|Suggestion|Nit|Info>:**", shape)
        self.assertIn("~600 characters", CONTRACT)
        self.assertIn(f"~{SURFACE_LIMIT} characters", BODY)

    def test_suggestion_blocks_are_banned_in_the_skill_and_the_contract(self) -> None:
        self.assertIn("Never emit a `suggestion` block, in any task", BODY)
        self.assertIn("Never a `suggestion` block", CONTRACT)


class PostingTests(unittest.TestCase):
    def test_body_has_seven_ordered_elements(self) -> None:
        rows = table_with(section(POSTING, "Body order"), "#", "Element")
        self.assertEqual([r["#"] for r in rows], [str(n) for n in range(1, 8)])
        self.assertTrue(rows[0]["Element"].startswith("One verdict line per aspect"))
        self.assertEqual(rows[-1]["Element"], "Footer")

    def test_cap_cuts_from_the_bottom_tier(self) -> None:
        findings = (
            [("🔵", f"i{n}") for n in range(5)]
            + [("🔴", "b")]
            + [("🟢", f"n{n}") for n in range(9)]
        )
        kept = cap_findings(findings)
        self.assertEqual(len(kept), MAX_POSTED)
        self.assertIn(("🔴", "b"), kept)
        self.assertNotIn(("🔵", "i4"), kept)
        self.assertEqual(cap_findings(findings[:3]), findings[:3])

    def test_cap_is_stated_the_same_way_everywhere(self) -> None:
        self.assertIn(
            f"Post at most {MAX_POSTED} findings; cut from the bottom severity tier up", BODY
        )
        self.assertIn(f"**Cap at {MAX_POSTED} posted findings.**", BODY)

    def test_one_review_per_pass_and_never_a_bare_issue_comment_with_findings(self) -> None:
        self.assertIn("Exactly one GitHub review per pass", POSTING)
        self.assertIn("never a bare issue comment carrying findings", POSTING)

    def test_identifiers_are_initials_plus_a_zero_padded_number(self) -> None:
        self.assertIn("`BK-001`, `BK-002`", POSTING)
        self.assertIn("Aspects draft with the placeholder `<ID>`", POSTING)

    def test_the_walk_precedes_every_post(self) -> None:
        gate = section(BODY, "Write gate")
        self.assertIn("**Nothing posts without an explicit yes**", gate)
        self.assertIn("Task 2 never posts", gate)
        phase = section(BODY, "Phase 6 — Gate 2: the walk (interactive)", level=3)
        self.assertIn("every", phase.lower())


class MergeStateTests(unittest.TestCase):
    def test_only_conflicting_or_dirty_is_a_conflict(self) -> None:
        self.assertTrue(mergeability_report("CONFLICTING", "DIRTY", False)["conflict"])
        self.assertTrue(mergeability_report("UNKNOWN", "dirty", False)["conflict"])
        for state in ("BLOCKED", "BEHIND", "UNSTABLE", "DRAFT", "UNKNOWN", "CLEAN"):
            self.assertFalse(mergeability_report("MERGEABLE", state, False)["conflict"], state)

    def test_unknown_is_not_checked_and_not_fine(self) -> None:
        self.assertFalse(mergeability_report("UNKNOWN", "UNKNOWN", False)["checked"])
        self.assertIn("`UNKNOWN` on the first call means _not computed yet_, not _fine_", MERGE)
        self.assertIn("Re-read once", MERGE)

    def test_the_documented_table_marks_blocked_as_not_a_conflict(self) -> None:
        rows = table_with(MERGE, "Field", "Value", "Means", "Does not mean")
        blocked = next(r for r in rows if r["Value"].startswith("`BLOCKED`"))
        self.assertEqual(blocked["Does not mean"], "**Not a conflict**")
        conflicting = next(r for r in rows if r["Value"] == "`CONFLICTING`")
        self.assertIn("authoritative", conflicting["Means"])

    def test_draft_comes_from_the_boolean_not_the_status_field(self) -> None:
        self.assertIn("Draft status comes from the separate `draft` boolean", MERGE)

    def test_a_conflict_leads_the_setup_summary(self) -> None:
        self.assertIn("A conflict leads that summary", section(BODY, "Quality rules"))


class SessionRoleTests(unittest.TestCase):
    def test_the_provenance_check_runs_before_review_work_in_every_task(self) -> None:
        text = section(BODY, "Before anything: one session, one role")
        self.assertIn("Check provenance before any review work, in every task", text)
        self.assertIn("do not edit that code and do not offer to", text)

    def test_the_override_is_noted_in_output_and_footer(self) -> None:
        text = section(BODY, "Before anything: one session, one role")
        self.assertIn("once in the output and once in the posted footer", text)

    def test_aspects_cannot_post(self) -> None:
        self.assertIn("An aspect returns findings and has no posting step", BODY)
        self.assertIn("has read-only access to the PR", BODY)

    def test_aspect_output_is_limited_to_the_legal_blocks(self) -> None:
        rows = table_with(section(CONTRACT, "Legal output blocks"), "Block", "Contents")
        self.assertEqual(
            [clean(r["Block"]) for r in rows],
            ["## PLAN", "## FINDING n", "## CLEARED n", "## QUESTION", "## COVERAGE"],
        )


class HypothesisTests(unittest.TestCase):
    def test_every_hypothesis_ends_in_one_of_three_states(self) -> None:
        self.assertIn("`finding`, `cleared`, or `not settled`", section(BODY, "Quality rules"))

    def test_quality_rules_are_numbered_one_to_ten(self) -> None:
        self.assertEqual(numbered_items(section(BODY, "Quality rules")), list(range(1, 11)))

    def test_dedup_has_exactly_three_outcomes(self) -> None:
        rows = table_with(section(CONTRACT, "Dedup vocabulary"), "Outcome", "When")
        self.assertEqual(
            [clean(r["Outcome"]) for r in rows],
            ["Reply on that thread", "Drop", "Position against it"],
        )
        self.assertIn("There is no fourth outcome", CONTRACT)


class RepoProfileTests(unittest.TestCase):
    def test_each_repo_has_a_profile_and_the_generic_one_is_the_fallback(self) -> None:
        rows = table_with(section(BODY, "Reference material"), "File", "Read when")
        by_file = {
            re.search(r"references/(\w+)\.md", r["File"]).group(1): r["Read when"] for r in rows
        }
        self.assertIn("`Workiva/tpm-skills`", by_file["repo_tpm_skills"])
        self.assertIn("`Workiva/tpm-utility-apps`", by_file["repo_tpm_utility_apps"])
        self.assertIn("anything else", by_file["repo_generic"])


if __name__ == "__main__":
    unittest.main()
