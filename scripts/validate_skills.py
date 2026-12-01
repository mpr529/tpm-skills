#!/usr/bin/env python3
"""
Validate TPM agent skills: YAML frontmatter (name, description, and under metadata the
author, tags, semver version and YYYY-MM-DD updated), the `Triggers:` list in each description, the changelog
table, portable references, package pairing, and duplicate trigger phrases
across descriptions. Every paired skill has `## Purpose`, `## Task detection`,
`## Prerequisites`, `## Instructions` (with a list), `## Examples`, `## Quality rules`,
`## Troubleshooting` and `## Limitations` in SKILL.md and `## Common failure modes` and `## Related skills` in process-reference.md,
and never reads another skill's `references/` or `scripts/` at run time.

Skills listed under `write_gates` in the config must have a `## Write gate`
section naming each system they write to and the approval they wait for; an
unlisted skill with a step that looks like a post or create (in SKILL.md,
process-reference.md, or a references/ Markdown file) gets a warning.

Every SKILL.md keeps `version` and `updated` under `metadata:` only (the one place the
agentskills.io spec allows extra fields) and fails on a top-level `version` or `updated`. It has an `## Examples` section, stays within `skill_md_max_chars` characters
(config, 15,000), and lists every file under `scripts/` in an `## Available Scripts` table. A
description names no first- or second-person words (I, me, my, we, our, us, you, your). A reference
file links only to `../SKILL.md` (it names its siblings in code spans) and SKILL.md names every file
under `references/`. `test/` is the old name for `tests/`, so a leftover `skills/*/test/` or
`automations/*/test/` fails.

`scripts/skill_test_coverage.py` fails a skill that ships no tests under `tests/`, a test file that
defines none, a script no test names, or a `tests/skill_smoke.py` that differs from the template.

`scripts/skill_hygiene.py` also fails a skill that hardcodes an internal hostname (*.workiva.net,
*.atlassian.net, https://*.workiva.com), vendors a third-party bundle (a vendor/ directory,
minified or bundled JavaScript), or has a script that makes a network call. An existing bundle is
allowed one file at a time, with a reason, under `third_party_bundles_allowed` in the config.

Frontmatter is parsed with a real YAML parser (the `yaml` npm package, through
scripts/yaml_bridge.py), so frontmatter that Claude Code or Cursor would reject
fails here too.

On pull-request CI, when PR_BASE_SHA and PR_HEAD_SHA are set, also require that:
- README.md references every newly added skills/<name>/SKILL.md.
- Every skill whose shipped files changed raises `version`, and its `updated`
  either changes or is already the UTC date of a commit in the PR, so a second bump
  on the same day passes (skip one skill with a `Skill-Version-Skip: <skill>`
  commit-message trailer).
- The root `package.json` `version` is unchanged. Rosie bumps it after merge, so a
  version change in a feature PR double-bumps.

Pairing rules (no Python edits for new skills):
- Each skill folder should contain `references/process-reference.md`, named in
  `SKILL.md`, inside `skills/<skill-folder>/`. A `process-reference.md` left at the
  skill root fails (the evaluator rejects it there).
- CI-only / single-format skills: add empty file `skills/<name>/.no-process-reference`.

Tunables: `scripts/validate_skills.config.json` (optional keys merge onto defaults).

Exit codes:
  0 — no errors (warnings may have been printed)
  1 — one or more errors
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

import skill_hygiene
import skill_package_rules
import skill_script_lint
import skill_test_coverage
import yaml_bridge

REPO_ROOT = Path(__file__).resolve().parent.parent
SKILLS = REPO_ROOT / "skills"
CONFIG_PATH = REPO_ROOT / "scripts" / "validate_skills.config.json"
DUPLICATE_PHRASE_WARNING_PREFIX = "Duplicate trigger phrase"

REF_LINK_RE = re.compile(r"(?<!\/)references/[A-Za-z0-9_./-]+\.md")
MARKDOWN_LINK_RE = re.compile(r'\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)')
REFERENCE_MD_NAME_PATTERN = re.compile(r"^[a-z0-9]+(?:_[a-z0-9]+)*\.md$")
PROCESS_VERSION_RE = re.compile(r"^\*\*Version:\*\*\s*(\S+)", re.MULTILINE)
VERSION_PATTERN = re.compile(r"^\d+\.\d+\.\d+$")
NAME_PATTERN = re.compile(r"^[a-z0-9-]{1,64}$")
NEXT_H2_RE = re.compile(r"^##[ \t]+", re.MULTILINE)
CHANGELOG_HEADING_RE = re.compile(r"^##[ \t]+Changelog\s*$", re.IGNORECASE | re.MULTILINE)
CHANGELOG_HEADER = ["Version", "Date", "Author", "Changes"]
TABLE_SEPARATOR_CELL_RE = re.compile(r"^:?-{3,}:?$")
FENCE_RE = re.compile(r"^\s*(```|~~~)")
PROCESS_REFERENCE = "references/process-reference.md"
TRIGGERS_LABEL = "Triggers:"
NOT_FOR_LABEL = "Not for:"
TRIGGER_WINDOW = 60
AUTHOR_EMAIL = "tech-pmo@workiva.com"
AUTHOR_PATTERN = re.compile(rf"^[^<>@]*\w[^<>@]*<{re.escape(AUTHOR_EMAIL)}>$")
_UPDATED_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")
VERSION_SKIP_TRAILER_RE = re.compile(
    r"^Skill-Version-Skip:[ \t]*([a-z0-9-]+)[ \t]*$", re.IGNORECASE | re.MULTILINE
)


WRITE_GATE_HEADING_RE = re.compile(r"^##[ \t]+Write gate[ \t]*$", re.IGNORECASE | re.MULTILINE)
WRITE_TARGET_PATTERNS = {
    "jira": re.compile(r"\bjira\b", re.IGNORECASE),
    "slack": re.compile(r"\bslack\b", re.IGNORECASE),
    "github": re.compile(r"\bgithub\b|\bgh (?:pr|api)\b|\bpull requests?\b", re.IGNORECASE),
    "monday": re.compile(r"\bmonday(?:\.com)?\b", re.IGNORECASE),
    "confluence": re.compile(r"\bconfluence\b", re.IGNORECASE),
    "google-drive": re.compile(r"\bgoogle (?:drive|docs?)\b", re.IGNORECASE),
}
WRITE_APPROVAL_RE = re.compile(
    r"\b(?:approv\w*|confirm\w*|explicit yes|pre-authoriz\w*)", re.IGNORECASE
)
WRITE_VERB_RE = re.compile(
    r"\b(?:post|posts|posting|create|creates|creating|transition|transitions|publish|publishes|"
    r"push|pushes|comment on|open a pr|open a draft pr)\b",
    re.IGNORECASE,
)
WRITE_NEGATION_RE = re.compile(
    r"\b(?:never|do not|don't|not|no|draft-only|read-only|without)\b", re.IGNORECASE
)
RELATED_SKILLS_RE = re.compile(
    r"^##[ \t]+Related skills.*?(?=^##[ \t]|\Z)", re.IGNORECASE | re.MULTILINE | re.DOTALL
)


def load_validate_config() -> dict:
    defaults = {
        "cursor_description_max": 1024,
        "skill_md_max_chars": 15000,
        "description_min_chars": 50,
        "description_max_chars": 150,
        "write_gates": {},
        "third_party_bundles_allowed": {},
    }
    cfg = dict(defaults)
    if CONFIG_PATH.is_file():
        raw = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        for k, v in raw.items():
            if k.startswith("_"):
                continue
            if k not in cfg:
                continue
            cfg[k] = v
    return cfg


def dual_format_exempt(skill_dir: str) -> bool:
    """Single-format skills ship `skills/<name>/.no-process-reference` (empty marker)."""
    return (SKILLS / skill_dir / ".no-process-reference").is_file()


def _split_frontmatter_raw(text: str) -> tuple[str | None, str]:
    if not text.startswith("---"):
        return None, text
    rest = text[3:].lstrip("\n")
    for sep in ("\n---\n", "\r\n---\r\n", "\n---", "\r\n---"):
        i = rest.find(sep)
        if i != -1:
            return rest[:i], rest[i + len(sep) :]
    return None, text


def _frontmatter_from_parse(value: object, error: str | None) -> dict:
    if error:
        raise ValueError(f"Frontmatter is not valid YAML: {error}")
    if not isinstance(value, dict):
        raise ValueError("Frontmatter must be a YAML mapping of keys to values")
    return value


def split_frontmatter(text: str) -> tuple[dict | None, str]:
    """Return (parsed frontmatter, body). Raises ValueError when the YAML is invalid."""
    fm_text, body = _split_frontmatter_raw(text)
    if fm_text is None:
        return None, text
    value, error = yaml_bridge.load(fm_text)
    return _frontmatter_from_parse(value, error), body


def parse_triggers(description: str) -> tuple[list[str], str | None, str | None]:
    """
    Parse `Triggers: "a", "b". Summary. Not for: ...` out of a description.

    Returns (phrases, not_for_sentence, error). The description starts with the
    `Triggers:` list (some harnesses show only the first ~60 characters of a
    description, so the trigger comes first). The list must be double-quoted
    phrases separated by commas and closed with a period; a sentence on what
    the skill does follows it, then an optional `Not for:` sentence.
    """
    count = description.count(TRIGGERS_LABEL)
    if count == 0:
        return [], None, ('description must include a `Triggers: "phrase one", "phrase two".` list')
    if count > 1:
        return [], None, f"description has {count} `Triggers:` labels; use exactly one"

    if not description.lstrip().startswith(TRIGGERS_LABEL):
        return (
            [],
            None,
            "description must start with the `Triggers:` list "
            "(some harnesses show only the first ~60 characters of a description)",
        )

    malformed = (
        "`Triggers:` must be followed by comma-separated double-quoted phrases "
        'ending with a period, e.g. Triggers: "phrase one", "phrase two".'
    )
    text = description.split(TRIGGERS_LABEL, 1)[1]
    phrases: list[str] = []
    i = 0
    while True:
        while i < len(text) and text[i].isspace():
            i += 1
        if i >= len(text) or text[i] != '"':
            return [], None, malformed
        end = text.find('"', i + 1)
        if end == -1:
            return [], None, malformed
        phrase = text[i + 1 : end].strip()
        if not phrase:
            return [], None, "`Triggers:` contains an empty phrase"
        if not phrases:
            first_phrase_end = len(description) - len(text) + end + 1
            if first_phrase_end > TRIGGER_WINDOW:
                return (
                    [],
                    None,
                    f"the first trigger phrase ends at character {first_phrase_end}; it must end "
                    f"within the first {TRIGGER_WINDOW} characters of the description "
                    "(some harnesses show only that much), so shorten it or lead with a shorter phrase",
                )
        phrases.append(phrase)
        i = end + 1
        while i < len(text) and text[i].isspace():
            i += 1
        if i < len(text) and text[i] == ",":
            i += 1
            continue
        if i < len(text) and text[i] == ".":
            i += 1
            break
        return [], None, malformed

    rest = text[i:].strip()
    summary, label, not_for = rest.partition(NOT_FOR_LABEL)
    if not summary.strip():
        return (
            [],
            None,
            "description needs a sentence on what the skill does after the `Triggers:` list",
        )
    return phrases, (label + not_for) if label else None, None


def skill_body_links_process(body: str) -> bool:
    """Check that SKILL.md links to `references/process-reference.md`."""
    return PROCESS_REFERENCE in body


_SELF_SKILL_LINK = re.compile(r"(?<![A-Za-z0-9_/.-])\.\./SKILL\.md")


def process_links_skill(process_text: str) -> bool:
    """Check that process-reference.md links to its own `../SKILL.md` (not a cross-skill reference)."""
    return bool(_SELF_SKILL_LINK.search(process_text))


def _without_fenced_code(text: str) -> str:
    """Blank out fenced code blocks so example headings inside them are ignored."""
    out: list[str] = []
    fence: str | None = None
    for line in text.splitlines():
        match = FENCE_RE.match(line)
        if fence is None and match:
            fence = match.group(1)
            out.append("")
            continue
        if fence is not None:
            if line.strip().startswith(fence):
                fence = None
            out.append("")
            continue
        out.append(line)
    return "\n".join(out)


def count_changelog_headings(text: str) -> int:
    return len(CHANGELOG_HEADING_RE.findall(_without_fenced_code(text)))


def _split_table_row(line: str) -> list[str] | None:
    stripped = line.strip()
    if not (stripped.startswith("|") and stripped.endswith("|") and len(stripped) >= 2):
        return None
    return [cell.strip() for cell in re.split(r"(?<!\\)\|", stripped[1:-1])]


def _semver_key(version: str) -> tuple[int, int, int]:
    major, minor, patch = (int(part) for part in version.split("."))
    return major, minor, patch


def _is_iso_date(value: str) -> bool:
    if not _UPDATED_PATTERN.match(value):
        return False
    try:
        datetime.date.fromisoformat(value)
    except ValueError:
        return False
    return True


def parse_changelog(process_text: str) -> tuple[list[dict[str, str]] | None, list[str]]:
    """
    Parse the `## Changelog` pipe table.

    Returns (rows, errors); rows is None when the section or table is missing.
    Each row is {"version", "date", "author", "changes"}.
    """
    text = _without_fenced_code(process_text)
    match = CHANGELOG_HEADING_RE.search(text)
    if not match:
        return None, ["process-reference.md must include a `## Changelog` section"]
    nxt = NEXT_H2_RE.search(text, match.end())
    section = text[match.end() : nxt.start() if nxt else len(text)]

    table: list[str] = []
    for line in section.splitlines():
        if line.strip().startswith("|"):
            table.append(line)
        elif table:
            break
    if len(table) < 2:
        return None, ["`## Changelog` must contain a pipe table (header, separator, rows)"]

    errors: list[str] = []
    header = _split_table_row(table[0])
    if header != CHANGELOG_HEADER:
        errors.append(
            "Changelog header must be exactly `| Version | Date | Author | Changes |` "
            f"(got {table[0].strip()!r})"
        )
    separator = _split_table_row(table[1]) or []
    if not separator or not all(TABLE_SEPARATOR_CELL_RE.match(cell) for cell in separator):
        errors.append("Changelog table is missing its `| --- | --- | --- | --- |` separator row")

    rows: list[dict[str, str]] = []
    for line in table[2:]:
        cells = _split_table_row(line) or []
        if len(cells) != len(CHANGELOG_HEADER):
            errors.append(f"Changelog row must have 4 cells: {line.strip()!r}")
            continue
        version, date, author, changes = cells
        if not VERSION_PATTERN.match(version):
            errors.append(f"Changelog version {version!r} is not semver X.Y.Z")
            continue
        if not _is_iso_date(date):
            errors.append(f"Changelog row {version}: Date must be YYYY-MM-DD (got {date!r})")
        if author in ("", "—", "-", "–"):
            errors.append(f"Changelog row {version}: Author is empty (use TPM Skills Repository)")
        if not changes:
            errors.append(f"Changelog row {version}: Changes is empty")
        rows.append({"version": version, "date": date, "author": author, "changes": changes})

    if not rows:
        errors.append("Changelog table has no version rows")
    for prev, cur in zip(rows, rows[1:]):
        if _semver_key(cur["version"]) >= _semver_key(prev["version"]):
            errors.append(
                "Changelog rows must be newest version first (strictly descending): "
                f"{prev['version']} is followed by {cur['version']}"
            )
    return rows, errors


def under_evals(rel_parts: tuple[str, ...]) -> bool:
    """True when a path below the skill folder sits in a lowercase `evals/` directory.

    Matches the packer: the `package.json` `files` negations are case-sensitive, so
    `Evals/` is not skipped here (see `evals_case_errors`).
    """
    return "evals" in rel_parts


def evals_case_errors(skill_dir: str) -> list[str]:
    """Reject `Evals/`, `EVALS/`, and other mixed-case `evals` directories in a skill folder."""
    package = SKILLS / skill_dir
    return [
        f"[{skill_dir}] Directory {path.relative_to(REPO_ROOT)} must be named lowercase "
        "`evals/`: the release tarball excludes only lowercase `evals/`, so rename it"
        for path in sorted(package.rglob("*"))
        if path.is_dir() and path.name.lower() == "evals" and path.name != "evals"
    ]


def validate_relative_markdown_links(skill_dir: str, errors: list[str]) -> None:
    """Require relative Markdown links in a skill package to resolve in the repository."""
    package = SKILLS / skill_dir
    for source in sorted(package.rglob("*.md")):
        if under_evals(source.relative_to(package).parts):
            continue
        text = source.read_text(encoding="utf-8")
        for match in MARKDOWN_LINK_RE.finditer(text):
            raw_target = match.group(1)
            if raw_target.startswith(("#", "http://", "https://", "mailto:", "data:", "/")):
                continue
            target_path = raw_target.split("#", 1)[0]
            target = (source.parent / target_path).resolve()
            try:
                target.relative_to(REPO_ROOT)
            except ValueError:
                source_rel = source.relative_to(REPO_ROOT)
                errors.append(
                    f"[{skill_dir}] Markdown link escapes the repository in {source_rel}: "
                    f"{raw_target}"
                )
                continue
            if not target.is_file():
                source_rel = source.relative_to(REPO_ROOT)
                errors.append(
                    f"[{skill_dir}] Broken Markdown link in {source_rel}: "
                    f"{raw_target} (expected file {target})"
                )


def _h2_section(body: str, heading_re: re.Pattern[str]) -> str | None:
    match = heading_re.search(body)
    if not match:
        return None
    nxt = NEXT_H2_RE.search(body, match.end())
    return body[match.end() : nxt.start() if nxt else len(body)]


SENTENCE_BREAK_RE = re.compile(r"(?<=[.!?])\s+|\n")


def suspected_write_targets(text: str) -> set[str]:
    """Targets named in a sentence that also uses a write verb, ignoring code, Related skills, and changelogs."""
    scanned = _without_fenced_code(text)
    changelog = CHANGELOG_HEADING_RE.search(scanned)
    if changelog:
        nxt = NEXT_H2_RE.search(scanned, changelog.end())
        scanned = scanned[: changelog.start()] + (scanned[nxt.start() :] if nxt else "")
    scanned = RELATED_SKILLS_RE.sub("", scanned)
    return {
        target
        for sentence in SENTENCE_BREAK_RE.split(scanned)
        if WRITE_VERB_RE.search(sentence) and not WRITE_NEGATION_RE.search(sentence)
        for target, pattern in WRITE_TARGET_PATTERNS.items()
        if pattern.search(sentence)
    }


# Capital `I` only, and not `I.` (so "I.e." passes); lowercase `us` only (so "US" passes); the
# other words in any case. Each word may carry a contraction suffix: I'm, you're, we've, they'd, we'll.
SECOND_PERSON_RE = re.compile(
    r"(?<![\w'\u2019])(?:"
    r"I(?:['\u2019](?i:m|ll|ve|d)|(?![.\w'\u2019]))"
    r"|(?i:me|my|we|our|you|your)(?:['\u2019](?i:re|ve|d|ll|m))?"
    r"|us(?:['\u2019](?i:ll|d))?"
    r")(?![\w'\u2019])"
)
INLINE_CODE_RE = re.compile(r"`[^`\n]*`")
SCRIPTS_TABLE_HEADING_RE = re.compile(r"^##[ \t]+Available Scripts[ \t]*$", re.MULTILINE)
SCRIPTS_TABLE_HEADER_RE = re.compile(r"^\|[ \t]*Script[ \t]*\|[ \t]*Purpose[ \t]*\|", re.MULTILINE)
LEGACY_TEST_PARENTS = ("skills", "automations")
ERROR_HANDLING_TERMS = (
    "error", "errors", "exception", "exceptions", "invalid", "fail", "fails", "failed", "failure",
    "failures", "failing", "validate", "validates", "validated", "validating", "validation",
    "validations",
)  # fmt: skip
ERROR_HANDLING_RE = re.compile(r"(?<!\w)(?:" + "|".join(ERROR_HANDLING_TERMS) + r")(?!\w)", re.I)
INSTRUCTION_VERBS = (
    "use",
    "call",
    "run",
    "execute",
    "pass",
    "set",
    "add",
    "mark",
    "update",
    "keep",
)
INSTRUCTION_VERB_RE = re.compile(r"(?<!\w)(?:" + "|".join(INSTRUCTION_VERBS) + r")(?!\w)", re.I)


def description_person_errors(description: str) -> list[str]:
    """First- and second-person words in a description, trigger phrases included."""
    found = sorted({m.group(0).lower() for m in SECOND_PERSON_RE.finditer(description)})
    if not found:
        return []
    return [
        "description uses first- or second-person words ("
        + ", ".join(repr(word) for word in found)
        + "); write it in the third person, trigger phrases included"
    ]


def body_guidance_errors(body: str) -> list[str]:
    """Troubleshooting says what to do on an error; Instructions use imperative action verbs."""
    text = _without_fenced_code(body)
    errors = []
    troubleshooting = _h2_section(
        text, re.compile(r"^##[ \t]+Troubleshooting[ \t]*$", re.MULTILINE)
    )
    if troubleshooting is not None and not ERROR_HANDLING_RE.search(troubleshooting):
        errors.append(
            "SKILL.md `## Troubleshooting` never mentions an error or validation (use a word "
            "such as error, fail, invalid or validate): say what to do when a tool call fails "
            "or the data fails validation"
        )
    instructions = _h2_section(text, re.compile(r"^##[ \t]+Instructions[ \t]*$", re.MULTILINE))
    if instructions is not None and not INSTRUCTION_VERB_RE.search(instructions):
        errors.append(
            "SKILL.md `## Instructions` has no action verb (use, call, run, execute, pass, set, "
            "add, mark, update or keep); write the steps as imperatives"
        )
    return errors


def skill_md_size_errors(text: str, max_chars: int) -> list[str]:
    if len(text) <= max_chars:
        return []
    return [
        f"SKILL.md is {len(text)} characters, over the {max_chars} limit "
        "(scripts/validate_skills.config.json: skill_md_max_chars); "
        "move long-form detail into a file under references/"
    ]


def scripts_table_errors(skill_path: Path, body: str) -> list[str]:
    """A skill that ships `scripts/` lists every script file in `## Available Scripts`."""
    scripts_dir = skill_path / "scripts"
    if not scripts_dir.is_dir():
        return []
    shipped = sorted(
        p.relative_to(skill_path).as_posix()
        for p in scripts_dir.rglob("*")
        if p.is_file() and "__pycache__" not in p.parts and p.suffix != ".pyc"
    )
    if not shipped:
        return []
    section = _h2_section(_without_fenced_code(body), SCRIPTS_TABLE_HEADING_RE)
    if section is None:
        return ["SKILL.md has no `## Available Scripts` section listing the files under scripts/"]
    if not SCRIPTS_TABLE_HEADER_RE.search(section):
        return ["`## Available Scripts` needs a `| Script | Purpose |` table"]
    return [f"`## Available Scripts` does not list {rel}" for rel in shipped if rel not in section]


def reference_hub_errors(skill_path: Path, body: str) -> list[str]:
    """SKILL.md is the only hub: it names every reference file, and reference files link only to it."""
    refs_dir = skill_path / "references"
    if not refs_dir.is_dir():
        return []
    skill_md = (skill_path / "SKILL.md").resolve()
    errors: list[str] = []
    for ref in sorted(refs_dir.rglob("*.md")):
        rel = ref.relative_to(skill_path)
        if under_evals(ref.relative_to(refs_dir).parts):
            continue
        if not re.search(rf"(?<![\w.-]){re.escape(ref.name)}(?![\w-])", body):
            errors.append(f"SKILL.md does not name {rel.as_posix()}")
        text = INLINE_CODE_RE.sub("", _without_fenced_code(ref.read_text(encoding="utf-8")))
        for match in MARKDOWN_LINK_RE.finditer(text):
            raw = match.group(1)
            file_part = raw.split("#", 1)[0]
            if re.match(r"^[a-z][a-z0-9+.-]*:", raw) or not file_part.endswith(".md"):
                continue
            if (ref.parent / file_part).resolve() != skill_md:
                errors.append(
                    f"{rel.as_posix()} links to {raw}; a reference file links only to "
                    "../SKILL.md, so name other files in code spans instead"
                )
    return errors


def legacy_process_reference_errors() -> list[str]:
    """`process-reference.md` moved into `references/`: the evaluator rejects it at a skill root."""
    return [
        f"skills/{old.parent.name}/process-reference.md is the old location; "
        f"move it to {PROCESS_REFERENCE}"
        for old in sorted(SKILLS.glob("*/process-reference.md"))
    ]


def legacy_test_dir_errors() -> list[str]:
    """`test/` was renamed `tests/`: the evaluator rejects `test/` at a skill root."""
    errors = []
    for parent in LEGACY_TEST_PARENTS:
        for old in sorted((REPO_ROOT / parent).glob("*/test")):
            if old.is_dir():
                errors.append(
                    f"{old.relative_to(REPO_ROOT).as_posix()}/ is the old name; rename it to tests/"
                )
    return errors


def skill_reference_texts(skill_path: Path) -> dict[str, str]:
    """Every Markdown file under `references/` (process-reference.md included), keyed by skill-relative path."""
    paths: list[Path] = []
    refs = skill_path / "references"
    if refs.is_dir():
        paths.extend(sorted(refs.rglob("*.md")))
    return {
        p.relative_to(skill_path).as_posix(): p.read_text(encoding="utf-8")
        for p in paths
        if p.is_file()
    }


REQUIRED_SKILL_SECTIONS = (
    "Purpose",
    "Task detection",
    "Prerequisites",
    "Instructions",
    "Examples",
    "Quality rules",
    "Troubleshooting",
    "Limitations",
)
REQUIRED_SKILL_HEADINGS = tuple(
    (f"## {name}", re.compile(rf"^##[ \t]+{name}[ \t]*$", re.MULTILINE))
    for name in REQUIRED_SKILL_SECTIONS
)
LIST_ITEM_RE = re.compile(r"^[ \t]*(?:[-*+]|\d+\.)[ \t]+\S", re.MULTILINE)
REQUIRED_PROCESS_HEADINGS = (
    ("## Common failure modes", re.compile(r"^##[ \t]+Common failure modes[ \t]*$", re.MULTILINE)),
    ("## Related skills", re.compile(r"^##[ \t]+Related skills[ \t]*$", re.MULTILINE)),
)
CROSS_SKILL_FILE = re.compile(r"\.\./(tpm-[a-z0-9-]+)/(?:references|scripts)/")


def structure_errors(skill_body: str, proc_text: str) -> list[str]:
    """Sections every paired skill keeps (templates/skill/), in sentence case."""
    body = _without_fenced_code(skill_body)
    proc = _without_fenced_code(proc_text)
    errors = []
    for label, heading_re in REQUIRED_SKILL_HEADINGS:
        if not heading_re.search(body):
            errors.append(f"SKILL.md has no `{label}` section (see templates/skill/SKILL.md)")
            continue
        text = _h2_section(body, heading_re) or ""
        if not text.strip():
            errors.append(f"SKILL.md `{label}` section is empty")
        elif label == "## Instructions" and not LIST_ITEM_RE.search(text):
            errors.append(
                "SKILL.md `## Instructions` needs a numbered or bulleted list before the next "
                "`##` heading (evaluators read only that part)"
            )
    errors += [
        f"process-reference.md has no `{label}` section (see templates/skill/{PROCESS_REFERENCE})"
        for label, heading_re in REQUIRED_PROCESS_HEADINGS
        if not heading_re.search(proc)
    ]
    return errors


def cross_skill_file_errors(
    skill_dir: str, body: str, reference_texts: dict[str, str]
) -> list[str]:
    """A skill ships alone, so it may link a sibling's SKILL.md but never read its files."""
    errors = []
    for rel, text in {"SKILL.md": body, **reference_texts}.items():
        for match in CROSS_SKILL_FILE.finditer(text):
            if match.group(1) != skill_dir:
                errors.append(
                    f"{rel} reads `{match.group(0)}` from another skill; copy what it needs into "
                    "this skill (wrap shared text in `<!-- shared-block:NAME -->` markers)"
                )
    return errors


