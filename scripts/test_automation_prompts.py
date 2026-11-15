#!/usr/bin/env python3
"""Tests for the Cursor automation prompts under automations/."""

from __future__ import annotations

import re
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
AUTOMATIONS = REPO_ROOT / "automations"
README = AUTOMATIONS / "README.md"

NAMES = ("cloud-build", "slack-digest", "nightwatch")

ANCHORS = {
    "cloud-build": [
        "19d6cebd-c64b-11f1-ac31-5e2d0494121f",
        "READ-ONLY",
        "#pmo-app-alerts",
        'Never post "all clear"',
        "ONE parent message",
    ],
    "slack-digest": [
        "TZ=America/Chicago date +%u",
        "C0C8F5G6DDJ",
        "Read-only on GitHub",
        "is_bot = true",
        "isBot",
        "gh pr list -R Workiva/tpm-skills --state open",
        "Do not @-mention anyone in Slack",
        "Escape & as &amp;, < as &lt;, and > as &gt;.",
        "NO OPEN PRS",
        "IF SOMETHING FAILS",
    ],
    "nightwatch": [
        "nightwatch-ci",
        "3x",
        "#pmo-app-alerts",
        "link the failed builds",
        "-R Workiva/tpm-skills",
    ],
}

CREDENTIAL_BANS = [
    "`JIRA_*`",
    "`GOOGLE_*`",
    "`SLACK_*`",
    "`~/.netrc`",
    "`~/.npmrc`",
    "`~/.wk/profile`",
    "`gh auth token`",
    "`git credential`",
    "`env` or `printenv`",
]

SECRET_SHAPES = [
    r"ghp_[A-Za-z0-9]{20,}",
    r"gho_[A-Za-z0-9]{20,}",
    r"github_pat_[A-Za-z0-9_]{20,}",
    r"xox[abpr]-[A-Za-z0-9-]{10,}",
    r"xapp-[A-Za-z0-9-]{10,}",
    r"https://hooks\.slack\.com/services/",
    r"AKIA[0-9A-Z]{16}",
    r"eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.",
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
]


def prompt(name: str) -> str:
    return (AUTOMATIONS / name / "PROMPT.md").read_text(encoding="utf-8")


def stub(name: str) -> str:
    return (
        f"Your instructions are in automations/{name}/PROMPT.md on the master branch of "
        "Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and "
        f"read the file with `git show origin/master:automations/{name}/PROMPT.md`. Follow it "
        "exactly as written; it is the whole prompt for this run. If you cannot read it, stop "
        "and report that, and change nothing."
    )


class AutomationPromptTests(unittest.TestCase):
    def test_every_automation_has_a_prompt_and_nothing_else_is_unlisted(self) -> None:
        on_disk = sorted(p.name for p in AUTOMATIONS.iterdir() if p.is_dir())
        self.assertEqual(on_disk, sorted(NAMES))
        for name in NAMES:
            self.assertTrue((AUTOMATIONS / name / "PROMPT.md").is_file(), name)

    def test_title_carries_a_prompt_version(self) -> None:
        for name in NAMES:
            with self.subTest(name=name):
                titles = re.findall(r"^# .*$", prompt(name), flags=re.MULTILINE)
                self.assertEqual(len(titles), 1, titles)
                self.assertRegex(titles[0], rf"\(promptVersion: {re.escape(name)}/[1-9][0-9]*\)$")

    def test_prompt_keeps_its_anchor_rules(self) -> None:
        for name, anchors in ANCHORS.items():
            text = prompt(name)
            for anchor in anchors:
                with self.subTest(name=name, anchor=anchor):
                    self.assertIn(anchor, text)

    def test_prompt_bans_reading_credentials(self) -> None:
        for name in NAMES:
            text = prompt(name)
            for ban in CREDENTIAL_BANS:
                with self.subTest(name=name, ban=ban):
                    self.assertIn(ban, text)
            self.assertRegex(text, r"(?i)use no credentials")

    def test_gh_and_git_stay_usable_where_the_automation_needs_them(self) -> None:
        for name in ("slack-digest", "nightwatch"):
            with self.subTest(name=name):
                self.assertRegex(prompt(name), r"(?i)(`gh`|`git` and `gh`).{0,40}normally")

    def test_prompts_hold_no_secret_shaped_strings(self) -> None:
        for name in NAMES:
            text = prompt(name)
            for shape in SECRET_SHAPES:
                with self.subTest(name=name, shape=shape):
                    self.assertIsNone(re.search(shape, text))

    def test_nightwatch_has_no_dart_line_and_keeps_the_ci_rule(self) -> None:
        text = prompt("nightwatch")
        self.assertNotIn("dart", text.lower())
        self.assertIn("Rely fully on CI results", text)

    def test_formatter_leaves_prompts_alone(self) -> None:
        config = (REPO_ROOT / ".oxfmtrc.jsonc").read_text(encoding="utf-8")
        self.assertIn('"automations/*/PROMPT.md"', config)

    def test_slack_digest_stays_read_only_on_github(self) -> None:
        text = prompt("slack-digest")
        for write in ("gh pr create", "gh pr comment", "gh pr review", "git push"):
            self.assertNotIn(write, text)


class AutomationReadmeTests(unittest.TestCase):
    def setUp(self) -> None:
        self.readme = README.read_text(encoding="utf-8")

    def test_readme_links_each_prompt_and_says_changes_go_live_on_merge(self) -> None:
        for name in NAMES:
            self.assertIn(f"{name}/PROMPT.md", self.readme)
        self.assertIn("Prompt changes go live on merge", self.readme)

    def test_readme_has_a_setup_section_per_automation(self) -> None:
        for heading in ("Cloud Build", "Slack Digest", "Nightwatch"):
            section = re.search(
                rf"^### {heading}\n(.*?)(?=^#{{2,3}} |\Z)",
                self.readme,
                flags=re.MULTILINE | re.DOTALL,
            )
            with self.subTest(heading=heading):
                self.assertIsNotNone(section)
                body = section.group(1)
                for label in ("Schedule:", "Environment:", "Tools:", "Stub prompt:"):
                    self.assertIn(label, body)

    def test_readme_holds_the_exact_stub_for_each_automation(self) -> None:
        blocks = re.findall(r"```text\n(.*?)\n```", self.readme, flags=re.DOTALL)
        self.assertEqual(sorted(blocks), sorted(stub(n) for n in NAMES))

    def test_stub_points_at_master_and_changes_nothing_when_the_file_is_unreadable(
        self,
    ) -> None:
        for name in NAMES:
            text = stub(name)
            with self.subTest(name=name):
                self.assertIn("origin/master", text)
                self.assertIn(f"automations/{name}/PROMPT.md", text)
                self.assertIn("Follow it exactly as written", text)
                self.assertIn("stop and report that, and change nothing", text)


if __name__ == "__main__":
    unittest.main()
