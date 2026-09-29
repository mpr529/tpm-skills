#!/usr/bin/env python3
"""Smoke tests for the marketplace release tarball produced by `pnpm pack`."""

from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent


class PackTarballTests(unittest.TestCase):
    def test_pack_produces_expected_marketplace_contents(self) -> None:
        if shutil.which("pnpm") is None:
            self.skipTest("pnpm is not on PATH")

        package_json = json.loads((REPO_ROOT / "package.json").read_text(encoding="utf-8"))
        version = package_json["version"]
        tarball = REPO_ROOT / f"workiva-tpm-skills-{version}.tgz"
        tarball.unlink(missing_ok=True)

        proc = subprocess.run(
            ["pnpm", "pack"],
            cwd=REPO_ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
        self.assertTrue(tarball.is_file(), f"expected {tarball.name} in repo root")

        try:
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
        finally:
            tarball.unlink(missing_ok=True)


if __name__ == "__main__":
    unittest.main()