def write_gate_findings(
    prefix: str,
    body: str,
    targets: list[str] | None,
    reference_texts: dict[str, str] | None = None,
) -> tuple[list[str], list[str]]:
    """Errors for a declared writer without a `## Write gate`; warnings for an undeclared one."""
    errors: list[str] = []
    warnings: list[str] = []
    section = _h2_section(body, WRITE_GATE_HEADING_RE)
    config_hint = "scripts/validate_skills.config.json `write_gates`"
    if targets is None:
        if section is not None:
            errors.append(
                f"{prefix} SKILL.md has a `## Write gate` section but is not listed in {config_hint}"
            )
            return errors, warnings
        found = {"SKILL.md": suspected_write_targets(body)}
        for name, text in (reference_texts or {}).items():
            found[name] = suspected_write_targets(text)
        suspected = sorted(set().union(*found.values()))
        if suspected:
            where = ", ".join(name for name, hits in found.items() if hits)
            warnings.append(
                f"{prefix} may write to {', '.join(suspected)} (steps in {where}). If it does, list it "
                f"in {config_hint} and add a `## Write gate` section to SKILL.md; if not, reword the step"
            )
        return errors, warnings
    for target in targets:
        if target not in WRITE_TARGET_PATTERNS:
            errors.append(
                f"{prefix} {config_hint} names unknown target {target!r} "
                f"(use one of: {', '.join(WRITE_TARGET_PATTERNS)})"
            )
    if section is None:
        errors.append(
            f"{prefix} SKILL.md needs a `## Write gate` section: it writes to {', '.join(targets)} "
            f"({config_hint}). State what it writes and the dry run or confirmation it waits for"
        )
        return errors, warnings
    for target in targets:
        pattern = WRITE_TARGET_PATTERNS.get(target)
        if pattern and not pattern.search(section):
            errors.append(
                f"{prefix} `## Write gate` does not name {target}, which {config_hint} lists"
            )
    if not WRITE_APPROVAL_RE.search(section):
        errors.append(
            f"{prefix} `## Write gate` must state the approval step (approve, confirm, explicit yes, "
            "or pre-authorized) the skill waits for before writing"
        )
    return errors, warnings


