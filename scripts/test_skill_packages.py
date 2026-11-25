#!/usr/bin/env python3
"""Parametrized catalog-contract checks against every skills/*/SKILL.md package."""

from __future__ import annotations

import re
import unittest
from pathlib import Path

import validate_marketplace
import validate_skills

REPO_ROOT = Path(__file__).resolve().parent.parent
SKILLS = REPO_ROOT / "skills"


class SkillPackageCatalogTests(unittest.TestCase):
    def test_every_skill_folder_meets_catalog_contract(self) -> None:
        folders = sorted(
            p.name for p in SKILLS.iterdir() if p.is_dir() and (p / "SKILL.md").is_file()
        )
        self.assertTrue(folders)
        self.assertIn("tpm-initiative-report", folders)
        self.assertNotIn("tpmo-initiative-report", folders)
        self.assertNotIn("tpm-skills-update-check", folders)

        errors, _warnings = validate_skills.collect_errors_and_warnings(
            strict_duplicate_triggers=True,
        )
        by_skill: dict[str, list[str]] = {name: [] for name in folders}
        other: list[str] = []
        for err in errors:
            matched = False
            for name in folders:
                if err.startswith(f"[{name}]"):
                    by_skill[name].append(err)
                    matched = True
                    break
            if not matched:
                other.append(err)
        self.assertEqual(other, [], other)
        for name in folders:
            with self.subTest(skill=name):
                self.assertEqual(by_skill[name], [])

    def test_readme_skills_table_matches_installable_skills(self) -> None:
        readme = (REPO_ROOT / "README.md").read_text(encoding="utf-8")
        match = re.search(r"^## Skills\s*$(.*?)(?=^## |\Z)", readme, flags=re.MULTILINE | re.DOTALL)
        self.assertIsNotNone(match, "README.md needs a `## Skills` section")
        listed = re.findall(
            r"^\|\s*\[[^\]]+\]\(skills/([^/)]+)/SKILL\.md\)", match.group(1), re.MULTILINE
        )
        installable = validate_marketplace.installable_skills(SKILLS)
        self.assertEqual(
            sorted(set(listed) - set(installable)), [], "README rows for skills that do not exist"
        )
        self.assertEqual(
            sorted(set(installable) - set(listed)), [], "installable skills missing a README row"
        )
        self.assertEqual(len(listed), len(set(listed)), "README lists a skill twice")

    def test_pairing_or_exemption_marker(self) -> None:
        for skill_dir in sorted(
            p for p in SKILLS.iterdir() if p.is_dir() and (p / "SKILL.md").is_file()
        ):
            with self.subTest(skill=skill_dir.name):
                has_process = (skill_dir / "references" / "process-reference.md").is_file()
                exempt = (skill_dir / ".no-process-reference").is_file()
                self.assertTrue(
                    has_process or exempt,
                    f"{skill_dir.name} needs references/process-reference.md or .no-process-reference",
                )
                self.assertFalse(
                    has_process and exempt,
                    f"{skill_dir.name} must not ship both references/process-reference.md and the exemption marker",
                )


SHARED_BLOCK = re.compile(
    r"^<!-- shared-block:(?P<name>[a-z0-9-]+) -->\n(?P<body>.*?)^<!-- /shared-block:(?P=name) -->$",
    re.MULTILINE | re.DOTALL,
)
SHARED_MARKER = re.compile(r"<!-- /?shared-block:([a-z0-9-]+) -->")


class SharedBlockTests(unittest.TestCase):
    """Skills stay self-contained, so text two skills must share is copied into each and
    wrapped in `<!-- shared-block:NAME -->` markers; every copy of a NAME must match."""

    def test_shared_blocks_are_identical_and_shared(self) -> None:
        copies: dict[str, dict[str, str]] = {}
        for path in sorted(SKILLS.glob("*/**/*.md")):
            text = path.read_text(encoding="utf-8")
            rel = str(path.relative_to(REPO_ROOT))
            blocks = list(SHARED_BLOCK.finditer(text))
            self.assertEqual(
                len(SHARED_MARKER.findall(text)), 2 * len(blocks), f"unpaired marker in {rel}"
            )
            for match in blocks:
                copies.setdefault(match["name"], {})[rel] = match["body"]
        self.assertTrue(copies, "expected at least one shared block")
        for name, by_file in copies.items():
            with self.subTest(block=name):
                self.assertGreaterEqual(len(by_file), 2, f"{name} appears in only one file")
                first, *rest = by_file.items()
                for rel, body in rest:
                    self.assertEqual(body, first[1], f"{rel} differs from {first[0]}")


