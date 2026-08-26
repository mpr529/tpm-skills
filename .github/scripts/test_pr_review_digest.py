#!/usr/bin/env python3
"""Unit tests for pr_review_digest helpers."""

from __future__ import annotations

import unittest

from pr_review_digest import _build_text, _escape_slack_mrkdwn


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


class BuildTextTests(unittest.TestCase):
    def test_sanitizes_title_and_author_in_output(self) -> None:
        prs = [
            {
                "number": 42,
                "title": "@here <https://evil.example|click me>",
                "url": "https://github.com/Workiva/tpm-skills/pull/42",
                "createdAt": "2026-08-25T12:00:00Z",
                "author": {"login": "@channel"},
            }
        ]
        text = _build_text("Workiva/tpm-skills", prs)
        self.assertIn("@\u200bhere", text)
        self.assertIn("&lt;https://evil.example|click me&gt;", text)
        self.assertIn("`@\u200bchannel`", text)


if __name__ == "__main__":
    unittest.main()
