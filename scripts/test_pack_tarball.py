#!/usr/bin/env python3
"""Smoke tests for the marketplace release tarball produced by `pnpm pack`."""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

import validate_marketplace

REPO_ROOT = Path(__file__).resolve().parent.parent
SKILLS = REPO_ROOT / "skills"


def marketplace_skill_names() -> set[str]:
    parsed, errors = validate_marketplace.parse_manifest(
        (REPO_ROOT / "marketplace.yaml").read_text(encoding="utf-8")
    )
    assert not errors, errors
    return {
        entry.removeprefix("skills/")
        for plugin in parsed["plugins"].values()
        for entry in plugin["skills"]
    }


class PackageFilesTests(unittest.TestCase):
    def test_skill_exclusions_match_ci_only_markers(self) -> None:
        files = json.loads((REPO_ROOT / "package.json").read_text(encoding="utf-8"))["files"]
        excluded = {
            entry.removeprefix("!skills/")
            for entry in files
            if entry.startswith("!skills/") and not any(c in entry[8:] for c in "/*")
        }
        marked = {
            path.name
            for path in SKILLS.iterdir()
            if (path / "SKILL.md").is_file() and (path / ".no-process-reference").is_file()
        }
        self.assertEqual(excluded, marked)

    def test_files_exclude_tests_evals_and_bytecode(self) -> None:
        files = json.loads((REPO_ROOT / "package.json").read_text(encoding="utf-8"))["files"]
        for entry in (
            "!skills/*/test",
            "!**/evals",
            "!**/evals/**",
            "!**/__pycache__",
            "!**/*.pyc",
        ):
            self.assertIn(entry, files)
        self.assertNotIn("templates", files)


class PackTarballTests(unittest.TestCase):
    def test_pack_produces_expected_marketplace_contents(self) -> None:
        if shutil.which("pnpm") is None:
            self.skipTest("pnpm is not on PATH")

        package_json = json.loads((REPO_ROOT / "package.json").read_text(encoding="utf-8"))
        version = package_json["version"]
        with tempfile.TemporaryDirectory() as tmp:
            tarball = Path(tmp) / f"workiva-tpm-skills-{version}.tgz"
            proc = subprocess.run(
                ["pnpm", "pack", "--pack-destination", tmp],
                cwd=REPO_ROOT,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
            self.assertTrue(tarball.is_file(), f"expected {tarball.name} in {tmp}")
            self._check_tarball(tarball, version)

    def _check_tarball(self, tarball: Path, version: str) -> None:
        listing = subprocess.run(
            ["tar", "tzf", str(tarball)],
            capture_output=True,
            text=True,
            check=True,
        )
        members = set(listing.stdout.splitlines())

        self.assertIn("package/marketplace.yaml", members)
        self.assertIn("package/assets/logo.png", members)
        self.assertIn("package/skills/tpm-status-report/SKILL.md", members)
        self.assertFalse(
            any(member.startswith("package/skills/ci-review/") for member in members),
            "ci-review must be excluded from the marketplace tarball",
        )
        packed_skills = {
            member.split("/")[2]
            for member in members
            if member.startswith("package/skills/") and member.count("/") >= 3
        }
        self.assertEqual(packed_skills, marketplace_skill_names())
        leaked = sorted(
            member
            for member in members
            if member.startswith("package/skills/")
            and (
                member.split("/")[3] == "test"
                or "/evals/" in member
                or "/__pycache__/" in member
                or member.endswith(".pyc")
            )
        )
        self.assertEqual(leaked, [], "tests, evals, and bytecode must not ship")
        self.assertFalse(any(m.startswith("package/templates/") for m in members))

        packed_manifest = subprocess.run(
            ["tar", "xOf", str(tarball), "package/package.json"],
            capture_output=True,
            text=True,
            check=True,
        )
        packed_package = json.loads(packed_manifest.stdout)
        self.assertEqual(packed_package["name"], "@workiva/tpm-skills")
        self.assertEqual(packed_package["version"], version)
        self.assertNotIn(
            "prepare",
            packed_package.get("scripts", {}),
            "pnpm pack should strip the prepare lifecycle script from the packed manifest",
        )


if __name__ == "__main__":
    unittest.main()
