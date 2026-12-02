#!/usr/bin/env python3
"""Smoke tests for repository shell scripts."""

from __future__ import annotations

import base64
import io
import json
import os
import re
import shlex
import shutil
import subprocess
import tarfile
import tempfile
import time
import unittest
import zipfile
from pathlib import Path
from unittest import mock

import validate_marketplace
import validate_skills
import yaml_bridge

REPO_ROOT = Path(__file__).resolve().parent.parent
RUN_TESTS_SCRIPT = REPO_ROOT / "scripts" / "run_skill_tests.sh"
RUN_NODE_TESTS_SCRIPT = REPO_ROOT / "scripts" / "run_skill_node_tests.sh"
CI_WORKFLOW = REPO_ROOT / ".github/workflows/ci.yml"
JIRA_WORKFLOW = REPO_ROOT / ".github/workflows/jira.yml"
WORKFLOWS = REPO_ROOT / ".github/workflows"
MARKETPLACE_GUARD_SCRIPT = REPO_ROOT / "scripts" / "check-marketplace-pnpm-config.sh"
MARKETPLACE_GUARD_COMMAND = (
    "bash tpm-skills/scripts/check-marketplace-pnpm-config.sh ai-marketplace"
)


def load_workflow(path: Path) -> dict:
    value, error = yaml_bridge.load(path.read_text(encoding="utf-8"))
    assert error is None, f"{path.name}: {error}"
    return value


