#!/usr/bin/env python3
"""Unit tests for pr_review_digest helpers."""

from __future__ import annotations

import unittest

from pr_review_digest import (
    _build_text,
    _escape_slack_mrkdwn,
    _escape_slack_plain_text,
    _format_pr_title,
    _linkify_jira_tickets,
    _neutralize_slack_gs_autolinks,
    _needs_review,
)


class EscapeSlackMrkdwnTests(unittest.TestCase):
    def test_escapes_angle_brackets_and_ampersand(self) -> None:
        self.assertEqual(
            _escape_slack_mrkdwn("A & B <@U123|evil>"),
            "A &amp; B &lt;@U123|evil&gt;",
        )

    def test_neutralizes_here_channel_everyone(self) -> None:
        self.assertIn("@\u200bhere", _escape_slack_mrkdwn("@here please review"))
        self.assertIn("@\u200bchannel", _escape_slack_mrkdwn("@channel ping"))
        self.assertIn("@\u200bEVERYONE", _escape_slack_mrkdwn("@EVERYONE"))

    def test_escapes_mrkdwn_formatting(self) -> None:
        self.assertEqual(_escape_slack_mrkdwn("*bold* _x_"), "\\*bold\\* \\_x\\_")

    def test_plain_text_preserves_underscores(self) -> None:
        self.assertEqual(
            _escape_slack_plain_text("cover _needs_review and simplify"),
            "cover _needs_review and simplify",
        )


class LinkifyJiraTicketsTests(unittest.TestCase):
    def test_links_single_ticket(self) -> None:
        self.assertEqual(
            _linkify_jira_tickets("TPMO-928 add feature"),
            "<https://jira.atl.workiva.net/browse/TPMO-928|TPMO-928> add feature",
        )

    def test_links_multiple_tickets(self) -> None:
        result = _linkify_jira_tickets("TPMO-928 and FEAT-42 done")
        self.assertIn(
            "<https://jira.atl.workiva.net/browse/TPMO-928|TPMO-928>", result
        )
        self.assertIn(
            "<https://jira.atl.workiva.net/browse/FEAT-42|FEAT-42>", result
        )

    def test_no_ticket_unchanged(self) -> None:
        self.assertEqual(_linkify_jira_tickets("no tickets here"), "no tickets here")


class NeutralizeSlackGsAutolinksTests(unittest.TestCase):
    def test_breaks_gs_filename_autolink(self) -> None:
        result = _neutralize_slack_gs_autolinks("trimmed Test.gs, deploy:prod")
        self.assertIn(f"Test.{chr(0x200B)}gs", result)
        self.assertNotIn("Test.gs", result)

    def test_format_pr_title_links_jira_and_neutralizes_gs(self) -> None:
        title = (
            "TPMO-926 refactor(ijh): tech debt cleanup — trimmed Test.gs, "
            "deploy:prod"
        )
        result = _format_pr_title(title)
        self.assertIn(
            "<https://jira.atl.workiva.net/browse/TPMO-926|TPMO-926>", result
        )
        self.assertIn(f"Test.{chr(0x200B)}gs", result)


class NeedsReviewTests(unittest.TestCase):
    def test_excludes_draft_prs(self) -> None:
        self.assertFalse(_needs_review({"isDraft": True, "reviewDecision": None}))

    def test_excludes_bot_authors(self) -> None:
        self.assertFalse(
            _needs_review(
                {
                    "isDraft": False,
                    "author": {"login": "dependabot[bot]"},
                    "reviewDecision": "REVIEW_REQUIRED",
                }
            )
        )
        self.assertFalse(
            _needs_review(
                {
                    "isDraft": False,
                    "author": {"login": "custom-bot[bot]"},
                    "reviewDecision": None,
                }
            )
        )

    def test_excludes_changes_requested(self) -> None:
        self.assertFalse(
            _needs_review(
                {
                    "isDraft": False,
                    "author": {"login": "human"},
                    "reviewDecision": "CHANGES_REQUESTED",
                }
            )
        )

    def test_includes_review_required_and_undecided(self) -> None:
        self.assertTrue(
            _needs_review(
                {
                    "isDraft": False,
                    "author": {"login": "human"},
                    "reviewDecision": "REVIEW_REQUIRED",
                }
            )
        )
        self.assertTrue(
            _needs_review(
                {
                    "isDraft": False,
                    "author": {"login": "human"},
                    "reviewDecision": None,
                }
            )
        )


class BuildTextTests(unittest.TestCase):
    def test_links_jira_tickets_in_title(self) -> None:
        prs = [
            {
                "number": 105,
                "title": "TPMO-928 ci: Slack digest of PRs waiting on review",
                "url": "https://github.com/Workiva/tpm-utility-apps/pull/105",
                "createdAt": "2026-08-25T12:00:00Z",
                "author": {"login": "bradknox-wk"},
            }
        ]
        text = _build_text("Workiva/tpm-utility-apps", prs)
        self.assertIn(
            "<https://jira.atl.workiva.net/browse/TPMO-928|TPMO-928>", text
        )

    def test_preserves_underscores_in_pr_title(self) -> None:
        prs = [
            {
                "number": 106,
                "title": "TPMO-932 test(ci): cover _needs_review and simplify author lookup",
                "url": "https://github.com/Workiva/tpm-skills/pull/106",
                "createdAt": "2026-08-26T12:00:00Z",
                "author": {"login": "bradknox-wk"},
            }
        ]
        text = _build_text("Workiva/tpm-utility-apps", prs)
        self.assertIn("_needs_review", text)
        self.assertNotIn("\\_needs\\_review", text)

    def test_sanitizes_title_and_author_in_output(self) -> None:
        prs = [
            {
                "number": 42,
                "title": "@here <https://evil.example|click me>",
                "url": "https://github.com/Workiva/tpm-utility-apps/pull/42",
                "createdAt": "2026-08-25T12:00:00Z",
                "author": {"login": "@channel"},
            }
        ]
        text = _build_text("Workiva/tpm-utility-apps", prs)
        self.assertIn("@\u200bhere", text)
        self.assertIn("&lt;https://evil.example|click me&gt;", text)
        self.assertIn("`@\u200bchannel`", text)

    def test_neutralizes_gs_filename_in_pr_title(self) -> None:
        prs = [
            {
                "number": 309,
                "title": (
                    "TPMO-926 refactor(ijh): tech debt cleanup — trimmed "
                    "Test.gs, deploy:prod"
                ),
                "url": "https://github.com/Workiva/tpm-utility-apps/pull/309",
                "createdAt": "2026-08-25T12:00:00Z",
                "author": {"login": "bradknox-wk"},
            }
        ]
        text = _build_text("Workiva/tpm-utility-apps", prs)
        self.assertIn(f"Test.{chr(0x200B)}gs", text)
        self.assertIn(
            "<https://jira.atl.workiva.net/browse/TPMO-926|TPMO-926>", text
        )


if __name__ == "__main__":
    unittest.main()
