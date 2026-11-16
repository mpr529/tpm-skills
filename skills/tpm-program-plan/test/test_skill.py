"""tpm-program-plan contract: the plan schema and the Monday.com milestone CSV stay in step."""

from __future__ import annotations

import csv
import io
import re
import unittest

import skill_smoke
from skill_smoke import clean, fenced_blocks, headings, section, table_header, table_with

SKILL = skill_smoke.Skill(__file__)
SCHEMA = SKILL.read("references/program_plan_schema.md")
IMPORT = section(SCHEMA, "6a.")
STATUS_LABELS = ["Not started", "On track", "At risk", "Done", "Missed"]
M_ID = re.compile(r"^M\d{2,}$")
ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def csv_header() -> list[str]:
    block = next(b for b in fenced_blocks(IMPORT) if b.startswith("Name,"))
    return next(csv.reader(io.StringIO(block)))


def column_mapping() -> list[dict[str, str]]:
    return table_with(IMPORT, "CSV column", "Monday column type")


def csv_errors(text: str) -> list[str]:
    """Check an import file against the rules in schema section 6a."""
    rows = list(csv.reader(io.StringIO(text)))
    if not rows or rows[0] != csv_header():
        return ["header row is not the documented one"]
    errors = []
    ids = [r[1] for r in rows[1:] if len(r) > 1]
    for number, row in enumerate(rows[1:], start=2):
        if len(row) != len(rows[0]):
            errors.append(f"row {number}: {len(row)} fields")
            continue
        name, m_id, date, _email, _criteria, depends, critical, status = row
        if not name:
            errors.append(f"row {number}: empty Name")
        if not M_ID.match(m_id):
            errors.append(f"row {number}: bad M-ID {m_id!r}")
        if date and not ISO_DATE.match(date):
            errors.append(f"row {number}: date {date!r} is not YYYY-MM-DD")
        for dep in filter(None, (d.strip() for d in depends.split(","))):
            if dep not in ids:
                errors.append(f"row {number}: depends on unknown {dep!r}")
        if critical not in {"Y", "N"}:
            errors.append(f"row {number}: Critical path {critical!r}")
        if status not in STATUS_LABELS:
            errors.append(f"row {number}: Status {status!r}")
    if ids != sorted(ids):
        errors.append("rows are not in M-ID order")
    return errors


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class SchemaTests(unittest.TestCase):
    def test_numbered_sections_run_one_to_twelve_in_order(self) -> None:
        numbers = [
            re.match(r"(\d+a?)\.", h).group(1) for h in headings(SCHEMA, 2) if h[0].isdigit()
        ]
        expected = [str(n) for n in range(1, 13)]
        expected.insert(expected.index("6") + 1, "6a")
        self.assertEqual(numbers, expected)

    def test_milestone_table_carries_the_columns_the_csv_needs(self) -> None:
        header = table_header(section(SCHEMA, "6. Milestone plan"), "M-ID", "Milestone")
        for column in ("Target date", "Owner", "Depends on (M-IDs)", "Critical path? (Y/N)"):
            self.assertIn(column, header)

    def test_workstream_table_maps_to_jira_epics(self) -> None:
        header = table_header(section(SCHEMA, "5. Workstreams"), "Workstream", "Proposed Epic name")
        self.assertIn("Proposed Epic owner", header)

    def test_dependency_register_types_are_a_closed_list(self) -> None:
        register = table_header(section(SCHEMA, "7. Dependency register"), "ID")
        column = next(c for c in register if c.startswith("Type"))
        for kind in ("Internal", "Vendor", "Infra", "Compliance", "Data", "Other"):
            self.assertIn(kind, column)


class MondayImportTests(unittest.TestCase):
    def test_csv_header_is_exactly_the_mapped_columns_in_order(self) -> None:
        self.assertEqual(csv_header(), [clean(r["CSV column"]) for r in column_mapping()])

    def test_every_csv_column_maps_to_a_plan_field_or_a_default(self) -> None:
        for row in column_mapping():
            self.assertTrue(clean(row["Maps from plan field"]), row["CSV column"])

    def test_status_labels_documented_for_the_board_are_the_ones_the_csv_accepts(self) -> None:
        status = next(r for r in column_mapping() if clean(r["CSV column"]) == "Status")
        labels = re.findall(r"`([^`]+)`", status["Notes"])
        self.assertEqual(labels[:5], STATUS_LABELS)
        self.assertEqual(labels[-1], "Not started", "imported items default to Not started")

    def test_a_conforming_file_has_no_errors(self) -> None:
        sample = (
            ",".join(csv_header()) + "\n"
            'Design review,M01,2026-11-02,,"Review signed off, no open items",,Y,Not started\n'
            'Beta,M02,2026-12-01,,"Zero P1 bugs, ""soft"" launch ok","M01",N,Not started\n'
            'GA,M03,,,Launched to all regions,"M01,M02",Y,Not started\n'
        )
        self.assertEqual(csv_errors(sample), [])

    def test_each_documented_rule_catches_a_violation(self) -> None:
        header = ",".join(csv_header())
        bad = {
            "date": "A,M01,11/02/2026,,c,,Y,Not started",
            "dependency": "A,M01,2026-11-02,,c,M09,Y,Not started",
            "critical path": "A,M01,2026-11-02,,c,,Maybe,Not started",
            "status": "A,M01,2026-11-02,,c,,Y,Blocked",
            "m-id": "A,Milestone 1,2026-11-02,,c,,Y,Not started",
        }
        for rule, row in bad.items():
            self.assertTrue(csv_errors(f"{header}\n{row}\n"), rule)

    def test_rows_must_be_in_id_order(self) -> None:
        header = ",".join(csv_header())
        rows = "B,M02,,,c,,N,Not started\nA,M01,,,c,,Y,Not started\n"
        self.assertIn("rows are not in M-ID order", csv_errors(f"{header}\n{rows}"))

    def test_the_rules_the_validator_encodes_are_written_in_the_schema(self) -> None:
        for phrase in (
            "One data row per §6 milestone",
            "ISO format `YYYY-MM-DD`",
            "`Critical path` is `Y` or `N`",
            "`Status` is `Not started`",
            "double any embedded double quote",
        ):
            self.assertIn(phrase, IMPORT)

    def test_task_seven_points_at_the_single_definition(self) -> None:
        task = section(SKILL.read(), "Task 7")
        self.assertIn("references/program_plan_schema.md", task)
        self.assertIn("§6a", task)


class WriteGateTests(unittest.TestCase):
    def test_write_gate_names_jira_and_waits_for_approval(self) -> None:
        gate = section(SKILL.read(), "Write gate")
        self.assertIn("Jira", gate)
        self.assertRegex(gate, r"(?i)confirm|approv|explicit")


if __name__ == "__main__":
    unittest.main()
