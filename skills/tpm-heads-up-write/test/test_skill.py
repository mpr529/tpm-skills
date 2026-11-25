"""tpm-heads-up-write contract: the 19-column draft row, its allowed values, the write gate, and
the order Heads Up resolves a draft's state."""

from __future__ import annotations

import datetime
import re
import unittest

import skill_smoke
from skill_smoke import fenced_blocks, section, table_with

SKILL = skill_smoke.Skill(__file__)
COLUMNS = SKILL.read("references/draft_columns.md")
AFTER = SKILL.read("references/after_writing.md")
CONFIG = SKILL.read("references/heads_up_config.md")
DRAFT_ID = re.compile(r"^D-(\d{8})-[a-z0-9]{4}$")
PROTECTED = ["feedback", "resolved_on", "resolved_by", "result"]


def headers() -> list[str]:
    line = section(COLUMNS, "Headers")
    return [h.strip(" `") for h in re.search(r"`(draft_id ·[^`]+)`", line).group(1).split("·")]


def allowed_values() -> dict[str, list[str]]:
    rows = table_with(section(COLUMNS, "Allowed values"), "Column", "Write exactly")
    values: dict[str, list[str]] = {}
    for row in rows:
        names = re.findall(r"`(\w+)`", row["Column"])
        listed = [v.strip(" `") for v in row["Write exactly"].split(" · ")]
        for name in names:
            values[name] = listed
    return values


CHOICES = {
    name: values
    for name, values in allowed_values().items()
    if name in {"severity", "likelihood", "status", "close_reason", "source"}
}


def row_problems(row: dict[str, str]) -> list[str]:
    """Check one draft row against references/draft_columns.md."""
    problems = []
    if list(row) != headers():
        return ["columns are not the 19 headers in order"]
    if any(cell.startswith(("=", "+")) for cell in row.values()):
        problems.append("a cell starts with = or +")
    if not DRAFT_ID.match(row["draft_id"]):
        problems.append("draft_id format")
    for name, offered in CHOICES.items():
        if row[name] and row[name] not in offered:
            problems.append(f"{name} not allowed")
    if row["impact"] and row["impact"] not in {"Timeline", "Customer", "Cost"}:
        problems.append("impact must be the stored value")
    for name in ("materialized", "raised_to_l1"):
        if row[name] not in {"", "TRUE", "FALSE"}:
            problems.append(f"{name} must be TRUE or FALSE")
    if len(row["title"]) > 80:
        problems.append("title over 80 characters")
    if len(row["reason"]) > 300:
        problems.append("reason over 300 characters")
    if len(row["description"]) > 2000 or len(row["next_step_or_outcome"]) > 2000:
        problems.append("text over 2000 characters")
    if row["status"] == "Closed" and not (row["close_reason"] and row["next_step_or_outcome"]):
        problems.append("Closed needs close_reason and an outcome")
    if row["withdrawn"]:
        problems.append("withdrawn must be blank on a new draft")
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", row["proposed_at"]):
        problems.append("proposed_at must be YYYY-MM-DD")
    return problems


def new_risk(**changes: str) -> dict[str, str]:
    row = dict.fromkeys(headers(), "")
    row.update(
        draft_id="D-20261030-k7q2",
        target="TPMO-9002",
        title="Custom roles may not survive the migration",
        description="Because the schema changes, roles may be dropped.",
        impact="Timeline",
        source="Technical",
        proposed_by="jordan.avery@example.com",
        proposed_at="2026-10-30",
        reason="Wed sync notes",
    )
    row.update(changes)
    return row


def draft_state(row: dict[str, str], today: datetime.date) -> str:
    """The order in references/after_writing.md: the first that applies wins."""
    if row.get("resolved_on") and row.get("result"):
        return "accepted"
    if row.get("resolved_on"):
        return "rejected"
    if row["withdrawn"] == "TRUE":
        return "withdrawn"
    if (today - datetime.date.fromisoformat(row["proposed_at"])).days > 14:
        return "expired"
    return "pending"


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class HeaderTests(unittest.TestCase):
    def test_there_are_nineteen_headers_matching_columns_a_to_s(self) -> None:
        self.assertEqual(len(headers()), 19)
        self.assertEqual(len(set(headers())), 19)
        self.assertIn("`Drafts!A1:W1`", COLUMNS)
        self.assertEqual(ord("S") - ord("A") + 1, len(headers()))

    def test_headers_start_with_the_id_and_end_with_withdrawn(self) -> None:
        self.assertEqual(headers()[0], "draft_id")
        self.assertEqual(headers()[-1], "withdrawn")

    def test_protected_columns_are_never_part_of_a_draft(self) -> None:
        for name in PROTECTED:
            self.assertNotIn(name, headers())
            self.assertIn(f"`{name}`", COLUMNS)
        self.assertIn("Never write them", COLUMNS)

    def test_the_column_table_describes_every_header(self) -> None:
        rows = table_with(section(COLUMNS, "The 19 columns"), "Column", "New risk")
        described = {name for row in rows for name in re.findall(r"`(\w+)`", row["Column"])}
        self.assertEqual(described, set(headers()))

    def test_skill_and_reference_agree_on_the_row_width(self) -> None:
        body = SKILL.read()
        self.assertIn("exactly 19", body)
        self.assertIn("Drafts!A1:W1", body)


class DraftIdTests(unittest.TestCase):
    def test_documented_example_matches_the_format(self) -> None:
        example = re.search(r"for example `(D-[^`]+)`", COLUMNS).group(1)
        match = DRAFT_ID.match(example)
        self.assertTrue(match)
        datetime.datetime.strptime(match.group(1), "%Y%m%d")


