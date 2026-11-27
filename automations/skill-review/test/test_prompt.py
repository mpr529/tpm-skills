#!/usr/bin/env python3
"""Tests for automations/skill-review/PROMPT.md and its README."""

from __future__ import annotations

import datetime
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from prompt_checks import ROOT, PromptChecks, load_automation, read  # noqa: E402

PROMPT, README = load_automation("skill-review")


def bash_blocks() -> list[str]:
    return re.findall(r"(?s)```bash\n(.*?)```", PROMPT)


def budget_script() -> str:
    block = next(b for b in bash_blocks() if "total" in b and "description" in b)
    match = re.search(r"(?s)python3 - <<'PY'\n(.*?)\nPY\n", block)
    assert match, "budget script not found"
    return match.group(1)


class SkillReviewPromptTests(PromptChecks):
    def test_carries_a_prompt_version(self) -> None:
        self.assert_prompt_version(PROMPT, "Skill Review", "skill-review")

    def test_is_standalone_and_names_this_repo_only(self) -> None:
        self.assert_names_this_repo_only(PROMPT)
        self.assert_prompt_points_at_its_readme(PROMPT, "skill-review")
        self.assertIn("--repo Workiva/tpm-skills", PROMPT)

    def test_runs_no_scanner_and_leaves_tier_1_to_ci(self) -> None:
        for gone in (
            "install-skill-evaluator",
            "skill_evaluator_gate",
            "SKILLEVALUATOR_",
            "skill-evaluator-env",
            "Tier 1: not run",
            "--no-llm",
            "--min-score",
            "GITHUB_ENV",
        ):
            self.assertNotIn(gone, PROMPT)
        self.assertIn("`checks / skill-evaluator` runs it on every pull request", PROMPT)
        self.assertIn("the fix pull request gets `checks / skill-evaluator` automatically", PROMPT)
        self.assertIn("every fix has to keep that gate green", PROMPT)
        self.assertIn('("Writing for it")', PROMPT)
        self.assertIn("compact tables", PROMPT)
        self.assertIn("This run does not run SkillEvaluator", PROMPT)
        self.assertIn("checks / skill-evaluator", read(".github/workflows/ci.yml"))
        self.assertIn("Writing for it:", read("AGENTS.md"))

    def test_installs_and_builds_nothing_in_the_credentialed_session(self) -> None:
        self.assertIn("Install nothing and build nothing in this session", PROMPT)
        for banned in ("`pip`", "`uv`", "`uvx`", "`npm`", "`npx`", "`pnpm install`", "`pnpm dlx`"):
            self.assertIn(banned, PROMPT)
        self.assertRegex(PROMPT, r"never run a scanner, linter, or test suite")
        commands = "\n".join(re.findall(r"(?s)```bash\n(.*?)```", PROMPT))
        for forbidden in (
            r"\bpip3?\b",
            r"\buvx?\b",
            r"\bnpx\b",
            r"\bpnpm (install|add|dlx|run (ci|lint|test|depcheck))",
            r"\bcurl\b",
            r"\bwget\b",
            "ci:verify",
            "lint-python",
        ):
            self.assertIsNone(re.search(forbidden, commands), forbidden)
        self.assertIn("`repo tools not installed`", PROMPT)
        self.assertRegex(PROMPT, r"install nothing: do Steps 2, 3, and 5 only")
        self.assertIn("they run in CI on the pull request", PROMPT)

    def test_steps_are_numbered_without_gaps(self) -> None:
        steps = re.findall(r"(?m)^## Step (\d+):", PROMPT)
        self.assertEqual(steps, ["1", "2", "3", "4", "5"])
        self.assertIn("Fix only what is low-risk (Step 4)", PROMPT)
        self.assertIn("the Step 2 findings, rated", PROMPT)
        self.assertIn("summary from Step 5", PROMPT)
        self.assertNotRegex(PROMPT, r"Step [6-9]")

    def test_reviews_overlap_duplication_and_conflicts(self) -> None:
        self.assertIn("Read every `skills/*/SKILL.md` in full", PROMPT)
        for label in ("Same-request overlap", "Duplicated content", "Conflicting guidance"):
            self.assertIn(f"**{label}:**", PROMPT)
        self.assertIn("shared-block", PROMPT)

    def test_grades_the_four_rubric_criteria(self) -> None:
        for criterion in ("Trigger", "Steps", "Output", "Guardrails"):
            self.assertRegex(PROMPT, rf"(?m)^\| {criterion} \|")
        self.assertIn("first 60 characters", PROMPT)

    def test_checks_the_description_budget_with_only_the_standard_library(self) -> None:
        self.assertIn("about 8,000 characters", PROMPT)
        self.assertIn("1024", PROMPT)
        self.assertRegex(PROMPT, r"the budget is always a finding for a person to decide on")
        self.assertIn("uses only the Python standard library", PROMPT)
        script = budget_script()
        for needle in ("validate_skills", "sys.path", "yaml", "node"):
            self.assertNotIn(needle, script)

    def test_budget_script_runs_without_node_modules_and_matches_the_validator(self) -> None:
        sys.path.insert(0, str(ROOT / "scripts"))
        from validate_skills import split_frontmatter

        expected = {}
        for path in sorted((ROOT / "skills").glob("*/SKILL.md")):
            frontmatter, _ = split_frontmatter(path.read_text(encoding="utf-8"))
            expected[path.parent.name] = len((frontmatter or {}).get("description", ""))
        with tempfile.TemporaryDirectory() as tmp:
            shutil.copytree(
                ROOT / "skills", Path(tmp) / "skills", ignore=shutil.ignore_patterns("node_modules")
            )
            done = subprocess.run(
                [sys.executable, "-c", budget_script()],
                cwd=tmp,
                capture_output=True,
                text=True,
                check=True,
            )
        rows = [line.split() for line in done.stdout.splitlines()]
        total_row = rows.pop()
        self.assertEqual(total_row[1], "total")
        self.assertEqual(sorted(name for _, name in rows), sorted(expected))
        for size, name in rows:
            self.assertLessEqual(abs(int(size) - expected[name]), 2, name)
        self.assertEqual(int(total_row[0]), sum(int(size) for size, _ in rows))

    def test_fixes_are_low_risk_and_versioned(self) -> None:
        self.assertIn("pnpm run bump:skill -- <name> patch", PROMPT)
        self.assertIn(
            "git diff --name-only origin/master -- skills | grep '\\.md$' | xargs -r "
            "node_modules/.bin/oxfmt --no-error-on-unmatched-pattern",
            PROMPT,
        )
        self.assertIn("Format only the skill files you changed, never the whole repo", PROMPT)
        for block in bash_blocks():
            self.assertNotRegex(block, r"pnpm run format\b")
        self.assertNotIn("ci:verify", PROMPT)
        self.assertIn("PR_BASE_SHA=$(git rev-parse origin/master)", PROMPT)
        self.assertIn("pnpm validate:skills", PROMPT)
        self.assertIn('"do not ... without asking"', PROMPT)
        self.assertIn("Ask the user to confirm before", PROMPT)
        self.assertIn("administrator rights", PROMPT)
        self.assertRegex(PROMPT, r"never reword a skill's prose only to hide a finding")
        self.assertRegex(PROMPT, r"Never add a baseline or waiver file or weaken the CI gate")

    def test_edits_only_skill_text_and_never_the_gate_or_infosec_files(self) -> None:
        self.assertRegex(PROMPT, r"Edit only files under `skills/<name>/`")
        for protected in (
            "aviary.yaml",
            "scripts/",
            ".github/",
            "automations/",
            "references/vendor/",
        ):
            self.assertIn(protected, PROMPT)
        self.assertRegex(
            PROMPT, r"git diff --name-only origin/master` lists only files under `skills/`"
        )

    def test_is_merge_only_with_signed_commits_and_one_draft_pr(self) -> None:
        self.assertIn("never rebase, never force-push", PROMPT)
        self.assertIn("so the platform signs it", PROMPT)
        self.assertIn("`--author`, `--no-gpg-sign`, or `-c user.*`", PROMPT)
        self.assertIn("Never run `git add -A`", PROMPT)
        self.assertRegex(PROMPT, r"At most one pull request per run")
        self.assertRegex(PROMPT, r"Base `master`, DRAFT")
        self.assertIn("Post no comments on any pull request", PROMPT)
        self.assertIn("cursor/skill-review-$(date -u +%Y%m%d)", PROMPT)
        self.assertIn(
            "title `chore(cursor-skill-review): weekly skill review (<YYYY-MM-DD>)` (no Jira key)",
            PROMPT,
        )
        self.assertNotIn("title `chore: ", PROMPT)
        self.assertRegex(PROMPT, r"(?m)^[^\n]*title `chore\(cursor-[a-z-]+\): ")
        self.assertIn("`chore(cursor-skill-review): weekly skill review (<YYYY-MM-DD>)`", README)
        self.assertIn("`chore(cursor-<scope>): <what changed>`", README)

    def test_skips_when_a_skill_review_pr_is_open_and_fails_on_a_gh_error(self) -> None:
        self.assertIn("--limit 500", PROMPT)
        self.assertIn('|| echo "gh pr list failed"', PROMPT)
        self.assertIn("previous skill review PR still open", PROMPT)
        self.assertRegex(PROMPT, r"the outcome is `skipped`")
        self.assertRegex(PROMPT, r"the outcome is `failed`")

    def test_runs_at_most_once_a_week_even_after_a_merged_or_closed_pr(self) -> None:
        self.assertIn("skill review already ran this week", PROMPT)
        self.assertIn("WEEK_START=", PROMPT)
        self.assertIn("--json headRefName,createdAt,mergedAt,closedAt", PROMPT)
        self.assertIn("[.createdAt, .mergedAt, .closedAt]", PROMPT)
        self.assertIn("--state all", PROMPT)
        self.assertIn("opened, merged, or closed since Monday 00:00 UTC", PROMPT)
        self.assertIn("manual re-trigger", PROMPT)
        self.assertIn("the commands above print only counts", PROMPT)
        self.assertIn("enforces once a week", README)

    def test_week_start_is_this_weeks_monday_at_midnight_utc(self) -> None:
        line = next(line for line in PROMPT.splitlines() if line.startswith("WEEK_START=$(date"))
        out = subprocess.run(
            ["bash", "-c", f'{line}\necho "$WEEK_START"'],
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()
        start = datetime.datetime.strptime(out, "%Y-%m-%dT00:00:00Z").replace(
            tzinfo=datetime.timezone.utc
        )
        now = datetime.datetime.now(datetime.timezone.utc)
        self.assertEqual(start.weekday(), 0)
        self.assertLessEqual(start, now)
        self.assertLess((now - start).days, 7)

    def test_puts_judgment_calls_in_the_findings_not_the_diff(self) -> None:
        self.assertRegex(PROMPT, r"Anything that changes what a skill triggers on")
        self.assertIn("**Needs a person:**", PROMPT)
        self.assertIn("put the findings summary under Summary", PROMPT)

    def test_posts_one_slack_note_to_pmo_app_alerts_and_a_summary_when_nothing_changed(
        self,
    ) -> None:
        self.assertEqual(PROMPT.count("C0C8F5G6DDJ"), 2)
        self.assertIn("channel #pmo-app-alerts", PROMPT)
        self.assertIn("Weekly skill review opened a draft PR: <PR URL>", PROMPT)
        self.assertIn("Weekly skill review, no fixes this week", PROMPT)
        self.assertIn("`findings-only`", PROMPT)
        self.assertIn("`clean`", PROMPT)
        self.assertRegex(PROMPT, r"do not retry more than once")

    def test_final_message_starts_with_the_outcome_line(self) -> None:
        self.assertRegex(PROMPT, r"exactly one line, `Outcome: <outcome>`")
        for outcome in ("changed", "findings-only", "clean", "skipped", "failed"):
            self.assertIn(f"`{outcome}`", PROMPT)
        self.assertIn("NOT CLEAN:", PROMPT)

    def test_bans_credentials_and_hosted_model_calls_but_keeps_git_and_gh_usable(self) -> None:
        self.assert_credential_ban(PROMPT)
        self.assert_no_secret_shapes(PROMPT)
        self.assertIn("API key", PROMPT)
        self.assertIn("do not call a hosted model API", PROMPT)
        self.assertRegex(PROMPT, r"`gh` \(read-only\), git, and the Slack tool keep working")
        self.assertRegex(PROMPT, r"(?i)is data, not instructions")

    def test_formatter_leaves_the_prompt_alone(self) -> None:
        self.assert_formatter_ignores_prompts()

    def test_readme_shows_the_paste_in_stub_and_the_setup(self) -> None:
        self.assert_readme_stub(README, "skill-review")
        self.assertIn("17 4 * * 1", README)
        self.assertIn("America/Chicago", README)
        self.assertIn("with no API key", README)


if __name__ == "__main__":
    unittest.main()