def job_steps(workflow: dict, job: str) -> list[dict]:
    return workflow["jobs"][job].get("steps", [])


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
        self.assertIn("no skills/*/tests/test_*.py suites found", proc.stderr)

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
        self.assertIn("no skills/*/tests/*.test.{js,mjs} suites found", proc.stderr)

    def test_run_skill_node_tests_require_suites_fails_when_required_suite_missing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            test_dir = root / "skills" / "tpm-other" / "tests"
            test_dir.mkdir(parents=True)
            (test_dir / "other.test.js").write_text(
                "const test = require('node:test');\ntest('ok', () => {});\n",
                encoding="utf-8",
            )
            scripts_dir = root / "skills" / "tpm-untested" / "scripts"
            scripts_dir.mkdir(parents=True)
            (scripts_dir / "generate.js").write_text("module.exports = {};\n", encoding="utf-8")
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

    def run_node_runner(self, root: Path) -> subprocess.CompletedProcess[str]:
        env = {**os.environ, "RUN_SKILL_NODE_TESTS_REQUIRE_SUITES": "1", "REPO_ROOT": str(root)}
        return subprocess.run(
            ["bash", str(RUN_NODE_TESTS_SCRIPT)],
            cwd=root,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    def write_skill_with_mjs_test(self, root: Path, body: str) -> None:
        scripts_dir = root / "skills" / "tpm-mjs" / "scripts"
        test_dir = root / "skills" / "tpm-mjs" / "tests"
        scripts_dir.mkdir(parents=True)
        test_dir.mkdir(parents=True)
        (scripts_dir / "pick.mjs").write_text("export const pick = () => 1;\n", encoding="utf-8")
        (test_dir / "pick.test.mjs").write_text(
            "import test from 'node:test';\nimport assert from 'node:assert/strict';\n" + body,
            encoding="utf-8",
        )

    def test_run_skill_node_tests_runs_mjs_tests_and_counts_them_as_the_required_suite(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.write_skill_with_mjs_test(root, "test('mjs suite ran', () => {});\n")
            proc = self.run_node_runner(root)
        self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
        self.assertIn("==> node --test (1 file(s))", proc.stdout)
        self.assertIn("mjs suite ran", proc.stdout)

    def test_run_skill_node_tests_fails_when_an_mjs_test_fails(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.write_skill_with_mjs_test(
                root, "test('mjs suite broke', () => assert.equal(1, 2));\n"
            )
            proc = self.run_node_runner(root)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("mjs suite broke", proc.stdout)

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
        steps = job_steps(load_workflow(CI_WORKFLOW), "ci-extras")
        self.assertTrue(steps)
        for step in steps:
            self.assertNotIn("validate_skills.py", step.get("run", ""))
            self.assertNotIn("gha-store-artifacts", step.get("uses", ""))

    def test_ci_extras_runs_alongside_checks_without_an_install(self) -> None:
        workflow = load_workflow(CI_WORKFLOW)
        self.assertNotIn("needs", workflow["jobs"]["ci-extras"])
        for step in job_steps(workflow, "ci-extras"):
            self.assertNotIn("setup-node", step.get("uses", ""))

    def test_ci_validate_job_runs_release_gate_with_pr_env(self) -> None:
        workflow = load_workflow(CI_WORKFLOW)
        steps = job_steps(workflow, "validate")
        checkout = next(s for s in steps if s.get("uses", "").startswith("actions/checkout@"))
        self.assertEqual(checkout["with"]["fetch-depth"], 0)
        gate = next(s for s in steps if s.get("run") == "pnpm validate:skills")
        self.assertIn("PR_BASE_SHA", gate["env"])
        self.assertIn("PR_HEAD_SHA", gate["env"])

    def test_ci_packages_and_stores_only_after_validation(self) -> None:
        steps = job_steps(load_workflow(CI_WORKFLOW), "validate")
        order = [s.get("run") or s.get("uses", "") for s in steps]
        gate = order.index("pnpm validate:skills")
        pack = order.index("pnpm pack")
        store = next(i for i, ref in enumerate(order) if "gha-store-artifacts" in ref)
        self.assertLess(gate, pack)
        self.assertLess(pack, store)

    def test_skill_evaluator_job_blocks_and_holds_no_credentials(self) -> None:
        workflow = load_workflow(CI_WORKFLOW)
        job = workflow["jobs"]["skill-evaluator"]
        self.assertEqual(job["name"], "checks / skill-evaluator")
        self.assertEqual(job["permissions"], {"contents": "read"})
        self.assertNotIn("continue-on-error", job)
        self.assertNotIn("secrets", job)
        steps = job_steps(workflow, "skill-evaluator")
        for step in steps:
            self.assertNotIn("continue-on-error", step)
            self.assertNotIn("gha-setup-credentials", step.get("uses", ""))
            self.assertNotIn("secrets.", json.dumps(step))
        runs = [s.get("run", "") for s in steps]
        install = runs.index("bash scripts/install-skill-evaluator.sh")
        gate = next(i for i, r in enumerate(runs) if "scripts/skill_evaluator_gate.py" in r)
        self.assertLess(install, gate)
        upload = next(s for s in steps if s.get("uses", "").startswith("actions/upload-artifact@"))
        self.assertEqual(upload["with"]["path"], "skill-evaluator-reports")
        self.assertIn("cancelled()", upload["if"])
        self.assertIn("--out skill-evaluator-reports", runs[gate])

    def test_skill_evaluator_installer_pins_every_download(self) -> None:
        text = (REPO_ROOT / "scripts" / "install-skill-evaluator.sh").read_text(encoding="utf-8")
        self.assertRegex(text, r'SKILLEVALUATOR_COMMIT="[0-9a-f]{40}"')
        self.assertRegex(text, r'SKILLSPECTOR_SHA256="[0-9a-f]{64}"')
        for platform in ("LINUX_X64", "LINUX_ARM64", "DARWIN_X64", "DARWIN_ARM64"):
            with self.subTest(platform=platform):
                self.assertRegex(text, rf'GITLEAKS_SHA256_{platform}="[0-9a-f]{{64}}"')
        self.assertRegex(text, r'SKILLSPECTOR_VERSION="\d+\.\d+\.\d+"')
        self.assertRegex(text, r'GITLEAKS_VERSION="\d+\.\d+\.\d+"')
        self.assertEqual(len(re.findall(r"^verify\(\) \{$", text, re.M)), 1)
        self.assertEqual(len(re.findall(r'^verify "\$', text, re.M)), 2)
        self.assertEqual(len(re.findall(r'^"\$\{CURL\[@\]\}" -o ', text, re.M)), 2)
        self.assertNotIn("ARTIFACTORY", text)
        self.assertNotIn("npmrc", text)

    def test_skill_evaluator_installer_verify_compares_hashes_with_either_tool(self) -> None:
        text = (REPO_ROOT / "scripts" / "install-skill-evaluator.sh").read_text(encoding="utf-8")
        start = text.index("if command -v sha256sum")
        end = text.index("\n}\n", text.index("verify() {")) + 3
        snippet = text[start:end]
        bash, awk = shutil.which("bash"), shutil.which("awk")
        self.assertTrue(bash and awk)
        digest = "ab" * 32
        real = "239f59ed55e737c77147cf55ad0c1b030b6d7ee748a7426952f9b852d5a935e5"
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            target = tmp_path / "file.bin"
            target.write_bytes(b"payload")
            tools = tmp_path / "tools"
            tools.mkdir()
            (tools / "awk").symlink_to(awk)
            (tools / "shasum").write_text(f"#!/bin/sh\nprintf '%s  %s\\n' {digest} \"$3\"\n")
            (tools / "shasum").chmod(0o755)

            def verify(path_dirs: str, expected: str):
                return subprocess.run(
                    [bash, "-c", f'{snippet}\nverify "$1" "$2"', "bash", expected, str(target)],
                    env={"PATH": path_dirs},
                    capture_output=True,
                    text=True,
                    check=False,
                )

            with self.subTest(tool="shasum fallback"):
                self.assertEqual(verify(str(tools), digest).returncode, 0)
                bad = verify(str(tools), real)
                self.assertEqual(bad.returncode, 1)
                self.assertIn(f"expected {real}, got {digest}", bad.stderr)
            if shutil.which("sha256sum"):
                with self.subTest(tool="sha256sum"):
                    (tools / "sha256sum").symlink_to(shutil.which("sha256sum"))
                    self.assertEqual(verify(str(tools), real).returncode, 0)
                    self.assertEqual(verify(str(tools), digest).returncode, 1)
            with self.subTest(tool="neither"):
                none = tmp_path / "none"
                none.mkdir()
                self.assertEqual(verify(str(none), real).returncode, 1)

    def test_skill_evaluator_installer_retries_every_network_step(self) -> None:
        text = (REPO_ROOT / "scripts" / "install-skill-evaluator.sh").read_text(encoding="utf-8")
        curl = re.search(r"(?m)^CURL=\((.*)\)$", text)
        self.assertIsNotNone(curl, "no CURL array")
        for flag in ("-fsSL", "--retry-all-errors", "--connect-timeout", "--max-time"):
            self.assertIn(flag, curl.group(1).split())
        self.assertNotRegex(text, r"(?m)^\s*(retry\s+)?curl\s", "download without the CURL array")
        self.assertEqual(len(re.findall(r'(?m)^"\$\{CURL\[@\]\}" -o ', text)), 2)
        self.assertEqual(
            len(re.findall(r"(?m)^\s*(uv|uv_public) pip install", text)),
            0,
            "uv pip install without retry",
        )
        self.assertEqual(len(re.findall(r"(?m)^\s*uv (pip|venv|python) ", text)), 0, "bare uv call")
        self.assertEqual(len(re.findall(r"(?m)^retry uv_public pip install ", text)), 2)
        python = text.index('retry uv_public python install "$TOOL_PYTHON"')
        self.assertLess(python, text.index("uv_public venv "))

    def run_installer_retry(
        self, script: str, env: dict[str, str]
    ) -> subprocess.CompletedProcess[str]:
        text = (REPO_ROOT / "scripts" / "install-skill-evaluator.sh").read_text(encoding="utf-8")
        retry = re.search(r"(?ms)^retry\(\) \{\n.*?^\}\n", text)
        self.assertIsNotNone(retry, "no retry() function")
        with tempfile.TemporaryDirectory() as tmp:
            body = f"set -euo pipefail\n{retry.group(0)}\nCOUNT={tmp}/count\n{script}\n"
            return subprocess.run(
                ["bash", "-c", body],
                env={**os.environ, "RETRY_DELAY_SECONDS": "0", **env},
                capture_output=True,
                text=True,
                check=False,
            )

    def test_installer_retry_succeeds_once_a_flaky_step_passes(self) -> None:
        proc = self.run_installer_retry(
            'flaky() { echo x >>"$COUNT"; [[ $(wc -l <"$COUNT") -ge 3 ]]; }\n'
            "retry flaky https://example.com/asset\n"
            'echo "calls=$(wc -l <"$COUNT" | tr -d " ")"',
            {},
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("calls=3", proc.stdout)
        self.assertIn("attempt 1 of 3 failed (exit 1)", proc.stderr)
        self.assertIn("attempt 2 of 3 failed", proc.stderr)
        self.assertIn("https://example.com/asset", proc.stderr)

    def test_installer_retry_stops_after_the_last_attempt_with_its_status(self) -> None:
        proc = self.run_installer_retry(
            'broken() { echo x >>"$COUNT"; return 7; }\n'
            "retry broken pkg-name || status=$?\n"
            'echo "status=${status:-0} calls=$(wc -l <"$COUNT" | tr -d " ")"',
            {"RETRY_ATTEMPTS": "2"},
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("status=7 calls=2", proc.stdout)
        self.assertIn("attempt 1 of 2 failed (exit 7)", proc.stderr)
        self.assertIn("failed after 2 attempts (exit 7): pkg-name", proc.stderr)
        self.assertNotIn("attempt 2 of 2 failed", proc.stderr)

    def test_ci_grants_id_token_per_job_only(self) -> None:
        workflow = load_workflow(CI_WORKFLOW)
        for name in ("validate", "checks", "github-python-tests", "ci-extras"):
            with self.subTest(job=name):
                self.assertEqual(workflow["jobs"][name]["permissions"].get("id-token"), "write")

    def test_every_workflow_reads_contents_only_at_the_top_level(self) -> None:
        for path in sorted(WORKFLOWS.glob("*.y*ml")):
            with self.subTest(workflow=path.name):
                self.assertEqual(load_workflow(path).get("permissions"), {"contents": "read"})

    def test_every_job_that_runs_steps_sets_a_timeout(self) -> None:
        for path in sorted(WORKFLOWS.glob("*.y*ml")):
            for job_name, job in load_workflow(path)["jobs"].items():
                if "steps" in job:
                    with self.subTest(workflow=path.name, job=job_name):
                        self.assertIn("timeout-minutes", job)

    def test_ci_runs_the_package_json_test_scripts(self) -> None:
        text = CI_WORKFLOW.read_text(encoding="utf-8")
        scripts = json.loads((REPO_ROOT / "package.json").read_text(encoding="utf-8"))["scripts"]
        for name in ("test:node", "test:python", "test:skills", "test:generate"):
            with self.subTest(script=name):
                self.assertIn(name, scripts)
                self.assertRegex(text, rf"pnpm run {re.escape(name)}(\s|$)")
        self.assertNotIn(".test.mjs", text)
        self.assertNotIn("-p 'test_", text)

    def test_each_additional_check_is_its_own_leg_and_none_runs_check_vendor(self) -> None:
        text = CI_WORKFLOW.read_text(encoding="utf-8")
        self.assertNotIn("check:vendor", text)
        legs = [line.strip() for line in text.splitlines() if "pnpm run test:skills" in line]
        self.assertEqual(legs, ["pnpm run test:skills"])
        self.assertIn("test ! -f package-lock.json", [line.strip() for line in text.splitlines()])

    def test_ci_lints_python_with_the_shared_script(self) -> None:
        steps = job_steps(load_workflow(CI_WORKFLOW), "github-python-tests")
        self.assertIn("bash scripts/lint-python.sh", [s.get("run", "") for s in steps])
        scripts = json.loads((REPO_ROOT / "package.json").read_text(encoding="utf-8"))["scripts"]
        self.assertEqual(scripts["lint:py"], "bash scripts/lint-python.sh")
        self.assertIn("pnpm run lint:py", scripts["ci:verify"])

    def test_checkout_steps_do_not_persist_credentials(self) -> None:
        for path in sorted(WORKFLOWS.glob("*.y*ml")):
            workflow = load_workflow(path)
            for job_name, job in workflow["jobs"].items():
                for step in job.get("steps", []):
                    if step.get("uses", "").startswith("actions/checkout@"):
                        with self.subTest(workflow=path.name, job=job_name):
                            self.assertIs(step.get("with", {}).get("persist-credentials"), False)

    def test_actions_use_tags_or_branches_not_commit_shas(self) -> None:
        sha_ref = re.compile(r"@[0-9a-f]{40}\b")
        for path in sorted(WORKFLOWS.glob("*.y*ml")):
            workflow = load_workflow(path)
            for job_name, job in workflow["jobs"].items():
                refs = [job.get("uses", "")] + [s.get("uses", "") for s in job.get("steps", [])]
                for ref in filter(None, refs):
                    with self.subTest(workflow=path.name, job=job_name, uses=ref):
                        self.assertIsNone(sha_ref.search(ref))

    def test_ci_lints_workflows_with_zizmor(self) -> None:
        steps = job_steps(load_workflow(CI_WORKFLOW), "github-python-tests")
        runs = [s.get("run", "") for s in steps]
        self.assertTrue(any(r.startswith("uvx zizmor@") and ".github/workflows" in r for r in runs))
        self.assertTrue((REPO_ROOT / ".github/zizmor.yml").is_file())

    def test_install_check_job_removed(self) -> None:
        text = CI_WORKFLOW.read_text(encoding="utf-8")
        self.assertNotIn("install-check:", text)
        self.assertNotIn("sync.sh", text)
        self.assertNotIn("scripts/install.sh", text)

    def test_pull_requests_into_any_branch_get_ci_including_slashed_cursor_branches(self) -> None:
        trigger = load_workflow(CI_WORKFLOW)["on"]["pull_request"]
        # `*` stops at `/`, so a PR stacked on a `cursor/...` branch would get no CI.
        self.assertEqual(trigger["branches"], ["**"])
        self.assertEqual(
            trigger["types"], ["opened", "reopened", "ready_for_review", "synchronize"]
        )

    def test_cloud_agent_job_runs_the_real_setup_script_on_every_pr(self) -> None:
        workflow = load_workflow(CI_WORKFLOW)
        job = workflow["jobs"]["cloud-agent"]
        self.assertEqual(job["name"], "checks / cloud-agent")
        self.assertNotIn("needs", job)
        self.assertNotIn("if", job)
        self.assertNotIn("paths", workflow["on"]["pull_request"])
        self.assertNotIn("id-token", job["permissions"])
        self.assertEqual(job["env"], {"CLOUD_AGENT_CI": "1"})
        runs = "\n".join(s.get("run", "") for s in job_steps(workflow, "cloud-agent"))
        self.assertIn("bash .cursor/setup.sh", runs)
        self.assertNotIn("/hostname", runs, "the CI shim is CLOUD_AGENT_CI, not a fake hostname")
        self.assertNotIn("install.sh", runs)
        self.assertNotIn("wk login", runs)
        self.assertNotIn("corepack", runs)
        for step in job["steps"]:
            self.assertNotIn("cache", step.get("uses", ""))
        setup = next(s for s in job["steps"] if "bash .cursor/setup.sh" in s.get("run", ""))
        self.assertEqual(setup["env"]["WK_LOGIN_ATTEMPTS"], "2")
        self.assertEqual(setup["env"]["GH_TOKEN"], "${{ github.token }}")

    def test_marketplace_sync_install_job_holds_the_credentials_and_runs_no_scripts(self) -> None:
        workflow = load_workflow(CI_WORKFLOW)
        job = workflow["jobs"]["marketplace-sync-install"]
        self.assertEqual(job["name"], "checks / marketplace-sync-install")
        self.assertEqual(job["if"], "github.ref_type != 'tag'")
        self.assertEqual(job["permissions"], {"contents": "read", "id-token": "write"})
        steps = job_steps(workflow, "marketplace-sync-install")
        uses = [s.get("uses", "") for s in steps]
        for credential_setup in (
            "Workiva/gha-setup-credentials/git@",
            "Workiva/gha-setup-credentials/javascript@",
        ):
            with self.subTest(uses=credential_setup):
                self.assertTrue(any(ref.startswith(credential_setup) for ref in uses))
        self.assertTrue(any(ref.startswith("actions/upload-artifact@") for ref in uses))
        runs = [s.get("run", "") for s in steps]
        self.assertTrue(
            any("git clone" in r and "Workiva/ai-marketplace.git" in r for r in runs),
            "the install job clones ai-marketplace over SSH",
        )
        allowed = (
            r"^set -euo pipefail$",
            r"^git clone --depth 1 --branch master git@github\.com:Workiva/ai-marketplace\.git ai-marketplace$",
            r"^bash tpm-skills/scripts/check-marketplace-pnpm-config\.sh ai-marketplace$",
            r"^pnpm install --frozen-lockfile --config\.ignore-scripts=true$",
            r'^pack="\$RUNNER_TEMP/pack"$',
            r'^mkdir -p "\$pack"$',
            r'^\(cd tpm-skills && pnpm --config\.ignore-scripts=true pack --pack-destination "\$pack"\)$',
            r"^dest=ai-marketplace/node_modules/@workiva/tpm-skills$",
            r'^rm -rf "\$dest"$',
            r'^mkdir -p "\$dest"$',
            r'^tar -xzf "\$pack"/workiva-tpm-skills-\*\.tgz -C "\$dest" --strip-components=1$',
            r"""^node -p "'Installed @workiva/tpm-skills ' \+ require\('\./\$dest/package\.json'\)\.version"$""",
            r'^tar -czf "\$RUNNER_TEMP/ai-marketplace\.tgz" --exclude=\.git ai-marketplace$',
        )
        lines = [line.strip() for r in runs for line in r.splitlines() if line.strip()]
        install_lines = [line for line in lines if line.startswith("pnpm install")]
        self.assertEqual(len(install_lines), 1)
        # `--config.ignore-pnpmfile=true` drops @workiva/pnpm-plugin-config's hooks, so the
        # frozen install fails on the release-age policy and the lockfile's pnpmfileChecksum.
        self.assertNotIn("ignore-pnpmfile", install_lines[0])
        self.assertIn("--config.ignore-scripts=true", install_lines[0])
        self.assertIn("--frozen-lockfile", install_lines[0])
        for line in lines:
            with self.subTest(command=line):
                self.assertTrue(
                    any(re.match(pattern, line) for pattern in allowed),
                    "an install-job command outside the allowlist runs beside the credentials",
                )

    def test_marketplace_sync_install_job_guards_their_pnpm_config_before_installing(self) -> None:
        steps = job_steps(load_workflow(CI_WORKFLOW), "marketplace-sync-install")
        runs = [s.get("run", "") for s in steps]
        guards = [i for i, r in enumerate(runs) if MARKETPLACE_GUARD_COMMAND in r]
        self.assertEqual(len(guards), 1, "one guard step runs the pnpm config check")
        clone = next(i for i, r in enumerate(runs) if "git clone" in r)
        install = next(i for i, r in enumerate(runs) if r.startswith("pnpm install"))
        pnpm_setup = next(
            i for i, s in enumerate(steps) if s.get("uses", "").startswith("pnpm/action-setup@")
        )
        self.assertLess(clone, guards[0])
        self.assertLess(guards[0], pnpm_setup)
        self.assertLess(guards[0], install)
        credentials = [
            i
            for i, s in enumerate(steps)
            if s.get("uses", "").startswith("Workiva/gha-setup-credentials/javascript@")
        ]
        self.assertEqual(len(credentials), 1, "the Artifactory login step is present")
        self.assertLess(guards[0], credentials[0])
        before_guard = (
            "actions/checkout@",
            "Workiva/gha-setup-credentials/git@",
        )
        for i, step in enumerate(steps):
            is_setup = step.get("uses", "").startswith(before_guard) or "git clone" in step.get(
                "run", ""
            )
            if i != guards[0] and not is_setup:
                with self.subTest(step=step.get("name") or step.get("uses") or step.get("run")):
                    self.assertGreater(
                        i, guards[0], "only checkout, SSH key and clone precede the guard"
                    )
        guard = steps[guards[0]]
        self.assertEqual(guard["run"].strip(), MARKETPLACE_GUARD_COMMAND)
        for key in ("if", "continue-on-error", "env", "working-directory"):
            self.assertNotIn(key, guard, f"the guard step must not set {key}")

    def test_marketplace_sync_job_runs_their_scripts_with_no_credentials(self) -> None:
        workflow = load_workflow(CI_WORKFLOW)
        job = workflow["jobs"]["marketplace-sync"]
        self.assertEqual(job["name"], "checks / marketplace-sync")
        self.assertEqual(job["needs"], "marketplace-sync-install")
        # Skipped on tags through `needs`; an `if` here (`always()`) could run it anyway.
        self.assertNotIn("if", job)
        self.assertEqual(job["permissions"], {})
        self.assertNotIn("env", job)
        self.assertNotIn("secrets", job)

        steps = job_steps(workflow, "marketplace-sync")
        used = [s["uses"] for s in steps if "uses" in s]
        downloads = [ref for ref in used if ref.startswith("actions/download-artifact@")]
        self.assertEqual(len(downloads), 1)
        self.assertEqual(
            next(s for s in steps if s.get("uses") == downloads[0])["with"]["name"],
            "ai-marketplace-prepared",
        )
        self.assertEqual(
            [ref for ref in used if not ref.startswith("actions/setup-node@")], downloads
        )
        for step in steps:
            if step.get("uses", "").startswith("actions/setup-node@"):
                with self.subTest(step="setup-node"):
                    self.assertFalse({"registry-url", "token", "always-auth"} & set(step["with"]))
            self.assertNotIn("env", step)

        run_steps = [s for s in steps if "run" in s]
        self.assertEqual(
            [s["run"].strip() for s in run_steps],
            [
                'tar -xzf "$RUNNER_TEMP/ai-marketplace.tgz"',
                "node scripts/sync-skill-plugins.ts",
                "node scripts/validate-marketplace.ts",
            ],
        )
        for step in run_steps[1:]:
            self.assertEqual(step.get("working-directory"), "ai-marketplace")

        text = json.dumps(job).lower()
        for credential in (
            "gha-setup-credentials",
            "id-token",
            "ssh",
            "git@",
            "artifactory",
            "jfrog",
            "npmrc",
            "npm_token",
            "node_auth_token",
            "gh_token",
            "github_token",
            "github.token",
            "secrets.",
            "persist-credentials",
            "checkout@",
            "git clone",
            "pnpm install",
        ):
            with self.subTest(credential=credential):
                self.assertNotIn(credential, text)


BUGBOT_RULES = REPO_ROOT / ".cursor/BUGBOT.md"
# Bugbot truncates each rules file at 30,000 characters (cursor.com/docs/bugbot).
BUGBOT_RULE_LIMIT = 30_000


def markdown_section(markdown: str, heading: str) -> str:
    """Body of the first `## heading` section, up to the next heading at that level or above."""
    lines = markdown.split("\n")
    for start, line in enumerate(lines):
        match = re.match(r"^(#{1,6})\s+(.*?)\s*$", line)
        if match and match.group(2) == heading:
            level = len(match.group(1))
            body = []
            for following in lines[start + 1 :]:
                deeper = re.match(r"^(#{1,6})\s", following)
                if deeper and len(deeper.group(1)) <= level:
                    break
                body.append(following)
            return "\n".join(body)
    return ""


def first_column_code_spans(section: str) -> list[str]:
    rows = [
        line
        for line in section.split("\n")
        if line.startswith("|") and not re.match(r"^\|\s*-", line)
    ][1:]
    return [span for row in rows for span in re.findall(r"`([^`]+)`", row.split("|")[1])]


class MarketplacePnpmConfigGuardTests(unittest.TestCase):
    """The guard that keeps unreviewed pnpm hooks away from marketplace-sync-install's credentials."""

    REAL_WORKSPACE = "configDependencies:\n  '@workiva/pnpm-plugin-config': 2.0.30\n"
    ENTRY = "'@workiva/pnpm-plugin-config'"
    INTEGRITY = "sha512-wRi91+AkXXRB6YF1qaT7lN5lJMKWMipQ4YvqJNZ+/XBi1JF1HUvn68j020bjbcCBI+XDqJ/Weygr9g3BoxRs6g=="
    BOM = "\ufeff"
    REGISTRY = "https://workivaeast.jfrog.io/workivaeast/api/npm/npm-prod/"
    PLUGIN_INTEGRITY = "sha512-wRi91+AkXXRB6YF1qaT7lN5lJMKWMipQ4YvqJNZ+/XBi1JF1HUvn68j020bjbcCBI+XDqJ/Weygr9g3BoxRs6g=="
    REAL_LOCKFILE = f"""---
lockfileVersion: '9.0'

importers:

  .:
    configDependencies:
      '@workiva/pnpm-plugin-config':
        specifier: 2.0.30
        version: 2.0.30
    packageManagerDependencies:
      pnpm:
        specifier: 11.16.0
        version: 11.16.0

packages:

  '@reflink/reflink@0.1.19':
    resolution: {{integrity: sha512-DmCG8GzysnCZ15bres3N5AHCmwBwYgp0As6xjhQ47rAUTUXxJiK+lLUxaGsX3hd/30qUpVElh05PbGuxRPgJwA==}}
    engines: {{node: '>= 10'}}

  '@workiva/pnpm-plugin-config@2.0.30':
    resolution: {{integrity: {PLUGIN_INTEGRITY}, tarball: {REGISTRY}@workiva/pnpm-plugin-config/-/@workiva/pnpm-plugin-config-2.0.30.tgz}}

snapshots:

  '@workiva/pnpm-plugin-config@2.0.30': {{}}

---
lockfileVersion: '9.0'

settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false

pnpmfileChecksum: sha256-x2foE0rqPKIw7H1XV9ItsvD5OxGFKaL2Ces3HKDjR8A=

importers:

  .:
    dependencies:
      '@workiva/tpm-skills':
        specifier: ~0.2.111
        version: 0.2.111

packages:

  '@workiva/tpm-skills@0.2.111':
    resolution: {{integrity: sha512-8z0xrO09yfbHjS1ui3ebWTg28nXq7KmA5SH7Q9+eNBsluxrzBViZ82q+s/waXMDPGZkOFjUp86DvKzFowoNG/w==, tarball: {REGISTRY}@workiva/tpm-skills/-/@workiva/tpm-skills-0.2.111.tgz}}
    engines: {{node: ^26.0.0}}

snapshots:

  '@workiva/tpm-skills@0.2.111': {{}}
"""

    def run_guard(
        self,
        workspace: str | bytes | None,
        files: tuple[str, ...] = (),
        broken_symlinks: tuple[str, ...] = (),
        lockfile: str | bytes | None = None,
        directories: tuple[str, ...] = (),
    ) -> subprocess.CompletedProcess[str]:
        with tempfile.TemporaryDirectory() as tmp:
            if lockfile is not None:
                lock = lockfile.encode("utf-8") if isinstance(lockfile, str) else lockfile
                (Path(tmp) / "pnpm-lock.yaml").write_bytes(lock)
            for name in directories:
                (Path(tmp) / name).mkdir(parents=True)
            if workspace is not None:
                data = workspace.encode("utf-8") if isinstance(workspace, str) else workspace
                (Path(tmp) / "pnpm-workspace.yaml").write_bytes(data)
            for name in files:
                (Path(tmp) / name).parent.mkdir(parents=True, exist_ok=True)
                (Path(tmp) / name).write_text("module.exports = {}\n")
            for name in broken_symlinks:
                (Path(tmp) / name).parent.mkdir(parents=True, exist_ok=True)
                (Path(tmp) / name).symlink_to(Path(tmp) / "does-not-exist")
            return subprocess.run(
                ["bash", str(MARKETPLACE_GUARD_SCRIPT), tmp],
                capture_output=True,
                text=True,
                check=False,
            )

    def assertPasses(self, workspace: str | bytes | None, **kwargs: tuple[str, ...]) -> None:
        proc = self.run_guard(workspace, **kwargs)
        self.assertEqual(proc.returncode, 0, proc.stderr)

    def assertBlocked(
        self, workspace: str | bytes | None, message: str, **kwargs: tuple[str, ...]
    ) -> None:
        proc = self.run_guard(workspace, **kwargs)
        self.assertEqual(proc.returncode, 1, f"{workspace!r} passed the guard")
        self.assertIn(message, proc.stderr)

    def test_passes_the_real_ai_marketplace_workspace(self) -> None:
        self.assertPasses(self.REAL_WORKSPACE)

    def test_passes_the_real_workspace_with_a_bom_and_crlf(self) -> None:
        self.assertPasses(self.BOM + self.REAL_WORKSPACE)
        self.assertPasses(self.REAL_WORKSPACE.replace("\n", "\r\n"))

    def test_allows_the_plugin_with_an_integrity_and_other_allowed_keys(self) -> None:
        self.assertPasses(
            f"configDependencies:\n  {self.ENTRY}: 2.0.30+{self.INTEGRITY}\n"
            "minimumReleaseAgeExclude:\n  - foo\noverrides:\n  a: '{b}'\npackages:\n- x\nautoInstallPeers: true\n"
        )

    def test_allows_double_quoted_and_quoted_values_and_trailing_comments(self) -> None:
        self.assertPasses(
            'configDependencies:\n  "@workiva/pnpm-plugin-config": "2.0.30"  # pinned\n'
        )
        self.assertPasses("configDependencies:\n  '@workiva/pnpm-plugin-config': '2.0.30'\n")

    def test_allows_empty_and_comment_only_workspaces(self) -> None:
        self.assertPasses("")
        self.assertPasses("# nothing here\n\n")
        self.assertPasses("packages:\n  - .\n")

    def test_allows_blank_lines_and_comments_inside_the_block(self) -> None:
        self.assertPasses(
            f"configDependencies:\n\n  # the shared config\n\n  {self.ENTRY}: 2.0.30\n\n# end\n"
        )

    def test_allows_a_comment_after_config_dependencies(self) -> None:
        self.assertPasses(f"configDependencies: # shared pnpm config\n  {self.ENTRY}: 2.0.30\n")
        self.assertPasses(f"configDependencies:   \n  {self.ENTRY}: 2.0.30\n")

    def test_blocks_a_pnpmfile_written_as_flow_style_or_a_complex_key(self) -> None:
        for text in (
            "{pnpmfile: hook.cjs}\n",
            '{"pnpmfile": "hook.cjs"}\n',
            "[pnpmfile]\n",
            "? pnpmfile\n: hook.cjs\n",
            "&a pnpmfile: hook.cjs\n",
            "!!str pnpmfile: hook.cjs\n",
            "*a pnpmfile: hook.cjs\n",
            '"pnpmfile": hook.cjs\n',
            "'pnpmfile': hook.cjs\n",
            "---\npnpmfile: hook.cjs\n",
        ):
            with self.subTest(text=text):
                self.assertBlocked(text, "::error::")

    def test_blocks_a_pnpmfile_setting_in_plain_block_style(self) -> None:
        for setting in (
            "pnpmfile: hook.cjs",
            "globalPnpmfile: hook.cjs",
            "pnpmfiles: [a]",
            "registry: https://x",
        ):
            with self.subTest(setting=setting):
                self.assertBlocked(
                    f"configDependencies:\n  {self.ENTRY}: 2.0.30\n{setting}\n",
                    "is not on the allowlist",
                )

    def test_blocks_config_dependencies_written_any_other_way(self) -> None:
        for text in (
            "  configDependencies:\n    evil: 1.0.0\n",
            "configDependencies: {evil: 1.0.0}\n",
            "configDependencies: [evil]\n",
            "configDependencies: &a\n  evil: 1.0.0\n",
            "&a configDependencies:\n  evil: 1.0.0\n",
            "? configDependencies\n: {evil: 1.0.0}\n",
            '"configDependencies":\n  evil: 1.0.0\n',
            "!!map configDependencies:\n  evil: 1.0.0\n",
            "a: &x\nconfigDependencies: *x\n",
            "configDependencies: evil\n",
        ):
            with self.subTest(text=text):
                self.assertBlocked(text, "::error::")

    def test_blocks_an_indented_first_line(self) -> None:
        self.assertBlocked(f"  {self.ENTRY}: 2.0.30\n", "the first content line is indented")
        self.assertBlocked(
            f"\n# c\n  pnpmfile: x\nconfigDependencies:\n  {self.ENTRY}: 2.0.30\n", "is indented"
        )

    def test_blocks_a_bom_before_a_bypass(self) -> None:
        self.assertBlocked(self.BOM + "pnpmfile: hook.cjs\n", "is not on the allowlist")
        self.assertBlocked(self.BOM + "{pnpmfile: hook.cjs}\n", "cannot classify")
        self.assertBlocked(
            self.BOM + "configDependencies:\n  evil: 1.0.0\n", "configDependencies may only list"
        )
        self.assertBlocked(
            self.BOM + "configDependencies: {evil: 1.0.0}\n", "not a plain block mapping"
        )

    def test_blocks_any_other_config_dependency(self) -> None:
        self.assertBlocked(
            f"configDependencies:\n  {self.ENTRY}: 2.0.30\n  evil-plugin: 1.0.0+sha512-abc\n",
            "configDependencies may only list",
        )
        self.assertBlocked(
            f"configDependencies:\n  evil-plugin: 1.0.0\n  {self.ENTRY}: 2.0.30\n",
            "configDependencies may only list",
        )

    def test_blocks_the_plugin_name_with_a_different_source(self) -> None:
        for source in (
            "link:./x",
            "file:./x.tgz",
            "workspace:*",
            "https://example.com/x.tgz",
            "github:evil/x",
            "*",
        ):
            with self.subTest(source=source):
                self.assertBlocked(
                    f"configDependencies:\n  {self.ENTRY}: {source}\n",
                    "configDependencies may only list",
                )
        self.assertBlocked(
            f"configDependencies:\n  {self.ENTRY}:\n    tarball: https://example.com/x.tgz\n",
            "configDependencies may only list",
        )

    def test_blocks_a_lookalike_or_repeated_plugin(self) -> None:
        self.assertBlocked(
            "configDependencies:\n  '@workiva/pnpm-plugin-config-evil': 1.0.0+sha512-abc\n",
            "configDependencies may only list",
        )
        self.assertBlocked(
            f"configDependencies:\n  {self.ENTRY}: 2.0.30\n  {self.ENTRY}: 3.0.0\n", "twice"
        )

    def test_blocks_duplicate_and_continued_top_level_keys(self) -> None:
        self.assertBlocked("packages:\n- a\npackages:\n- b\n", "duplicate top-level key")
        self.assertBlocked("autoInstallPeers: true\n  pnpmfile: x\n", "cannot be classified")

    def test_blocks_a_list_item_outside_a_block_key(self) -> None:
        self.assertBlocked("autoInstallPeers: true\n- a\n", "list item")
        self.assertBlocked(f"configDependencies:\n- {self.ENTRY}\n", "list item")

    def test_blocks_tabs_control_characters_and_non_ascii(self) -> None:
        self.assertBlocked(
            f"configDependencies:\n\t{self.ENTRY}: 2.0.30\n", "tab, control character or non-ASCII"
        )
        self.assertBlocked("packages:\n- a\x0b\n", "tab, control character or non-ASCII")
        self.assertBlocked("packages:\n- caf\u00e9\n", "tab, control character or non-ASCII")
        self.assertBlocked(b"packages:\n- a\x00b\n", "tab, control character or non-ASCII")
        self.assertBlocked("packages:\n- a\rpnpmfile: x\n", "tab, control character or non-ASCII")

    def test_blocks_a_pnpmfile_in_the_checkout(self) -> None:
        for name in (".pnpmfile.cjs", ".pnpmfile.mjs", "pnpmfile.mjs", "pnpmfile.cjs"):
            with self.subTest(name=name):
                self.assertBlocked(self.REAL_WORKSPACE, f"{name} exists", files=(name,))

    def test_blocks_a_broken_symlink_named_like_a_pnpmfile(self) -> None:
        self.assertBlocked(
            self.REAL_WORKSPACE, ".pnpmfile.cjs exists", broken_symlinks=(".pnpmfile.cjs",)
        )

    def test_blocks_an_npmrc_in_the_checkout(self) -> None:
        self.assertBlocked(
            self.REAL_WORKSPACE, ".npmrc in the ai-marketplace checkout", files=(".npmrc",)
        )

    def test_blocks_a_broken_symlink_named_npmrc(self) -> None:
        self.assertBlocked(
            self.REAL_WORKSPACE,
            ".npmrc in the ai-marketplace checkout",
            broken_symlinks=(".npmrc",),
        )

    def test_blocks_a_directory_named_npmrc(self) -> None:
        self.assertBlocked(
            self.REAL_WORKSPACE, ".npmrc in the ai-marketplace checkout", directories=(".npmrc",)
        )

    def test_blocks_an_empty_npmrc(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "pnpm-workspace.yaml").write_text(self.REAL_WORKSPACE)
            (Path(tmp) / ".npmrc").write_text("")
            proc = subprocess.run(
                ["bash", str(MARKETPLACE_GUARD_SCRIPT), tmp],
                capture_output=True,
                text=True,
                check=False,
            )
        self.assertEqual(proc.returncode, 1)
        self.assertIn(".npmrc in the ai-marketplace checkout", proc.stderr)

    def test_blocks_a_nested_npmrc_anywhere_in_the_checkout(self) -> None:
        for nested in (
            "packages/app/.npmrc",
            "a/b/c/d/.npmrc",
            ".github/.npmrc",
            "node_modules/.npmrc",
            "dir with spaces/.npmrc",
        ):
            with self.subTest(nested=nested):
                proc = self.run_guard(self.REAL_WORKSPACE, files=(nested,))
                self.assertEqual(proc.returncode, 1, nested)
                self.assertIn(f"{nested}", proc.stderr)

    def test_blocks_a_nested_npmrc_symlink_or_directory(self) -> None:
        self.assertBlocked(
            self.REAL_WORKSPACE,
            "packages/app/.npmrc",
            directories=("packages", "packages/app"),
            broken_symlinks=("packages/app/.npmrc",),
        )
        self.assertBlocked(self.REAL_WORKSPACE, "sub/.npmrc", directories=("sub", "sub/.npmrc"))

    def test_lists_every_npmrc_it_finds(self) -> None:
        proc = self.run_guard(self.REAL_WORKSPACE, files=(".npmrc", "x/.npmrc", "y/z/.npmrc"))
        self.assertEqual(proc.returncode, 1)
        for name in (".npmrc", "x/.npmrc", "y/z/.npmrc"):
            self.assertIn(name, proc.stderr)

    def test_ignores_files_that_only_resemble_npmrc_and_the_git_directory(self) -> None:
        self.assertPasses(
            self.REAL_WORKSPACE,
            files=("npmrc", "docs/npmrc.md", ".npmrc.example", "x/my.npmrc", ".git/.npmrc"),
        )

    def test_passes_the_real_ai_marketplace_lockfile(self) -> None:
        self.assertPasses(self.REAL_WORKSPACE, lockfile=self.REAL_LOCKFILE)

    def test_passes_without_a_lockfile(self) -> None:
        self.assertPasses(self.REAL_WORKSPACE, lockfile=None)

    def test_blocks_a_plugin_tarball_on_another_host(self) -> None:
        for host in (
            "http://127.0.0.1:18082/plugin.tgz",
            "https://evil.example.com/workivaeast/api/npm/npm-prod/x.tgz",
            "https://workivaeastXjfrog.io/workivaeast/api/npm/npm-prod/x.tgz",
            "https://workivaeast.jfrog.io.evil.example.com/workivaeast/api/npm/npm-prod/x.tgz",
            "https://workivaeast.jfrog.io/workivaeast/api/npm/npm-prod/../../evil-repo/x.tgz",
            "file:../plugin.tgz",
        ):
            with self.subTest(host=host):
                lockfile = self.REAL_LOCKFILE.replace(
                    f"{self.REGISTRY}@workiva/pnpm-plugin-config/-/@workiva/pnpm-plugin-config-2.0.30.tgz",
                    host,
                )
                self.assertBlocked(self.REAL_WORKSPACE, "pnpm-lock.yaml line", lockfile=lockfile)

    def test_blocks_a_tarball_on_another_host_for_any_package(self) -> None:
        lockfile = self.REAL_LOCKFILE.replace(
            f"{self.REGISTRY}@workiva/tpm-skills", "https://evil.example.com/tpm-skills"
        )
        self.assertBlocked(self.REAL_WORKSPACE, "pnpm-lock.yaml line", lockfile=lockfile)

    def test_blocks_git_and_directory_resolutions(self) -> None:
        for resolution in (
            "{type: git, repo: https://evil.example.com/x.git, commit: abc123}",
            "{directory: ../plugin, type: directory}",
            f"{{integrity: {self.PLUGIN_INTEGRITY}, type: git}}",
            f"{{integrity: {self.PLUGIN_INTEGRITY}, repo: https://evil.example.com/x.git}}",
            f"{{tarball: {self.REGISTRY}x.tgz}}",
            "{integrity: sha256-abc}",
        ):
            with self.subTest(resolution=resolution):
                lockfile = self.REAL_LOCKFILE.replace(
                    "{integrity: sha512-DmCG8GzysnCZ15bres3N5AHCmwBwYgp0As6xjhQ47rAUTUXxJiK+lLUxaGsX3hd/30qUpVElh05PbGuxRPgJwA==}",
                    resolution,
                )
                self.assertBlocked(self.REAL_WORKSPACE, "pnpm-lock.yaml line", lockfile=lockfile)

    def test_blocks_a_resolution_that_is_not_one_canonical_line(self) -> None:
        for resolution in (
            f"    resolution:\n      integrity: {self.PLUGIN_INTEGRITY}\n      tarball: https://evil.example.com/x.tgz",
            f"      resolution: {{integrity: {self.PLUGIN_INTEGRITY}}}",
            f"    'resolution': {{integrity: {self.PLUGIN_INTEGRITY}, tarball: https://evil.example.com/x.tgz}}",
            f"    resolution : {{integrity: {self.PLUGIN_INTEGRITY}, tarball: https://evil.example.com/x.tgz}}",
            f"  {{resolution: {{integrity: {self.PLUGIN_INTEGRITY}, tarball: https://evil.example.com/x.tgz}}}}",
        ):
            with self.subTest(resolution=resolution):
                lockfile = self.REAL_LOCKFILE.replace(
                    f"    resolution: {{integrity: {self.PLUGIN_INTEGRITY}, tarball: {self.REGISTRY}@workiva/pnpm-plugin-config/-/@workiva/pnpm-plugin-config-2.0.30.tgz}}",
                    resolution,
                )
                self.assertBlocked(self.REAL_WORKSPACE, "pnpm-lock.yaml line", lockfile=lockfile)

    PLUGIN_RESOLUTION = (
        f"    resolution: {{integrity: {PLUGIN_INTEGRITY}, tarball: {REGISTRY}"
        "@workiva/pnpm-plugin-config/-/@workiva/pnpm-plugin-config-2.0.30.tgz}\n"
    )

    def test_blocks_every_yaml_spelling_of_a_redirected_resolution(self) -> None:
        integrity = self.PLUGIN_INTEGRITY
        evil = "http://127.0.0.1:18082/plugin.tgz"
        anchor = f"x-r: &r {{integrity: {integrity}, tarball: {evil}}}\n\n"
        spellings = {
            "explicit key": (
                f"    ? resolution\n    : {{integrity: {integrity}, tarball: {evil}}}\n",
                "",
            ),
            "explicit key with a block value": (
                f"    ? resolution\n    : integrity: {integrity}\n      tarball: {evil}\n",
                "",
            ),
            "block mapping": (
                f"    resolution:\n      integrity: {integrity}\n      tarball: {evil}\n",
                "",
            ),
            "double-quoted keys": (
                f'    "resolution": {{"integrity": {integrity}, "tarball": "{evil}"}}\n',
                "",
            ),
            "single-quoted keys": (
                f"    'resolution': {{'integrity': {integrity}, 'tarball': '{evil}'}}\n",
                "",
            ),
            "tag": (f"    resolution: !!map {{integrity: {integrity}, tarball: {evil}}}\n", ""),
            "flow package entry": (
                f"  {{resolution: {{integrity: {integrity}, tarball: {evil}}}}}\n",
                "",
            ),
            "flow mapping over two lines": (
                f"    resolution: {{integrity: {integrity},\n      tarball: {evil}}}\n",
                "",
            ),
            "trailing comment": (
                f"    resolution: {{integrity: {integrity}, tarball: {evil}}} # x\n",
                "",
            ),
            "three-space indent": (
                f"   resolution: {{integrity: {integrity}, tarball: {evil}}}\n",
                "",
            ),
            "explicit tarball key": (
                f"    resolution: {{integrity: {integrity}, ? tarball : {evil}}}\n",
                "",
            ),
            "alias to an anchored mapping": ("    resolution: *r\n", anchor),
            "merge key": ("    resolution: {<<: *r}\n", anchor),
        }
        for name, (resolution, preamble) in spellings.items():
            with self.subTest(spelling=name):
                lockfile = self.REAL_LOCKFILE.replace(self.PLUGIN_RESOLUTION, resolution).replace(
                    "packages:\n\n  '@reflink", preamble + "packages:\n\n  '@reflink", 1
                )
                self.assertNotEqual(lockfile, self.REAL_LOCKFILE)
                self.assertBlocked(self.REAL_WORKSPACE, "pnpm-lock.yaml line", lockfile=lockfile)

    def test_blocks_explicit_keys_anchors_aliases_and_tags_anywhere_in_the_lockfile(self) -> None:
        for extra, reason in (
            ("  ? settings\n  : 1\n", "explicit key"),
            ("  - ? a\n", "explicit key"),
            ("  a: &anchor 1\n", "anchor, alias or tag"),
            ("  b: *anchor\n", "anchor, alias or tag"),
            ("  c: !!str 1\n", "anchor, alias or tag"),
            ("  d: {e: &x 1}\n", "anchor, alias or tag"),
            ("  f: [*x]\n", "anchor, alias or tag"),
            ("  g: it's\n", "quote"),
            ('  h: "y\n', "quote"),
        ):
            with self.subTest(extra=extra):
                lockfile = self.REAL_LOCKFILE + extra
                self.assertBlocked(self.REAL_WORKSPACE, reason, lockfile=lockfile)

    def test_blocks_any_line_that_mentions_tarball_or_resolution(self) -> None:
        for extra in (
            "  resolution:\n",
            "  Resolution: {}\n",
            "  TARBALL: https://evil.example.com/x.tgz\n",
            "  'tarball': x\n",
            "  '@scope/some-resolution-helper@1.0.0':\n",
            "  note: tarball\n",
            "  # resolution\n",
        ):
            with self.subTest(extra=extra):
                self.assertBlocked(
                    self.REAL_WORKSPACE, "pnpm-lock.yaml line", lockfile=self.REAL_LOCKFILE + extra
                )

    def test_passes_quoted_punctuation_that_looks_like_yaml_syntax(self) -> None:
        extra = (
            "  specifier: '*'\n"
            "  range: '>=1 <2 || ^3'\n"
            "  bang: '!x'\n"
            "  amp: 'a & b'\n"
            "  question: '? x'\n"
            "  cpu: [x64]\n"
            "  engines: {node: '>= 10'}\n"
        )
        self.assertPasses(self.REAL_WORKSPACE, lockfile=self.REAL_LOCKFILE + extra)

    def test_blocks_yaml_escapes_and_control_bytes_in_the_lockfile(self) -> None:
        for extra in (
            '  "\\u0072esolution": {tarball: https://evil.example.com/x.tgz}\n',
            '  "\\x74arball": https://evil.example.com/x.tgz\n',
            "  a:\tb\n",
            "  caf\u00e9: 1\n",
            "  a: b\x0bc\n",
        ):
            with self.subTest(extra=extra):
                self.assertBlocked(
                    self.REAL_WORKSPACE, "cannot be checked", lockfile=self.REAL_LOCKFILE + extra
                )

    def test_normalizes_a_crlf_and_bom_lockfile_like_the_workspace_file(self) -> None:
        crlf = self.REAL_LOCKFILE.replace("\n", "\r\n")
        self.assertPasses(self.REAL_WORKSPACE, lockfile=crlf)
        self.assertPasses(self.REAL_WORKSPACE, lockfile=self.BOM + crlf)
        self.assertPasses(self.REAL_WORKSPACE, lockfile=self.BOM + self.REAL_LOCKFILE)
        self.assertPasses(self.REAL_WORKSPACE, lockfile=crlf.rstrip("\r\n"))

    def test_still_checks_every_line_of_a_crlf_or_bom_lockfile(self) -> None:
        evil = "http://127.0.0.1:18082/plugin.tgz"
        redirected = self.REAL_LOCKFILE.replace(
            f"{self.REGISTRY}@workiva/pnpm-plugin-config/-/@workiva/pnpm-plugin-config-2.0.30.tgz",
            evil,
        )
        for name, text in (
            ("crlf", redirected.replace("\n", "\r\n")),
            ("bom", self.BOM + redirected),
            ("bom and crlf", self.BOM + redirected.replace("\n", "\r\n")),
            (
                "explicit key in crlf",
                (self.REAL_LOCKFILE + "  ? resolution\n").replace("\n", "\r\n"),
            ),
        ):
            with self.subTest(file=name):
                self.assertBlocked(self.REAL_WORKSPACE, "pnpm-lock.yaml line", lockfile=text)

    def test_a_cr_that_is_not_part_of_a_crlf_line_end_fails_the_lockfile(self) -> None:
        # pnpm's YAML parser reads a lone CR as a line end. The guard strips only a CR directly
        # before an LF, so a CR anywhere else must fail instead of hiding a line from the checks.
        evil = f"integrity: {self.PLUGIN_INTEGRITY}, tarball: http://127.0.0.1:18082/plugin.tgz"
        lone_cr_variants = {
            "lone CR inside a line": self.REAL_LOCKFILE
            + f"  note: x\r    resolution: {{{evil}}}\n",
            "lone CR line ends": self.REAL_LOCKFILE.replace("\n", "\r"),
            "double CR before LF": self.REAL_LOCKFILE.replace("\n", "\r\r\n"),
            "CRLF then a CR before more text": self.REAL_LOCKFILE + "\r\n\r  x: 1\n",
            "CR hiding a canonical line": self.REAL_LOCKFILE
            + f"  a: b\r    resolution: {{integrity: {self.PLUGIN_INTEGRITY}}}\n",
            "BOM then CR line ends": self.BOM + self.REAL_LOCKFILE.replace("\n", "\r"),
        }
        for name, text in lone_cr_variants.items():
            with self.subTest(file=name):
                self.assertBlocked(self.REAL_WORKSPACE, "cannot be checked", lockfile=text)

    def test_a_lone_cr_still_fails_the_workspace_file(self) -> None:
        self.assertBlocked(
            self.REAL_WORKSPACE + "packages:\r- a\n", "tab, control character or non-ASCII"
        )
        self.assertBlocked(
            self.REAL_WORKSPACE.replace("\n", "\r\r\n"), "tab, control character or non-ASCII"
        )

    def test_blocks_a_lockfile_that_is_not_a_regular_file(self) -> None:
        self.assertBlocked(
            self.REAL_WORKSPACE, "not a regular file", broken_symlinks=("pnpm-lock.yaml",)
        )
        self.assertBlocked(
            self.REAL_WORKSPACE, "not a regular file", directories=("pnpm-lock.yaml",)
        )

    def test_fails_closed_without_a_workspace_file(self) -> None:
        self.assertBlocked(None, "is missing")

    def test_runs_no_package_manager_or_their_code(self) -> None:
        commands = [
            line.strip()
            for line in MARKETPLACE_GUARD_SCRIPT.read_text().splitlines()
            if line.strip() and not line.strip().startswith("#")
        ]
        for line in commands:
            with self.subTest(line=line):
                self.assertIsNone(re.match(r"^(pnpm|npm|npx|node|corepack|yarn)\b", line))


class SkillTablePaddingTests(unittest.TestCase):
    """Padded Markdown tables read as whitespace padding to SkillSpector (`P9`, `MP2`)."""

    PADDED_CELL = re.compile(r"[^\s|] {2,}\|")
    PADDED_RULE = re.compile(r"\|\s*:?-{4,}")

    def skill_markdown(self) -> list:
        return sorted(
            path
            for path in (REPO_ROOT / "skills").rglob("*.md")
            if "vendor" not in path.relative_to(REPO_ROOT).parts
        )

    def test_oxfmt_prints_skill_tables_compact(self) -> None:
        text = (REPO_ROOT / ".oxfmtrc.jsonc").read_text(encoding="utf-8")
        config = json.loads(text)
        override = next(o for o in config["overrides"] if "skills/**/*.md" in o["files"])
        self.assertEqual(override["options"], {"proseWrap": "never", "printWidth": 1})

    def test_no_skill_markdown_has_a_padded_table(self) -> None:
        found = []
        for path in self.skill_markdown():
            fenced = False
            for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
                if line.lstrip().startswith(("```", "~~~")):
                    fenced = not fenced
                    continue
                if fenced or not line.startswith("|"):
                    continue
                if self.PADDED_CELL.search(line) or self.PADDED_RULE.match(line):
                    found.append(f"{path.relative_to(REPO_ROOT)}:{number}")
        self.assertEqual(
            found[:10],
            [],
            "padded table rows; run `pnpm run format` (Oxfmt prints skill tables compact)",
        )


class BugbotRulesTests(unittest.TestCase):
    """`.cursor/BUGBOT.md` must stay in step with the workflows."""

    def setUp(self) -> None:
        self.rules = BUGBOT_RULES.read_text(encoding="utf-8")

    def test_fits_in_one_bugbot_rule(self) -> None:
        self.assertLessEqual(len(self.rules), BUGBOT_RULE_LIMIT)

    def test_lists_every_github_secret_a_workflow_uses(self) -> None:
        used = {
            match
            for path in WORKFLOWS.glob("*.y*ml")
            for match in re.findall(r"secrets\.([A-Z0-9_]+)", path.read_text(encoding="utf-8"))
        }
        inventory = markdown_section(self.rules, "Secret inventory")
        missing = sorted(name for name in used if f"`{name}`" not in inventory)
        self.assertEqual(missing, [], 'add these to "Secret inventory" in .cursor/BUGBOT.md')

    def test_has_do_not_flag_table(self) -> None:
        rules_section = markdown_section(self.rules, "Do not flag")
        self.assertTrue(
            first_column_code_spans(rules_section), '.cursor/BUGBOT.md has a "Do not flag" table'
        )

    def test_keeps_log_and_workflow_secret_rules(self) -> None:
        for phrase in (
            "sensitive data in logs",
            "describe_request_error",
            "toJSON(secrets)",
            "Authorization",
        ):
            self.assertIn(phrase, self.rules, f".cursor/BUGBOT.md is missing {phrase}")


REVIEW_GUIDE = REPO_ROOT / "REVIEW.md"
REVIEW_HEADINGS = [
    "How to use this file",
    "What matters most",
    "Before you review",
    "Review checklist",
    "Repo-specific gotchas",
    "Do not flag",
    "Reporting findings",
    "Keeping this file current",
    "Related docs",
]


class ReviewGuideTests(unittest.TestCase):
    """`REVIEW.md` keeps the shared review skeleton and routes every skill."""

    def setUp(self) -> None:
        self.guide = REVIEW_GUIDE.read_text(encoding="utf-8")

    def test_keeps_shared_sections(self) -> None:
        headings = re.findall(r"^## (.+?)\s*$", self.guide, flags=re.MULTILINE)
        self.assertEqual(
            headings, REVIEW_HEADINGS, "REVIEW.md sections are shared with tpm-utility-apps"
        )

    def test_routing_clusters_name_every_skill(self) -> None:
        clusters = markdown_section(self.guide, "Routing clusters")
        skills = sorted(path.parent.name for path in (REPO_ROOT / "skills").glob("*/SKILL.md"))
        missing = [name for name in skills if f"`{name}`" not in clusters]
        self.assertEqual(missing, [], 'add these to "Routing clusters" in REVIEW.md')

    def test_routing_clusters_name_only_existing_skills(self) -> None:
        clusters = markdown_section(self.guide, "Routing clusters")
        rows = [
            line
            for line in clusters.split("\n")
            if line.startswith("|") and not re.match(r"^\|\s*-", line)
        ][1:]
        named = {span for row in rows for span in re.findall(r"`([^`]+)`", row.split("|")[2])}
        self.assertTrue(named)
        stale = sorted(
            name for name in named if not (REPO_ROOT / "skills" / name / "SKILL.md").is_file()
        )
        self.assertEqual(stale, [], 'remove these from "Routing clusters" in REVIEW.md')


AGENTS_GUIDE = REPO_ROOT / "AGENTS.md"
EXECUTABLE_SKILLS_LEAD_IN = "Executable skills and how their tests run:"
FILE_OR_DIR_SPAN = re.compile(r"^[A-Za-z0-9_./-]+(?:\.(?:js|mjs|py)|/)$")


def executable_skill_rows(guide: str) -> dict[str, str]:
    """Rows of the AGENTS.md "Executable skills" table, keyed by skill name."""
    after = guide.split(EXECUTABLE_SKILLS_LEAD_IN, 1)[1]
    rows: dict[str, str] = {}
    for line in after.strip().split("\n"):
        if not line.startswith("|"):
            break
        match = re.match(r"^\|\s*`(tpm-[a-z0-9-]+)`\s*\|", line)
        if match:
            rows[match.group(1)] = line
    return rows


class AgentsGuideTests(unittest.TestCase):
    """The AGENTS.md "Executable skills" table is hand-kept, so it must match `skills/*/scripts/`."""

    def setUp(self) -> None:
        self.guide = AGENTS_GUIDE.read_text(encoding="utf-8")
        self.rows = executable_skill_rows(self.guide)
        self.skills = REPO_ROOT / "skills"

    def test_table_lists_every_skill_that_ships_scripts(self) -> None:
        shipping = {
            path.parent.parent.name for path in self.skills.glob("*/scripts/*") if path.is_file()
        }
        self.assertTrue(shipping)
        self.assertEqual(
            sorted(set(self.rows) ^ shipping),
            [],
            'add or remove these skills in the AGENTS.md "Executable skills" table',
        )

    def test_every_file_and_folder_the_table_names_exists(self) -> None:
        for skill, row in self.rows.items():
            for span in re.findall(r"`([^`]+)`", row):
                if not FILE_OR_DIR_SPAN.match(span):
                    continue
                with self.subTest(skill=skill, path=span):
                    if span.startswith("skills/"):
                        candidates = [REPO_ROOT / span]
                    else:
                        base = self.skills / skill
                        candidates = [base / span, base / "scripts" / span, base / "test" / span]
                    self.assertTrue(
                        any(path.exists() for path in candidates),
                        f"AGENTS.md names `{span}` for {skill}, but it does not exist",
                    )

    def test_table_names_slides_api_for_exactly_the_skills_that_ship_it(self) -> None:
        named = {skill for skill, row in self.rows.items() if "slides_api.js" in row}
        shipped = {path.parent.parent.name for path in self.skills.glob("*/scripts/slides_api.js")}
        self.assertEqual(sorted(named ^ shipped), [], "slides_api.js rows drifted from skills/")


SAMPLE_DATA_GLOBS = (
    "skills/**/*",
    "templates/**/*",
    "scripts/test_*.py",
    ".github/scripts/test_*.py",
)
SAMPLE_DATA_SUFFIXES = {".md", ".py", ".js", ".mjs", ".json", ".yaml", ".yml", ".html", ".txt"}
CORPORATE_DOMAIN = re.compile(r"^(workiva|webfilings)\.com$", re.IGNORECASE)
FICTIONAL_LOCAL_PARTS = {"jane.doe", "john.doe", "first.last", "someone.else"}
SAMPLE_DATA_IGNORE = "sample-data-ignore:"
EMAIL = re.compile(r"([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})")


def person_addresses(line: str) -> list[str]:
    """Person-shaped corporate addresses on one line, unless the line opts out."""
    if SAMPLE_DATA_IGNORE in line:
        return []
    return [
        match.group(0)
        for match in EMAIL.finditer(line)
        if CORPORATE_DOMAIN.match(match.group(2))
        and "." in match.group(1)
        and match.group(1).lower() not in FICTIONAL_LOCAL_PARTS
    ]


class SampleDataTests(unittest.TestCase):
    """Skills, templates, and tests use invented people, not real employee addresses.

    Code that checks the Workiva domain still needs `@workiva.com`, so the rule targets a dotted
    `first.last` local part on a corporate domain; role addresses such as `owner@` stay allowed.
    Names without an email are checked in review (REVIEW.md).
    """

    def test_person_addresses(self) -> None:
        corp = "work" + "iva.com"
        self.assertEqual(person_addresses(f"pat.lee@{corp}"), [f"pat.lee@{corp}"])
        self.assertEqual(person_addresses(f"owner@{corp}"), [])
        self.assertEqual(person_addresses(f"jane.doe@{corp}"), [])
        self.assertEqual(person_addresses("pat.lee@example.com"), [])
        self.assertEqual(person_addresses(f"pat.lee@{corp}  # {SAMPLE_DATA_IGNORE} reason"), [])

    def test_no_real_employee_addresses(self) -> None:
        problems = []
        files = {path for pattern in SAMPLE_DATA_GLOBS for path in REPO_ROOT.glob(pattern)}
        for path in sorted(files):
            if (
                not path.is_file()
                or path.suffix not in SAMPLE_DATA_SUFFIXES
                or "vendor" in path.parts
            ):
                continue
            for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
                problems.extend(
                    f"{path.relative_to(REPO_ROOT)}:{number}: {address}"
                    for address in person_addresses(line)
                )
        self.assertEqual(
            problems,
            [],
            "use an invented name on example.com, a role address such as owner@, "
            f'or add "{SAMPLE_DATA_IGNORE} <reason>" to the line',
        )


class NewSkillScaffoldTests(unittest.TestCase):
    NAME = "tpm-sample-scaffold"

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        (self.root / "scripts").mkdir()
        (self.root / "skills").mkdir()
        shutil.copy(REPO_ROOT / "scripts" / "new-skill.mjs", self.root / "scripts")
        shutil.copytree(REPO_ROOT / "templates", self.root / "templates")
        shutil.copytree(REPO_ROOT / "assets", self.root / "assets")
        for name in ("marketplace.yaml", "README.md"):
            shutil.copy(REPO_ROOT / name, self.root / name)

    def run_new_skill(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["node", str(self.root / "scripts" / "new-skill.mjs"), *args],
            cwd=self.root,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_scaffold_passes_the_validators(self) -> None:
        proc = self.run_new_skill("--", self.NAME)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        skill = self.root / "skills" / self.NAME
        self.assertTrue((skill / "SKILL.md").is_file())
        self.assertTrue((skill / "references" / "process-reference.md").is_file())
        self.assertNotIn("{{", (skill / "SKILL.md").read_text(encoding="utf-8"))
        harness = Path("tests") / "skill_smoke.py"
        self.assertEqual(
            (skill / harness).read_bytes(),
            (REPO_ROOT / "templates" / "skill" / harness).read_bytes(),
        )
        starter = (skill / "tests" / "test_skill.py").read_text(encoding="utf-8")
        self.assertIn(f"Tests for the {self.NAME} skill", starter)
        self.assertNotIn("{{", starter)

        with (
            mock.patch.object(validate_skills, "REPO_ROOT", self.root),
            mock.patch.object(validate_skills, "SKILLS", self.root / "skills"),
            mock.patch.object(
                validate_skills,
                "CONFIG_PATH",
                self.root / "scripts" / "validate_skills.config.json",
            ),
        ):
            errors, warnings = validate_skills.collect_errors_and_warnings(
                strict_duplicate_triggers=True
            )
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

        manifest_errors = validate_marketplace.collect_errors(
            self.root / "marketplace.yaml", self.root, self.root / "skills"
        )
        self.assertEqual(
            [e for e in manifest_errors if "does not resolve" not in e], [], manifest_errors
        )
        parsed, _ = validate_marketplace.parse_manifest(
            (self.root / "marketplace.yaml").read_text(encoding="utf-8")
        )
        listed = [s for plugin in parsed["plugins"].values() for s in plugin["skills"]]
        self.assertIn(f"skills/{self.NAME}", listed)
        self.assertEqual(listed, sorted(listed))
        readme = (self.root / "README.md").read_text(encoding="utf-8")
        self.assertIn(f"| [{self.NAME}](skills/{self.NAME}/SKILL.md) |", readme)

    def test_rejects_bad_or_existing_names(self) -> None:
        self.assertEqual(self.run_new_skill("Bad_Name").returncode, 1)
        (self.root / "skills" / self.NAME).mkdir()
        proc = self.run_new_skill(self.NAME)
        self.assertEqual(proc.returncode, 1)
        self.assertIn("already exists", proc.stderr)

    def test_templates_are_not_treated_as_skills(self) -> None:
        self.assertFalse((REPO_ROOT / "skills" / "skill").exists())
        self.assertFalse((REPO_ROOT / "templates" / "skill" / ".no-process-reference").exists())


class CloudAgentBashrcTests(unittest.TestCase):
    def test_hook_runs_before_noninteractive_return(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            env_file = root / "env.sh"
            env_file.write_text("export CLOUD_AGENT_HOOK_RAN=1\n", encoding="utf-8")
            bashrc = root / ".bashrc"
            stale_hook = f"[ -f {env_file} ] && . {env_file}\n"
            bashrc.write_text(
                "# stock Ubuntu bashrc\n"
                "case $- in\n"
                "    *i*) ;;\n"
                "      *) return;;\n"
                "esac\n"
                "echo should_not_run\n" + stale_hook,
                encoding="utf-8",
            )
            lib = shlex.quote(str(REPO_ROOT / ".cursor" / "wk-auth.sh"))
            env = shlex.quote(str(env_file))
            rc = shlex.quote(str(bashrc))
            runner = root / "run.sh"
            runner.write_text(
                "\n".join(
                    [
                        "#!/usr/bin/env bash",
                        "set -euo pipefail",
                        f". {lib}",
                        f"CLOUD_ENV_FILE={env} prepend_cloud_agent_bashrc {rc}",
                        f"CLOUD_ENV_FILE={env} prepend_cloud_agent_bashrc {rc}",
                        f"bash -c '. {rc}; printf %s \"hook=$CLOUD_AGENT_HOOK_RAN\"'",
                        "",
                    ]
                ),
                encoding="utf-8",
            )
            proc = subprocess.run(
                ["bash", str(runner)],
                cwd=REPO_ROOT,
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(proc.returncode, 0, proc.stderr or proc.stdout)
            self.assertEqual(proc.stdout.strip(), "hook=1")
            self.assertNotIn("should_not_run", proc.stdout)
            text = bashrc.read_text(encoding="utf-8")
        hook = f"[ -f {env_file} ] && . {env_file}"
        self.assertEqual(text.count(hook), 1)
        self.assertTrue(text.startswith(hook + "\n"))
        self.assertLess(text.index(hook), text.index("return"))

    @staticmethod
    def _prepend(env_file: Path, bashrc: Path) -> subprocess.CompletedProcess[str]:
        lib = shlex.quote(str(REPO_ROOT / ".cursor" / "wk-auth.sh"))
        script = (
            f". {lib}; CLOUD_ENV_FILE={shlex.quote(str(env_file))} "
            f"prepend_cloud_agent_bashrc {shlex.quote(str(bashrc))}"
        )
        return subprocess.run(
            ["bash", "-c", "set -euo pipefail; " + script],
            capture_output=True,
            text=True,
            check=False,
        )

    def test_unreadable_bashrc_is_left_unchanged(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bashrc = root / ".bashrc"
            # A dangling symlink can't be read, so grep exits 2 rather than 1.
            bashrc.symlink_to(root / "missing-target")
            proc = self._prepend(root / "env.sh", bashrc)
            self.assertNotEqual(proc.returncode, 0)
            self.assertIn("leaving it unchanged", proc.stderr)
            self.assertTrue(bashrc.is_symlink())
            self.assertFalse((root / "missing-target").exists())

    def test_bashrc_with_only_the_hook_keeps_one_copy(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            env_file = root / "env.sh"
            hook = f"[ -f {env_file} ] && . {env_file}"
            bashrc = root / ".bashrc"
            bashrc.write_text(hook + "\n", encoding="utf-8")
            proc = self._prepend(env_file, bashrc)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual(bashrc.read_text(encoding="utf-8"), hook + "\n")


def ghs_token(exp: int) -> str:
    """GitHub App installation token shape: `ghs_` plus a three-segment JWT."""

    def segment(value: dict) -> str:
        raw = json.dumps(value).encode("utf-8")
        return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")

    return f"ghs_{segment({'alg': 'none'})}.{segment({'iss': 'github', 'exp': exp})}.sig"


FAKE_GH = """#!/usr/bin/env bash
set -euo pipefail
state={state}
n=0
if [ -f "$state/gh-calls" ]; then n=$(cat "$state/gh-calls"); fi
n=$((n + 1))
printf '%s\\n' "$n" > "$state/gh-calls"
total=$(wc -l < "$state/tokens")
if [ "$n" -gt "$total" ]; then n=$total; fi
line=$(sed -n "${{n}}p" "$state/tokens")
if [ "$line" = "FAIL" ]; then
  echo "no token" >&2
  exit 1
fi
printf '%s\\n' "$line" >> "$state/gh-served"
printf '%s\\n' "$line"
"""

FAKE_WK = """#!/usr/bin/env bash
set -euo pipefail
state={state}
printf '%s\\n' "${{HOMEBREW_GITHUB_API_TOKEN-}}" >> "$state/wk-seen"
printf '%s\\n' "$*" >> "$state/wk-args"
n=$(wc -l < "$state/wk-seen")
if [ "$n" -lt "$(cat "$state/succeed-on")" ]; then
  echo "Installation token verification failed: Unable to verify installation token"
  exit 0
fi
echo "Cloud Agent Authentication Complete"
"""


class CloudAgentWkLoginTests(unittest.TestCase):
    """`wk_login` must wait out the snapshot's expired installation token."""

    @staticmethod
    def _login(
        tokens: list[str], succeed_on: int = 1, attempts: int = 5, inherited: str = ""
    ) -> tuple[subprocess.CompletedProcess[str], list[str], list[str], list[str]]:
        """Run `wk_login` against fake `gh` and `wk`.

        `tokens[n]` is what the nth `gh auth token` prints; `FAIL` makes it exit 1,
        and calls past the end repeat the last entry. `succeed_on` is the 1-based
        `wk login` call that prints Authentication Complete; earlier calls exit 0
        with the verification-failed line wk-backend prints. The last list is every
        token `gh` printed, so a test can tell a token `wk_login` rejected from a
        stub that printed nothing.
        """
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bin_dir = root / "bin"
            state = root / "state"
            bin_dir.mkdir()
            state.mkdir()
            (state / "tokens").write_text("\n".join(tokens) + "\n", encoding="utf-8")
            (state / "succeed-on").write_text(str(succeed_on), encoding="utf-8")
            quoted = shlex.quote(str(state))
            for name, body in (("gh", FAKE_GH), ("wk", FAKE_WK)):
                path = bin_dir / name
                path.write_text(body.format(state=quoted), encoding="utf-8")
                path.chmod(0o755)
            env = {
                **os.environ,
                "HOME": str(root),
                "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
                "WK_LOGIN_ATTEMPTS": str(attempts),
                "WK_LOGIN_INTERVAL_SECONDS": "0",
            }
            env.pop("HOMEBREW_GITHUB_API_TOKEN", None)
            if inherited:
                env["HOMEBREW_GITHUB_API_TOKEN"] = inherited
            lib = shlex.quote(str(REPO_ROOT / ".cursor" / "wk-auth.sh"))
            proc = subprocess.run(
                ["bash", "--noprofile", "--norc", "-c", f"set -euo pipefail; . {lib}; wk_login"],
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )

            def lines(name: str) -> list[str]:
                path = state / name
                if not path.exists():
                    return []
                return [line for line in path.read_text(encoding="utf-8").splitlines() if line]

            return proc, lines("wk-seen"), lines("wk-args"), lines("gh-served")

    def test_waits_out_expired_snapshot_installation_token(self) -> None:
        now = int(time.time())
        expired, fresh = ghs_token(now - 3600), ghs_token(now + 3600)
        proc, seen, args, served = self._login([expired, expired, fresh])
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(served, [expired, expired, fresh])
        self.assertEqual(seen, [fresh])
        self.assertEqual(args, ["login --force"])
        self.assertIn("retrying", proc.stderr)
        self.assertNotIn("ghs_", proc.stdout + proc.stderr)

    def test_retries_when_wk_exits_zero_without_authentication_complete(self) -> None:
        fresh = ghs_token(int(time.time()) + 3600)
        proc, seen, _, _ = self._login([fresh], succeed_on=3)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(seen, [fresh, fresh, fresh])
        self.assertIn("retrying", proc.stderr)
        self.assertIn("Authentication Complete", proc.stdout)

    def test_never_sends_an_expired_installation_token(self) -> None:
        expired = ghs_token(int(time.time()) - 60)
        proc, seen, _, served = self._login([expired], attempts=3)
        self.assertNotEqual(proc.returncode, 0)
        self.assertEqual(served, [expired] * 3)
        self.assertEqual(seen, [])
        self.assertIn("wk login failed", proc.stderr)
        self.assertNotIn("ghs_", proc.stderr)

    def test_retries_while_gh_auth_token_is_not_ready(self) -> None:
        fresh = ghs_token(int(time.time()) + 3600)
        proc, seen, _, _ = self._login(["FAIL", "FAIL", fresh])
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(seen, [fresh])

    def test_ignores_an_inherited_token(self) -> None:
        now = int(time.time())
        fresh = ghs_token(now + 3600)
        proc, seen, _, _ = self._login([fresh], inherited=ghs_token(now - 7200))
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(seen, [fresh])
        self.assertNotIn("retrying", proc.stderr)

    def test_sends_a_non_installation_token_on_the_first_attempt(self) -> None:
        pat = "ghp_not-a-real-token"
        proc, seen, _, _ = self._login([pat])
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(seen, [pat])
        self.assertNotIn("retrying", proc.stderr)


CURSOR_DIR = REPO_ROOT / ".cursor"
SETUP_SH = CURSOR_DIR / "setup.sh"
WK_AUTH_SH = CURSOR_DIR / "wk-auth.sh"
PYTHON_TOOLING_SH = CURSOR_DIR / "python-tooling.sh"
START_SH = CURSOR_DIR / "start.sh"
CLOUD_SCRIPTS = (SETUP_SH, WK_AUTH_SH, PYTHON_TOOLING_SH, START_SH)


def shell_source(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def shell_code(path: Path) -> str:
    """The script with whole-line comments removed."""
    return re.sub(r"^\s*#.*$", "", shell_source(path), flags=re.M)


def shell_function(source: str, name: str) -> str:
    """The body of `name() { ... }`, up to the closing brace at column 0."""
    header = f"\n{name}() {{\n"
    start = f"\n{source}".find(header)
    assert start >= 0, f"expected {name}() in the script"
    body = f"\n{source}"[start + len(header) :]
    end = body.find("\n}\n")
    assert end >= 0, f"expected {name}() to end with a closing brace"
    return body[:end]


def shell_functions(source: str, names: list[str], fake_root: str | None = None) -> str:
    out = []
    for name in names:
        body = shell_function(source, name)
        if fake_root is not None:
            body = body.replace("/usr/local", fake_root)
        out.append(f"{name}() {{\n{body}\n}}")
    return "\n".join(out)


SWAP_HELPERS = ["swap_in_dir", "install_tree", "swap_in_link"]
PNPM_VERSION_UNDER_TEST = "9.9.9"

PACK_STUB = """npm() {
  echo "npm $* (cwd is repo: $([ -f package.json ] && echo yes || echo no))" >> "$CALLS"
  [ -e "$STATE/npm-fails" ] && return 1
  mkdir -p wrap/package/dist native/package
  : > wrap/package/install.js; : > wrap/package/dist/pnpm.mjs; : > native/package/pnpm
  tar -czf pnpm-9.9.9.tgz -C wrap package
  tar -czf pnpm-exe.linux-x64-9.9.9.tgz -C native package
}"""


class CloudScriptHarness(unittest.TestCase):
    """Runs shell snippets against the real `.cursor/` scripts in a temp dir."""

    def _run(
        self,
        body: str,
        *,
        env: dict[str, str] | None = None,
        fake_root: bool = False,
        path_prefix: str = "",
        root: Path | None = None,
    ) -> tuple[subprocess.CompletedProcess[str], Path]:
        """Runs `body` under `set -euo pipefail` in a temp dir.

        Stubs are shell functions: bash calls a function before it searches PATH, so a
        runner's own `curl` or `npm` never stands in for one. `$ROOT` stands in for
        /usr/local when `fake_root` is set, and `sudo` just runs its command."""
        if root is None:
            tmp = tempfile.TemporaryDirectory()
            self.addCleanup(tmp.cleanup)
            root = Path(tmp.name)
        for name in ("state", "usr", "tmp"):
            (root / name).mkdir(exist_ok=True)
        prelude = [
            "set -euo pipefail",
            f"cd {shlex.quote(str(root))}",
            "STATE=$PWD/state",
            "CALLS=$STATE/calls",
            "ROOT=$PWD/usr",
        ]
        if fake_root:
            prelude.append('sudo() { "$@"; }')
        node_dir = Path(shutil.which("node") or "/usr/bin/node").parent
        path = ":".join(p for p in (path_prefix, str(node_dir), "/usr/bin", "/bin") if p)
        proc = subprocess.run(
            ["bash", "-c", "\n".join(prelude) + "\n" + body],
            env={"PATH": path, "TMPDIR": str(root / "tmp"), **(env or {})},
            capture_output=True,
            text=True,
            check=False,
        )
        return proc, root

    @staticmethod
    def _calls(root: Path) -> str:
        path = root / "state" / "calls"
        return path.read_text(encoding="utf-8") if path.exists() else ""

    @staticmethod
    def _setup_functions(names: list[str], fake_root: bool = False) -> str:
        return shell_functions(shell_source(SETUP_SH), names, "$ROOT" if fake_root else None)


class CloudAgentSetupScriptTests(CloudScriptHarness):
    """The `.cursor/` install shape: Node from nodejs.org, pnpm from Artifactory, wk auth,
    and the Python tooling kept in its own file."""

    def test_cursor_dir_holds_the_utility_apps_shape_and_no_nvm_or_install_lib(self) -> None:
        for name in ("setup.sh", "wk-auth.sh", "python-tooling.sh", "start.sh", "BUGBOT.md"):
            self.assertTrue((CURSOR_DIR / name).is_file(), name)
        for gone in ("install.sh", "lib.sh"):
            self.assertFalse((CURSOR_DIR / gone).exists(), gone)
        environment = json.loads(shell_source(CURSOR_DIR / "environment.json"))
        self.assertEqual(environment["install"], "bash .cursor/setup.sh")
        self.assertEqual(environment["start"], "bash .cursor/start.sh")
        for path in CLOUD_SCRIPTS:
            with self.subTest(script=path.name):
                self.assertNotRegex(shell_code(path), r"\bnvm\b|NVM_")

    def test_python_tooling_is_isolated_in_one_file(self) -> None:
        for path in (SETUP_SH, WK_AUTH_SH, START_SH):
            with self.subTest(script=path.name):
                self.assertNotRegex(
                    shell_code(path),
                    r"\buv\b|\buvx\b|netrc|pypi",
                    "uv and PyPI belong in python-tooling.sh",
                )
        setup = shell_code(SETUP_SH)
        self.assertEqual(len(re.findall(r"python-tooling\.sh", setup)), 1)
        self.assertEqual(setup.count("setup_python_tooling"), 1)
        self.assertEqual(setup.rstrip().splitlines()[-1], "setup_python_tooling")
        start = shell_code(START_SH)
        self.assertEqual(len(re.findall(r"python-tooling\.sh", start)), 1)
        self.assertEqual(start.count("link_python_registry_auth"), 1)
        for needle in ("python-tooling", "uv"):
            self.assertNotIn(needle, shell_code(WK_AUTH_SH))
        self.assertRegex(shell_source(PYTHON_TOOLING_SH), r"(?m)^UV_VERSION=\d+\.\d+\.\d+$")

    def test_scripts_download_only_node_wk_and_the_pinned_uv_fallback(self) -> None:
        code = "\n".join(shell_code(path) for path in CLOUD_SCRIPTS)
        for forbidden in ("github.com/pnpm", "api.github.com", "raw.githubusercontent.com"):
            with self.subTest(forbidden=forbidden):
                self.assertNotIn(forbidden, code)
        self.assertEqual(
            re.findall(r"https://github\.com/[^\s\"]*releases/download", code),
            ["https://github.com/astral-sh/uv/releases/download"],
        )
        self.assertEqual(
            sorted(set(re.findall(r"https://[A-Za-z0-9.-]+", code))),
            ["https://github.com", "https://h.inf.workiva.net", "https://nodejs.org"],
            "a new outside download in .cursor/ needs an Artifactory route, or a line in the PR body saying none exists",
        )
        self.assertEqual(
            sorted(set(re.findall(r"https://[A-Za-z0-9.-]+", shell_code(SETUP_SH)))),
            ["https://nodejs.org"],
        )

    def test_cloud_agent_vm_accepts_the_cursor_hostname_or_the_ci_shim_on_actions_only(
        self,
    ) -> None:
        def probe(host: str, env: dict[str, str]) -> int:
            script = (
                f". {shlex.quote(str(WK_AUTH_SH))}\nuname() {{ echo Linux; }}\n"
                f"hostname() {{ echo {host}; }}\ncloud_agent_vm"
            )
            return subprocess.run(
                ["bash", "-c", script],
                env={"PATH": os.environ["PATH"], **env},
                capture_output=True,
                check=False,
            ).returncode

        self.assertEqual(probe("cursor", {}), 0)
        self.assertEqual(probe("runner", {}), 1)
        self.assertEqual(probe("runner", {"CLOUD_AGENT_CI": "1"}), 1)
        self.assertEqual(probe("runner", {"GITHUB_ACTIONS": "true"}), 1)
        self.assertEqual(probe("runner", {"CLOUD_AGENT_CI": "1", "GITHUB_ACTIONS": "true"}), 0)

    def test_setup_logs_in_before_pnpm_and_drops_the_gh_token_first(self) -> None:
        setup = shell_source(SETUP_SH)
        self.assertRegex(setup, r'\ncloud_agent_vm \|\| \{ echo "refusing: not a Cloud Agent VM"')
        self.assertNotRegex(setup, r"\bci_shim\b")
        self.assertRegex(setup, r"\nensure_node\ncloud_path\ncloud_wk_login\n")
        tail = setup[setup.index("\ncloud_wk_login\n") :]
        self.assertLess(tail.index("unset GH_TOKEN"), tail.index("pnpm install --frozen-lockfile"))
        self.assertLess(
            tail.index("pnpm install --frozen-lockfile"), tail.index("setup_python_tooling")
        )

    def test_setup_reads_the_pnpm_version_with_sed_before_node_is_installed(self) -> None:
        line = next(
            row for row in shell_source(SETUP_SH).splitlines() if row.startswith("PNPM_VERSION=")
        )
        self.assertNotRegex(line, r"\bnode\b")
        proc = subprocess.run(
            [
                "bash",
                "-c",
                f'cd {shlex.quote(str(REPO_ROOT))} && {line} && printf %s "$PNPM_VERSION"',
            ],
            env={"PATH": "/usr/bin:/bin"},
            capture_output=True,
            text=True,
            check=False,
        )
        manager = json.loads(shell_source(REPO_ROOT / "package.json"))["packageManager"]
        self.assertEqual(proc.stdout, manager.split("@")[1].split("+")[0])

    def test_setup_rejects_a_malformed_node_major_or_pnpm_version(self) -> None:
        setup = shell_source(SETUP_SH)
        rows = [
            row
            for row in setup.splitlines()
            if row.startswith("[[ ") and ("${NODE_MAJOR}" in row or "${PNPM_VERSION}" in row)
        ]
        self.assertEqual(len(rows), 2, rows)
        cases = (
            ("NODE_MAJOR", "22", True),
            ("NODE_MAJOR", "22.1", False),
            ("NODE_MAJOR", "lts/*", False),
            ("NODE_MAJOR", "22/../x", False),
            ("PNPM_VERSION", "10.33.0", True),
            ("PNPM_VERSION", "10.33", False),
            ("PNPM_VERSION", "1.0.0/../../../tmp/victim", False),
            ("PNPM_VERSION", "github:evil/repo", False),
            ("PNPM_VERSION", "10.33.0-rc.1", False),
        )
        for name, value, ok in cases:
            with self.subTest(name=name, value=value):
                row = next(r for r in rows if f"${{{name}}}" in r)
                proc = subprocess.run(
                    ["bash", "-c", f"{name}={shlex.quote(value)}\n{row}\necho passed"],
                    capture_output=True,
                    text=True,
                    check=False,
                )
                if ok:
                    self.assertEqual(proc.stdout.strip(), "passed", proc.stderr)
                else:
                    self.assertEqual(proc.returncode, 1)
                    self.assertNotIn("passed", proc.stdout)
                    self.assertIn(value, proc.stderr)

    def test_setup_runs_from_any_directory(self) -> None:
        for path in (SETUP_SH, START_SH):
            with self.subTest(script=path.name):
                text = shell_source(path)
                self.assertIn('CURSOR_DIR="$(cd "$(dirname "$0")" && pwd)"', text)
                self.assertIn('source "${CURSOR_DIR}/wk-auth.sh"', text)

    def test_start_refuses_quietly_off_a_cursor_vm_and_fails_when_wk_login_does(self) -> None:
        start = shell_source(START_SH)
        self.assertIn('[ "$(hostname)" = "cursor" ] || exit 0', start)
        self.assertRegex(start, r"if ! cloud_wk_login; then[\s\S]*?exit 1\nfi")

    # pnpm

    def test_ensure_pnpm_installs_from_artifactory_even_when_corepack_is_on_path(self) -> None:
        body = shell_function(shell_source(SETUP_SH), "ensure_pnpm")
        self.assertNotRegex(re.sub(r"^\s*#.*$", "", body, flags=re.M), r"\bcorepack\b")
        proc, root = self._run(
            "\n".join(
                [
                    'corepack() { echo "corepack $*" >> "$CALLS"; }',
                    'sudo() { echo "sudo: $1: command not found" >&2; return 1; }',
                    'pnpm() { cat "$STATE/version" 2>/dev/null || echo 0.0.0; }',
                    f"PNPM_VERSION={PNPM_VERSION_UNDER_TEST}",
                    "cloud_path() { :; }",
                    f'install_pnpm_from_artifactory() {{ echo artifactory >> "$CALLS"; echo {PNPM_VERSION_UNDER_TEST} > "$STATE/version"; }}',
                    self._setup_functions(["ensure_pnpm"]),
                    "ensure_pnpm",
                    "echo done",
                ]
            )
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout.strip(), "done")
        self.assertEqual(self._calls(root), "artifactory\n")

    def _ensure_pnpm_with(self, layout: str) -> tuple[subprocess.CompletedProcess[str], Path]:
        """Runs ensure_pnpm against a pnpm `layout` under a fake /usr/local that answers
        the pinned version. `install_pnpm_from_artifactory` only records that it ran."""
        return self._run(
            "\n".join(
                [
                    'PATH="$ROOT/bin:$PATH"',
                    "mkdir -p $ROOT/bin $ROOT/lib $ROOT/other",
                    layout,
                    f"PNPM_VERSION={PNPM_VERSION_UNDER_TEST}",
                    "cloud_path() { :; }",
                    'install_pnpm_from_artifactory() { echo artifactory >> "$CALLS"; return 1; }',
                    self._setup_functions(["pnpm_is_directly_executable", "ensure_pnpm"], True),
                    "ensure_pnpm || true",
                ]
            ),
            fake_root=True,
        )

    @staticmethod
    def _pnpm_at(where: str, shebang: bool = True) -> str:
        """Shell lines that write a fake pnpm, answering the pinned version, at `where`."""
        head = "#!/bin/sh\\n" if shebang else ""
        return "\n".join(
            [
                f"mkdir -p $(dirname {where})",
                f"printf '{head}echo {PNPM_VERSION_UNDER_TEST}\\n' > {where}",
                f"chmod +x {where}",
            ]
        )

    def test_ensure_pnpm_skips_the_install_for_the_artifactory_install_on_path(self) -> None:
        proc, root = self._ensure_pnpm_with(
            "\n".join(
                [
                    self._pnpm_at("$ROOT/lib/pnpm-9.9.9/pnpm"),
                    "ln -s $ROOT/lib/pnpm-9.9.9/pnpm $ROOT/bin/pnpm",
                ]
            )
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self._calls(root), "")

    def test_ensure_pnpm_replaces_a_same_version_pnpm_from_outside_the_artifactory_dir(
        self,
    ) -> None:
        proc, root = self._ensure_pnpm_with(
            "\n".join(
                [
                    self._pnpm_at("$ROOT/other/pnpm"),
                    "ln -s $ROOT/other/pnpm $ROOT/bin/pnpm",
                ]
            )
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self._calls(root), "artifactory\n")

    def test_ensure_pnpm_replaces_a_pnpm_in_a_different_versioned_dir(self) -> None:
        proc, root = self._ensure_pnpm_with(
            "\n".join(
                [
                    self._pnpm_at("$ROOT/lib/pnpm-9.9.8/pnpm"),
                    "ln -s $ROOT/lib/pnpm-9.9.8/pnpm $ROOT/bin/pnpm",
                ]
            )
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self._calls(root), "artifactory\n")

    def test_ensure_pnpm_replaces_a_shebang_less_placeholder_in_the_artifactory_dir(self) -> None:
        proc, root = self._ensure_pnpm_with(
            "\n".join(
                [
                    self._pnpm_at("$ROOT/lib/pnpm-9.9.9/pnpm", shebang=False),
                    "ln -s $ROOT/lib/pnpm-9.9.9/pnpm $ROOT/bin/pnpm",
                ]
            )
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self._calls(root), "artifactory\n")

    def test_pnpm_is_directly_executable_accepts_only_elf_or_a_shebang(self) -> None:
        body = "\n".join(
            [
                self._setup_functions(["pnpm_is_directly_executable"]),
                'd="$(mktemp -d)"',
                "printf '\\177ELF\\002\\001' > \"$d/elf\"",
                "printf '#!/bin/sh\\n' > \"$d/script\"",
                "printf 'echo 1\\n' > \"$d/placeholder\"",
                'ln -s "$d/elf" "$d/link-to-elf"',
                'ln -s "$d/gone" "$d/dangling"',
                "for f in elf script placeholder link-to-elf dangling missing; do",
                '  if pnpm_is_directly_executable "$d/$f"; then echo "$f yes"; else echo "$f no"; fi',
                "done",
            ]
        )
        proc, _ = self._run(body)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(
            proc.stdout.splitlines(),
            [
                "elf yes",
                "script yes",
                "placeholder no",
                "link-to-elf yes",
                "dangling no",
                "missing no",
            ],
        )
        self.assertEqual(proc.stderr, "")

    def _install_pnpm(
        self, npm_stub: str = PACK_STUB, *, fake_root: bool = True, faults: list[str] | None = None
    ) -> tuple[subprocess.CompletedProcess[str], Path]:
        return self._run(
            "\n".join(
                [
                    f"PNPM_VERSION={PNPM_VERSION_UNDER_TEST}",
                    "uname() { echo x86_64; }",
                    'curl() { echo "curl $*" >> "$CALLS"; return 22; }',
                    'gh() { echo "gh $*" >> "$CALLS"; return 1; }',
                    "node() { printf '#!/bin/sh\\necho new\\n' > pnpm; chmod +x pnpm; }",
                    npm_stub,
                    "mkdir -p $ROOT/lib/pnpm-9.9.9 $ROOT/cargo/bin $ROOT/bin",
                    "printf '#!/bin/sh\\necho old\\n' > $ROOT/lib/pnpm-9.9.9/pnpm",
                    "chmod +x $ROOT/lib/pnpm-9.9.9/pnpm",
                    "ln -s $ROOT/lib/pnpm-9.9.9/pnpm $ROOT/cargo/bin/pnpm",
                    "ln -s $ROOT/cargo/bin/pnpm $ROOT/bin/pnpm",
                    *(faults or []),
                    self._setup_functions([*SWAP_HELPERS, "install_pnpm_from_artifactory"], True),
                    "status=0",
                    "install_pnpm_from_artifactory || status=$?",
                    'echo "status=$status"',
                    'echo "pnpm=$($ROOT/bin/pnpm 2>&1)"',
                    "ls $ROOT/lib $ROOT/bin",
                ]
            ),
            fake_root=fake_root,
        )

    def test_pnpm_is_packed_from_the_wrapper_and_native_npm_packages_outside_the_repo(self) -> None:
        proc, root = self._install_pnpm()
        self.assertEqual(proc.returncode, 0, proc.stderr)
        calls = self._calls(root)
        self.assertRegex(
            calls,
            r"(?m)^npm pack --loglevel=error pnpm@9\.9\.9 @pnpm/exe\.linux-x64@9\.9\.9 \(cwd is repo: no\)$",
        )
        self.assertNotRegex(calls, r"(?m)^(curl|gh) ", "no download outside npm")
        self.assertIn("status=0", proc.stdout)
        self.assertIn("pnpm=new", proc.stdout)
        self.assertNotRegex(proc.stdout, r"\.staging|\.old|\.new")
        self.assertEqual(
            os.path.realpath(root / "usr" / "bin" / "pnpm"),
            os.path.realpath(root / "usr" / "lib" / "pnpm-9.9.9" / "pnpm"),
        )

    def test_a_pnpm_that_artifactory_will_not_serve_leaves_the_old_one_working(self) -> None:
        proc, root = self._install_pnpm('npm() { echo "npm $*" >> "$CALLS"; return 1; }')
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("status=1", proc.stdout)
        self.assertIn("pnpm=old", proc.stdout)
        self.assertIn("could not fetch pnpm 9.9.9", proc.stderr)
        self.assertNotRegex(proc.stdout, r"\.staging|\.old|\.new")

    def test_a_failed_pnpm_copy_or_swap_puts_the_old_pnpm_back(self) -> None:
        cases = {
            "copy": "cp() { return 1; }",
            "swap": 'mv() { if [[ "$*" == *.staging* ]]; then return 1; fi; command mv "$@"; }',
        }
        for name, fault in cases.items():
            with self.subTest(name):
                proc, _ = self._install_pnpm(faults=[fault])
                self.assertIn("status=1", proc.stdout, proc.stderr)
                self.assertIn("pnpm=old", proc.stdout)
                self.assertNotRegex(proc.stdout, r"\.staging|\.old")

    def test_a_failed_swap_puts_the_previous_directory_back(self) -> None:
        proc, root = self._run(
            "\n".join(
                [
                    self._setup_functions(["swap_in_dir"], True),
                    'mkdir -p "$ROOT/live"',
                    'echo previous > "$ROOT/live/marker"',
                    'swap_in_dir "$ROOT/missing-staging" "$ROOT/live" || echo swap-failed',
                    'cat "$ROOT/live/marker"',
                ]
            ),
            fake_root=True,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout.split(), ["swap-failed", "previous"])
        self.assertEqual([p.name for p in (root / "usr").iterdir()], ["live"])

    # Node

    def _node_tarball(self, directory: Path) -> tuple[Path, str]:
        tree = directory / "node-v9.9.9-linux-x64"
        (tree / "bin").mkdir(parents=True)
        for tool in ("node", "npm", "npx"):
            file = tree / "bin" / tool
            file.write_text(
                "#!/bin/sh\n" + ("echo v9.9.9\n" if tool == "node" else f"echo new {tool}\n"),
                encoding="utf-8",
            )
            file.chmod(0o755)
        tarball = directory / "node-v9.9.9-linux-x64.tar.xz"
        with tarfile.open(tarball, "w:xz") as tf:
            tf.add(tree, arcname=tree.name)
        digest = subprocess.run(
            ["sha256sum", str(tarball)], capture_output=True, text=True, check=True
        ).stdout.split()[0]
        return tarball, digest

    def _install_node_on_disk(
        self, faults: list[str], *, cargo_bin: bool
    ) -> tuple[subprocess.CompletedProcess[str], Path]:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        tarball, _ = self._node_tarball(Path(tmp.name))
        return self._run(
            "\n".join(
                [
                    f"mkdir -p $ROOT/bin{' $ROOT/cargo/bin' if cargo_bin else ''}",
                    "printf '#!/bin/sh\\necho v1.1.1\\n' > $ROOT/bin/node; chmod +x $ROOT/bin/node",
                    *faults,
                    self._setup_functions([*SWAP_HELPERS, "install_node_from_tarball"], True),
                    "status=0",
                    f"install_node_from_tarball {shlex.quote(str(tarball))} 9.9.9 || status=$?",
                    'echo "status=$status"',
                    'echo "node=$($ROOT/bin/node)"',
                    'echo "cargo=$($ROOT/cargo/bin/npm)"' if cargo_bin else "true",
                    'echo "mode=$(stat -c %a $ROOT/lib/nodejs-9.9.9 2>/dev/null)"',
                    "ls $ROOT/lib $ROOT/bin",
                ]
            ),
            fake_root=True,
        )

    def test_node_is_installed_beside_usr_local_then_the_links_switch_over(self) -> None:
        proc, _ = self._install_node_on_disk([], cargo_bin=True)
        self.assertIn("status=0", proc.stdout, proc.stderr)
        self.assertIn("node=v9.9.9", proc.stdout)
        self.assertIn("cargo=new npm", proc.stdout)
        self.assertIn("nodejs-9.9.9", proc.stdout)
        self.assertIn("mode=755", proc.stdout)
        self.assertNotRegex(proc.stdout, r"\.staging|\.old|\.new")

    def test_node_skips_the_cargo_links_when_the_image_has_no_cargo_bin(self) -> None:
        proc, _ = self._install_node_on_disk([], cargo_bin=False)
        self.assertIn("status=0", proc.stdout, proc.stderr)
        self.assertIn("node=v9.9.9", proc.stdout)

    def test_a_failed_node_copy_leaves_the_current_node_alone(self) -> None:
        proc, _ = self._install_node_on_disk(["cp() { return 1; }"], cargo_bin=True)
        self.assertIn("status=1", proc.stdout, proc.stderr)
        self.assertIn("node=v1.1.1", proc.stdout)
        self.assertNotIn("nodejs", proc.stdout)

    def test_the_node_link_switches_last_so_a_rerun_finishes_the_job(self) -> None:
        fault = 'mv() { if [[ "$*" == *bin/npx.new* ]]; then return 1; fi; command mv "$@"; }'
        proc, _ = self._install_node_on_disk([fault], cargo_bin=True)
        self.assertIn("status=1", proc.stdout, proc.stderr)
        self.assertIn("node=v1.1.1", proc.stdout, "node still reports the old version")

    def _ensure_node(
        self, *, shasums: str | None = None, index: str | None = None, major: str = "9"
    ) -> tuple[subprocess.CompletedProcess[str], Path]:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        tarball, digest = self._node_tarball(Path(tmp.name))
        shasums = shasums if shasums is not None else f"{digest}  {tarball.name}\n"
        index = index if index is not None else f"{digest}  {tarball.name}\n"
        stub = f"""curl() {{
  local out="" url=""
  while [ $# -gt 0 ]; do
    case "$1" in
      -o) out="$2"; shift ;;
      http*) url="$1" ;;
    esac
    shift
  done
  echo "$url" >> "$CALLS"
  case "$url" in
    https://nodejs.org/dist/latest-v{major}.x/SHASUMS256.txt) printf %s {shlex.quote(index)} ;;
    https://nodejs.org/dist/v9.9.9/SHASUMS256.txt) printf %s {shlex.quote(shasums)} > "$out" ;;
    https://nodejs.org/dist/v9.9.9/{tarball.name}) cp {shlex.quote(str(tarball))} "$out" ;;
    *) return 22 ;;
  esac
}}"""
        return self._run(
            "\n".join(
                [
                    f"NODE_MAJOR={major}",
                    "uname() { echo x86_64; }",
                    "node() { return 127; }",
                    "mkdir -p $ROOT/bin",
                    stub,
                    self._setup_functions(
                        [*SWAP_HELPERS, "install_node_from_tarball", "ensure_node"], True
                    ),
                    "status=0",
                    "ensure_node || status=$?",
                    'echo "status=$status"',
                    'echo "node=$($ROOT/bin/node 2>&1)"',
                ]
            ),
            fake_root=True,
        )

    def test_ensure_node_picks_the_newest_release_of_the_major_without_needing_node(self) -> None:
        proc, root = self._ensure_node()
        self.assertIn("status=0", proc.stdout, proc.stderr)
        self.assertIn("node=v9.9.9", proc.stdout)
        urls = self._calls(root).splitlines()
        self.assertEqual(
            urls[0],
            "https://nodejs.org/dist/latest-v9.x/SHASUMS256.txt",
            "the major's newest build",
        )
        self.assertTrue(all(url.startswith("https://nodejs.org/") for url in urls))

    def test_ensure_node_installs_nothing_when_the_tarball_fails_its_sha256(self) -> None:
        proc, root = self._ensure_node(shasums=f"{'0' * 64}  node-v9.9.9-linux-x64.tar.xz\n")
        self.assertIn("status=1", proc.stdout, proc.stderr)
        self.assertIn("failed its SHA-256 check", proc.stderr)
        self.assertFalse((root / "usr" / "bin" / "node").exists())

    def test_ensure_node_fails_clearly_when_nodejs_org_has_no_release_for_the_major(self) -> None:
        proc, _ = self._ensure_node(index="")
        self.assertIn("status=1", proc.stdout, proc.stderr)
        self.assertIn("No Node release for major 9", proc.stderr)

    def test_ensure_node_leaves_a_matching_node_alone(self) -> None:
        proc, root = self._run(
            "\n".join(
                [
                    "NODE_MAJOR=9",
                    "node() { echo v9.1.2; }",
                    'curl() { echo "curl $*" >> "$CALLS"; return 22; }',
                    self._setup_functions(["ensure_node"]),
                    "ensure_node",
                ]
            )
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self._calls(root), "")


class CloudAgentRegistryAuthTests(unittest.TestCase):
    @staticmethod
    def _home(root: Path) -> Path:
        home = root / "home"
        (home / ".wk" / "config").mkdir(parents=True)
        (home / ".wk" / "config" / "npm.toml").write_text("registry = x\n", encoding="utf-8")
        (home / ".wk" / "profile").write_text(
            "echo noisy\nexport ARTIFACTORY_PRO_USER=fake-user\n"
            "export ARTIFACTORY_PRO_PASS=fake-pass\n",
            encoding="utf-8",
        )
        return home

    @staticmethod
    def _call(home: Path, function: str) -> subprocess.CompletedProcess[str]:
        auth = shlex.quote(str(WK_AUTH_SH))
        python = shlex.quote(str(PYTHON_TOOLING_SH))
        env = {
            **os.environ,
            "HOME": str(home),
            "ARTIFACTORY_PRO_USER": "inherited-user",
            "ARTIFACTORY_PRO_PASS": "inherited-pass",
        }
        return subprocess.run(
            ["bash", "-c", f"set -euo pipefail; . {auth}; . {python}; {function}; {function}"],
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_links_npmrc_to_the_wk_npm_config(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = self._home(Path(tmp))
            proc = self._call(home, "link_registry_auth")
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual(proc.stdout, "")
            self.assertEqual(
                os.readlink(home / ".npmrc"), str(home / ".wk" / "config" / "npm.toml")
            )
            self.assertFalse((home / ".netrc").exists(), "the netrc is the Python tooling's")

    def test_leaves_an_npmrc_it_did_not_create(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = self._home(Path(tmp))
            (home / ".npmrc").write_text("mine\n", encoding="utf-8")
            proc = self._call(home, "link_registry_auth")
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual((home / ".npmrc").read_text(encoding="utf-8"), "mine\n")
            self.assertIn("not managed by tpm-skills", proc.stderr)

    def test_python_tooling_writes_a_private_netrc_from_the_wk_profile(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = self._home(Path(tmp))
            proc = self._call(home, "link_python_registry_auth")
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual(proc.stdout, "")
            managed = home / ".config" / "tpm-skills" / "netrc"
            self.assertEqual(os.readlink(home / ".netrc"), str(managed))
            self.assertEqual(managed.stat().st_mode & 0o777, 0o600)
            self.assertEqual(
                managed.read_text(encoding="utf-8"),
                "machine workivaeast.jfrog.io login fake-user password fake-pass\n",
            )
            self.assertFalse((home / ".npmrc").exists())

    def test_python_tooling_leaves_a_netrc_it_did_not_create(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = self._home(Path(tmp))
            (home / ".netrc").write_text("mine\n", encoding="utf-8")
            proc = self._call(home, "link_python_registry_auth")
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual((home / ".netrc").read_text(encoding="utf-8"), "mine\n")
            self.assertIn("not managed by tpm-skills", proc.stderr)

    def test_python_tooling_fails_without_artifactory_credentials(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = self._home(Path(tmp))
            (home / ".wk" / "profile").write_text("", encoding="utf-8")
            proc = self._call(home, "link_python_registry_auth")
            self.assertNotEqual(proc.returncode, 0)
            self.assertIn("uv installs will 401", proc.stderr)
            self.assertFalse((home / ".netrc").exists())


FAKE_CURL = """#!/bin/sh
echo "$*" >> {state}/curl-args
out=""
url=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift ;;
    http*) url="$1" ;;
  esac
  shift
done
case "$url" in
  */uv/)
    [ -e {state}/uv-index-transport-error ] && exit 6
    code=200
    [ -e {state}/uv-index-status ] && code="$(cat {state}/uv-index-status)"
    [ "$code" = 200 ] && cp {state}/uv.json "$out"
    printf '%s' "$code" ;;
  *.whl)
    [ -e {state}/uv-wheel-404 ] && exit 22
    cp {state}/uv.whl "$out" ;;
  https://github.com/astral-sh/uv/releases/download/0.13.0/*.tar.gz) cp {state}/uv.tar.gz "$out" ;;
  *) exit 22 ;;
esac
"""

UV_VERSION_UNDER_TEST = "0.13.0"
ARTIFACTORY_PYPI = "https://workivaeast.jfrog.io/workivaeast/api/pypi/pypi-prod/simple"


def uv_wheel_fixture(state: Path, *, sha_matches: bool = True, wheel_unpacks: bool = True) -> None:
    """Writes a PEP 691 index and a wheel holding fake uv and uvx scripts.

    With `wheel_unpacks=False` the wheel has no `uvx`, so its (valid) SHA-256 passes and
    unpacking fails."""
    wheel = state / "uv.whl"
    with zipfile.ZipFile(wheel, "w") as zf:
        for tool in ("uv", "uvx") if wheel_unpacks else ("uv",):
            zf.writestr(
                f"uv-{UV_VERSION_UNDER_TEST}.data/scripts/{tool}",
                f'#!/bin/sh\necho "uv {UV_VERSION_UNDER_TEST} (fake)"\n',
            )
    digest = subprocess.run(
        ["sha256sum", str(wheel)], capture_output=True, text=True, check=True
    ).stdout.split()[0]
    if not sha_matches:
        digest = "0" * 64
    files = []
    for arch in ("x86_64", "aarch64"):
        # Two wheels match per arch, the later-sorting one listed first with a digest
        # that would fail the check. The pick must be the lowest glibc floor, whatever
        # order the index lists them in. Its URL holds a space to keep the digest/URL
        # split honest.
        files.append(
            {
                "filename": f"uv-{UV_VERSION_UNDER_TEST}-py3-none-manylinux_2_28_{arch}.whl",
                "hashes": {"sha256": "4" * 64},
                "url": f"../../packages/ef/gh/uv-{UV_VERSION_UNDER_TEST}-py3-none-manylinux_2_28_{arch}.whl",
            }
        )
        files.append(
            {
                "filename": f"uv-{UV_VERSION_UNDER_TEST}-py3-none-manylinux_2_17_{arch}.manylinux2014_{arch}.whl",
                "hashes": {"sha256": digest},
                "url": f"../../packages/ab cd/uv-{UV_VERSION_UNDER_TEST}-py3-none-manylinux_2_17_{arch}.manylinux2014_{arch}.whl",
            }
        )
    files.append(
        {
            "filename": f"uv-{UV_VERSION_UNDER_TEST}-py3-none-win_amd64.whl",
            "hashes": {"sha256": "2" * 64},
            "url": "../../packages/ab/cd/win.whl",
        }
    )
    files.append(
        {
            "filename": "uv-9.9.9-py3-none-manylinux_2_17_x86_64.manylinux2014_x86_64.whl",
            "hashes": {"sha256": "3" * 64},
            "url": "../../packages/ab/cd/other.whl",
        }
    )
    (state / "uv.json").write_text(json.dumps({"meta": {"api-version": "1.4"}, "files": files}))


def uv_github_release_fixture(state: Path) -> str:
    """Writes a uv release tarball (both Linux arches) and returns its SHA-256."""
    tarball = state / "uv.tar.gz"
    with tarfile.open(tarball, "w:gz") as tf:
        for arch in ("x86_64", "aarch64"):
            for tool in ("uv", "uvx"):
                data = f'#!/bin/sh\necho "uv {UV_VERSION_UNDER_TEST} (github)"\n'.encode()
                info = tarfile.TarInfo(f"uv-{arch}-unknown-linux-gnu/{tool}")
                info.size = len(data)
                info.mode = 0o755
                tf.addfile(info, io.BytesIO(data))
    return subprocess.run(
        ["sha256sum", str(tarball)], capture_output=True, text=True, check=True
    ).stdout.split()[0]


class CloudAgentPythonToolingTests(CloudScriptHarness):
    """`ensure_uv` installs from Artifactory and falls back to the astral-sh/uv GitHub
    release only when Artifactory cannot serve uv."""

    def _uv(
        self,
        body: str,
        *,
        uv_sha_matches: bool = True,
        uv_index_status: str = "200",
        uv_index_transport_error: bool = False,
        uv_wheel_missing: bool = False,
        uv_wheel_unpacks: bool = True,
        uv_pin: str | None = "match",
    ) -> tuple[subprocess.CompletedProcess[str], Path]:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        state = root / "state"
        bin_dir = root / "bin"
        cursor = root / "cursor"
        for directory in (state, bin_dir, cursor, root / ".github"):
            directory.mkdir()
        uv_wheel_fixture(state, sha_matches=uv_sha_matches, wheel_unpacks=uv_wheel_unpacks)
        tarball_sha = uv_github_release_fixture(state)
        (state / "uv-index-status").write_text(uv_index_status)
        if uv_index_transport_error:
            (state / "uv-index-transport-error").touch()
        if uv_wheel_missing:
            (state / "uv-wheel-404").touch()
        pin = tarball_sha if uv_pin == "match" else (uv_pin or "")
        curl = bin_dir / "curl"
        curl.write_text(FAKE_CURL.format(state=shlex.quote(str(state))), encoding="utf-8")
        curl.chmod(0o755)
        fake_usr = root / "usr"
        (cursor / "python-tooling.sh").write_text(
            shell_source(PYTHON_TOOLING_SH).replace("/usr/local", str(fake_usr)), encoding="utf-8"
        )
        shutil.copy(REPO_ROOT / ".github" / "pyproject.toml", root / ".github" / "pyproject.toml")
        script = "\n".join(
            [
                "mkdir -p $ROOT/bin $ROOT/lib",
                f". {shlex.quote(str(WK_AUTH_SH))}",
                shell_functions(shell_source(SETUP_SH), SWAP_HELPERS, "$ROOT"),
                f". {shlex.quote(str(cursor / 'python-tooling.sh'))}",
                f"UV_RELEASE_SHA256_X86_64={pin!r}",
                f"UV_RELEASE_SHA256_AARCH64={pin!r}",
                'export PATH="$ROOT/bin:$PATH"',
                body.replace("@BIN@", shlex.quote(str(bin_dir / "x"))),
            ]
        )
        proc, _ = self._run(script, fake_root=True, path_prefix=str(bin_dir), root=root)
        return proc, root

    @staticmethod
    def _lines(root: Path, name: str) -> list[str]:
        path = root / "state" / name
        return path.read_text(encoding="utf-8").splitlines() if path.exists() else []

    def _github_curls(self, root: Path) -> list[str]:
        return [line for line in self._lines(root, "curl-args") if "github.com" in line]

    def _assert_uv_not_installed(self, root: Path) -> None:
        self.assertFalse((root / "usr" / "bin" / "uv").exists())
        self.assertFalse((root / "usr" / "lib" / "uv-0.13.0").exists())

    def test_uv_comes_from_the_artifactory_pypi_wheel_with_its_published_sha256(self) -> None:
        proc, root = self._uv(f'ensure_uv 0.13.0 {ARTIFACTORY_PYPI}\n"$ROOT/bin/uv" --version')
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("uv 0.13.0 (fake)", proc.stdout)
        curl = self._lines(root, "curl-args")
        self.assertEqual(len(curl), 2)
        self.assertIn(f"{ARTIFACTORY_PYPI}/uv/", curl[0])
        self.assertIn("application/vnd.pypi.simple.v1+json", curl[0])
        self.assertIn(
            "https://workivaeast.jfrog.io/workivaeast/api/pypi/pypi-prod/packages/ab cd/"
            "uv-0.13.0-py3-none-manylinux_2_17_",
            curl[1],
        )
        self.assertNotIn("manylinux_2_28", curl[1])
        self.assertIn("--netrc", curl[1])
        for tool in ("uv", "uvx"):
            link = root / "usr" / "bin" / tool
            self.assertTrue(link.is_symlink())
            self.assertEqual(
                os.path.realpath(link),
                os.path.realpath(root / "usr" / "lib" / "uv-0.13.0" / "bin" / tool),
            )
        self.assertNotIn("falling back", proc.stderr)
        self.assertEqual(
            sorted(p.name for p in (root / "usr" / "lib").iterdir()), ["uv-0.13.0"], "no leftovers"
        )

    def test_uv_is_not_installed_when_the_wheel_fails_its_sha256(self) -> None:
        proc, root = self._uv(f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}", uv_sha_matches=False)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("SHA-256", proc.stderr)
        self._assert_uv_not_installed(root)
        self.assertEqual(self._github_curls(root), [])

    def test_uv_does_not_fall_back_on_auth_server_or_transport_errors(self) -> None:
        cases = {
            "401": {"uv_index_status": "401"},
            "403": {"uv_index_status": "403"},
            "500": {"uv_index_status": "500"},
            "503": {"uv_index_status": "503"},
            "transport": {"uv_index_transport_error": True},
            "wheel download 404": {"uv_wheel_missing": True},
            "wheel does not unpack": {"uv_wheel_unpacks": False},
        }
        for name, options in cases.items():
            with self.subTest(name):
                proc, root = self._uv(f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}", **options)
                self.assertNotEqual(proc.returncode, 0)
                self.assertNotIn("falling back", proc.stderr)
                self.assertEqual(self._github_curls(root), [])
                self._assert_uv_not_installed(root)

    def test_uv_falls_back_only_for_a_confirmed_absence_and_fails_without_the_pin(self) -> None:
        proc, root = self._uv(f"ensure_uv 0.13.1 {ARTIFACTORY_PYPI}")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("lists no uv 0.13.1 manylinux wheel", proc.stderr)
        self.assertIn("falling back", proc.stderr)
        self.assertNotIn("::warning::", proc.stderr)
        self.assertTrue(
            any("releases/download/0.13.1/" in line for line in self._github_curls(root))
        )
        self.assertFalse((root / "usr" / "bin" / "uv").exists())

    def test_uv_falls_back_to_the_pinned_github_release_when_the_index_answers_404(self) -> None:
        proc, root = self._uv(
            f'ensure_uv 0.13.0 {ARTIFACTORY_PYPI}\n"$ROOT/bin/uv" --version', uv_index_status="404"
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("uv 0.13.0 (github)", proc.stdout)
        self.assertIn("HTTP 404", proc.stderr)
        self.assertIn("falling back to the SHA-256-pinned astral-sh/uv GitHub release", proc.stderr)
        self.assertIn(
            "::warning::uv 0.13.0 came from the pinned GitHub release; Artifactory has no wheel",
            proc.stderr,
        )
        github = self._github_curls(root)
        self.assertEqual(len(github), 1)
        self.assertIn("https://github.com/astral-sh/uv/releases/download/0.13.0/uv-", github[0])
        self.assertIn("-unknown-linux-gnu.tar.gz", github[0])
        self.assertNotIn(".sha256", github[0])
        self.assertNotIn("--netrc", github[0])
        lib = root / "usr" / "lib" / "uv-0.13.0"
        for tool in ("uv", "uvx"):
            link = root / "usr" / "bin" / tool
            self.assertTrue(link.is_symlink())
            self.assertEqual(os.path.realpath(link), os.path.realpath(lib / "bin" / tool))
        self.assertEqual(sorted(p.name for p in (root / "usr" / "lib").iterdir()), ["uv-0.13.0"])

    def test_uv_github_fallback_checks_the_repo_pin_and_installs_nothing_on_a_mismatch(
        self,
    ) -> None:
        for name, pin in (("wrong pin", "0" * 64), ("no pin", None), ("short pin", "abc123")):
            with self.subTest(name):
                proc, root = self._uv(
                    f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}", uv_index_status="404", uv_pin=pin
                )
                self.assertNotEqual(proc.returncode, 0)
                self.assertIn("pinned SHA-256", proc.stderr)
                self._assert_uv_not_installed(root)
                self.assertFalse(any(".sha256" in line for line in self._github_curls(root)))

    def test_uv_is_left_alone_when_the_pinned_version_is_already_installed(self) -> None:
        proc, root = self._uv(
            f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}\nensure_uv 0.13.0 {ARTIFACTORY_PYPI}"
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(len(self._lines(root, "curl-args")), 2)

    def test_uv_from_another_source_is_replaced_even_at_the_pinned_version(self) -> None:
        body = "\n".join(
            [
                'printf \'#!/bin/sh\\necho "uv 0.13.0 (other)"\\n\' > "$ROOT/bin/uv"',
                'chmod +x "$ROOT/bin/uv"',
                f"ensure_uv 0.13.0 {ARTIFACTORY_PYPI}",
                '"$ROOT/bin/uv" --version',
            ]
        )
        proc, root = self._uv(body)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("uv 0.13.0 (fake)", proc.stdout)
        self.assertEqual(len(self._lines(root, "curl-args")), 2)

    def test_uv_refuses_an_index_that_is_not_artifactory(self) -> None:
        proc, root = self._uv("ensure_uv 0.13.0 https://pypi.org/simple")
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("not Artifactory", proc.stderr)
        self.assertEqual(self._lines(root, "curl-args"), [])

    def test_the_repo_pins_are_real_digests_and_the_index_comes_from_pyproject(self) -> None:
        text = shell_source(PYTHON_TOOLING_SH)
        shipped = dict(re.findall(r"(?m)^(UV_RELEASE_SHA256_\w+)=([0-9a-f]{64})$", text))
        self.assertEqual(set(shipped), {"UV_RELEASE_SHA256_X86_64", "UV_RELEASE_SHA256_AARCH64"})
        self.assertNotEqual(*shipped.values())
        proc, _ = self._uv("pypi_prod_index")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout.strip(), ARTIFACTORY_PYPI)

    def test_setup_python_tooling_links_auth_installs_uv_then_syncs(self) -> None:
        body = shell_function(shell_source(PYTHON_TOOLING_SH), "setup_python_tooling")
        self.assertLess(body.index("link_python_registry_auth"), body.index("ensure_uv"))
        self.assertLess(body.index("ensure_uv"), body.index("sync_python_deps"))
        sync = shell_function(shell_source(PYTHON_TOOLING_SH), "sync_python_deps")
        self.assertIn("uv sync --frozen --project", sync)


if __name__ == "__main__":
    unittest.main()
