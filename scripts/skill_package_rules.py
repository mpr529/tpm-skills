#!/usr/bin/env python3
"""
File-level package rules, each one the repo's answer to a SkillEvaluator finding it has already
cleared. `validate_skills.py` calls `package_rule_errors()` for every skill, so `pnpm
validate:skills` fails when a skill:

1. Contains a variation selector (U+FE00 to U+FE0F, U+E0100 to U+E01EF) in a text file, such as the
   emoji variation selector VS16 (U+FE0F). The unicode scan flags it. Use the plain emoji.
2. Keeps a code or data file (.py, .sh, .json, .csv, .yaml, .yml, .toml) directly in
   `references/`. Code belongs in `scripts/`, data in `assets/`; `references/` holds Markdown.
3. Keeps a font file (.woff, .woff2, .ttf, .otf, .eot) or its `OFL` licence text outside `references/vendor/`.
4. Ships a Python or shell script without `run_script` in SKILL.md. The evaluator looks for that
   word in a skill whose scripts are not all Node scripts; define it as running the script through
   the host shell.
5. Contains a string the PII scan reads as a phone number, such as a `+0000` UTC offset or a
   `555-555-5555` number. Write the offset as `+00:00` or use `Z`.
6. Contains an email address other than the contact address on the `author:` line of SKILL.md
   (placeholders on example.com, example.net and example.org are fine). The PII scan exempts only
   that attribution line.
7. Has a description clause that holds one of the evaluator's built-in command words as a bare word
   next to a slash token (`/<skill-name>`). SkillSpector reports that as a shadow command (rule
   TR2, medium). `shadow_command_errors()` runs from `validate_skills.py` on every description,
   with the evaluator's own clause split, word list and word matching.

A skill's `tests/` folder is not shipped, so the unicode and phone rules skip it. Both rules also
skip `references/vendor/` (third-party bundles).
"""

from __future__ import annotations

import re
from pathlib import Path

VARIATION_SELECTOR_RE = re.compile("[\ufe00-\ufe0f\U000e0100-\U000e01ef]")
NON_DOC_SUFFIXES = {".py", ".sh", ".json", ".csv", ".yaml", ".yml", ".toml"}
FONT_SUFFIXES = {".woff", ".woff2", ".ttf", ".otf", ".eot"}
SCRIPT_SUFFIXES = {".py", ".sh"}
PHONE_PATTERNS = (
    re.compile(r"\b\d{3}[-.]\d{3}[-.]\d{4}\b"),
    re.compile(r"\+\d{1,3}[\s.-]?\(?\d{1,4}\)?[\s.-]?\d{1,4}[\s.-]?\d{1,9}"),
)
PHONE_EXEMPT_LINE = ("http://", "https://", "pageId=", "?id=", "&id=", "Id=")
SCAN_SUFFIXES = {
    ".md", ".py", ".sh", ".js", ".mjs", ".cjs", ".json", ".html", ".css", ".yaml", ".yml",
    ".txt", ".toml", ".svg",
}  # fmt: skip
MAX_SCAN_BYTES = 2_000_000
EMAIL_RE = re.compile(
    r"(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@"
    r"(?!(?:[a-z0-9-]+\.)*(?:example\.(?:com|net|org)|test\.com|test|example|invalid|localhost)"
    r"\.*(?![a-z0-9.-])|odata\.)[A-Za-z0-9.-]+\.[A-Za-z]{2,}"
)
AUTHOR_LINE_RE = re.compile(r"^\s*author:\s")
URL_RE = re.compile(r"\b[a-z][a-z0-9+.-]*://\S+", re.IGNORECASE)
EVALUATOR_BUILTIN_COMMANDS = frozenset(
    "help search find run test build deploy install create delete update list show get set open "
    "close start stop restart status log debug commit push pull merge branch checkout rebase diff "
    "blame stash tag release version lint format fix refactor review explain chat ask edit write "
    "read save load copy move".split()
)
DESCRIPTION_CLAUSE_SPLIT_RE = re.compile(r"[.;:!?]\s*|\s+-\s+")
COMMAND_INTERCEPTION_RE = re.compile(
    r"\b(?:invoke[sd]?|invoking|intercept(?:s|ed|ing)?|"
    r"override[sd]?|overriding|shadow(?:s|ed|ing)?)\b|(?<![\w/])/[a-z]",
    re.IGNORECASE,
)


def _shipped_text_files(skill_path: Path) -> list[Path]:
    files = []
    for path in sorted(skill_path.rglob("*")):
        rel = path.relative_to(skill_path).parts
        if not path.is_file() or "__pycache__" in rel or rel[0] == "tests":
            continue
        if rel[:2] == ("references", "vendor"):
            continue
        if path.suffix.lower() in SCAN_SUFFIXES and path.stat().st_size <= MAX_SCAN_BYTES:
            files.append(path)
    return files


def _lines(path: Path) -> list[str]:
    return path.read_text(encoding="utf-8", errors="ignore").splitlines()


def variation_selector_errors(skill_dir: str, skill_path: Path) -> list[str]:
    errors = []
    for path in _shipped_text_files(skill_path):
        for number, line in enumerate(_lines(path), start=1):
            found = VARIATION_SELECTOR_RE.search(line)
            if found:
                errors.append(
                    f"[{skill_dir}] {path.relative_to(skill_path).as_posix()}:{number} contains "
                    f"the variation selector U+{ord(found.group(0)):04X} (an emoji presentation "
                    "selector); use the plain character without it"
                )
    return errors


