"""tpm-heads-up-onboarding contract: the state table, the five paths, and the read-only promise."""

from __future__ import annotations

import re
import unittest

import skill_smoke
from skill_smoke import clean, section, table_with

SKILL = skill_smoke.Skill(__file__)
PATHS = SKILL.read("references/onboarding_paths.md")
MOVING = SKILL.read("references/moving_a_raid_log.md")
CONFIG = SKILL.read("references/heads_up_config.md")
STATES = [
    "Archived",
    "Enrolled, Done in Jira",
    "Enrolled",
    "Done in Jira",
    "Missing ledger",
    "Not enrolled",
    "Not found",
]


def state_for(
    ledger: dict[str, str] | None, cache: dict[str, str] | None, enrolled_l1s: set[str]
) -> str:
    """Resolve a key's state in the documented order; the first match wins."""
    if ledger:
        if ledger.get("link_state") == "Archived":
            return "Archived"
        if ledger.get("jira_status") == "Done":
            return "Enrolled, Done in Jira"
        return "Enrolled"
    if not cache:
        return "Not found"
    if cache["type"] == "Capability":
        if cache["status_category"] == "Done":
            return "Done in Jira"
        if enrolled_l1s & set(cache["l1_keys"].split(",")):
            return "Missing ledger"
    return "Not enrolled"


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class StateTableTests(unittest.TestCase):
    def test_states_are_listed_in_the_order_they_are_checked(self) -> None:
        rows = table_with(section(PATHS, "Reading the state"), "State", "How you see it")
        listed = [re.search(r"\*\*(.+?)\*\*", r["How you see it"]).group(1) for r in rows]
        self.assertEqual([s.split(":")[0].strip() for s in listed][:3], STATES[:3])
        self.assertEqual(listed[-1].split(".")[0], "Not found")
        self.assertIn("first that matches is the state", section(PATHS, "Reading the state"))

    def test_each_state_resolves_as_documented(self) -> None:
        enrolled = {"TPMO-9001"}
        cases = [
            ({"link_state": "Archived"}, None, "Archived"),
            ({"link_state": "Active", "jira_status": "Done"}, None, "Enrolled, Done in Jira"),
            ({"link_state": "Active", "jira_status": "To Do"}, None, "Enrolled"),
            (
                None,
                {"type": "Capability", "status_category": "Done", "l1_keys": "TPMO-9001"},
                "Done in Jira",
            ),
            (
                None,
                {"type": "Capability", "status_category": "In Progress", "l1_keys": "TPMO-9001"},
                "Missing ledger",
            ),
            (
                None,
                {"type": "Capability", "status_category": "In Progress", "l1_keys": "TPMO-9005"},
                "Not enrolled",
            ),
            (
                None,
                {"type": "Initiative", "status_category": "To Do", "l1_keys": ""},
                "Not enrolled",
            ),
            (None, None, "Not found"),
        ]
        for ledger, cache, expected in cases:
            self.assertEqual(state_for(ledger, cache, enrolled), expected)

    def test_columns_read_are_the_ones_the_state_logic_uses(self) -> None:
        rows = table_with(section(PATHS, "Reading the state"), "Tab", "Columns")
        by_tab = {clean(r["Tab"]): r["Columns"] for r in rows}
        for column in ("link_state", "jira_status", "ledger_key", "l1_key"):
            self.assertIn(column, by_tab["Ledgers"])
        for column in ("status_category", "l1_keys", "type"):
            self.assertIn(column, by_tab["Jira cache"])

    def test_demo_initiatives_are_never_onboarded(self) -> None:
        self.assertIn("`DEMO-`", PATHS)


