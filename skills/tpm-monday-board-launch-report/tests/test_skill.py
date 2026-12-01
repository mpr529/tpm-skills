"""tpm-monday-board-launch-report contract: read-only MCP use, one definition of each section,
and the per-assignee intro that people paste word for word."""

from __future__ import annotations

import re
import unittest

import skill_smoke
from skill_smoke import headings, section, table_with

SKILL = skill_smoke.Skill(__file__)
REFERENCE = SKILL.read("references/monday_board_launch_report.md")
PROCESS = SKILL.read("references/process-reference.md")
BODY = SKILL.read()
SECTIONS = ["In progress", "Past due", "Upcoming"]
INTRO = (
    "HI! This is a list of your items from the **{board name}** Monday Board. "
    "Please follow these links and provide updates for each item. Thank you!"
)


def in_order(text: str, words: list[str]) -> bool:
    positions = [text.index(w) for w in words]
    return positions == sorted(positions)


def numbered_item(body: str, number: int) -> str:
    match = re.search(rf"(?m)^{number}\.[ \t](.*)$", skill_smoke.without_fences(body))
    if match is None:
        raise AssertionError(f"no numbered item {number}")
    return match.group(1)


def straight_quotes(text: str) -> str:
    return text.replace("\u2019", "'")


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class ReadOnlyTests(unittest.TestCase):
    def test_only_the_three_read_tools_are_used(self) -> None:
        tools = set(re.findall(r"`(search|get_[a-z_]+)`", BODY))
        self.assertEqual(tools, {"search", "get_board_info", "get_board_items_page"})

    def test_no_monday_write_tool_is_named_anywhere_in_the_package(self) -> None:
        writes = (
            r"\b(create_item|create_items|create_update|create_board|change_item_column_values|"
            r"update_items|delete_\w+|move_object|all_monday_api|all_api_write|create_notification)\b"
        )
        self.assertNotRegex(SKILL.package_text(), writes)

    def test_a_missing_server_stops_the_run_instead_of_guessing(self) -> None:
        troubleshooting = section(BODY, "Troubleshooting")
        self.assertIn("The Monday MCP server is not connected:** stop", troubleshooting)
        self.assertIn("Do not build a report from pasted guesses or memory", troubleshooting)

    def test_tool_schemas_are_read_before_calling(self) -> None:
        self.assertIn("read each tool's schema", section(BODY, "Prerequisites"))

    def test_there_is_no_write_gate_because_the_skill_writes_nothing(self) -> None:
        self.assertEqual(section(BODY, "Write gate"), "")


class SectionDefinitionTests(unittest.TestCase):
    def test_the_three_sections_appear_in_the_same_order_everywhere(self) -> None:
        for name, text in (
            ("SKILL.md definitions", section(BODY, "Section definitions")),
            ("SKILL.md output", section(BODY, "Output format")),
            ("reference schema", section(REFERENCE, "Report output schema")),
        ):
            marked = name == "reference schema"
            words = [f"**{s}**" if marked else s for s in SECTIONS]
            self.assertTrue(in_order(text, words), name)

    def test_section_definition_subheadings_are_exactly_the_three_sections(self) -> None:
        self.assertEqual(headings(section(BODY, "Section definitions"), level=3), SECTIONS)

    def test_past_due_is_strictly_before_today_and_upcoming_is_the_current_calendar_week(
        self,
    ) -> None:
        definitions = section(BODY, "Section definitions")
        self.assertIn("**`end` date < today** (strictly before today)", definitions)
        self.assertIn("Monday through Sunday", definitions)
        self.assertIn("including today", definitions)
        self.assertIn("strictly before", REFERENCE)

    def test_overdue_in_progress_items_are_listed_once_under_in_progress(self) -> None:
        past_due = section(section(BODY, "Section definitions"), "Past due", level=3)
        self.assertIn("list it **once**, under **In progress**", past_due)
        self.assertIn("no item appears under both", section(BODY, "Quality rules"))

    def test_subitem_past_due_uses_timeline_end_then_the_date_column(self) -> None:
        past_due = section(section(BODY, "Section definitions"), "Past due", level=3)
        subitems = re.search(r"(?m)^\*\*Subitems:\*\* (.*)$", past_due)
        self.assertIsNotNone(subitems, "no Subitems past-due rule")
        self.assertIn("use **timeline end** if present", subitems.group(1))
        self.assertIn("otherwise use **`Date`**", subitems.group(1))
        self.assertIn("**< today**", subitems.group(1))

    def test_upcoming_excludes_active_rows_and_needs_a_start_in_this_week(self) -> None:
        upcoming = section(section(BODY, "Section definitions"), "Upcoming", level=3)
        self.assertEqual(skill_smoke.numbered_items(upcoming), [1, 2, 3])
        self.assertIn("**Not** In progress", numbered_item(upcoming, 1))
        self.assertIn("≥ today", numbered_item(upcoming, 2))
        self.assertIn("calendar week that contains today", numbered_item(upcoming, 3))
        self.assertIn("including today", numbered_item(upcoming, 3))

    def test_upcoming_date_only_fallback_keeps_the_week_window_and_skips_in_progress(self) -> None:
        upcoming = section(section(BODY, "Section definitions"), "Upcoming", level=3)
        fallback = re.search(r"(?m)^If \*\*no parent timeline\*\* exists(.*)$", upcoming)
        self.assertIsNotNone(fallback, "no date-only Upcoming fallback")
        self.assertIn("same **week window**", fallback.group(1))
        self.assertIn("excluding rows already counted as In progress", fallback.group(1))

    def test_hierarchy_rules_say_what_to_do_with_each_parent_kind(self) -> None:
        rules = section(BODY, "Hierarchy rules")
        self.assertEqual(skill_smoke.numbered_items(rules), [1, 2, 3])
        done, container, leaf = (numbered_item(rules, n) for n in (1, 2, 3))
        self.assertIn("**Terminal parent**", done)
        for label in ("`is_done`", "**Abandoned**", "**Duplicate**"):
            self.assertIn(label, done)
        self.assertIn("Ignore the parent and all its subitems", done)
        self.assertIn("do not list any of them", done)
        self.assertIn("even subitems that are still open", done)
        self.assertIn("one or more subitems", container)
        self.assertIn("parent is **not** terminal", container)
        self.assertIn("Do not evaluate the parent row", container)
        self.assertIn("evaluate **only subitems**", container)
        self.assertIn("zero subitems", leaf)
        self.assertIn("evaluate the **parent row** normally", leaf)
        hierarchy = numbered_item(section(BODY, "Quality rules"), 3)
        self.assertIn("no subitem of a terminal parent (Done, Abandoned, Duplicate", hierarchy)

    def test_reference_defines_container_leaf_and_terminal_terms(self) -> None:
        terms = {
            t["Term"].strip("*"): t["Definition"]
            for t in table_with(section(REFERENCE, "Definitions"), "Term", "Definition")
        }
        self.assertLessEqual({"Container parent", "Leaf parent", "Terminal status"}, set(terms))
        self.assertIn("**one or more subitems**", terms["Container parent"])
        self.assertIn("**zero** subitems", terms["Leaf parent"])
        self.assertIn("unless the parent has a terminal status", terms["Container parent"])
        self.assertIn(
            "A terminal **parent** also removes all of its subitems", terms["Terminal status"]
        )

    def test_terminal_statuses_are_excluded_by_default(self) -> None:
        definitions = section(BODY, "Section definitions")
        self.assertIn("Terminal / excluded-from-actionable", BODY)
        parent = re.search(r"(?m)^- Parent: (.*)$", definitions)
        subitem = re.search(r"(?m)^- Subitem: (.*)$", definitions)
        self.assertIsNotNone(parent, "no Parent terminal list")
        self.assertIsNotNone(subitem, "no Subitem terminal list")
        exclusion = straight_quotes(numbered_item(section(BODY, "Quality rules"), 5))
        for label in ("Done", "Abandoned", "Duplicate"):
            self.assertIn(f"**{label}**", parent.group(1))
        self.assertIn("Done, Abandoned, Duplicate on parents", exclusion)
        for label in ("Done", "Won't do"):
            self.assertIn(f"**{label}**", straight_quotes(subitem.group(1)))
        self.assertIn("Done, Won't do on subitems", exclusion)
        self.assertIn("Terminal status", REFERENCE)