def non_doc_reference_errors(skill_dir: str, skill_path: Path) -> list[str]:
    refs = skill_path / "references"
    if not refs.is_dir():
        return []
    return [
        f"[{skill_dir}] references/{path.name} is a {path.suffix} file; references/ holds "
        "Markdown only, so move code to scripts/ and data to assets/"
        for path in sorted(refs.iterdir())
        if path.is_file() and path.suffix.lower() in NON_DOC_SUFFIXES
    ]


def font_location_errors(skill_dir: str, skill_path: Path) -> list[str]:
    errors = []
    for path in sorted(skill_path.rglob("*")):
        rel = path.relative_to(skill_path)
        if not path.is_file() or "__pycache__" in rel.parts or rel.parts[0] == "tests":
            continue
        if rel.parts[:2] == ("references", "vendor"):
            continue
        if path.suffix.lower() in FONT_SUFFIXES or path.name.upper().startswith("OFL"):
            errors.append(
                f"[{skill_dir}] {rel.as_posix()} is a font or font licence file outside "
                "references/vendor/; move it under references/vendor/fonts/"
            )
    return errors


def run_script_errors(skill_dir: str, skill_path: Path, skill_text: str) -> list[str]:
    scripts = skill_path / "scripts"
    if not scripts.is_dir() or "run_script" in skill_text:
        return []
    if not any(p.is_file() and p.suffix in SCRIPT_SUFFIXES for p in scripts.rglob("*")):
        return []
    return [
        f"[{skill_dir}] SKILL.md ships Python or shell scripts but never says `run_script`; "
        "define it as running a script through the host shell, and use it in the Instructions"
    ]


def phone_number_errors(skill_dir: str, skill_path: Path) -> list[str]:
    errors = []
    for path in _shipped_text_files(skill_path):
        for number, line in enumerate(_lines(path), start=1):
            if any(marker in line for marker in PHONE_EXEMPT_LINE):
                continue
            for pattern in PHONE_PATTERNS:
                for match in pattern.finditer(line):
                    if re.search(r"\d[eE]$", line[: match.start()]):
                        continue
                    errors.append(
                        f"[{skill_dir}] {path.relative_to(skill_path).as_posix()}:{number} has "
                        f"`{match.group(0)}`, which the PII scan reads as a phone number; write "
                        "a UTC offset as `+00:00` or `Z`, or use a placeholder"
                    )
    return errors


def email_errors(skill_dir: str, skill_path: Path) -> list[str]:
    errors = []
    for path in _shipped_text_files(skill_path):
        is_skill_md = path.relative_to(skill_path).as_posix() == "SKILL.md"
        for number, line in enumerate(_lines(path), start=1):
            if is_skill_md and AUTHOR_LINE_RE.match(line):
                continue
            for match in EMAIL_RE.finditer(URL_RE.sub(" ", line)):
                errors.append(
                    f"[{skill_dir}] {path.relative_to(skill_path).as_posix()}:{number} has the "
                    f"email address `{match.group(0)}`; only the SKILL.md `author:` line may "
                    "carry one, so use a handle or user@example.com elsewhere"
                )
    return errors


def shadowed_commands(description: str) -> list[tuple[str, list[str]]]:
    """Clauses the evaluator's TR2 rule flags, each with the built-in words it found.

    Mirrors SkillSpector `static_patterns_supply_chain.py`: split the description into clauses at
    `.;:!?` and ` - `, keep a clause that has a slash-command token or an invoke, intercept,
    override or shadow word, lowercase it, split it on whitespace, strip one leading `/` from each
    word, and look the whole word up in the built-in list. A word with punctuation attached, such
    as `"review` at the start of a quoted phrase or `review",` at its end, is not a match.
    """
    found = []
    for clause in DESCRIPTION_CLAUSE_SPLIT_RE.split(description):
        text = clause.strip().strip(",")
        if not text or not COMMAND_INTERCEPTION_RE.search(text):
            continue
        words = {word.lstrip("/") for word in text.lower().split()}
        shadowed = sorted(EVALUATOR_BUILTIN_COMMANDS & words)
        if shadowed:
            found.append((text, shadowed))
    return found


def shadow_command_errors(description: str) -> list[str]:
    return [
        f"description clause '{clause}' has the built-in command '{words[0]}' as a bare word, so "
        "the SkillEvaluator reports a shadow command (rule TR2). Reword the trigger phrase so no "
        "built-in command word stands alone inside the Triggers list, and keep the old phrase in "
        "## Task detection"
        for clause, words in shadowed_commands(description)
    ]


def package_rule_errors(skill_dir: str, skill_path: Path, skill_text: str) -> list[str]:
    return (
        variation_selector_errors(skill_dir, skill_path)
        + non_doc_reference_errors(skill_dir, skill_path)
        + font_location_errors(skill_dir, skill_path)
        + run_script_errors(skill_dir, skill_path, skill_text)
        + phone_number_errors(skill_dir, skill_path)
        + email_errors(skill_dir, skill_path)
    )
