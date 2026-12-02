#!/usr/bin/env python3

from __future__ import annotations

import ast
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HARNESS_NAME = "skill_smoke.py"
HARNESS_TEMPLATE = ROOT / "templates" / "skill" / "tests" / HARNESS_NAME
SMOKE_SUITE_NAME = "test_skill.py"

SCRIPT_SUFFIXES = {".js", ".mjs", ".py"}
TEST_FILE_RE = re.compile(r"^(?:test_.+\.py|.+\.test\.m?js)$")
SMOKE_SUBCLASS = r"^class \w+\((?:[\w.]*\.)?PackageSmoke\)"
SMOKE_SUBCLASS_RE = re.compile(SMOKE_SUBCLASS, re.MULTILINE)
PY_TEST_RE = re.compile(rf"^\s*def test_\w+|{SMOKE_SUBCLASS}", re.MULTILINE)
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


def _python_names_script(text: str, script: Path) -> bool:
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return False
    stem = script.stem
    parents: dict[ast.AST, ast.AST] = {}
    for parent in ast.walk(tree):
        for child in ast.iter_child_nodes(parent):
            parents[child] = parent
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            if any(alias.name.split(".")[-1] == stem for alias in node.names):
                return True
        elif isinstance(node, ast.ImportFrom):
            if (node.module or "").split(".")[-1] == stem:
                return True
            if any(alias.name == stem for alias in node.names):
                return True
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            if isinstance(parents.get(node), ast.Expr) or _inside_assertion(node, parents):
                continue
            value = node.value.replace("\\", "/")
            if value.rsplit("/", 1)[-1] in (script.name, stem):
                return True
    return False


def _inside_assertion(node: ast.AST, parents: dict[ast.AST, ast.AST]) -> bool:
    current = parents.get(node)
    while current is not None:
        if isinstance(current, ast.Assert):
            return True
        if isinstance(current, ast.Call):
            func = current.func
            name = func.attr if isinstance(func, ast.Attribute) else getattr(func, "id", "")
            if name.startswith("assert"):
                return True
        current = parents.get(current)
    return False


JS_COMMENT_RE = re.compile(r"/\*.*?\*/|(?<![:\w])//[^\n]*", re.DOTALL)
JS_STRING_RE = re.compile(r"""(['"`])((?:\\.|(?!\1).)*?)\1""")
JS_ASSERT_LINE_RE = re.compile(r"^\s*(?:assert\b|expect\()")


def _javascript_names_script(text: str, script: Path) -> bool:
    code = JS_COMMENT_RE.sub("", text)
    for line in code.splitlines():
        if JS_ASSERT_LINE_RE.match(line):
            continue
        for match in JS_STRING_RE.finditer(line):
            value = match.group(2).replace("\\", "/")
            if value.rsplit("/", 1)[-1] in (script.name, script.stem):
                return True
    return False


def _names_script(test_path: Path, script: Path) -> bool:
    text = test_path.read_text(encoding="utf-8")
    if test_path.suffix == ".py":
        return _python_names_script(text, script)
    return _javascript_names_script(text, script)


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
                f"{prefix} {rel} has no test: import it, or run it by name (a subprocess or exec "
                f"call, or a path join ending in {script.name}), in a test file under tests/ "
                f"(for example tests/test_{script.stem}.py); a comment or an assertion that "
                "mentions the name does not count"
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


def smoke_suite_errors(skill_dir: str, skill_path: Path) -> list[str]:
    """Every skill with tests runs the shared structural checks, scripts or not."""
    if not find_test_files(skill_path):
        return []
    suite = skill_path / "tests" / SMOKE_SUITE_NAME
    if suite.is_file() and SMOKE_SUBCLASS_RE.search(suite.read_text(encoding="utf-8")):
        return []
    return [
        f"[{skill_dir}] tests/{SMOKE_SUITE_NAME} must define a `skill_smoke.PackageSmoke` "
        "subclass so the shared structural checks run for this skill; copy "
        f"templates/skill/tests/{SMOKE_SUITE_NAME} and templates/skill/tests/{HARNESS_NAME} "
        "into its tests/ folder"
    ]
