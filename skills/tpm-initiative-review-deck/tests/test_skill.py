"""Tests for the tpm-initiative-review-deck skill. `skill_smoke.PackageSmoke` checks the package; add a test class
for each table, formula, template, and rule this skill defines, so a doc edit that breaks one
fails here (see skills/tpm-raid-log/tests/test_skill.py for the pattern)."""

from __future__ import annotations

import unittest

import skill_smoke

SKILL = skill_smoke.Skill(__file__)


class PackageSmoke(skill_smoke.PackageSmoke):
    skill = SKILL


if __name__ == "__main__":
    unittest.main()