def discover_skills_with_process(
    errors: list[str],
) -> set[str]:
    """Return the set of skill dirs that have a `references/process-reference.md`."""
    has_process: set[str] = set()
    for skill_dir in sorted(
        p.name for p in SKILLS.iterdir() if p.is_dir() and (p / "SKILL.md").is_file()
    ):
        proc_path = SKILLS / skill_dir / PROCESS_REFERENCE
        if proc_path.is_file():
            has_process.add(skill_dir)
        elif not dual_format_exempt(skill_dir):
            errors.append(
                f"[{skill_dir}] Missing `skills/{skill_dir}/{PROCESS_REFERENCE}`. "
                "Add a process reference doc (see CONTRIBUTING.md), or add "
                f"`skills/{skill_dir}/.no-process-reference` if this skill is intentionally "
                "single-format (CI-only)."
            )
    return has_process


def _validate_description(
    prefix: str,
    desc: object,
    desc_max: int,
    require_triggers: bool,
    errors: list[str],
    desc_min: int = 0,
    desc_target_max: int | None = None,
) -> list[str]:
    """Check description rules; return its trigger phrases."""
    if not isinstance(desc, str) or not desc.strip():
        errors.append(f"{prefix} description must be a non-empty string")
        return []
    if len(desc) > desc_max:
        errors.append(
            f"{prefix} description length {len(desc)} exceeds "
            f"{desc_max} (see scripts/validate_skills.config.json: cursor_description_max)"
        )
    elif desc_target_max is not None and len(desc) > desc_target_max:
        errors.append(
            f"{prefix} description is {len(desc)} characters; the SkillEvaluator recommends "
            f"{desc_min}-{desc_target_max}, so it must be {desc_target_max} or fewer "
            "(scripts/validate_skills.config.json: description_max_chars). Keep the Triggers list, "
            "one sentence and a short `Not for:` sentence; move extra triggers and detail into "
            "## Purpose and ## Task detection"
        )
    if len(desc.strip()) < desc_min:
        errors.append(
            f"{prefix} description is {len(desc.strip())} characters; it must be at least "
            f"{desc_min} (scripts/validate_skills.config.json: description_min_chars)"
        )
    if "<" in desc or ">" in desc:
        errors.append(f"{prefix} description must not contain `<` or `>`")
    errors.extend(f"{prefix} {err}" for err in description_person_errors(desc))
    if not require_triggers:
        return []
    errors.extend(f"{prefix} {err}" for err in skill_package_rules.shadow_command_errors(desc))
    phrases, not_for, trigger_error = parse_triggers(desc)
    if trigger_error:
        errors.append(f"{prefix} {trigger_error}")
        return []
    if not not_for or not not_for[len(NOT_FOR_LABEL) :].strip():
        errors.append(
            f"{prefix} description must end with a short `{NOT_FOR_LABEL} <nearest sibling case>.` "
            "sentence (SkillEvaluator flags a broad description with no negative trigger)"
        )
    seen: set[str] = set()
    for phrase in phrases:
        key = phrase.lower()
        if key in seen:
            errors.append(f"{prefix} Trigger phrase {phrase!r} is listed twice")
        seen.add(key)
    return phrases


