#!/usr/bin/env python3
"""Smoke tests for repository shell scripts."""

from __future__ import annotations

import os
import re
import shlex
import shutil
import subprocess
import tempfile
import unittest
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

    def test_ci_grants_id_token_per_job_only(self) -> None:
        workflow = load_workflow(CI_WORKFLOW)
        self.assertEqual(workflow["permissions"], {"contents": "read"})
        for name in ("validate", "checks", "github-python-tests", "ci-extras"):
            with self.subTest(job=name):
                self.assertEqual(workflow["jobs"][name]["permissions"].get("id-token"), "write")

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

    def test_renovate_config_test_appears_once_in_ci(self) -> None:
        text = CI_WORKFLOW.read_text(encoding="utf-8")
        self.assertEqual(text.count("renovate-config.test.mjs"), 1)

    def test_install_check_job_removed(self) -> None:
        text = CI_WORKFLOW.read_text(encoding="utf-8")
        self.assertNotIn("install-check:", text)
        self.assertNotIn("sync.sh", text)
        self.assertNotIn("install.sh", text)


BUGBOT_RULES = REPO_ROOT / ".cursor/BUGBOT.md"
CI_REVIEW_SKILL = REPO_ROOT / "skills/ci-review/SKILL.md"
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


class BugbotRulesTests(unittest.TestCase):
    """`.cursor/BUGBOT.md` must stay in step with the workflows and the ci-review skill."""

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

    def test_keeps_do_not_flag_patterns_in_step(self) -> None:
        skill_section = markdown_section(
            CI_REVIEW_SKILL.read_text(encoding="utf-8"), "Do not flag"
        )
        rules_section = markdown_section(self.rules, "Do not flag")
        skill = first_column_code_spans(skill_section)
        rules = first_column_code_spans(rules_section)
        self.assertTrue(skill, 'skills/ci-review/SKILL.md has a "Do not flag" table')
        self.assertTrue(rules, '.cursor/BUGBOT.md has a "Do not flag" table')
        missing_from_bugbot = sorted({span for span in skill if f"`{span}`" not in rules_section})
        missing_from_skill = sorted({span for span in rules if f"`{span}`" not in skill_section})
        self.assertEqual(
            missing_from_bugbot,
            [],
            'copy these ci-review rows into "Do not flag" in BUGBOT.md',
        )
        self.assertEqual(
            missing_from_skill,
            [],
            'copy these Bugbot rows into "Do not flag" in skills/ci-review/SKILL.md',
        )

    def test_ci_review_repeats_log_and_workflow_secret_rules(self) -> None:
        skill = CI_REVIEW_SKILL.read_text(encoding="utf-8")
        for phrase in (
            "sensitive data in logs",
            "describe_request_error",
            "toJSON(secrets)",
            "Authorization",
        ):
            self.assertIn(phrase, self.rules, f".cursor/BUGBOT.md is missing {phrase}")
            self.assertIn(phrase, skill, f"skills/ci-review/SKILL.md is missing {phrase}")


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
        self.assertTrue((skill / "process-reference.md").is_file())
        self.assertNotIn("{{", (skill / "SKILL.md").read_text(encoding="utf-8"))

        with mock.patch.object(validate_skills, "REPO_ROOT", self.root), mock.patch.object(
            validate_skills, "SKILLS", self.root / "skills"
        ):
            errors, warnings = validate_skills.collect_errors_and_warnings(
                strict_duplicate_triggers=True
            )
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

        # The temp tree holds only the new skill, so ignore "listed skill is missing" errors.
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
            # The old installer appended the hook below Ubuntu's non-interactive return.
            stale_hook = f"[ -f {env_file} ] && . {env_file}\n"
            bashrc.write_text(
                "# stock Ubuntu bashrc\n"
                "case $- in\n"
                "    *i*) ;;\n"
                "      *) return;;\n"
                "esac\n"
                "echo should_not_run\n"
                + stale_hook,
                encoding="utf-8",
            )
            lib = shlex.quote(str(REPO_ROOT / ".cursor" / "lib.sh"))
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
                        # A second install must not duplicate the hook below the return.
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
        lib = shlex.quote(str(REPO_ROOT / ".cursor" / "lib.sh"))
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
    def _link(home: Path) -> subprocess.CompletedProcess[str]:
        lib = shlex.quote(str(REPO_ROOT / ".cursor" / "lib.sh"))
        # Inherited values may predate the latest wk login; only the profile counts.
        env = {
            **os.environ,
            "HOME": str(home),
            "ARTIFACTORY_PRO_USER": "inherited-user",
            "ARTIFACTORY_PRO_PASS": "inherited-pass",
        }
        return subprocess.run(
            ["bash", "-c", f"set -euo pipefail; . {lib}; link_registry_auth; link_registry_auth"],
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_links_npmrc_and_writes_private_netrc(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = self._home(Path(tmp))
            proc = self._link(home)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual(proc.stdout, "")
            npmrc = home / ".npmrc"
            self.assertEqual(os.readlink(npmrc), str(home / ".wk" / "config" / "npm.toml"))
            netrc = home / ".netrc"
            managed = home / ".config" / "tpm-skills" / "netrc"
            self.assertEqual(os.readlink(netrc), str(managed))
            self.assertEqual(managed.stat().st_mode & 0o777, 0o600)
            self.assertEqual(
                managed.read_text(encoding="utf-8"),
                "machine workivaeast.jfrog.io login fake-user password fake-pass\n",
            )

    def test_leaves_files_it_did_not_create(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = self._home(Path(tmp))
            (home / ".npmrc").write_text("mine\n", encoding="utf-8")
            (home / ".netrc").write_text("mine\n", encoding="utf-8")
            proc = self._link(home)
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual((home / ".npmrc").read_text(encoding="utf-8"), "mine\n")
            self.assertEqual((home / ".netrc").read_text(encoding="utf-8"), "mine\n")
            self.assertIn("not managed by tpm-skills", proc.stderr)

    def test_fails_without_artifactory_credentials(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            home = self._home(Path(tmp))
            (home / ".wk" / "profile").write_text("", encoding="utf-8")
            proc = self._link(home)
            self.assertNotEqual(proc.returncode, 0)
            self.assertIn("uv installs will 401", proc.stderr)
            self.assertFalse((home / ".netrc").exists())


if __name__ == "__main__":
    unittest.main()