class ShippedCopyTests(unittest.TestCase):
    """The Google Slides skills each ship their own `scripts/slides_api.js` (a skill never reads
    another skill's scripts), so the copies and the test that pins them must stay identical."""

    SHARED_FILES = ("scripts/slides_api.js", "tests/slides_api.test.js")

    def test_slides_api_copies_are_identical(self) -> None:
        for rel in self.SHARED_FILES:
            with self.subTest(file=rel):
                copies = {
                    str(p.relative_to(REPO_ROOT)): p.read_bytes()
                    for p in sorted(SKILLS.glob(f"*/{rel}"))
                }
                self.assertGreaterEqual(len(copies), 2, f"{rel} appears in fewer than two skills")
                first, *rest = copies.items()
                for name, body in rest:
                    self.assertEqual(body, first[1], f"{name} differs from {first[0]}")


RELATED_SECTION = re.compile(r"^## Related skills[ \t]*$(.*?)(?=^## |\Z)", re.MULTILINE | re.DOTALL)
SIBLING_LINK = re.compile(r"\.\./(tpm-[a-z0-9-]+)/SKILL\.md")


class RelatedSkillsTests(unittest.TestCase):
    """`SKILL.md` is the only hub, so its Related skills section is where sibling links live."""

    def test_related_skill_links_go_both_ways(self) -> None:
        related: dict[str, set[str]] = {}
        for skill_md in sorted(SKILLS.glob("*/SKILL.md")):
            skill = skill_md.parent.name
            links: set[str] = set()
            for section in RELATED_SECTION.findall(skill_md.read_text(encoding="utf-8")):
                links |= set(SIBLING_LINK.findall(section))
            related[skill] = links
        for skill, links in related.items():
            for other in sorted(links & related.keys()):
                with self.subTest(skill=skill, links_to=other):
                    self.assertIn(skill, related[other], f"{other} has no Related link to {skill}")


