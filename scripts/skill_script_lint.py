#!/usr/bin/env python3
"""
Script lint for `skills/<name>/scripts/*.py`, mirroring the SkillEvaluator script-lint checks so a
new skill cannot bring back a finding this repo has already cleared. `validate_skills.py` calls
`script_lint_errors()` for every skill, so `pnpm validate:skills` fails on a Python script under
`scripts/` (subfolders included) that does not parse, or that:

1. Has no function definitions (a flat script).
2. Nests control flow deeper than `MAX_NESTING` levels (if, for, while, try, with).
3. Has a numeric literal outside a module-level `UPPER_CASE = ...` constant, other than 0, 1, 2
   and -1. The evaluator flags every literal outside those four, including the right-hand side of
   a named constant, so this rule enforces the repo's decision (name the number) rather than the
   evaluator's exact result.
4. Lacks a `#!` shebang line.
5. Shows no sign of input validation (`argparse`, `raise`, `ValueError`, or a `sys.argv` length
   check).

Node scripts are not linted, as in the evaluator.
"""

from __future__ import annotations

import ast
from pathlib import Path

MAX_NESTING = 6
SAFE_NUMBERS = frozenset({0, 1, -1, 2, -1.0})
NESTING_NODES = (ast.If, ast.For, ast.While, ast.Try, ast.With, ast.AsyncFor, ast.AsyncWith)
VALIDATION_MARKERS = ("if len(sys.argv)", "argparse", "click", "typer", "ValueError", "raise")


def _nesting_depth(tree: ast.AST) -> int:
    deepest = 0

    def walk(node: ast.AST, depth: int) -> None:
        nonlocal deepest
        if isinstance(node, NESTING_NODES):
            depth += 1
            deepest = max(deepest, depth)
        for child in ast.iter_child_nodes(node):
            walk(child, depth)

    walk(tree, 0)
    return deepest


def _is_constant_name(node: ast.expr) -> bool:
    if isinstance(node, ast.Name):
        return node.id == node.id.upper() and any(ch.isalpha() for ch in node.id)
    if isinstance(node, ast.Tuple):
        return all(_is_constant_name(element) for element in node.elts)
    return False


def _named_constant_nodes(tree: ast.Module) -> set[int]:
    covered: set[int] = set()
    for node in tree.body:
        if isinstance(node, ast.Assign):
            targets, value = node.targets, node.value
        elif isinstance(node, ast.AnnAssign) and node.value is not None:
            targets, value = [node.target], node.value
        else:
            continue
        if all(_is_constant_name(target) for target in targets):
            covered.update(id(child) for child in ast.walk(value))
    return covered


def _loose_numbers(tree: ast.Module) -> list[object]:
    covered = _named_constant_nodes(tree)
    return [
        node.value
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant)
        and isinstance(node.value, (int, float))
        and not isinstance(node.value, bool)
        and node.value not in SAFE_NUMBERS
        and id(node) not in covered
    ]


def script_lint_errors(skill_dir: str, skill_path: Path) -> list[str]:
    errors: list[str] = []
    scripts = skill_path / "scripts"
    if not scripts.is_dir():
        return errors
    for script in sorted(scripts.rglob("*.py")):
        if "__pycache__" in script.parts:
            continue
        rel = f"[{skill_dir}] {script.relative_to(skill_path).as_posix()}"
        text = script.read_text(encoding="utf-8")
        try:
            tree = ast.parse(text, filename=script.name)
        except SyntaxError as exc:
            errors.append(f"{rel} does not parse ({exc.msg}, line {exc.lineno}); fix the syntax")
            continue
        if not any(isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) for n in ast.walk(tree)):
            errors.append(f"{rel} has no function definitions; wrap its logic in functions")
        depth = _nesting_depth(tree)
        if depth > MAX_NESTING:
            errors.append(
                f"{rel} nests control flow {depth} levels deep (limit {MAX_NESTING}); "
                "split it into smaller functions"
            )
        loose = _loose_numbers(tree)
        if loose:
            shown = ", ".join(repr(n) for n in sorted(set(loose), key=repr)[:5])
            errors.append(
                f"{rel} has numeric literals outside a named constant ({shown}); "
                "give each an UPPER_CASE module-level name (0, 1, 2 and -1 are exempt)"
            )
        if not text.startswith("#!"):
            errors.append(f"{rel} has no shebang line; start it with #!/usr/bin/env python3")
        if not any(marker in text for marker in VALIDATION_MARKERS):
            errors.append(
                f"{rel} shows no input validation; check its arguments (argparse, a "
                "`sys.argv` length check, or raise a descriptive error)"
            )
    return errors