def _validate_changelog(
    prefix: str,
    skill_dir: str,
    proc_text: str,
    skill_version: str | None,
    updated: str | None,
    errors: list[str],
) -> None:
    package = SKILLS / skill_dir
    heading_files: list[str] = []
    for path in sorted(package.rglob("*.md")):
        rel = path.relative_to(package)
        if "tests" not in rel.parts and not under_evals(rel.parts):
            heading_files += [rel.as_posix()] * count_changelog_headings(
                path.read_text(encoding="utf-8")
            )
    if len(heading_files) > 1:
        errors.append(
            f"{prefix} Skill package has {len(heading_files)} `## Changelog` sections "
            f"({', '.join(heading_files)}); keep exactly one, in process-reference.md"
        )

    rows, changelog_errors = parse_changelog(proc_text)
    if rows is None and skill_version:
        changelog_errors = [
            f"{err}, with a row for version {skill_version}" for err in changelog_errors
        ]
    errors.extend(f"{prefix} {err}" for err in changelog_errors)
    if rows is None or not skill_version or not VERSION_PATTERN.match(skill_version):
        return
    current = next((row for row in rows if row["version"] == skill_version), None)
    if current is None:
        errors.append(
            f"{prefix} process-reference.md Changelog has no row for version {skill_version}"
        )
        return
    if rows[0]["version"] != skill_version:
        errors.append(
            f"{prefix} Changelog top row is {rows[0]['version']}; the newest row must be "
            f"the current version {skill_version}"
        )
    if updated and current["date"] != updated:
        errors.append(
            f"{prefix} Changelog row {skill_version} Date {current['date']} must equal "
            f"frontmatter updated {updated}"
        )


