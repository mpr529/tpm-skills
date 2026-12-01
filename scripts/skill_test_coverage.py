#!/usr/bin/env python3
"""
Skill test coverage: every skill ships tests, so a change to a skill has something to break.
`validate_skills.py` calls `coverage_errors()` for every skill, so `pnpm validate:skills` (and
`pnpm run ci`) fail when:

1. A skill has no test file under `skills/<name>/tests/` (`test_*.py` or `*.test.js` / `*.test.mjs`).
2. A test file defines no tests (an empty file, or only imports).
3. A script under `skills/<name>/scripts/` (`.js`, `.mjs`, `.py`) has no test that names it, either
   in the test file's name (`extract_jira.py` is covered by `test_extract_jira.py` or
   `extract-jira.test.js`) or in its text.
4. A skill carries a `tests/skill_smoke.py` that differs from `templates/skill/tests/skill_smoke.py`.
   The harness is copied, not imported, because a skill ships alone; the copies must stay identical.

A prompt-only skill starts from `templates/skill/tests/`: copy `skill_smoke.py` and `test_skill.py`
into `skills/<name>/tests/`, then add the contract tests for the tables, formulas, templates, and
rules that skill defines. `scripts/run_skill_tests.sh` and `scripts/run_skill_node_tests.sh` run them.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HARNESS_NAME = "skill_smoke.py"
HARNESS_TEMPLATE = ROOT / "templates" / "skill" / "tests" / HARNESS_NAME

SCRIPT_SUFFIXES = {".js", ".mjs", ".py"}
TEST_FILE_RE = re.compile(r"^(?:test_.+\.py|.+\.test\.m?js)$")
PY_TEST_RE = re.compile(r"^\s*def test_\w+|^class \w+\((?:[\w.]*\.)?PackageSmoke\)", re.MULTILINE)
JS_TEST_RE = re.compile(r"^\s*(?:test|it)(?:\.\w+)?\(", re.MULTILINE)


def _normalize(name: str) -> str:
    return re.sub(r"[-_]", "", name).lower()


def find_test_files(skill_path: Path) -> list[Path]:
    test_dir = skill_path / "tests"
    if not test_dir.is_dir():
        return []
    return sorted(p for p in test_dir.iterdir() if p.is_file() and TEST_FILE_RE.match(p.name))


def defines_tests(path: Path) -> bool:
    pattern = PY_TEST_RE if path.suffix == ".py" else JS_TEST_RE
    return bool(pattern.search(path.read_text(encoding="utf-8")))


def scripts_of(skill_path: Path) -> list[Path]:
    scripts = skill_path / "scripts"
    if not scripts.is_dir():
        return []
    return sorted(p for p in scripts.rglob("*") if p.is_file() and p.suffix in SCRIPT_SUFFIXES)


def _names_script(test_path: Path, script: Path) -> bool:
    stem = _normalize(script.stem)
    if stem in _normalize(test_path.stem):
        return True
    text = test_path.read_text(encoding="utf-8")
    return script.name in text or script.stem in text


def coverage_errors(
    skill_dir: str, skill_path: Path, harness_template: Path = HARNESS_TEMPLATE
) -> list[str]:
    prefix = f"[{skill_dir}]"
    files = find_test_files(skill_path)
    if not files:
        return [
            f"{prefix} ships no tests. Add skills/{skill_dir}/tests/test_*.py (or *.test.js): copy "
            "templates/skill/tests/ for a prompt-only skill, or test the scripts it ships "
            "(CONTRIBUTING.md, Adding a skill)"
        ]

    errors = [
        f"{prefix} tests/{path.name} defines no tests (expected `def test_...` or a "
        "`PackageSmoke` subclass for Python, `test(...)` or `it(...)` for JavaScript)"
        for path in files
        if not defines_tests(path)
    ]

    for script in scripts_of(skill_path):
        if not any(_names_script(path, script) for path in files):
            rel = script.relative_to(skill_path).as_posix()
            errors.append(
                f"{prefix} {rel} has no test: name it in a test file under tests/ "
                f"(for example tests/test_{script.stem}.py)"
            )

    harness = skill_path / "tests" / HARNESS_NAME
    if harness.is_file() and harness_template.is_file():
        if harness.read_bytes() != harness_template.read_bytes():
            errors.append(
                f"{prefix} tests/{HARNESS_NAME} differs from templates/skill/tests/{HARNESS_NAME}; "
                "edit the template, then copy it into every skill that ships it"
            )
    for path in files:
        uses_harness = re.search(r"^import skill_smoke\b", path.read_text("utf-8"), re.MULTILINE)
        if uses_harness and not harness.is_file():
            errors.append(
                f"{prefix} tests/{path.name} imports skill_smoke but tests/{HARNESS_NAME} is missing"
            )
    return errors
