"""tpm-async-standup-threads contract: the algorithm and its checklist agree, the Slack write is
gated, and scheduled mode only relaxes what it says it relaxes."""

from __future__ import annotations

import re
import unittest

import skill_smoke
from skill_smoke import fenced_blocks, section, table_with

SKILL = skill_smoke.Skill(__file__)
BODY = SKILL.read()
ALGORITHM = section(BODY, "Instructions")
RULES = section(BODY, "Quality rules")
SCHEDULED = section(BODY, "Scheduled mode")
STEP_IDS = ["0", "1", "2", "3", "3b", "4", "5"]


def flat(text: str) -> str:
    return re.sub(r"\s+", " ", text)


def rule(number: int) -> str:
    match = re.search(rf"(?ms)^{number}\. (.+?)(?=^\d+\. |\Z)", RULES)
    assert match, f"quality rule {number} missing"
    return match.group(1)


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class AlgorithmTests(unittest.TestCase):
    def test_checklist_and_step_headings_list_the_same_steps_in_order(self) -> None:
        checklist = fenced_blocks(ALGORITHM)[0]
        listed = re.findall(r"- \[ \] Step (\w+):", checklist)
        headings = re.findall(r"(?m)^### Step (\w+) —", ALGORITHM)
        self.assertEqual(listed, STEP_IDS)
        self.assertEqual(headings, STEP_IDS)

    def test_step_zero_aborts_when_a_tool_is_missing(self) -> None:
        self.assertIn("Abort if a Slack or Jira tool is missing", ALGORITHM)
        self.assertIn("Abort without the Slack post and read tools or the Jira tools", rule(1))

    def test_thread_starter_is_the_bare_lane_name_and_emoji(self) -> None:
        template = next(b for b in fenced_blocks(ALGORITHM) if "{Lane Name}" in b)
        self.assertEqual(template.strip(), "{Lane Name} {emoji}")
        self.assertIn("🥁", BODY)
        self.assertIn("🧵", BODY)
        self.assertIn("Bare thread-starters only", rule(8))

    def test_posts_are_sequential_top_level_messages(self) -> None:
        step = section(ALGORITHM, "Step 4", level=3)
        self.assertIn("no thread/reply parameter set", step)
        self.assertIn("separate sequential calls (not parallel)", step)
        self.assertIn("Sequential posts, not parallel", rule(10))

    def test_every_run_reads_the_channel_back(self) -> None:
        self.assertIn("get_channel_history", section(ALGORITHM, "Step 5", level=3))
        self.assertIn("Read back after posting", rule(15))


class JiraQueryTests(unittest.TestCase):
    def test_no_jira_custom_field_id_is_hardcoded(self) -> None:
        self.assertNotRegex(BODY, r"customfield_\d+")
        self.assertIn("Never hardcode Epic Link/Epic Name field IDs", rule(4))

    def test_open_sprints_is_only_ever_mentioned_as_a_prohibition(self) -> None:
        text = flat(BODY)
        mentions = [m.start() for m in re.finditer(re.escape("openSprints()"), text)]
        self.assertTrue(mentions)
        for at in mentions:
            self.assertRegex(text[max(0, at - 120) : at], r"(?i)\b(do not|never)\b")

    def test_one_sprint_is_pinned_and_pagination_runs_to_exhaustion(self) -> None:
        self.assertIn("Pin one sprint", rule(5))
        self.assertIn("Paginate Jira search to exhaustion", rule(6))

    def test_subtasks_are_grouped_through_their_parent(self) -> None:
        self.assertIn("grouped through", rule(14))


class QualityRuleTests(unittest.TestCase):
    def test_rules_are_numbered_one_to_fifteen(self) -> None:
        self.assertEqual(skill_smoke.numbered_items(RULES), list(range(1, 16)))

    def test_rule_references_point_at_the_rule_that_says_it(self) -> None:
        self.assertIn("channel", rule(2).lower())
        self.assertIn("preview", rule(3).lower())
        self.assertIn("explicit go", rule(3))
        for text in (BODY,):
            self.assertIn("(quality rule 2)", text)
            self.assertIn("(rule 3)", text)

    def test_scheduled_mode_only_when_the_prompt_declares_it(self) -> None:
        self.assertIn("Scheduled mode only when the prompt declares it", rule(13))
        self.assertIn("never enter it from an interactive session", flat(SCHEDULED))


class WriteGateTests(unittest.TestCase):
    def test_slack_post_needs_channel_confirmation_and_an_explicit_go(self) -> None:
        gate = section(BODY, "Write gate")
        self.assertIn("**Slack**", gate)
        self.assertIn("confirm the", gate)
        self.assertIn("explicit go", gate)
        self.assertIn("post nothing", gate)

    def test_scheduled_gates_table_skips_only_the_go(self) -> None:
        rows = {
            r["Gate"]: r["Scheduled mode"] for r in table_with(SCHEDULED, "Gate", "Scheduled mode")
        }
        go = next(v for k, v in rows.items() if k.startswith("Explicit go"))
        self.assertTrue(go.startswith("**Skipped.**"))
        channel = next(v for k, v in rows.items() if k.startswith("Channel confirm"))
        self.assertIn("pre-authorization", channel)
        self.assertEqual(rows["Every other rule"], "Applies unchanged")

    def test_scheduled_run_aborts_rather_than_guess(self) -> None:
        text = flat(SCHEDULED)
        for phrase in (
            "Zero or more than one → abort without posting",
            "abort without posting** rather than post an incomplete lane list",
            "names more than one, abort",
            "never fall back to `sprint in openSprints()`",
        ):
            self.assertIn(phrase, text, phrase)

    def test_scheduled_prompt_carries_everything_the_run_needs(self) -> None:
        setup = SCHEDULED.split("**Each scheduled run:**")[0]
        for needle in ("`mode: scheduled`", "**Board id**", "channel ID", "Pre-authorized:"):
            self.assertIn(needle, setup)


class DescriptionTests(unittest.TestCase):
    def test_description_states_the_slack_mcp_requirement(self) -> None:
        description = SKILL.frontmatter()["description"]
        self.assertIn("Requires a Slack MCP", description)
        self.assertIn("one Slack thread-starter message per swim lane", description)

    def test_not_this_skill_points_ticket_lists_elsewhere(self) -> None:
        self.assertIn("use tpm-status-report", section(BODY, "Task detection"))


if __name__ == "__main__":
    unittest.main()