def collect_errors_and_warnings(
    strict_duplicate_triggers: bool = False,
) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    cfg = load_validate_config()
    desc_max = int(cfg["cursor_description_max"])
    skill_md_max = int(cfg["skill_md_max_chars"])
    desc_min = int(cfg["description_min_chars"])
    desc_target_max = int(cfg["description_max_chars"])
    errors.extend(legacy_test_dir_errors())
    errors.extend(legacy_process_reference_errors())

    if not SKILLS.is_dir():
        errors.append(f"Missing skills directory: {SKILLS}")
        return errors, warnings

    skill_dirs = sorted(
        p.name for p in SKILLS.iterdir() if p.is_dir() and (p / "SKILL.md").is_file()
    )

    skills_with_process = discover_skills_with_process(errors)

    for name in sorted(set(cfg["write_gates"]) - set(skill_dirs)):
        errors.append(
            f"scripts/validate_skills.config.json `write_gates` lists {name!r}, "
            "which is not a skill folder; remove the entry"
        )

    allowed_bundles = cfg["third_party_bundles_allowed"]
    errors.extend(skill_hygiene.allowlist_errors(allowed_bundles, SKILLS))

    texts = {d: (SKILLS / d / "SKILL.md").read_text(encoding="utf-8") for d in skill_dirs}
    raw = {d: _split_frontmatter_raw(texts[d]) for d in skill_dirs}
    with_fm = [d for d in skill_dirs if raw[d][0] is not None]
    parsed = dict(zip(with_fm, yaml_bridge.load_many([raw[d][0] for d in with_fm])))

    trigger_to_skills: dict[str, list[str]] = defaultdict(list)

    for skill_dir in skill_dirs:
        text = texts[skill_dir]
        prefix = f"[{skill_dir}]"
        exempt = dual_format_exempt(skill_dir)
        validate_relative_markdown_links(skill_dir, errors)
        errors.extend(evals_case_errors(skill_dir))
        errors.extend(skill_hygiene.hygiene_errors(skill_dir, SKILLS / skill_dir, allowed_bundles))
        errors.extend(skill_test_coverage.coverage_errors(skill_dir, SKILLS / skill_dir))

        if skill_dir not in parsed:
            errors.append(f"{prefix} SKILL.md must start with YAML frontmatter (---).")
            continue
        try:
            fm = _frontmatter_from_parse(*parsed[skill_dir])
        except ValueError as e:
            errors.append(f"{prefix} {e}")
            continue
        body = raw[skill_dir][1]

        name = fm.get("name")
        if name is None:
            errors.append(f"{prefix} Frontmatter missing required key: name")
        elif not isinstance(name, str) or not NAME_PATTERN.match(name):
            errors.append(f"{prefix} Frontmatter name={name!r} must match ^[a-z0-9-]{{1,64}}$")
        elif name != skill_dir:
            errors.append(f"{prefix} Frontmatter name={name!r} must match directory {skill_dir!r}")

        if "description" not in fm:
            errors.append(f"{prefix} Frontmatter missing required key: description")
        else:
            for phrase in _validate_description(
                prefix,
                fm["description"],
                desc_max,
                not exempt,
                errors,
                desc_min,
                desc_target_max,
            ):
                trigger_to_skills[phrase.lower()].append(skill_dir)

        metadata_fm = fm.get("metadata") if isinstance(fm.get("metadata"), dict) else {}
        for key in ("version", "updated"):
            if key in fm:
                errors.append(
                    f"{prefix} Frontmatter {key} must sit under the metadata: mapping, "
                    "not at the top level"
                )

        skill_version: str | None = None
        raw_version = metadata_fm.get("version")
        if raw_version is None or not str(raw_version).strip():
            errors.append(f"{prefix} Frontmatter missing required key: metadata.version")
        else:
            skill_version = str(raw_version).strip()
            if not isinstance(raw_version, str) or not VERSION_PATTERN.match(skill_version):
                errors.append(
                    f"{prefix} metadata.version {skill_version!r} does not match semver X.Y.Z"
                )

        updated: str | None = None
        raw_updated = metadata_fm.get("updated")
        if exempt and raw_updated is None:
            pass
        elif raw_updated is None:
            errors.append(f"{prefix} Frontmatter missing required key: metadata.updated")
        elif not isinstance(raw_updated, str) or not _is_iso_date(raw_updated):
            errors.append(f"{prefix} metadata.updated should use YYYY-MM-DD (got {raw_updated!r})")
        else:
            updated = raw_updated

        if not exempt:
            for key in ("author", "tags"):
                if key in fm:
                    errors.append(
                        f"{prefix} Frontmatter {key} must sit under the metadata: mapping, "
                        "not at the top level"
                    )
            metadata = fm.get("metadata")
            if "metadata" not in fm:
                errors.append(
                    f"{prefix} Frontmatter missing required key: metadata "
                    "(a mapping with author and tags)"
                )
                metadata = {}
            elif not isinstance(metadata, dict):
                errors.append(f"{prefix} Frontmatter metadata must be a mapping")
                metadata = {}
            author = metadata.get("author")
            if "metadata" in fm and "author" not in metadata:
                errors.append(
                    f"{prefix} Frontmatter missing required key: metadata.author "
                    f"(use author: TPM Skills Repository <{AUTHOR_EMAIL}> for product skills)"
                )
            elif "author" in metadata and (not isinstance(author, str) or not author.strip()):
                errors.append(f"{prefix} Frontmatter metadata.author must be a non-empty string")
            elif author is not None and not AUTHOR_PATTERN.match(author.strip()):
                errors.append(
                    f"{prefix} Frontmatter metadata.author {author!r} must be a name plus the "
                    f"contact address in the form 'Name <{AUTHOR_EMAIL}>' "
                    "(the skill evaluator flags an author with no email)"
                )
            tags = metadata.get("tags")
            if "metadata" in fm and "tags" not in metadata:
                errors.append(
                    f"{prefix} Frontmatter missing required key: metadata.tags "
                    "(YAML list of discovery keywords)"
                )
            elif "tags" in metadata and (not isinstance(tags, list) or not tags):
                errors.append(
                    f"{prefix} Frontmatter metadata.tags must include at least one keyword"
                )
            elif "tags" in metadata and not all(
                isinstance(tag, str) and tag.strip() for tag in tags
            ):
                errors.append(f"{prefix} Frontmatter metadata.tags must be non-empty strings")

        refs_dir = SKILLS / skill_dir / "references"
        reference_docs = sorted(refs_dir.rglob("*.md")) if refs_dir.is_dir() else []
        for reference_doc in reference_docs:
            if under_evals(reference_doc.relative_to(refs_dir).parts):
                continue
            if reference_doc.name != "process-reference.md" and not (
                REFERENCE_MD_NAME_PATTERN.fullmatch(reference_doc.name)
            ):
                errors.append(
                    f"{prefix} Reference Markdown filename must use lowercase_snake_case: "
                    f"{reference_doc.relative_to(REPO_ROOT)}"
                )
        if reference_docs and "references/" not in body:
            errors.append(
                f"{prefix} SKILL.md must point to its references/ material "
                "(see CONTRIBUTING.md portable package rules)."
            )

        for rel in set(REF_LINK_RE.findall(text)):
            tail = rel.removeprefix("references/")
            target = refs_dir / tail
            if not target.is_file():
                errors.append(f"{prefix} Broken reference link: {rel} (expected file {target})")

        skill_path = SKILLS / skill_dir
        errors.extend(f"{prefix} {err}" for err in skill_md_size_errors(text, skill_md_max))
        errors.extend(f"{prefix} {err}" for err in scripts_table_errors(skill_path, body))
        errors.extend(f"{prefix} {err}" for err in reference_hub_errors(skill_path, body))
        errors.extend(skill_package_rules.package_rule_errors(skill_dir, skill_path, text))
        errors.extend(skill_script_lint.script_lint_errors(skill_dir, skill_path))

        if exempt:
            continue

        gate_errors, gate_warnings = write_gate_findings(
            prefix,
            body,
            cfg["write_gates"].get(skill_dir),
            skill_reference_texts(SKILLS / skill_dir),
        )
        errors.extend(gate_errors)
        warnings.extend(gate_warnings)

        if skill_dir not in skills_with_process:
            continue

        proc_path = SKILLS / skill_dir / PROCESS_REFERENCE
        proc_text = proc_path.read_text(encoding="utf-8")
        process_version_match = PROCESS_VERSION_RE.search(proc_text)
        if not process_version_match:
            errors.append(f"{prefix} process-reference.md must declare **Version:** X.Y.Z")
        elif skill_version is not None:
            process_version = process_version_match.group(1)
            if process_version != skill_version:
                errors.append(
                    f"{prefix} Version mismatch: SKILL.md={skill_version}, "
                    f"process-reference.md={process_version}"
                )

        if not process_links_skill(proc_text):
            errors.append(f"{prefix} process-reference.md must link to ../SKILL.md.")

        if not skill_body_links_process(body):
            errors.append(
                f"{prefix} SKILL.md must point to {PROCESS_REFERENCE} "
                "(canonical human doc; see CONTRIBUTING.md portable / cross-link rules)."
            )

        errors.extend(f"{prefix} {err}" for err in structure_errors(body, proc_text))
        errors.extend(f"{prefix} {err}" for err in body_guidance_errors(body))
        errors.extend(
            f"{prefix} {err}"
            for err in cross_skill_file_errors(
                skill_dir, body, skill_reference_texts(SKILLS / skill_dir)
            )
        )

        _validate_changelog(prefix, skill_dir, proc_text, skill_version, updated, errors)

    for phrase, owners in sorted(trigger_to_skills.items()):
        unique = sorted(set(owners))
        if len(unique) >= 2:
            warnings.append(
                f"{DUPLICATE_PHRASE_WARNING_PREFIX} across skill descriptions "
                f"({len(unique)} skills): {phrase!r} → {unique}"
            )

    if strict_duplicate_triggers:
        kept_warnings: list[str] = []
        for warning in warnings:
            if warning.startswith(DUPLICATE_PHRASE_WARNING_PREFIX):
                errors.append(warning)
            else:
                kept_warnings.append(warning)
        warnings = kept_warnings

    return errors, warnings