class AllowedValueTests(unittest.TestCase):
    def test_choice_columns_offer_the_documented_vocabulary(self) -> None:
        self.assertEqual(CHOICES["severity"], ["Minor", "Moderate", "Major", "Critical"])
        self.assertEqual(
            CHOICES["likelihood"], ["Unlikely", "Possible", "Likely", "Almost certain"]
        )
        self.assertEqual(CHOICES["status"], ["Open", "Responding", "Monitoring", "Closed"])
        self.assertEqual(len(CHOICES["close_reason"]), 7)
        self.assertEqual(len(CHOICES["source"]), 6)

    def test_a_conforming_new_risk_has_no_problems(self) -> None:
        self.assertEqual(row_problems(new_risk()), [])

    def test_each_documented_rule_catches_a_violation(self) -> None:
        cases = {
            "formula": new_risk(description="=SUM(A1)"),
            "plus": new_risk(next_step_or_outcome="+1 owner"),
            "severity": new_risk(severity="Severe"),
            "impact": new_risk(impact="Timeline & Delivery"),
            "flag": new_risk(raised_to_l1="yes"),
            "title": new_risk(title="x" * 81),
            "reason": new_risk(reason="x" * 301),
            "closed": new_risk(status="Closed"),
            "withdrawn": new_risk(withdrawn="TRUE"),
            "date": new_risk(proposed_at="10/30/2026"),
            "id": new_risk(draft_id="D-2026-k7q2"),
        }
        for rule, row in cases.items():
            self.assertTrue(row_problems(row), rule)

    def test_the_limits_the_checker_uses_are_the_ones_written_down(self) -> None:
        text = COLUMNS
        for phrase in (
            "at most 80 characters",
            "at most 300 characters",
            "at most 2,000 characters",
            "at most 40 characters",
            "cell that **starts with `=` or `+`**",
        ):
            self.assertIn(phrase, text)


class DraftStateTests(unittest.TestCase):
    TODAY = datetime.date(2026, 11, 16)

    def row(self, **changes: str) -> dict[str, str]:
        return new_risk(proposed_at="2026-11-10", **changes)

    def test_order_matches_the_documented_precedence(self) -> None:
        both = self.row(resolved_on="2026-11-11", result="R-0042", withdrawn="TRUE")
        self.assertEqual(draft_state(both, self.TODAY), "accepted")
        self.assertEqual(draft_state(self.row(resolved_on="2026-11-11"), self.TODAY), "rejected")
        self.assertEqual(draft_state(self.row(withdrawn="TRUE"), self.TODAY), "withdrawn")
        self.assertEqual(draft_state(new_risk(proposed_at="2026-10-01"), self.TODAY), "expired")
        self.assertEqual(draft_state(self.row(), self.TODAY), "pending")

    def test_fourteen_days_is_not_yet_expired(self) -> None:
        self.assertEqual(draft_state(new_risk(proposed_at="2026-11-02"), self.TODAY), "pending")
        self.assertEqual(draft_state(new_risk(proposed_at="2026-11-01"), self.TODAY), "expired")

    def test_reference_lists_the_states_in_that_order(self) -> None:
        body = section(AFTER, "Check the result")
        positions = [
            body.index(w) for w in ("accepted", "rejected", "withdrawn", "expired", "pending")
        ]
        self.assertEqual(positions, sorted(positions))
        self.assertIn("14 days", body)


class WriteGateTests(unittest.TestCase):
    def test_only_the_inbox_drafts_tab_is_written(self) -> None:
        body = SKILL.read()
        gate = section(body, "Write gate")
        self.assertIn("`Drafts` tab", gate)
        self.assertIn("never writes to the Heads Up ledger", gate)
        self.assertIn("explicit yes", gate)

    def test_sheet_tools_named_are_read_append_and_update_only(self) -> None:
        tools = set(
            re.findall(r"`((?:get|append|update|batch|insert|copy)_[a-z_]+)`", SKILL.read())
        )
        self.assertEqual(tools, {"get_spreadsheet", "get_values", "append_values", "update_values"})

    def test_rules_protect_other_tabs_other_people_and_the_ledger(self) -> None:
        rules = section(SKILL.read(), "Rules")
        for phrase in (
            "columns A to S",
            "Never write to columns T to W",
            "Never write to the Heads Up ledger",
            "Do not delete rows or clear cells",
            "Never fix or withdraw someone else's draft",
        ):
            self.assertIn(phrase, rules)

    def test_batches_are_offered_by_ledger(self) -> None:
        self.assertIn(
            "offer batches by ledger only when the drafts go to several ledgers",
            section(SKILL.read(), "Write gate"),
        )

    def test_an_unset_inbox_is_a_documented_stop(self) -> None:
        self.assertIn("`PASTE_…`", SKILL.read())
        match = re.search(r"`INBOX_SPREADSHEET_ID`[^|]*\|\s*`([^`]+)`", CONFIG)
        self.assertTrue(match)
        self.assertRegex(match.group(1), r"^[A-Za-z0-9_-]{30,}$")

    def test_chat_emojis_never_reach_the_sheet(self) -> None:
        for block in fenced_blocks(COLUMNS):
            self.assertNotRegex(block, r"[\u2600-\u27BF\U0001F300-\U0001FAFF]")
        self.assertIn(
            "inbox rows use plain stored values only", section(SKILL.read(), "Quality rules")
        )


if __name__ == "__main__":
    unittest.main()
