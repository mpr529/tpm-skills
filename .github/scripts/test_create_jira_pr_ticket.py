#!/usr/bin/env python3
"""Unit tests for create_jira_pr_ticket helpers."""

from __future__ import annotations

import unittest

from create_jira_pr_ticket import (
    build_issue_summary,
    build_prepended_title,
    pr_tracking_label,
    repo_slug,
    resolve_jira_base_url,
    title_has_jira_key,
)


class TitleHasJiraKeyTests(unittest.TestCase):
    def test_detects_leading_key(self) -> None:
        self.assertTrue(title_has_jira_key("TPMO-933 Fix whitespace"))

    def test_detects_embedded_key(self) -> None:
        self.assertTrue(title_has_jira_key("Fix TPMO-933 whitespace"))

    def test_no_key_returns_false(self) -> None:
        self.assertFalse(title_has_jira_key("Fix dashboard list whitespace"))

    def test_rm_style_keys_match(self) -> None:
        self.assertTrue(title_has_jira_key("RM-382694 Release foo"))


class BuildPrependedTitleTests(unittest.TestCase):
    def test_prepends_when_missing(self) -> None:
        self.assertEqual(
            build_prepended_title("Add tpm-skill-dashboard search", "TPMO-940"),
            "TPMO-940 Add tpm-skill-dashboard search",
        )

    def test_empty_title_becomes_ticket_only(self) -> None:
        self.assertEqual(build_prepended_title("   ", "TPMO-940"), "TPMO-940")


class PrTrackingLabelTests(unittest.TestCase):
    def test_stable_label(self) -> None:
        self.assertEqual(
            pr_tracking_label("Workiva/tpm-skills", "107"),
            "gh-pr-Workiva-tpm-skills-107",
        )


class RepoSlugTests(unittest.TestCase):
    def test_uses_repo_name(self) -> None:
        self.assertEqual(repo_slug("Workiva/tpm-skills"), "tpm-skills")


class ResolveJiraBaseUrlTests(unittest.TestCase):
    def test_defaults_when_empty(self) -> None:
        self.assertEqual(resolve_jira_base_url(""), "https://jira.atl.workiva.net")

    def test_strips_trailing_slash_path(self) -> None:
        self.assertEqual(
            resolve_jira_base_url("https://jira.atl.workiva.net/"),
            "https://jira.atl.workiva.net",
        )

    def test_rejects_non_https(self) -> None:
        with self.assertRaises(ValueError):
            resolve_jira_base_url("http://jira.atl.workiva.net")


class BuildIssueSummaryTests(unittest.TestCase):
    def test_includes_repo_and_number(self) -> None:
        summary = build_issue_summary("Add skill validator", "107", "Workiva/tpm-skills")
        self.assertIn("Workiva/tpm-skills#107:", summary)
        self.assertIn("Add skill validator", summary)

    def test_truncates_long_titles(self) -> None:
        summary = build_issue_summary("x" * 300, "1", "Workiva/tpm-skills")
        self.assertLessEqual(len(summary), 255)


if __name__ == "__main__":
    unittest.main()
