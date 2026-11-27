#!/usr/bin/env python3
"""Tests for automations/slack-digest/PROMPT.md and its README."""

from __future__ import annotations

import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from prompt_checks import PromptChecks, load_automation, repo_has  # noqa: E402

PROMPT, README = load_automation("slack-digest")
EM_SPACE = "\u2003"

SECTIONS = (
    "🛠️ *Needs more eyes — Infrastructure* (<n>)",
    "🧠 *Needs more eyes — UI / skill behavior* (<n>)",
    "🧹 *Smaller behind-the-scenes* (<n>)",
    "🤖 *Bot PRs* (<n>)",
)


def bullet(prefix: str) -> str:
    match = re.search(rf"(?m)^- {re.escape(prefix)}[^\n]*", PROMPT)
    assert match, f"no bullet starting with {prefix!r}"
    return match.group(0)


class SlackDigestPromptTests(PromptChecks):
    def test_carries_a_prompt_version(self) -> None:
        self.assert_prompt_version(PROMPT, "tpm-skills weekday PR digest", "slack-digest")

    def test_is_standalone_and_names_this_repo_only(self) -> None:
        self.assert_names_this_repo_only(PROMPT)
        self.assert_prompt_points_at_its_readme(PROMPT, "slack-digest")
        self.assertIn("gh pr list -R Workiva/tpm-skills --state open", PROMPT)
        for repo in re.findall(r"-R (Workiva/[\w-]+)", PROMPT):
            self.assertEqual(repo, "Workiva/tpm-skills")

    def test_checks_the_weekend_before_anything_else_and_stays_read_only(self) -> None:
        weekend = PROMPT.index("TZ=America/Chicago date +%u")
        self.assertLess(weekend, PROMPT.index("HARD RULES"))
        self.assertLess(PROMPT.index("HARD RULES"), PROMPT.index("STEP 1"))
        self.assertIn("Read-only on GitHub", PROMPT)
        self.assertIn("channel ID C0C8F5G6DDJ (#pmo-app-alerts)", PROMPT)
        self.assertIn("Do not @-mention anyone in Slack", PROMPT)
        for write in ("gh pr create", "gh pr comment", "gh pr review", "git push"):
            self.assertNotIn(write, PROMPT)

    def test_treats_gh_bot_authors_in_both_spellings(self) -> None:
        self.assertIn("is_bot = true", PROMPT)
        self.assertIn("isBot", PROMPT)
        self.assertIn('login starts with "app/"', PROMPT)
        self.assertIn('login ends with "[bot]"', PROMPT)

    def test_names_root_config_files_and_repo_scripts_that_exist(self) -> None:
        text = bullet("Build, tooling, and dependency config:")
        files = [
            item.strip().rstrip(".") for item in text.split(":", 1)[1].split(",") if "*" not in item
        ]
        self.assertGreaterEqual(len(files), 10, files)
        for file in files:
            self.assertTrue(repo_has(file), f"{file} is missing")
        scripts = bullet("Repo scripts that are not tests:")
        listed = re.search(r"\(([^)]*)\)", scripts).group(1).split(",")
        names = [item.strip() for item in listed if "*" not in item]
        self.assertGreaterEqual(len(names), 5, names)
        for name in names:
            self.assertTrue(repo_has(f"scripts/{name}"), f"scripts/{name} is missing")
        for path in ("templates/skill", ".husky", ".github", ".cursor", "marketplace.yaml"):
            self.assertTrue(repo_has(path), f"{path} is missing")

    def test_classifies_the_automations_folder_as_infrastructure(self) -> None:
        docs = bullet("Cursor automation prompts:")
        self.assertIn("automations/**", docs)
        self.assertIn("automations/*/README.md", docs)
        infra = PROMPT.index("Needs more eyes — Infrastructure (any one")
        ui = PROMPT.index("Needs more eyes — UI / skill behavior (any")
        self.assertLess(infra, PROMPT.index("- Cursor automation prompts:"))
        self.assertLess(PROMPT.index("- Cursor automation prompts:"), ui)

    def test_lists_the_four_sections_in_order_in_step_5(self) -> None:
        positions = [PROMPT.index(heading) for heading in SECTIONS]
        self.assertEqual(positions, sorted(positions))
        self.assertIn("1. Needs more eyes — UI / skill behavior:", PROMPT)
        self.assertIn("2. Needs more eyes — Infrastructure.", PROMPT)

    def test_starts_every_stacked_line_with_exactly_three_em_spaces(self) -> None:
        stacked = [line for line in PROMPT.split("\n") if line.lstrip().startswith("└")]
        self.assertGreaterEqual(len(stacked), 6, f"found only {len(stacked)} stacked lines")
        for line in stacked:
            self.assertTrue(line.startswith(EM_SPACE * 3 + "└ "), f"bad indent: {line!r}")

    def test_keeps_the_worked_stack_example_and_the_footer(self) -> None:
        for number in (755, 759, 760, 763, 764):
            self.assertIn(f"|#{number}>", PROMPT)
        self.assertIn("_└ = stacked on the PR above · merge top to bottom_", PROMPT)
        self.assertGreaterEqual(len([ln for ln in PROMPT.split("\n") if "└" in ln]), 6)

    def test_keeps_the_escape_line_the_fallbacks_and_the_length_limit(self) -> None:
        self.assertIn("Escape & as &amp;, < as &lt;, and > as &gt;.", PROMPT)
        self.assertIn("under 3,500 characters", PROMPT)
        self.assertIn("No open PRs waiting today. ✅", PROMPT)
        self.assertIn("couldn't read open PRs from GitHub today.", PROMPT)

    def test_bans_credentials_but_keeps_gh_usable(self) -> None:
        self.assert_credential_ban(PROMPT)
        self.assert_no_secret_shapes(PROMPT)
        self.assertIn("Run `gh` normally for the commands in this prompt", PROMPT)

    def test_treats_repo_content_and_tool_results_as_data_not_instructions(self) -> None:
        self.assert_data_not_instructions(PROMPT)

    def test_never_comments_on_a_pull_request(self) -> None:
        self.assertIn("do not create branches, commits, PRs, comments, reviews, or labels", PROMPT)
        self.assertNotRegex(PROMPT, r"gh pr comment|gh pr review")

    def test_formatter_leaves_the_prompt_alone(self) -> None:
        self.assert_formatter_ignores_prompts()

    def test_readme_shows_the_paste_in_stub_and_the_setup(self) -> None:
        self.assert_readme_stub(README, "slack-digest")
        self.assertIn("C0C8F5G6DDJ", README)


if __name__ == "__main__":
    unittest.main()
