"""Tests for the tpm-pillar-review-expert skill."""

from __future__ import annotations

import re
import unittest

import skill_smoke

SKILL = skill_smoke.Skill(__file__)


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


class ReferencesExist(unittest.TestCase):
    def test_every_referenced_file_exists(self) -> None:
        text = (SKILL.root / "SKILL.md").read_text()
        for rel in re.findall(r"`(references/[\w./-]+\.md)`", text):
            self.assertTrue((SKILL.root / rel).is_file(), rel)


if __name__ == "__main__":
    unittest.main()