NEW_SKILL_PATH = re.compile(r"^skills/([^/]+)/SKILL\.md$")


def readme_errors_for_new_skills(base_sha: str, head_sha: str) -> list[str]:
    """Fail CI when the PR adds a new SKILL.md but README omits that skill folder."""
    readme = REPO_ROOT / "README.md"
    if not readme.is_file():
        return ["README.md is missing — cannot verify new skills are listed."]

    proc = subprocess.run(
        [
            "git",
            "-c",
            "core.quotePath=false",
            "diff",
            "--name-only",
            "--diff-filter=A",
            base_sha,
            head_sha,
        ],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip() or "no output"
        return [
            "README new-skill check: `git diff` failed "
            f"(exit {proc.returncode}, base={base_sha}, head={head_sha}): {err}"
        ]

    readme_text = readme.read_text(encoding="utf-8")
    errors: list[str] = []
    for line in proc.stdout.splitlines():
        raw = line.strip()
        m = NEW_SKILL_PATH.match(raw)
        if not m:
            continue
        skill = m.group(1)
        needle = f"skills/{skill}/SKILL.md"
        if needle not in readme_text:
            errors.append(
                f"README.md: PR adds `skills/{skill}/SKILL.md` but does not reference "
                f"`{needle}` — add a Skills table row (see CONTRIBUTING.md)."
            )
    return errors


def _git(*args: str, env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", *args],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
        env={**os.environ, **env} if env else None,
    )


def commit_dates_utc(rev_range: str) -> set[str]:
    """UTC calendar days of the commits in `rev_range`, the calendar `bump:skill` writes `updated` in."""
    log = _git("log", "--date=format-local:%Y-%m-%d", "--format=%cd", rev_range, env={"TZ": "UTC"})
    return set(log.stdout.split())


def shipped_skill_changes(paths: list[str]) -> set[str]:
    """Skill folders with changed files that ship in the tarball (not tests/, evals/, or bytecode)."""
    skills: set[str] = set()
    for path in paths:
        parts = path.strip().split("/")
        if len(parts) < 3 or parts[0] != "skills":
            continue
        inner = parts[2:]
        if (
            inner[0] == "tests"
            or "evals" in inner
            or "__pycache__" in inner
            or path.endswith(".pyc")
        ):
            continue
        skills.add(parts[1])
    return skills


def version_skip_trailers(messages: str) -> set[str]:
    """Skill names from `Skill-Version-Skip: <skill>` commit-message trailers."""
    return {m.group(1).lower() for m in VERSION_SKIP_TRAILER_RE.finditer(messages)}


def _release_field(fm: dict, key: str) -> object:
    """`version` or `updated` from frontmatter: `metadata.<key>`, else the legacy top-level key.

    The top-level fallback reads a base commit from before the fields moved under `metadata:`;
    the head side never has one, because the validator rejects it.
    """
    metadata = fm.get("metadata")
    if isinstance(metadata, dict) and key in metadata:
        return metadata[key]
    return fm.get(key)


def version_bump_errors(base_sha: str, head_sha: str) -> list[str]:
    """
    Require a version bump for every skill whose shipped files changed in the PR.

    Compares against the merge base so commits that landed on the base branch
    after the PR branched do not count as PR changes. New, deleted, and CI-only
    (`.no-process-reference`) skills are skipped.
    """
    merge_base = _git("merge-base", base_sha, head_sha)
    base = merge_base.stdout.strip() if merge_base.returncode == 0 else base_sha
    diff = _git(
        "-c", "core.quotePath=false", "diff", "--name-only", base, head_sha, "--", "skills/"
    )
    if diff.returncode != 0:
        err = (diff.stderr or diff.stdout or "").strip() or "no output"
        return [
            "Version-bump check: `git diff` failed "
            f"(exit {diff.returncode}, base={base}, head={head_sha}): {err}"
        ]
    changed = shipped_skill_changes(diff.stdout.splitlines())
    skips = version_skip_trailers(_git("log", "--format=%B", f"{base}..{head_sha}").stdout)
    pr_dates = commit_dates_utc(f"{base}..{head_sha}")

    pairs: list[tuple[str, str, str]] = []
    for skill in sorted(changed):
        if skill in skips:
            continue
        if (
            _git("cat-file", "-e", f"{head_sha}:skills/{skill}/.no-process-reference").returncode
            == 0
        ):
            continue
        old = _git("show", f"{base}:skills/{skill}/SKILL.md")
        new = _git("show", f"{head_sha}:skills/{skill}/SKILL.md")
        if old.returncode != 0 or new.returncode != 0:
            continue
        old_fm, _ = _split_frontmatter_raw(old.stdout)
        new_fm, _ = _split_frontmatter_raw(new.stdout)
        pairs.append((skill, old_fm or "", new_fm or ""))

    parsed = yaml_bridge.load_many([text for pair in pairs for text in pair[1:]])
    errors: list[str] = []
    for index, (skill, _old, _new) in enumerate(pairs):
        old_value, _ = parsed[2 * index]
        new_value, _ = parsed[2 * index + 1]
        old_fm = old_value if isinstance(old_value, dict) else {}
        new_fm = new_value if isinstance(new_value, dict) else {}
        old_version = str(_release_field(old_fm, "version") or "")
        new_version = str(_release_field(new_fm, "version") or "")
        hint = (
            "Bump `metadata.version`, set `metadata.updated`, and add a changelog row — or, for a "
            f"typo-only edit, add a `Skill-Version-Skip: {skill}` trailer to a commit "
            "message in this PR."
        )
        if VERSION_PATTERN.match(old_version) and VERSION_PATTERN.match(new_version):
            if _semver_key(new_version) <= _semver_key(old_version):
                errors.append(
                    f"[{skill}] Shipped files changed but version did not increase "
                    f"({old_version} → {new_version}). {hint}"
                )
        old_updated = _release_field(old_fm, "updated")
        new_updated = _release_field(new_fm, "updated")
        if isinstance(old_updated, str) and isinstance(new_updated, str):
            if new_updated < old_updated:
                errors.append(
                    f"[{skill}] `updated` moved backwards ({old_updated} → {new_updated}). {hint}"
                )
            elif new_updated == old_updated and new_updated not in pr_dates:
                errors.append(
                    f"[{skill}] Shipped files changed but `updated` is still {new_updated}, "
                    f"which is not the UTC date of any commit in this PR. {hint}"
                )
    return errors


def package_version_errors(base_sha: str, head_sha: str) -> list[str]:
    """
    Fail when the PR changes the root `package.json` `version`.

    Rosie commits `Bump version to X.Y.Z` on `master` after every merge, so a feature
    PR that edits the field double-bumps. Compares against the merge base, like
    `version_bump_errors`, so Rosie's commits that landed on the base branch after
    the PR branched do not count as PR changes.
    """
    merge_base = _git("merge-base", base_sha, head_sha)
    base = merge_base.stdout.strip() if merge_base.returncode == 0 else base_sha
    versions = []
    for rev in (base, head_sha):
        shown = _git("show", f"{rev}:package.json")
        if shown.returncode != 0:
            return []
        try:
            versions.append(json.loads(shown.stdout).get("version"))
        except (ValueError, AttributeError):
            return []
    old_version, new_version = versions
    if old_version == new_version:
        return []
    return [
        f"[package.json] `version` changed in this PR ({old_version} → {new_version}). "
        "Rosie commits `Bump version to X.Y.Z` on master after every merge, so a feature PR "
        "must leave the root `version` alone; revert that line. Skill versions are the ones "
        "to bump (`pnpm run bump:skill`)."
    ]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--strict-duplicate-triggers",
        action="store_true",
        help="Treat duplicate trigger phrases across descriptions as errors (CI default).",
    )
    args = parser.parse_args()

    errors, warnings = collect_errors_and_warnings(
        strict_duplicate_triggers=args.strict_duplicate_triggers,
    )

    base = os.environ.get("PR_BASE_SHA", "").strip()
    head = os.environ.get("PR_HEAD_SHA", "").strip()
    if base and head:
        errors.extend(readme_errors_for_new_skills(base, head))
        errors.extend(version_bump_errors(base, head))
        errors.extend(package_version_errors(base, head))

    for w in warnings:
        print(f"WARNING: {w}", file=sys.stderr)
    for e in errors:
        print(f"ERROR: {e}", file=sys.stderr)

    if errors:
        print(
            f"\nvalidate_skills: {len(errors)} error(s), {len(warnings)} warning(s)",
            file=sys.stderr,
        )
        return 1
    print(f"validate_skills: OK ({len(warnings)} warning(s))")
    return 0


if __name__ == "__main__":
    sys.exit(main())
