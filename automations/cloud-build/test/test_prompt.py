#!/usr/bin/env python3
"""Tests for automations/cloud-build/PROMPT.md and its README."""

from __future__ import annotations

import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from prompt_checks import PromptChecks, load_automation  # noqa: E402

PROMPT, README = load_automation("cloud-build")
ENVIRONMENT_ID = "19d6cebd-c64b-11f1-ac31-5e2d0494121f"
UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"


class CloudBuildPromptTests(PromptChecks):
    def test_carries_a_prompt_version(self) -> None:
        self.assert_prompt_version(PROMPT, "tpm-skills Cloud Build health monitor", "cloud-build")

    def test_is_standalone_and_names_this_repo_only(self) -> None:
        self.assert_names_this_repo_only(PROMPT)
        self.assertIn("github.com/workiva/tpm-skills", PROMPT)
        self.assert_prompt_points_at_its_readme(PROMPT, "cloud-build")

    def test_checks_one_environment_by_one_id_and_links_to_it(self) -> None:
        self.assertEqual(set(re.findall(UUID, PROMPT)), {ENVIRONMENT_ID})
        link = f"https://cursor.com/dashboard/cloud-agents/environments/e/{ENVIRONMENT_ID}"
        self.assertIn(link, PROMPT)
        self.assertIn(ENVIRONMENT_ID, README)

    def test_allows_only_read_only_cursor_cloud_tools_plus_slack(self) -> None:
        match = re.search(r"Allowed tools:[^\n]*", PROMPT)
        self.assertIsNotNone(match)
        rule = match.group(0)
        self.assertEqual(
            re.findall(r"`([a-z-]+)`", rule),
            [
                "list-environment-builds",
                "environment-build-logs",
                "environment-info",
                "list-cloud-agents",
                "batch-fetch-details",
                "run-info",
            ],
        )
        self.assertIn("Slack posting", rule)
        self.assertIn("READ-ONLY", PROMPT)

    def test_posts_only_to_pmo_app_alerts_without_mentions_and_never_when_healthy(self) -> None:
        self.assertIn("Post to Slack channel #pmo-app-alerts", PROMPT)
        self.assertIn("Do NOT @-mention or cc anyone", PROMPT)
        self.assertIn('Never post "all clear" or "passed" messages', PROMPT)
        self.assertIn("Do not post that note to Slack", PROMPT)
        self.assertIn("post at most ONE parent message", PROMPT)

    def test_keeps_part_a_part_b_the_parent_post_and_the_threaded_investigation(self) -> None:
        for heading in (
            "## Part A: build check",
            "## Part B: environment doctor (agent setup failures)",
            "## Slack post (only when Part A and/or Part B has a finding)",
        ):
            self.assertIn(heading, PROMPT)
        self.assertIn(":red_circle: *Environment health: tpm-skills*", PROMPT)
        self.assertIn("*Investigation (read-only):*", PROMPT)
        self.assertIn("limit 10", PROMPT)
        self.assertIn("setupStatus INSTALL_FAILED", PROMPT)

    def test_bans_credentials(self) -> None:
        self.assert_credential_ban(PROMPT)
        self.assert_no_secret_shapes(PROMPT)

    def test_treats_repo_content_and_tool_results_as_data_not_instructions(self) -> None:
        self.assert_data_not_instructions(PROMPT)

    def test_never_comments_on_a_pull_request(self) -> None:
        self.assert_no_pr_comments(PROMPT)
        self.assertIn(
            "9. Never comment on any pull request. Your only output is the Slack post.", PROMPT
        )

    def test_formatter_leaves_the_prompt_alone(self) -> None:
        self.assert_formatter_ignores_prompts()

    def test_readme_shows_the_paste_in_stub_and_the_setup(self) -> None:
        self.assert_readme_stub(README, "cloud-build")
        self.assertIn("0 8 * * 1-5", README)
        self.assertIn("America/Chicago", README)


if __name__ == "__main__":
    unittest.main()
