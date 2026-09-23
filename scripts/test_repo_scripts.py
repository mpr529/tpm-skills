#!/usr/bin/env python3
"""Smoke tests for repository shell scripts."""

from __future__ import annotations

import os
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SYNC_SCRIPT = REPO_ROOT / "scripts" / "sync-shared-assets.sh"
RUN_TESTS_SCRIPT = REPO_ROOT / "scripts" / "run_skill_tests.sh"
MANIFEST = REPO_ROOT / "scripts" / "shared_assets.manifest.json"
CI_WORKFLOW = REPO_ROOT / ".github/workflows/ci.yml"
JIRA_WORKFLOW = REPO_ROOT / ".github/workflows/jira.yml"
VALIDATE_WORKFLOW = REPO_ROOT / ".github/workflows/validate.yaml"


class RepoShellScriptTests(unittest.TestCase):
    def test_sync_shared_assets_check_passes_on_repo(self) -> None:
        proc = subprocess.run(
            ["bash", str(SYNC_SCRIPT), "--check"],
            cwd=REPO_ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
        self.assertIn("OK", proc.stdout)

    def test_sync_shared_assets_check_fails_when_copy_differs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            canonical = root / "shared/assets/theme.css"
            copy_path = root / "skills/sample/references/theme.css"
            canonical.parent.mkdir(parents=True)
            copy_path.parent.mkdir(parents=True)
            canonical.write_text("canonical bytes\n", encoding="utf-8")
            copy_path.write_text("different bytes\n", encoding="utf-8")
            manifest = root / "scripts/shared_assets.manifest.json"
            manifest.parent.mkdir(parents=True)
            manifest.write_text(
                '{"canonical":"shared/assets/theme.css","copies":["skills/sample/references/theme.css"]}',
                encoding="utf-8",
            )
            env = {
                **os.environ,
                "REPO_ROOT": str(root),
                "SHARED_ASSETS_MANIFEST": str(manifest),
            }
            proc = subprocess.run(
                ["bash", str(SYNC_SCRIPT), "--check"],
                cwd=root,
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(proc.returncode, 1)
        self.assertIn("out of sync", proc.stderr)

    def test_run_skill_tests_require_suites_fails_when_empty(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "skills").mkdir()
            env = {
                **os.environ,
                "RUN_SKILL_TESTS_REQUIRE_SUITES": "1",
                "REPO_ROOT": str(root),
            }
            proc = subprocess.run(
                ["bash", str(RUN_TESTS_SCRIPT)],
                cwd=root,
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(proc.returncode, 1)
        self.assertIn("no skills/*/test/test_*.py suites found", proc.stderr)

    def test_run_skill_tests_succeeds_on_repo_with_require_flag(self) -> None:
        env = {**os.environ, "RUN_SKILL_TESTS_REQUIRE_SUITES": "1"}
        proc = subprocess.run(
            ["bash", str(RUN_TESTS_SCRIPT)],
            cwd=REPO_ROOT,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)

    def test_manifest_exists_and_lists_theme_copies(self) -> None:
        self.assertTrue(MANIFEST.is_file())
        text = MANIFEST.read_text(encoding="utf-8")
        self.assertIn("shared/assets/tpm_html_theme.css", text)
        self.assertIn("skills/tpm-skill-dashboard/references/tpm_html_theme.css", text)


class CiWorkflowTests(unittest.TestCase):
    def test_jira_ticket_job_runs_on_synchronize(self) -> None:
        ci = CI_WORKFLOW.read_text(encoding="utf-8")
        self.assertNotIn("jira-ticket:", ci)
        text = JIRA_WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("ticket:", text)
        self.assertIn("name: checks / ticket", text)
        for event in ("opened", "reopened", "ready_for_review", "synchronize"):
            self.assertIn(f"- {event}", text)

    def test_standalone_install_workflow_removed(self) -> None:
        workflows = REPO_ROOT / ".github/workflows"
        self.assertFalse((workflows / "install-smoke.yml").is_file())
        self.assertTrue((workflows / "jira.yml").is_file())
        self.assertFalse((workflows / "create-jira-pr-ticket.yml").is_file())

    def test_ci_extras_no_longer_runs_release_gates(self) -> None:
        text = CI_WORKFLOW.read_text(encoding="utf-8")
        extras_start = text.index("ci-extras:")
        extras_block = text[extras_start : text.index("\n\n", extras_start)]
        self.assertNotIn("validate_skills.py", extras_block)
        self.assertNotIn("gha-store-artifacts", extras_block)

    def test_validate_workflow_runs_release_gate_with_pr_env(self) -> None:
        text = VALIDATE_WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("fetch-depth: 0", text)
        self.assertIn("PR_BASE_SHA:", text)
        self.assertIn("pnpm validate:skills", text)

    def test_renovate_config_test_appears_once_in_ci(self) -> None:
        text = CI_WORKFLOW.read_text(encoding="utf-8")
        self.assertEqual(text.count("renovate-config.test.mjs"), 1)

    def test_force_install_smoke_seeds_and_prunes_leftover_dest(self) -> None:
        text = CI_WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("tpmo-initiative-report", text)
        self.assertIn("tpm-skills-update-check", text)
        self.assertIn("tpm-initiative-report", text)


if __name__ == "__main__":
    unittest.main()
