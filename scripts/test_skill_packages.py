#!/usr/bin/env python3
"""Parametrized catalog-contract checks against every skills/*/SKILL.md package."""

from __future__ import annotations

import unittest
from pathlib import Path

import validate_skills

REPO_ROOT = Path(__file__).resolve().parent.parent
SKILLS = REPO_ROOT / "skills"


class SkillPackageCatalogTests(unittest.TestCase):
    def test_every_skill_folder_meets_catalog_contract(self) -> None:
        folders = sorted(p.name for p in SKILLS.iterdir() if p.is_dir() and (p / "SKILL.md").is_file())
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

    def test_pairing_or_exemption_marker(self) -> None:
        for skill_dir in sorted(p for p in SKILLS.iterdir() if p.is_dir() and (p / "SKILL.md").is_file()):
            with self.subTest(skill=skill_dir.name):
                has_process = (skill_dir / "process-reference.md").is_file()
                exempt = (skill_dir / ".no-process-reference").is_file()
                self.assertTrue(
                    has_process or exempt,
                    f"{skill_dir.name} needs process-reference.md or .no-process-reference",
                )
                self.assertFalse(
                    has_process and exempt,
                    f"{skill_dir.name} must not ship both process-reference.md and the exemption marker",
                )


class ThemeCssParityTests(unittest.TestCase):
    THEME_COPIES = (
        "skills/tpm-jira-orphan-epics/references/tpm_html_theme.css",
        "skills/tpm-jira-program-hierarchy/references/tpm_html_theme.css",
        "skills/tpm-skill-dashboard/references/tpm_html_theme.css",
    )

    def test_html_theme_copies_are_byte_identical(self) -> None:
        paths = [REPO_ROOT / rel for rel in self.THEME_COPIES]
        bodies = [path.read_bytes() for path in paths]
        for path, body in zip(paths[1:], bodies[1:], strict=True):
            self.assertEqual(body, bodies[0], f"{path} drifted from {paths[0]}")
        text = bodies[0].decode("utf-8")
        for rel in self.THEME_COPIES:
            self.assertIn(rel, text)


class GuidedReviewProfileTests(unittest.TestCase):
    LIVE_FILE_PHRASE = "cite the live file, not this profile"
    DENYLIST = (
        "ci-extras",
        "npm run format",
        "npm run ci",
        "no git pre-commit hooks",
        "build:gas",
        "build:help",
    )

    def test_profiles_point_at_live_files_and_drop_known_rot(self) -> None:
        root = REPO_ROOT / "skills" / "tpm-guided-review" / "references"
        for name in ("repo_tpm_skills.md", "repo_tpm_utility_apps.md"):
            with self.subTest(profile=name):
                text = (root / name).read_text(encoding="utf-8")
                self.assertIn(self.LIVE_FILE_PHRASE, text.lower())
                lowered = text.lower()
                for banned in self.DENYLIST:
                    self.assertNotIn(banned.lower(), lowered, banned)


if __name__ == "__main__":
    unittest.main()
