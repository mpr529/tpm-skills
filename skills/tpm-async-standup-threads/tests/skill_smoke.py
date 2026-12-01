"""Shared smoke-test helpers for a skill's own tests.

Every skill keeps an identical copy of this file in its `tests/` folder, next to
`test_skill.py`; `scripts/skill_test_coverage.py` fails
(`pnpm validate:skills`) when a copy drifts, and the scaffold test in `scripts/test_repo_scripts.py`
byte-compares the copy `pnpm run new:skill` writes. Standard library only,
no network, no credentials. Edit the copy in `templates/skill/tests/` and sync the rest.

`Skill` reads a skill folder and parses the Markdown the way an agent host sees it. `PackageSmoke`
is a TestCase base that checks what every skill must keep true: the files exist, the version
agrees everywhere, every link and reference resolves, and a Task detection row never points at a
task that is gone. A skill's `test_skill.py` subclasses it and adds that skill's own contract.
"""

from __future__ import annotations

import re
import unittest
from pathlib import Path

FENCE = re.compile(r"^\s*(```|~~~)")
HEADING = re.compile(r"^(#{1,6})[ \t]+(.+?)[ \t]*$")
LINK = re.compile(r"\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
SEMVER = re.compile(r"^\d+\.\d+\.\d+$")
TRIGGERS = re.compile(r"Triggers:\s*(.*?)\.(?:\s|$)", re.DOTALL)
DESCRIPTION_MIN = 50
DESCRIPTION_MAX = 150
BUILTIN_COMMANDS = frozenset(
    "help search find run test build deploy install create delete update list show get set open "
    "close start stop restart status log debug commit push pull merge branch checkout rebase diff "
    "blame stash tag release version lint format fix refactor review explain chat ask edit write "
    "read save load copy move".split()
)
CLAUSE_SPLIT = re.compile(r"[.;:!?]\s*|\s+-\s+")
COMMAND_INTERCEPTION = re.compile(
    r"\b(?:invoke[sd]?|invoking|intercept(?:s|ed|ing)?|"
    r"override[sd]?|overriding|shadow(?:s|ed|ing)?)\b|(?<![\w/])/[a-z]",
    re.IGNORECASE,
)
ERROR_WORDS = re.compile(
    r"(?<!\w)(?:errors?|exceptions?|invalid|fail|fails|failed|failures?|failing"
    r"|validates?|validated|validating|validations?)(?!\w)",
    re.IGNORECASE,
)
ACTION_VERBS = re.compile(
    r"(?<!\w)(?:use|call|run|execute|pass|set|add|mark|update|keep)(?!\w)", re.IGNORECASE
)
VARIATION_SELECTORS = re.compile("[\ufe00-\ufe0f\U000e0100-\U000e01ef]")
NON_DOC_SUFFIXES = {".py", ".sh", ".json", ".csv", ".yaml", ".yml", ".toml"}
FONT_SUFFIXES = {".woff", ".woff2", ".ttf", ".otf", ".eot"}


def slug(heading: str) -> str:
    """GitHub's anchor for a heading."""
    text = re.sub(r"[^\w\- ]", "", heading.strip().lower())
    return text.replace(" ", "-")


def clean(cell: str) -> str:
    """A table cell without emphasis marks, backticks, or surrounding space."""
    return re.sub(r"[`*]", "", cell).strip()


class Skill:
    def __init__(self, test_file: str) -> None:
        self.root = Path(test_file).resolve().parent.parent
        self.name = self.root.name

    def path(self, rel: str) -> Path:
        return self.root / rel

    def read(self, rel: str = "SKILL.md") -> str:
        return self.path(rel).read_text(encoding="utf-8")

    def markdown_files(self) -> list[Path]:
        return sorted(
            p
            for p in self.root.rglob("*.md")
            if "tests" not in p.relative_to(self.root).parts[:1] and p.is_file()
        )

    def reference_files(self) -> list[Path]:
        refs = self.path("references")
        return sorted(refs.rglob("*.md")) if refs.is_dir() else []

    def package_text(self) -> str:
        return "\n".join(p.read_text(encoding="utf-8") for p in self.markdown_files())

    def frontmatter(self) -> dict[str, str]:
        match = re.match(r"^---\n(.*?)\n---\n", self.read(), re.DOTALL)
        if not match:
            return {}
        fields: dict[str, str] = {}
        key = None
        for line in match.group(1).split("\n"):
            top = re.match(r"^([A-Za-z_-]+):[ \t]*(.*)$", line)
            nested = re.match(r"^[ \t]+([A-Za-z_-]+):[ \t]*(.*)$", line)
            if top:
                key = top.group(1)
                fields[key] = top.group(2).strip()
            elif nested and key == "metadata":
                fields[f"metadata.{nested.group(1)}"] = nested.group(2).strip()
            elif key:
                fields[key] = (fields[key] + " " + line.strip()).strip()
        return {k: re.sub(r"^>-?\s*", "", v).strip() for k, v in fields.items()}

    def trigger_phrases(self) -> list[str]:
        match = TRIGGERS.search(self.frontmatter().get("description", ""))
        return re.findall(r'"([^"]+)"', match.group(1)) if match else []


def without_fences(text: str) -> str:
    out, inside = [], False
    for line in text.split("\n"):
        if FENCE.match(line):
            inside = not inside
            continue
        if not inside:
            out.append(line)
    return "\n".join(out)


def headings(text: str, level: int | None = None) -> list[str]:
    found = []
    for line in without_fences(text).split("\n"):
        match = HEADING.match(line)
        if match and (level is None or len(match.group(1)) == level):
            found.append(match.group(2))
    return found


REQUIRED_SECTIONS = (
    "Purpose",
    "Task detection",
    "Prerequisites",
    "Instructions",
    "Examples",
    "Quality rules",
    "Troubleshooting",
    "Limitations",
)


def section(text: str, title: str, level: int = 2) -> str:
    """Body of the first heading at `level` whose text starts with `title`, up to the next
    heading of the same or a higher level. Empty string when there is none."""
    lines = text.split("\n")
    inside_fence = False
    start = None
    for i, line in enumerate(lines):
        if FENCE.match(line):
            inside_fence = not inside_fence
            continue
        match = None if inside_fence else HEADING.match(line)
        if not match:
            continue
        if start is None:
            if len(match.group(1)) == level and match.group(2).lower().startswith(title.lower()):
                start = i + 1
        elif len(match.group(1)) <= level:
            return "\n".join(lines[start:i])
    return "\n".join(lines[start:]) if start is not None else ""


def fenced_blocks(text: str) -> list[str]:
    blocks: list[str] = []
    current: list[str] | None = None
    for line in text.split("\n"):
        if FENCE.match(line):
            if current is None:
                current = []
            else:
                blocks.append("\n".join(current))
                current = None
        elif current is not None:
            current.append(line)
    return blocks


def split_row(line: str) -> list[str]:
    body = line.strip()
    body = body[1:] if body.startswith("|") else body
    body = body[:-1] if body.endswith("|") and not body.endswith("\\|") else body
    return [c.strip() for c in re.split(r"(?<!\\)\|", body)]


def parse_tables(text: str) -> list[tuple[list[str], list[dict[str, str]]]]:
    """Every pipe table outside code fences as (header cells, rows keyed by header)."""
    lines = without_fences(text).split("\n")
    found: list[tuple[list[str], list[dict[str, str]]]] = []
    i = 0
    while i < len(lines) - 1:
        divider = lines[i + 1]
        if lines[i].lstrip().startswith("|") and re.match(r"^\s*\|?\s*:?-+:?\s*(\||$)", divider):
            header = [clean(c) for c in split_row(lines[i])]
            rows = []
            i += 2
            while i < len(lines) and lines[i].lstrip().startswith("|"):
                rows.append(dict(zip(header, split_row(lines[i]))))
                i += 1
            found.append((header, rows))
        else:
            i += 1
    return found


def tables(text: str) -> list[list[dict[str, str]]]:
    return [rows for _, rows in parse_tables(text)]


def table_with(text: str, *columns: str) -> list[dict[str, str]]:
    """The rows of the first table whose header has every named column."""
    for header, rows in parse_tables(text):
        if all(c in header for c in columns):
            return rows
    raise AssertionError(f"no table with columns {columns!r}")


def table_header(text: str, *columns: str) -> list[str]:
    """The header cells of the first table that has every named column (even with no rows)."""
    for header, _ in parse_tables(text):
        if all(c in header for c in columns):
            return header
    raise AssertionError(f"no table with columns {columns!r}")


def numbered_items(body: str) -> list[int]:
    return [int(n) for n in re.findall(r"^(\d+)\.[ \t]", without_fences(body), re.MULTILINE)]


def links(text: str) -> list[str]:
    return LINK.findall(without_fences(text))


class PackageSmoke(unittest.TestCase):
    """What every skill package must keep true. Subclass in `test_skill.py` and set `skill`."""

    skill: Skill
    allow_todo = False

    def test_required_files_exist(self) -> None:
        self.assertTrue(self.skill.path("SKILL.md").is_file())
        self.assertTrue(self.skill.path("references/process-reference.md").is_file())

    def test_frontmatter_identity(self) -> None:
        fm = self.skill.frontmatter()
        self.assertEqual(fm.get("name"), self.skill.name)
        self.assertRegex(fm.get("metadata.version", "").strip("\"'"), SEMVER)
        self.assertRegex(fm.get("metadata.updated", "").strip("\"'"), r"^\d{4}-\d{2}-\d{2}$")
        self.assertRegex(
            fm.get("metadata.author", ""),
            r"^[^<>@]*\w[^<>@]*<[^<>@\s]+@[^<>@\s]+\.[A-Za-z]{2,}>$",
            "author needs a contact address in the form 'Name <email>' (see CONTRIBUTING.md)",
        )
        self.assertTrue(fm.get("metadata.tags"))
        self.assertLessEqual(len(fm.get("description", "")), 1024)

    def test_version_and_updated_live_only_under_metadata(self) -> None:
        fm = self.skill.frontmatter()
        for key in ("version", "updated"):
            self.assertNotIn(
                key,
                fm,
                f"move {key} under metadata: (the agentskills.io spec allows extra fields only there)",
            )

    def test_description_lists_triggers(self) -> None:
        phrases = self.skill.trigger_phrases()
        self.assertGreaterEqual(len(phrases), 2, "description needs a quoted Triggers: list")
        self.assertIn(f"/{self.skill.name}", phrases, "keep the slash trigger")

    def test_first_trigger_phrase_ends_within_sixty_characters(self) -> None:
        description = self.skill.frontmatter().get("description", "")
        first = re.search(r'"[^"]+"', description)
        self.assertTrue(first, "description needs a quoted trigger phrase")
        self.assertLessEqual(
            first.end(),
            60,
            "the first trigger phrase must end within the first 60 characters of the description",
        )

    def test_description_starts_with_the_triggers_list(self) -> None:
        description = self.skill.frontmatter().get("description", "")
        self.assertTrue(
            description.startswith("Triggers:"),
            "start the description with the Triggers: list (harness skill lists show only its first ~60 characters)",
        )
        self.assertTrue(
            TRIGGERS.sub("", description, count=1).strip(),
            "follow the Triggers: list with a sentence on what the skill does",
        )

    def test_description_is_50_to_150_characters(self) -> None:
        description = self.skill.frontmatter().get("description", "").strip()
        self.assertGreaterEqual(len(description), DESCRIPTION_MIN, "description is too short")
        self.assertLessEqual(
            len(description),
            DESCRIPTION_MAX,
            f"description is {len(description)} characters; keep the Triggers list, one sentence "
            "and a short `Not for:` sentence, and move the rest into ## Purpose (SkillEvaluator "
            "recommends 50-150)",
        )

    def test_trigger_phrases_do_not_shadow_a_built_in_command(self) -> None:
        description = self.skill.frontmatter().get("description", "")
        for clause in CLAUSE_SPLIT.split(description):
            text = clause.strip().strip(",")
            if not text or not COMMAND_INTERCEPTION.search(text):
                continue
            shadowed = sorted(
                BUILTIN_COMMANDS & {word.lstrip("/") for word in text.lower().split()}
            )
            self.assertEqual(
                shadowed,
                [],
                f"description clause '{text}' has the built-in command '{shadowed[:1]}' as a bare "
                "word, so the SkillEvaluator reports a shadow command (TR2); reword the trigger "
                "phrase and keep the old phrase in ## Task detection",
            )

    def test_description_ends_with_a_not_for_sentence(self) -> None:
        description = self.skill.frontmatter().get("description", "")
        self.assertRegex(
            description,
            r"Not for: \S",
            "end the description with a short `Not for:` sentence (SkillEvaluator wants a negative trigger)",
        )

    def test_version_agrees_with_process_reference(self) -> None:
        version = self.skill.frontmatter()["metadata.version"].strip("\"'")
        process = self.skill.read("references/process-reference.md")
        self.assertRegex(process, rf"(?m)^\*\*Version:\*\*\s*{re.escape(version)}(?:\s|$)")
        changelog = tables(section(process, "Changelog"))[0]
        self.assertEqual(clean(changelog[0]["Version"]), version)
        self.assertEqual(
            changelog[0]["Date"], self.skill.frontmatter()["metadata.updated"].strip("\"'")
        )

    def test_skill_and_process_reference_link_each_other(self) -> None:
        self.assertIn("references/process-reference.md", self.skill.read())
        self.assertIn("SKILL.md", self.skill.read("references/process-reference.md"))

    def test_relative_links_and_anchors_resolve(self) -> None:
        for md in self.skill.markdown_files():
            for target in links(md.read_text(encoding="utf-8")):
                if re.match(r"^[a-z][a-z0-9+.-]*:", target) or target.startswith("//"):
                    continue
                file_part, _, anchor = target.partition("#")
                dest = (md.parent / file_part).resolve() if file_part else md
                where = f"{md.relative_to(self.skill.root)} -> {target}"
                self.assertTrue(dest.exists(), f"broken link {where}")
                if anchor and dest.suffix == ".md":
                    found = {slug(h) for h in headings(dest.read_text(encoding="utf-8"))}
                    self.assertIn(anchor.lower(), found, f"broken anchor {where}")

    def test_skill_md_names_every_reference_file(self) -> None:
        body = self.skill.read()
        for ref in self.skill.reference_files():
            rel = ref.relative_to(self.skill.root).as_posix()
            self.assertIn(ref.name, body, f"SKILL.md does not name {rel}")

    def test_reference_files_link_only_to_skill_md(self) -> None:
        skill_md = self.skill.path("SKILL.md").resolve()
        for ref in self.skill.reference_files():
            text = re.sub(r"`[^`\n]*`", "", without_fences(ref.read_text(encoding="utf-8")))
            for target in re.findall(r"\[[^\]]*\]\(([^)\s]+)\)", text):
                file_part = target.partition("#")[0]
                if re.match(r"^[a-z][a-z0-9+.-]*:", target) or not file_part.endswith(".md"):
                    continue
                dest = (ref.parent / file_part).resolve()
                self.assertEqual(
                    dest,
                    skill_md,
                    f"{ref.relative_to(self.skill.root)} links to {target}; "
                    "name other files in code spans and link only to ../SKILL.md",
                )

    def test_task_detection_names_tasks_that_exist(self) -> None:
        body = self.skill.read()
        defined = {int(n) for n in re.findall(r"(?m)^##+ Task (\d+)\b", body)}
        if not defined:
            self.skipTest("this skill has no numbered Task headings")
        detection = section(body, "Task detection")
        named = {int(n) for n in re.findall(r"\bTask (\d+)\b", detection)}
        self.assertTrue(named, "Task detection does not route to any task")
        self.assertLessEqual(named, defined, "Task detection names a task with no heading")
        self.assertEqual(sorted(defined), list(range(1, max(defined) + 1)), "task numbers skip")

    def test_required_sections_exist_and_have_content(self) -> None:
        body = self.skill.read()
        present = [h.strip() for h in headings(body, level=2)]
        for name in REQUIRED_SECTIONS:
            self.assertIn(name, present, f"SKILL.md needs a `## {name}` section")
            self.assertTrue(section(body, name).strip(), f"`## {name}` is empty")

    def test_instructions_are_a_list(self) -> None:
        text = section(self.skill.read(), "Instructions")
        self.assertRegex(
            text,
            r"(?m)^[ \t]*(?:[-*+]|\d+\.)[ \t]+\S",
            "Instructions needs a numbered or bulleted list before the next `##` heading",
        )

    def test_instructions_use_action_verbs(self) -> None:
        text = section(self.skill.read(), "Instructions")
        self.assertRegex(text, ACTION_VERBS, "write the Instructions as imperative steps")

    def test_troubleshooting_covers_errors_and_validation(self) -> None:
        text = section(self.skill.read(), "Troubleshooting")
        self.assertRegex(
            text,
            ERROR_WORDS,
            "Troubleshooting says what to do when a tool call errors or the data fails validation",
        )

    def test_shipped_text_has_no_variation_selectors(self) -> None:
        for path in self.skill.root.rglob("*"):
            rel = path.relative_to(self.skill.root).parts
            if not path.is_file() or rel[0] == "tests" or rel[:2] == ("references", "vendor"):
                continue
            if path.suffix in {".md", ".py", ".js", ".mjs", ".json", ".html", ".css", ".txt"}:
                text = path.read_text(encoding="utf-8", errors="ignore")
                self.assertIsNone(
                    VARIATION_SELECTORS.search(text),
                    f"{'/'.join(rel)} has an emoji variation selector (U+FE0F); use the plain emoji",
                )

    def test_references_hold_only_markdown(self) -> None:
        refs = self.skill.path("references")
        stray = [p.name for p in refs.iterdir() if p.is_file() and p.suffix in NON_DOC_SUFFIXES]
        self.assertEqual(stray, [], "move code to scripts/ and data to assets/")

    def test_fonts_live_under_references_vendor(self) -> None:
        stray = [
            "/".join(p.relative_to(self.skill.root).parts)
            for p in self.skill.root.rglob("*")
            if p.is_file()
            and p.relative_to(self.skill.root).parts[0] != "tests"
            and p.relative_to(self.skill.root).parts[:2] != ("references", "vendor")
            and (p.suffix in FONT_SUFFIXES or p.name.upper().startswith("OFL"))
        ]
        self.assertEqual(
            stray, [], "move font files and their licence under references/vendor/fonts/"
        )

    def test_python_and_shell_scripts_are_run_through_run_script(self) -> None:
        scripts = self.skill.path("scripts")
        shipped = scripts.is_dir() and any(p.suffix in {".py", ".sh"} for p in scripts.rglob("*"))
        if shipped:
            self.assertIn(
                "run_script", self.skill.read(), "define run_script and use it in the Instructions"
            )

    def test_quality_rules_are_a_checklist(self) -> None:
        rules = section(self.skill.read(), "Quality rules")
        items = re.findall(r"(?m)^(?:\d+\.|-)[ \t]+\S", rules)
        self.assertGreaterEqual(len(items), 3, "Quality rules needs at least three checkable rules")

    def test_no_placeholder_text(self) -> None:
        if self.allow_todo:
            self.skipTest("placeholders are part of this skill's output")
        text = without_fences(self.skill.package_text())
        self.assertNotRegex(text, r"\b(?:TODO|FIXME|XXX)\b")
