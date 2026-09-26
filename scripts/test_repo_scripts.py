#!/usr/bin/env python3
"""Smoke tests for repository shell scripts."""

from __future__ import annotations

import os
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
RUN_TESTS_SCRIPT = REPO_ROOT / "scripts" / "run_skill_tests.sh"
RUN_NODE_TESTS_SCRIPT = REPO_ROOT / "scripts" / "run_skill_node_tests.sh"
CI_WORKFLOW = REPO_ROOT / ".github/workflows/ci.yml"
JIRA_WORKFLOW = REPO_ROOT / ".github/workflows/jira.yml"


class RepoShellScriptTests(unittest.TestCase):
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


class SkillNodeTestDiscoveryTests(unittest.TestCase):
    def test_run_skill_node_tests_require_suites_fails_when_empty(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "skills").mkdir()
            env = {
                **os.environ,
                "RUN_SKILL_NODE_TESTS_REQUIRE_SUITES": "1",
                "REPO_ROOT": str(root),
            }
            proc = subprocess.run(
                ["bash", str(RUN_NODE_TESTS_SCRIPT)],
                cwd=root,
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(proc.returncode, 1)
        self.assertIn("no skills/*/test/*.test.js suites found", proc.stderr)

    def test_run_skill_node_tests_require_suites_fails_when_required_suite_missing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            test_dir = root / "skills" / "tpm-other" / "test"
            test_dir.mkdir(parents=True)
            (test_dir / "other.test.js").write_text(
                "const test = require('node:test');\ntest('ok', () => {});\n",
                encoding="utf-8",
            )
            env = {
                **os.environ,
                "RUN_SKILL_NODE_TESTS_REQUIRE_SUITES": "1",
                "REPO_ROOT": str(root),
            }
            proc = subprocess.run(
                ["bash", str(RUN_NODE_TESTS_SCRIPT)],
                cwd=root,
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(proc.returncode, 1)
        self.assertIn("required suite missing", proc.stderr)

    def test_run_skill_node_tests_succeeds_on_repo_with_require_flag(self) -> None:
        env = {**os.environ, "RUN_SKILL_NODE_TESTS_REQUIRE_SUITES": "1"}
        proc = subprocess.run(
            ["bash", str(RUN_NODE_TESTS_SCRIPT)],
            cwd=REPO_ROOT,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
        self.assertRegex(proc.stdout, r"==> node --test \(\d+ file\(s\)\)")
        self.assertIn("clean strips Jira wiki markup", proc.stdout)


class CiWorkflowTests(unittest.TestCase):
    def test_jira_ticket_job_runs_on_synchronize(self) -> None:
        ci = CI_WORKFLOW.read_text(encoding="utf-8")
        self.assertNotIn("jira-ticket:", ci)
        text = JIRA_WORKFLOW.read_text(encoding="utf-8")
        self.assertIn("ticket:", text)
        self.assertIn("name: checks / ticket", text)
        for event in ("opened", "reopened", "ready_for_review", "synchronize"):
            self.assertIn(f"- {event}", text)

    def test_standalone_workflows_removed(self) -> None:
        workflows = REPO_ROOT / ".github/workflows"
        self.assertFalse((workflows / "install-smoke.yml").is_file())
        self.assertTrue((workflows / "jira.yml").is_file())
        self.assertFalse((workflows / "create-jira-pr-ticket.yml").is_file())
        self.assertFalse((workflows / "validate.yaml").is_file())
        self.assertFalse((workflows / "package.yaml").is_file())
        self.assertFalse((REPO_ROOT / "scripts" / "install.sh").is_file())
        self.assertFalse((REPO_ROOT / "scripts" / "sync.sh").is_file())
        self.assertFalse((REPO_ROOT / "scripts" / "terminal_helper").is_dir())

    def test_ci_extras_no_longer_runs_release_gates(self) -> None:
        text = CI_WORKFLOW.read_text(encoding="utf-8")
        extras_start = text.index("ci-extras:")
        extras_block = text[extras_start : text.index("\n\n", extras_start)]
        self.assertNotIn("validate_skills.py", extras_block)
        self.assertNotIn("gha-store-artifacts", extras_block)

    def test_ci_validate_job_runs_release_gate_with_pr_env(self) -> None:
        text = CI_WORKFLOW.read_text(encoding="utf-8")
        validate_start = text.index("validate:")
        validate_block = text[validate_start : text.index("\n\n  # Tag pushes", validate_start)]
        self.assertIn("fetch-depth: 0", validate_block)
        self.assertIn("PR_BASE_SHA:", validate_block)
        self.assertIn("pnpm validate:skills", validate_block)
        self.assertIn("gha-store-artifacts", text)

    def test_renovate_config_test_appears_once_in_ci(self) -> None:
        text = CI_WORKFLOW.read_text(encoding="utf-8")
        self.assertEqual(text.count("renovate-config.test.mjs"), 1)

    def test_install_check_job_removed(self) -> None:
        text = CI_WORKFLOW.read_text(encoding="utf-8")
        self.assertNotIn("install-check:", text)
        self.assertNotIn("sync.sh", text)
        self.assertNotIn("install.sh", text)


if __name__ == "__main__":
    unittest.main()