class PathTests(unittest.TestCase):
    def test_task_detection_lists_paths_a_to_g(self) -> None:
        rows = table_with(section(SKILL.read(), "Task detection"), "Path")
        letters = [m.group(1) for r in rows if (m := re.match(r"([A-Z])\b", r["Path"]))]
        self.assertEqual(sorted(set(letters)), list("ABCDEFG"))
        self.assertEqual(letters, sorted(letters))

    def test_references_never_skip_confirmation_outright(self) -> None:
        for name, text in (("onboarding_paths.md", PATHS), ("moving_a_raid_log.md", MOVING)):
            self.assertNotRegex(text, r"(?i)\bno confirmation\b|\bwithout confirmation\b", msg=name)
        self.assertIn("only when only a partial name was given", section(PATHS, "Path F", level=2))

    def test_every_path_has_a_section_or_a_dedicated_reference(self) -> None:
        for letter in "ABCE":
            self.assertRegex(PATHS, rf"(?m)^## Path {letter}:")
        self.assertIn("# Moving a RAID log into Heads Up", MOVING)
        self.assertIn("references/moving_a_raid_log.md", SKILL.read())

    def test_enrolling_is_a_person_in_the_app_not_the_agent(self) -> None:
        body = SKILL.read()
        self.assertIn(
            "it never enrolls, refreshes, accepts or changes anything", section(body, "Limitations")
        )
        self.assertIn(
            "Enrolling, refreshing links, accepting drafts and sending risks to Jira are done by a person",
            body,
        )

    def test_nobody_without_an_assignee_can_enroll(self) -> None:
        self.assertIn("no assignee", section(PATHS, "Path B", level=2))

    def test_who_can_do_what_names_every_action(self) -> None:
        body = section(PATHS, "Path E", level=2)
        for action in ("Accept or reject a draft", "Delete", "Enroll an initiative"):
            self.assertIn(action, body)


class HandoffTests(unittest.TestCase):
    def test_raid_log_drafting_is_handed_to_the_write_skill_after_the_ledger_is_confirmed(
        self,
    ) -> None:
        steps = section(SKILL.read(), "Instructions")
        self.assertIn("confirm the target ledger exists", steps)
        self.assertIn("`tpm-heads-up-write`", steps)
        self.assertIn(
            "A RAID log is never drafted in this skill", section(SKILL.read(), "Quality rules")
        )

    def test_batch_limits_match_the_write_skill(self) -> None:
        self.assertIn("Offer batches by ledger only when there are several target ledgers", MOVING)
        self.assertIn("**14 days**", MOVING)
        self.assertIn("3 or more drafts", MOVING)

    def test_raid_items_map_onto_the_one_heads_up_item_type(self) -> None:
        rows = table_with(section(MOVING, "How RAID items map"), "In the source")
        mapped = {r["In the source"]: r["In Heads Up"] for r in rows}
        self.assertIn("Materialized", mapped["Issue (already happening)"])
        self.assertIn("**Dependency**", mapped["Dependency"])
        self.assertIn("**Decisions & Alignment**", mapped["Decision needed"])
        self.assertIn("No home yet", mapped["Assumption"])


class ReadOnlyTests(unittest.TestCase):
    def test_only_read_tools_are_named(self) -> None:
        tools = set(
            re.findall(r"`((?:get|append|update|batch|insert|copy)_[a-z_]+)`", SKILL.read())
        )
        self.assertEqual(tools, {"get_spreadsheet", "get_values"})

    def test_rules_keep_it_read_only_and_email_free(self) -> None:
        rules = section(SKILL.read(), "Rules")
        self.assertIn("Never call a tool that changes a spreadsheet", rules)
        self.assertIn("Never show an email address", rules)
        self.assertIn("Do not read tokens or credentials", rules)

    def test_it_declares_itself_read_only_and_has_no_write_gate(self) -> None:
        self.assertIn("read-only", SKILL.frontmatter()["metadata.tags"])
        self.assertEqual(section(SKILL.read(), "Write gate"), "")

    def test_config_links_resolve_from_the_app_url(self) -> None:
        self.assertRegex(CONFIG, r"`APP_URL`\s*\|\s*`https://[^`]+/exec`")
        self.assertIn("?l1=TPMO-9001", CONFIG)
        self.assertIn("?l2=TPMO-9002", CONFIG)


if __name__ == "__main__":
    unittest.main()