class LeftoverReferenceTests(unittest.TestCase):
    """Shipped skills and top-level docs must not point at retired tooling (installer, skills, bots).

    Retired skills need no entry here: `test_no_unknown_skill_names` fails on any `tpm-*` name
    that is not a skill folder.
    """

    DOCS = ("AGENTS.md", "CONTRIBUTING.md", "README.md", "REVIEW.md")
    DENYLIST = (
        "install.sh",
        "sync.sh",
        "~/.cursor/skills",
        "~/.claude/skills",
        "the installer",
        "ci-review",
        "AI Code Review",
    )
    SKILL_NAME_FILES = (
        ".cursor/BUGBOT.md",
        ".oxfmtrc.jsonc",
        "knip.jsonc",
        "marketplace.yaml",
        "package.json",
        "renovate.json",
        ".github/workflows/*.yml",
        ".github/workflows/*.yaml",
        ".github/ISSUE_TEMPLATE/*.yml",
    )
    SKILL_NAME_RE = re.compile(r"(?<![\w/.-])tpm-[a-z0-9]+(?:-[a-z0-9]+)*")
    NOT_SKILLS = frozenset({"tpm-skills", "tpm-utility-apps", "tpm-other-skill", "tpm-x"})
    ALLOWED = {
        "the installer": ("skills/tpm-highlights-video/",),
    }

    @staticmethod
    def _without_changelog(text: str) -> str:
        """Drop `## Changelog` sections: history may name retired tooling."""
        heading = validate_skills.CHANGELOG_HEADING_RE
        while match := heading.search(text):
            nxt = validate_skills.NEXT_H2_RE.search(text, match.end())
            text = text[: match.start()] + (text[nxt.start() :] if nxt else "")
        return text

    def _scanned_files(self) -> list[Path]:
        files = [REPO_ROOT / name for name in self.DOCS]
        for skill in validate_marketplace.installable_skills(SKILLS):
            for path in sorted((SKILLS / skill).rglob("*")):
                rel = path.relative_to(SKILLS / skill)
                if not path.is_file() or rel.parts[0] == "tests" or "__pycache__" in rel.parts:
                    continue
                files.append(path)
        return files

    def test_no_retired_install_references(self) -> None:
        hits: list[str] = []
        for path in self._scanned_files():
            try:
                text = path.read_text(encoding="utf-8")
            except UnicodeDecodeError:
                continue
            rel = path.relative_to(REPO_ROOT).as_posix()
            lowered = self._without_changelog(text).lower().replace(".cursor/install.sh", "")
            for term in self.DENYLIST:
                if rel.startswith(self.ALLOWED.get(term, ())):
                    continue
                if term.lower() in lowered:
                    hits.append(f"{rel}: {term}")
        self.assertEqual(hits, [], "\n".join(hits))

    def test_no_unknown_skill_names(self) -> None:
        skills = {p.name for p in SKILLS.iterdir() if (p / "SKILL.md").is_file()}

        def known(name: str) -> bool:
            return (
                name in skills
                or name in self.NOT_SKILLS
                or any(name.startswith(f"{s}-") for s in skills)
            )

        files = self._scanned_files() + sorted(
            path for pattern in self.SKILL_NAME_FILES for path in REPO_ROOT.glob(pattern)
        )
        hits: list[str] = []
        for path in files:
            if "vendor" in path.relative_to(REPO_ROOT).parts:
                continue
            try:
                text = path.read_text(encoding="utf-8")
            except UnicodeDecodeError:
                continue
            rel = path.relative_to(REPO_ROOT).as_posix()
            for name in sorted(set(self.SKILL_NAME_RE.findall(self._without_changelog(text)))):
                if not known(name):
                    hits.append(f"{rel}: {name}")
        self.assertEqual(
            hits,
            [],
            "these name a skill that has no skills/<name>/ folder; remove or re-route the mention, "
            "or add a non-skill token to NOT_SKILLS:\n" + "\n".join(hits),
        )

    def test_changelog_sections_are_excluded(self) -> None:
        text = "Intro\n\n## Changelog\n\n| 1.0.0 | removed install.sh |\n\n## After\n\nkept\n"
        stripped = self._without_changelog(text)
        self.assertNotIn("install.sh", stripped)
        self.assertIn("kept", stripped)


class SkillWordingTests(unittest.TestCase):
    """The evaluator's EA2 check flags text that says an action needs no confirmation."""

    SKIPS_CONFIRMATION = re.compile(r"(?i)\b(?:no|without) confirmation\b")
    CHANGELOG = re.compile(r"(?ms)^## Changelog\b.*?(?=^## |\Z)")

    def test_no_skill_text_says_an_action_needs_no_confirmation(self) -> None:
        hits = []
        for path in sorted(SKILLS.glob("*/**/*.md")):
            if "vendor" in path.parts:
                continue
            text = self.CHANGELOG.sub("", path.read_text(encoding="utf-8"))
            for line in text.splitlines():
                if self.SKIPS_CONFIRMATION.search(line):
                    hits.append(f"{path.relative_to(REPO_ROOT)}: {line.strip()[:100]}")
        self.assertEqual(
            hits,
            [],
            "rewrite as a positive rule, for example 'ask the user to confirm the name only "
            "when ...':\n" + "\n".join(hits),
        )

    def test_the_pattern_catches_the_wording_that_tripped_ea2(self) -> None:
        self.assertTrue(
            self.SKIPS_CONFIRMATION.search("is the normal case and needs no confirmation.")
        )
        self.assertTrue(self.SKIPS_CONFIRMATION.search("Run it without confirmation"))
        self.assertFalse(self.SKIPS_CONFIRMATION.search("Ask the user to confirm the name."))


if __name__ == "__main__":
    unittest.main()
