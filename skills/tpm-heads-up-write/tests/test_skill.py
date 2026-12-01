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
WRITING = SKILL.read("references/writing_risks.md")
CHAT = SKILL.read("references/chat_display.md")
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
        listed = re.findall(r"`([^`]+)`", row["Write exactly"])
        for name in names:
            values[name] = listed
    return values


CHOICES = {
    name: values
    for name, values in allowed_values().items()
    if name in {"impact", "severity", "likelihood", "status", "close_reason", "source"}
}
CHANGEABLE = [
    "title",
    "description",
    "impact",
    "source",
    "severity",
    "likelihood",
    "owners",
    "next_step_or_outcome",
    "status",
    "close_reason",
    "materialized",
    "raised_to_l1",
    "links",
]
NEW_RISK_REQUIRED = ["title", "description", "impact", "source"]
# Emoji and the symbols that render as emoji in chat: arrows, (c), (r), TM, info, Misc Technical,
# Misc Symbols, Dingbats, the arrow and star block, CJK marks, every emoji plane, and VS16.
EMOJI = re.compile(
    "[\u00a9\u00ae\u203c\u2049\u2122\u2139\u2190-\u21ff\u2300-\u23ff\u24c2"
    "\u25a0-\u27bf\u2b00-\u2bff\u3030\u303d\u3297\u3299\U0001f000-\U0001faff\ufe0f]"
)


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
        # The doc: capitals and extra spaces do not matter for choice values.
        if row[name] and row[name].strip().casefold() not in {o.casefold() for o in offered}:
            problems.append(f"{name} not allowed")
    for name in ("proposed_by", "proposed_at"):
        if not row[name]:
            problems.append(f"{name} is required")
    if row["target"].startswith("R-"):
        if not any(row[name] for name in CHANGEABLE):
            problems.append("a change fills no field")
    else:
        for name in NEW_RISK_REQUIRED:
            if not row[name]:
                problems.append(f"a new risk needs {name}")
    for line in row["links"].splitlines():
        if not line.strip():
            continue
        display, _, url = line.partition("|")
        if (
            not display.strip()
            or not url.strip().startswith("https://")
            or len(display.strip()) > 40
        ):
            problems.append("a link is display text of at most 40 characters | https URL")
    if row["materialized"] == "TRUE" and row["likelihood"] not in ("", "Almost certain"):
        problems.append("a materialized risk locks likelihood at Almost certain")
    if row["status"] == "Closed" and "TRUE" in (row["raised_to_l1"], row["materialized"]):
        problems.append("a closed risk has to be reopened before it is raised or materialized")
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
        self.assertEqual(CHOICES["impact"], ["Timeline", "Customer", "Cost"])
        self.assertEqual(
            CHOICES["source"],
            [
                "Technical",
                "People & Capacity",
                "Dependency",
                "Security & Compliance",
                "Decisions & Alignment",
                "Customer & Market",
            ],
        )
        self.assertEqual(
            CHOICES["close_reason"],
            [
                "Mitigated",
                "Avoided",
                "Expired",
                "Resolved",
                "Transferred or escalated",
                "Impact accepted (re-baselined)",
                "No longer relevant or duplicate",
            ],
        )

    def test_a_new_risk_needs_its_four_fields_and_the_doc_says_so(self) -> None:
        rows = table_with(section(COLUMNS, "The 19 columns"), "Column", "New risk")
        four = next((r for r in rows if "`title`" in r["Column"]), None)
        self.assertIsNotNone(four, "The 19 columns has no `title` row")
        self.assertIn("all four required", four["New risk"])
        for name in NEW_RISK_REQUIRED:
            self.assertIn(f"`{name}`", four["Column"])
            with self.subTest(name=name):
                self.assertTrue(row_problems(new_risk(**{name: ""})))

    def test_a_change_must_fill_at_least_one_field(self) -> None:
        self.assertIn("Every change needs at least one field filled", COLUMNS)
        blank = new_risk(target="R-0042", title="", description="", impact="", source="")
        self.assertTrue(row_problems(blank))
        note = new_risk(
            target="R-0042",
            title="",
            description="",
            impact="",
            source="",
            next_step_or_outcome="Chris to confirm TSO capacity by Nov 15",
        )
        self.assertEqual(row_problems(note), [])

    def test_a_materialized_risk_is_almost_certain(self) -> None:
        self.assertIn("locks Likelihood at Almost certain", COLUMNS)
        self.assertTrue(row_problems(new_risk(materialized="TRUE", likelihood="Possible")))
        self.assertEqual(
            row_problems(new_risk(materialized="TRUE", likelihood="Almost certain")), []
        )
        self.assertEqual(row_problems(new_risk(materialized="TRUE")), [])

    def test_a_closed_risk_must_be_reopened_before_it_is_raised_or_materialized(self) -> None:
        self.assertIn("Closing turns off Materialized and Raise to L1", COLUMNS)
        self.assertIn("has to be reopened", COLUMNS)
        closed = dict(
            status="Closed",
            close_reason="Resolved",
            next_step_or_outcome="Chris confirmed the fix on Nov 12",
        )
        self.assertTrue(row_problems(new_risk(raised_to_l1="TRUE", **closed)))
        self.assertTrue(row_problems(new_risk(materialized="TRUE", **closed)))
        self.assertEqual(row_problems(new_risk(raised_to_l1="FALSE", **closed)), [])

    def test_links_are_display_text_and_an_https_url(self) -> None:
        self.assertIn("https://…", COLUMNS)
        self.assertEqual(
            row_problems(new_risk(links="Roadmap | https://docs.example.com/roadmap")), []
        )
        self.assertTrue(row_problems(new_risk(links="Roadmap | docs.example.com")))
        self.assertTrue(row_problems(new_risk(links="Roadmap")))
        self.assertTrue(row_problems(new_risk(links=" | https://docs.example.com")))
        self.assertTrue(row_problems(new_risk(links="x" * 41 + " | https://docs.example.com")))

    def test_choice_values_ignore_capitals_and_extra_spaces(self) -> None:
        self.assertIn("Capitals and extra spaces do not matter", COLUMNS)
        self.assertEqual(row_problems(new_risk(severity="major", impact=" timeline ")), [])
        self.assertTrue(row_problems(new_risk(severity="Huge")))

    def test_emoji_pattern_catches_symbols_that_render_as_emoji(self) -> None:
        for char in ("\u23f3", "\U0001f534", "\u21a9", "\u00a9", "\u2705", "\ufe0f"):
            with self.subTest(char=ascii(char)):
                self.assertRegex(char, EMOJI)
        self.assertNotRegex("Roadmap | https://docs.example.com/roadmap \u00b7 \u2026", EMOJI)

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
        body = SKILL.read()
        self.assertIn("never writes to the Heads Up ledger", section(body, "Limitations"))
        rules = section(body, "Rules")
        for phrase in (
            "columns A to S",
            "Never write to columns T to W",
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
        # What reaches the sheet: the example rows in code blocks and the allowed values.
        values = [r["Write exactly"] for r in table_with(COLUMNS, "Column", "Write exactly")]
        for text in [*fenced_blocks(COLUMNS), *values]:
            self.assertNotRegex(text, EMOJI)
        self.assertIn(
            "inbox rows use plain stored values only", section(SKILL.read(), "Quality rules")
        )

    def test_drafts_expire_after_fourteen_days_in_the_write_gate(self) -> None:
        self.assertIn("14 days", section(SKILL.read(), "Write gate"))


class CrossFileTests(unittest.TestCase):
    def test_writing_guide_lists_the_same_impacts_and_sources_as_the_columns(self) -> None:
        def bullets(title: str) -> list[str]:
            return re.findall(r"(?m)^- `([^`]+)`:", section(WRITING, title))

        self.assertEqual(bullets("Impact"), CHOICES["impact"])
        self.assertEqual(bullets("Source"), CHOICES["source"])

    def test_writing_guide_likelihood_words_match_the_columns(self) -> None:
        match = re.search(r"\*\*Likelihood:\*\* (.+)", WRITING)
        self.assertIsNotNone(match, "writing_risks.md has no **Likelihood:** line")
        line = match.group(1)
        words = [re.sub(r" \(.*", "", part).strip() for part in line.rstrip(".").split(" · ")]
        self.assertEqual(words, CHOICES["likelihood"])

    def test_writing_guide_severity_table_matches_the_columns(self) -> None:
        rows = table_with(section(WRITING, "Severity and likelihood"), "Severity", "Timeline")
        self.assertEqual([row["Severity"] for row in rows], CHOICES["severity"])

    def test_chat_labels_cover_exactly_the_stored_values(self) -> None:
        sources = table_with(CHAT, "Source (stored)", "In chat")
        self.assertEqual([row["Source (stored)"] for row in sources], CHOICES["source"])
        impacts = table_with(CHAT, "Impact (stored)", "In chat (default)")
        self.assertEqual([row["Impact (stored)"] for row in impacts], CHOICES["impact"])

    def test_config_builds_the_three_link_forms_from_the_app_url(self) -> None:
        links = section(CONFIG, "Links")
        for query in ("?l2=", "?l1=", "?risk="):
            self.assertIn(f"APP_URL{query}", links)


if __name__ == "__main__":
    unittest.main()
