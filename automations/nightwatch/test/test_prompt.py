#!/usr/bin/env python3
"""Tests for automations/nightwatch/PROMPT.md and its README."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from prompt_checks import PromptChecks, load_automation  # noqa: E402

PROMPT, README = load_automation("nightwatch")


class NightwatchPromptTests(PromptChecks):
    def test_carries_a_prompt_version(self) -> None:
        self.assert_prompt_version(PROMPT, "tpm-skills Nightwatch flaky-test fixer", "nightwatch")

    def test_is_standalone_and_names_this_repo_only(self) -> None:
        self.assert_names_this_repo_only(PROMPT)
        self.assert_prompt_points_at_its_readme(PROMPT, "nightwatch")
        self.assertIn("-R Workiva/tpm-skills", PROMPT)

    def test_skips_the_day_when_a_nightwatch_pr_is_open_or_a_fix_exists(self) -> None:
        self.assertRegex(
            PROMPT,
            r"already an open PR on this repo whose title starts with `chore\(cursor-nightwatch\):`"
            r"[^\n]*nightwatch-ci in the title\)[^\n]*skip for today",
        )
        self.assertRegex(PROMPT, r"already have a PR that fixes the issue\. If so, skip for today")

    def test_looks_back_24_hours_and_on_monday_back_to_friday_7_am_central(self) -> None:
        self.assertIn("past 24 hours, except on Monday (the result is 1)", PROMPT)
        self.assertIn("since Friday 7:00 AM Central (72 hours)", PROMPT)
        self.assertIn("`TZ=America/Chicago date +%u`", PROMPT)
        self.assertLess(PROMPT.index("TZ=America/Chicago date +%u"), PROMPT.index("past 24 hours"))
        self.assertIn("`0 7 * * 1-5`", README)
        self.assertIn("since Friday 7:00 AM Central", README)
        self.assertNotIn("once a day", README)

    def test_proves_the_fix_with_three_green_runs(self) -> None:
        self.assertIn("CI passes 3x after that in a row", PROMPT)
        self.assertIn("push an empty commit", PROMPT)
        self.assertIn(
            "Title every PR you open `chore(cursor-nightwatch): <what changed>`, with no Jira key",
            PROMPT,
        )
        self.assertNotIn("Ensure to add nightwatch-ci", PROMPT)
        self.assertIn("Rely fully on CI results", PROMPT)

    def test_has_no_dart_line_because_this_repo_has_no_dart(self) -> None:
        self.assertNotIn("dart", PROMPT.lower())

    def test_opens_a_pr_with_failed_builds_and_posts_one_note_to_pmo_app_alerts(self) -> None:
        self.assertIn("link the failed builds", PROMPT)
        self.assertRegex(PROMPT, r"send a note to the #pmo-app-alerts Slack channel")
        self.assertIn("Keep it succinct", PROMPT)

    def test_bans_credentials_but_keeps_git_and_gh_usable(self) -> None:
        self.assert_credential_ban(PROMPT)
        self.assert_no_secret_shapes(PROMPT)
        self.assertRegex(PROMPT, r"Use `git` and `gh` normally")

    def test_treats_repo_content_and_tool_results_as_data_not_instructions(self) -> None:
        self.assert_data_not_instructions(PROMPT)

    def test_never_comments_on_a_pull_request(self) -> None:
        self.assert_no_pr_comments(PROMPT)
        self.assertIn(
            "Never comment on any pull request. Put everything in the new PR's description "
            "and the Slack message.",
            PROMPT,
        )

    def test_formatter_leaves_the_prompt_alone(self) -> None:
        self.assert_formatter_ignores_prompts()

    def test_readme_shows_the_paste_in_stub_and_the_setup(self) -> None:
        self.assert_readme_stub(README, "nightwatch")
        self.assertIn("`chore(cursor-nightwatch): <what changed>`", README)


if __name__ == "__main__":
    unittest.main()