class IntroTests(unittest.TestCase):
    def test_skill_prints_the_intro_word_for_word(self) -> None:
        self.assertIn(INTRO, BODY)

    def test_process_reference_template_has_the_same_wording(self) -> None:
        normalized = PROCESS.replace("[BOARD_DISPLAY_NAME]", "{board name}")
        self.assertIn(INTRO, normalized)

    def test_quality_rules_require_the_intro_and_omit_empty_assignees(self) -> None:
        rules = section(BODY, "Quality rules")
        self.assertEqual(skill_smoke.numbered_items(rules), list(range(1, 9)))
        self.assertIn("word for word", rules)
        self.assertIn("no block for a person with zero rows", rules)

    def test_each_item_is_a_markdown_link_to_a_pulse_url(self) -> None:
        self.assertIn(
            "every bullet links a Monday pulse URL",
            numbered_item(section(BODY, "Quality rules"), 2),
        )
        self.assertIn("canonical pulse URL", BODY)
        self.assertIn("…/pulses/{id}", REFERENCE)

    def test_output_groups_by_assignee_and_omits_empty_blocks(self) -> None:
        output = section(BODY, "Output format")
        self.assertIn("Group by **assignee**", output)
        self.assertIn(
            "**Omit** an assignee block entirely if they have **no** rows in "
            "**In progress**, **Past due**, or **Upcoming**",
            output,
        )

    def test_task_detection_routes_a_past_due_only_request_to_that_slice(self) -> None:
        routes = table_with(section(BODY, "Task detection"), "Do this")
        past_due_only = [
            r for r in routes if "only what is past due" in r["If the user wants…"].lower()
        ]
        self.assertEqual(len(past_due_only), 1)
        self.assertIn("output only the **Past due**", past_due_only[0]["Do this"])
        self.assertIn("or only the **Upcoming** subsection", past_due_only[0]["Do this"])


class ReportSchemaTests(unittest.TestCase):
    def test_header_and_assignee_blocks_are_documented(self) -> None:
        header = table_with(section(REFERENCE, "Global header", level=3), "Field", "Required")
        self.assertEqual(
            [r["Field"] for r in header[:3]],
            ["Board title", "Board URL", "Reporting date (**today**)"],
        )
        block = table_with(section(REFERENCE, "Per-assignee block", level=3), "Section", "Required")
        self.assertEqual([r["Required"] for r in block], ["Yes"] * 5)

    def test_report_states_today_and_the_week_window_once(self) -> None:
        self.assertIn("once, as ISO dates", section(BODY, "Quality rules"))


if __name__ == "__main__":
    unittest.main()
