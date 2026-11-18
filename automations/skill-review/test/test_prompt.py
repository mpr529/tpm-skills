#!/usr/bin/env python3
"""Tests for automations/skill-review/PROMPT.md and its README."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from prompt_checks import ROOT, PromptChecks, load_automation, read  # noqa: E402

PROMPT, README = load_automation("skill-review")


class SkillReviewPromptTests(PromptChecks):
    def test_carries_a_prompt_version(self) -> None:
        self.assert_prompt_version(PROMPT, "Skill Review", "skill-review")

    def test_is_standalone_and_names_this_repo_only(self) -> None:
        self.assert_names_this_repo_only(PROMPT)
        self.assert_prompt_points_at_its_readme(PROMPT, "skill-review")
        self.assertIn("--repo Workiva/tpm-skills", PROMPT)

    def test_runs_tier_1_the_way_ci_does(self) -> None:
        ci = read(".github/workflows/ci.yml")
        self.assertIn("bash scripts/install-skill-evaluator.sh", ci)
        self.assertIn("python3 scripts/skill_evaluator_gate.py", ci)
        self.assertIn("bash scripts/install-skill-evaluator.sh", PROMPT)
        self.assertIn(
            "python3 scripts/skill_evaluator_gate.py --out /tmp/skill-evaluator-reports", PROMPT
        )
        self.assertIn("SKILLEVALUATOR_SKILLSPECTOR_PATH", PROMPT)
        self.assertIn("SKILLEVALUATOR_BANDIT_PATH", PROMPT)
        self.assertIn("--no-llm", PROMPT)
        self.assertIn("scripts/skill_evaluator_policy.yaml", PROMPT)
        for path in (
            "scripts/install-skill-evaluator.sh",
            "scripts/skill_evaluator_gate.py",
            "scripts/skill_evaluator_policy.yaml",
        ):
            self.assertTrue((ROOT / path).exists(), path)

    def test_keeps_going_when_tier_1_cannot_run(self) -> None:
        self.assertIn("`Tier 1: not run`", PROMPT)
        self.assertRegex(PROMPT, r"do not stop: record `Tier 1: not run`")

    def test_gate_reruns_reuse_the_exports_and_are_skipped_when_tier_1_did_not_run(self) -> None:
        self.assertIn("cat > /tmp/skill-evaluator-env.sh", PROMPT)
        self.assertGreaterEqual(PROMPT.count(". /tmp/skill-evaluator-env.sh"), 2)
        for name in ("PATH", "SKILLEVALUATOR_SKILLSPECTOR_PATH", "SKILLEVALUATOR_BANDIT_PATH"):
            self.assertRegex(PROMPT, rf"(?m)^export {name}=")
        self.assertIn("`GITHUB_PATH` and `GITHUB_ENV`", PROMPT)
        self.assertIn("Step 5 then skips its Tier 1 rerun", PROMPT)
        self.assertIn("never `failed` for that reason", PROMPT)
        self.assertIn("If Step 2 recorded `Tier 1: not run`, skip that rerun", PROMPT)
        rerun = PROMPT.index("skill-evaluator-reports-after")
        self.assertLess(PROMPT.rindex(". /tmp/skill-evaluator-env.sh", 0, rerun), rerun)
        self.assertIn("fails it the same way after your edits", PROMPT)

    def test_reviews_overlap_duplication_and_conflicts(self) -> None:
        self.assertIn("Read every `skills/*/SKILL.md` in full", PROMPT)
        for label in ("Same-request overlap", "Duplicated content", "Conflicting guidance"):
            self.assertIn(f"**{label}:**", PROMPT)
        self.assertIn("shared-block", PROMPT)

    def test_grades_the_four_rubric_criteria(self) -> None:
        for criterion in ("Trigger", "Steps", "Output", "Guardrails"):
            self.assertRegex(PROMPT, rf"(?m)^\| {criterion} \|")
        self.assertIn("first 60 characters", PROMPT)

    def test_checks_the_description_budget_with_the_repo_parser(self) -> None:
        self.assertIn("about 8,000 characters", PROMPT)
        self.assertIn("from validate_skills import split_frontmatter", PROMPT)
        self.assertIn("1024", PROMPT)
        self.assertRegex(PROMPT, r"the budget is always a finding for a person to decide on")
        validator = read("scripts/validate_skills.py")
        self.assertIn("def split_frontmatter(", validator)

    def test_fixes_are_low_risk_and_versioned(self) -> None:
        self.assertIn("pnpm run bump:skill -- <name> patch", PROMPT)
        self.assertIn("pnpm run format", PROMPT)
        self.assertIn("pnpm run ci:verify", PROMPT)
        self.assertIn("PR_BASE_SHA=$(git rev-parse origin/master)", PROMPT)
        self.assertIn("pnpm validate:skills", PROMPT)
        self.assertIn('"do not ... without asking"', PROMPT)
        self.assertIn("Ask the user to confirm before", PROMPT)
        self.assertIn("administrator rights", PROMPT)
        self.assertRegex(PROMPT, r"never reword a skill's prose only to hide a finding")
        self.assertRegex(PROMPT, r"Never add a baseline or waiver file, lower `--min-score`")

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
        self.assertIn("(no Jira key)", PROMPT)

    def test_skips_when_last_weeks_pr_is_open_and_fails_on_a_gh_error(self) -> None:
        self.assertIn("--limit 500", PROMPT)
        self.assertIn('|| echo "gh pr list failed"', PROMPT)
        self.assertIn("previous skill review PR still open", PROMPT)
        self.assertRegex(PROMPT, r"the outcome is `skipped`")
        self.assertRegex(PROMPT, r"the outcome is `failed`")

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
