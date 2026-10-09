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
EVALS_NEGATIONS = ("!**/evals", "!**/evals/**")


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


def leaked_members(members: set[str]) -> list[str]:
    """Tarball members that must not ship: skill tests, any evals path, and bytecode."""
    leaked = []
    for member in members:
        parts = member.split("/")
        if (
            (len(parts) > 3 and parts[1] == "skills" and parts[3] == "test")
            or any(part.lower() == "evals" for part in parts)
            or "__pycache__" in parts
            or member.endswith(".pyc")
        ):
            leaked.append(member)
    return sorted(leaked)


def pack(destination: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["pnpm", "pack", "--pack-destination", destination],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )


def tarball_members(tarball: Path) -> set[str]:
    listing = subprocess.run(
        ["tar", "tzf", str(tarball)],
        capture_output=True,
        text=True,
        check=True,
    )
    return set(listing.stdout.splitlines())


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
        for entry in ("!skills/*/test", *EVALS_NEGATIONS, "!**/__pycache__", "!**/*.pyc"):
            self.assertIn(entry, files)
        self.assertNotIn("templates", files)

    def test_evals_negations_follow_skills_entry(self) -> None:
        files = json.loads((REPO_ROOT / "package.json").read_text(encoding="utf-8"))["files"]
        for entry in EVALS_NEGATIONS:
            self.assertIn(entry, files)
            self.assertGreater(files.index(entry), files.index("skills"), entry)

    def test_leaked_members_scans_every_path_case_insensitively(self) -> None:
        members = {
            "package/marketplace.yaml",
            "package/skills/a/SKILL.md",
            "package/skills/a/references/evals.md",
            "package/skills/a/evals/evals.json",
            "package/skills/b/references/Evals/case.md",
            "package/skills/c/test/test_c.py",
            "package/skills/d/references/__pycache__/d.cpython-312.pyc",
            "package/assets/EVALS/top.json",
            "package/assets/x.pyc",
        }
        self.assertEqual(
            leaked_members(members),
            [
                "package/assets/EVALS/top.json",
                "package/assets/x.pyc",
                "package/skills/a/evals/evals.json",
                "package/skills/b/references/Evals/case.md",
                "package/skills/c/test/test_c.py",
                "package/skills/d/references/__pycache__/d.cpython-312.pyc",
            ],
        )


class PackTarballTests(unittest.TestCase):
    def setUp(self) -> None:
        if shutil.which("pnpm") is None:
            self.skipTest("pnpm is not on PATH")
        package_json = json.loads((REPO_ROOT / "package.json").read_text(encoding="utf-8"))
        self.version = package_json["version"]

    def test_pack_produces_expected_marketplace_contents(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tarball = Path(tmp) / f"workiva-tpm-skills-{self.version}.tgz"
            proc = pack(tmp)
            self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
            self.assertTrue(tarball.is_file(), f"expected {tarball.name} in {tmp}")
            self._check_tarball(tarball)

    def test_pack_excludes_planted_evals(self) -> None:
        skill = SKILLS / sorted(marketplace_skill_names())[0]
        planted_dirs = [skill / "evals", skill / "references" / "evals"]
        for planted in planted_dirs:
            if planted.exists():
                self.skipTest(f"{planted.relative_to(REPO_ROOT)} already exists")
        try:
            for planted in planted_dirs:
                (planted / "files").mkdir(parents=True)
                (planted / "evals.json").write_text("{}\n", encoding="utf-8")
                (planted / "files" / "input.md").write_text("x\n", encoding="utf-8")
            with tempfile.TemporaryDirectory() as tmp:
                proc = pack(tmp)
                self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
                members = tarball_members(Path(tmp) / f"workiva-tpm-skills-{self.version}.tgz")
        finally:
            for planted in planted_dirs:
                shutil.rmtree(planted, ignore_errors=True)
        self.assertIn(f"package/skills/{skill.name}/SKILL.md", members)
        self.assertEqual(leaked_members(members), [], "planted evals must not ship")

    def _check_tarball(self, tarball: Path) -> None:
        members = tarball_members(tarball)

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
        self.assertEqual(
            leaked_members(members), [], "tests, evals, and bytecode must not ship"
        )
        self.assertFalse(any(m.startswith("package/templates/") for m in members))

        packed_manifest = subprocess.run(
            ["tar", "xOf", str(tarball), "package/package.json"],
            capture_output=True,
            text=True,
            check=True,
        )
        packed_package = json.loads(packed_manifest.stdout)
        self.assertEqual(packed_package["name"], "@workiva/tpm-skills")
        self.assertEqual(packed_package["version"], self.version)
        self.assertNotIn(
            "prepare",
            packed_package.get("scripts", {}),
            "pnpm pack should strip the prepare lifecycle script from the packed manifest",
        )


if __name__ == "__main__":
    unittest.main()
