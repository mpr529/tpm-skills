#!/usr/bin/env python3
"""Unit tests for pr_review_digest helpers."""

from __future__ import annotations

import unittest
from typing import Any
from pr_review_digest import (
    GQL,
    MAX_PRS,
    _age_label,
    _build_text,
    _escape_slack_backtick_value,
    _escape_slack_mrkdwn,
    _escape_slack_plain_text,
    _format_pr_title,
    _has_merge_conflicts,
    _human_approvers,
    _is_approved_not_mergeable,
    _is_bot_actor,
    _is_merge_ready,
    _linkify_jira_tickets,
    _needs_review,
    _neutralize_slack_gs_autolinks,
    _partition_prs,
    _should_post_digest,
)

MERGE_UNMET = "Merge Requirements Unmet"
MERGE_MET = "Merge Requirements Met"


def _labels(*names: str) -> dict[str, Any]:
    return {"nodes": [{"name": name} for name in names]}


def _review(state: str, login: str, typename: str = "User") -> dict[str, Any]:
    return {"state": state, "author": {"login": login, "__typename": typename}}


def _reviews(*nodes: dict[str, Any]) -> dict[str, Any]:
    return {"nodes": list(nodes)}


def _pr(**overrides: Any) -> dict[str, Any]:
    """A non-draft, human-authored, unreviewed PR; override any field per test."""
    pr: dict[str, Any] = {
        "number": 1,
        "title": "TPMO-1 example change",
        "url": "https://github.com/Workiva/tpm-skills/pull/1",
        "isDraft": False,
        "createdAt": "2026-09-03T20:03:03Z",
        "mergeable": "MERGEABLE",
        "reviewDecision": "REVIEW_REQUIRED",
        "author": {"login": "jacobmoss-wf", "__typename": "User"},
        "labels": _labels(MERGE_UNMET),
        "latestReviews": _reviews(),
    }
    pr.update(overrides)
    return pr


def _pr_draft() -> dict[str, Any]:
    return _pr(
        number=10,
        isDraft=True,
        latestReviews=_reviews(_review("COMMENTED", "github-actions", "Bot")),
    )


def _pr_dismissed() -> dict[str, Any]:
    return _pr(
        number=20,
        latestReviews=_reviews(_review("DISMISSED", "bradknox-wk")),
    )


def _pr_merge_ready() -> dict[str, Any]:
    return _pr(
        number=30,
        reviewDecision="APPROVED",
        labels=_labels(MERGE_MET),
        latestReviews=_reviews(_review("APPROVED", "bradknox-wk")),
    )


def _pr_commented() -> dict[str, Any]:
    return _pr(
        number=40,
        author={"login": "bradknox-wk", "__typename": "User"},
        latestReviews=_reviews(
            _review("COMMENTED", "cursor", "Bot"),
            _review("COMMENTED", "github-actions", "Bot"),
        ),
    )


def _pr_approved_not_mergeable() -> dict[str, Any]:
    return _pr(
        number=50,
        title="TPMO-998 Make something generally available",
        url="https://github.com/Workiva/tpm-skills/pull/50",
        reviewDecision="APPROVED",
        author={"login": "jasonerickson-wf", "__typename": "User"},
        labels=_labels(MERGE_UNMET, "risk: medium"),
        latestReviews=_reviews(
            _review("COMMENTED", "github-actions", "Bot"),
            _review("APPROVED", "bradknox-wk"),
        ),
    )


def _pr_changes_requested() -> dict[str, Any]:
    return _pr(
        number=60,
        reviewDecision="CHANGES_REQUESTED",
        latestReviews=_reviews(_review("CHANGES_REQUESTED", "bradknox-wk")),
    )


def _pr_conflicting() -> dict[str, Any]:
    return _pr(
        number=70,
        mergeable="CONFLICTING",
        latestReviews=_reviews(_review("APPROVED", "bradknox-wk")),
    )


class EscapeSlackMrkdwnTests(unittest.TestCase):
    def test_escapes_angle_brackets_and_ampersand(self) -> None:
        self.assertEqual(
            _escape_slack_mrkdwn("A & B <@U123|evil>"),
            "A &amp; B &lt;@U123|evil&gt;",
        )

    def test_neutralizes_here_channel_everyone(self) -> None:
        self.assertIn("@​here", _escape_slack_mrkdwn("@here please review"))
        self.assertIn("@​channel", _escape_slack_mrkdwn("@channel ping"))
        self.assertIn("@​EVERYONE", _escape_slack_mrkdwn("@EVERYONE"))

    def test_escapes_mrkdwn_formatting(self) -> None:
        self.assertEqual(_escape_slack_mrkdwn("*bold* _x_"), "\\*bold\\* \\_x\\_")

    def test_plain_text_preserves_underscores(self) -> None:
        self.assertEqual(
            _escape_slack_plain_text("cover _needs_review and simplify"),
            "cover _needs_review and simplify",
        )

    def test_backtick_value_escapes_angle_brackets_and_ampersand(self) -> None:
        self.assertEqual(
            _escape_slack_backtick_value("a & <b> `x`"),
            "a &amp; &lt;b&gt; 'x'",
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


class IsBotActorTests(unittest.TestCase):
    def test_graphql_app_actor_without_bot_suffix(self) -> None:
        self.assertTrue(_is_bot_actor({"login": "cursor", "__typename": "Bot"}))

    def test_known_bot_login_without_suffix(self) -> None:
        self.assertTrue(_is_bot_actor({"login": "github-actions"}))

    def test_bot_suffixed_login(self) -> None:
        self.assertTrue(_is_bot_actor({"login": "dependabot[bot]"}))
        self.assertTrue(_is_bot_actor({"login": "custom-bot[bot]"}))

    def test_human_actor(self) -> None:
        self.assertFalse(_is_bot_actor({"login": "bradknox-wk", "__typename": "User"}))

    def test_confirmed_user_is_not_demoted_by_bot_base_name(self) -> None:
        self.assertFalse(_is_bot_actor({"login": "cursor", "__typename": "User"}))
        self.assertFalse(_is_bot_actor({"login": "renovate", "__typename": "User"}))

    def test_known_machine_user_login(self) -> None:
        self.assertTrue(_is_bot_actor({"login": "cursoragent", "__typename": "User"}))

    def test_missing_or_empty_actor(self) -> None:
        self.assertFalse(_is_bot_actor(None))
        self.assertFalse(_is_bot_actor({}))


class IsMergeReadyTests(unittest.TestCase):
    def test_merge_requirements_met(self) -> None:
        self.assertTrue(_is_merge_ready(_pr_merge_ready()))

    def test_merge_requirements_unmet(self) -> None:
        self.assertFalse(_is_merge_ready(_pr_approved_not_mergeable()))

    def test_missing_labels_key(self) -> None:
        pr = _pr()
        del pr["labels"]
        self.assertFalse(_is_merge_ready(pr))

    def test_null_label_nodes(self) -> None:
        self.assertFalse(_is_merge_ready(_pr(labels={"nodes": None})))


class HumanApproversTests(unittest.TestCase):
    def test_returns_human_approver_login(self) -> None:
        self.assertEqual(_human_approvers(_pr_approved_not_mergeable()), ["bradknox-wk"])

    def test_ignores_bot_approvals(self) -> None:
        pr = _pr(latestReviews=_reviews(_review("APPROVED", "cursor", "Bot")))
        self.assertEqual(_human_approvers(pr), [])

    def test_ignores_dismissed_reviews(self) -> None:
        self.assertEqual(_human_approvers(_pr_dismissed()), [])

    def test_deduplicates_preserving_first_seen_order(self) -> None:
        pr = _pr(
            latestReviews=_reviews(
                _review("APPROVED", "bradknox-wk"),
                _review("APPROVED", "jacobmoss-wf"),
                _review("APPROVED", "bradknox-wk"),
            )
        )
        self.assertEqual(_human_approvers(pr), ["bradknox-wk", "jacobmoss-wf"])

    def test_tolerates_missing_reviews_and_authors(self) -> None:
        pr = _pr()
        del pr["latestReviews"]
        self.assertEqual(_human_approvers(pr), [])
        self.assertEqual(_human_approvers(_pr(latestReviews={"nodes": None})), [])
        self.assertEqual(
            _human_approvers(_pr(latestReviews={"nodes": [{"state": "APPROVED"}]})),
            [],
        )


class HasMergeConflictsTests(unittest.TestCase):
    def test_conflicting(self) -> None:
        self.assertTrue(_has_merge_conflicts(_pr(mergeable="CONFLICTING")))

    def test_mergeable(self) -> None:
        self.assertFalse(_has_merge_conflicts(_pr(mergeable="MERGEABLE")))

    def test_unknown(self) -> None:
        self.assertFalse(_has_merge_conflicts(_pr(mergeable="UNKNOWN")))


class IsApprovedNotMergeableTests(unittest.TestCase):
    def test_includes_approved_but_not_merge_ready(self) -> None:
        self.assertTrue(_is_approved_not_mergeable(_pr_approved_not_mergeable()))

    def test_excludes_merge_ready(self) -> None:
        self.assertFalse(_is_approved_not_mergeable(_pr_merge_ready()))

    def test_excludes_dismissed_approval(self) -> None:
        self.assertFalse(_is_approved_not_mergeable(_pr_dismissed()))

    def test_excludes_changes_requested(self) -> None:
        self.assertFalse(_is_approved_not_mergeable(_pr_changes_requested()))

    def test_excludes_drafts_with_an_approval(self) -> None:
        pr = _pr_approved_not_mergeable()
        pr["isDraft"] = True
        self.assertFalse(_is_approved_not_mergeable(pr))

    def test_excludes_bot_authored_prs_with_an_approval(self) -> None:
        pr = _pr_approved_not_mergeable()
        pr["author"] = {"login": "dependabot", "__typename": "Bot"}
        self.assertFalse(_is_approved_not_mergeable(pr))


class GraphqlQueryTests(unittest.TestCase):
    def test_requests_labels_and_latest_reviews(self) -> None:
        self.assertIn("labels(first: 100)", GQL)
        self.assertIn("latestReviews(first: 100)", GQL)
        self.assertIn("__typename", GQL)

    def test_requests_mergeable(self) -> None:
        self.assertIn("mergeable", GQL)


class PartitionPrsTests(unittest.TestCase):
    def test_three_way_partition(self) -> None:
        prs = [
            _pr_draft(),
            _pr_dismissed(),
            _pr_merge_ready(),
            _pr_commented(),
            _pr_approved_not_mergeable(),
            _pr_changes_requested(),
            _pr_conflicting(),
        ]
        conflicts, needs_review, approved_not_mergeable = _partition_prs(prs)
        self.assertEqual([pr["number"] for pr in conflicts], [70])
        self.assertEqual([pr["number"] for pr in needs_review], [20, 40])
        self.assertEqual([pr["number"] for pr in approved_not_mergeable], [50])

    def test_merge_conflict_trumps_approval(self) -> None:
        pr = _pr(
            number=80,
            mergeable="CONFLICTING",
            reviewDecision="APPROVED",
            latestReviews=_reviews(_review("APPROVED", "bradknox-wk")),
        )
        conflicts, needs_review, approved = _partition_prs([pr])
        self.assertEqual([p["number"] for p in conflicts], [80])
        self.assertEqual(needs_review, [])
        self.assertEqual(approved, [])

    def test_merge_conflict_trumps_needs_review(self) -> None:
        pr = _pr(number=81, mergeable="CONFLICTING")
        conflicts, needs_review, approved = _partition_prs([pr])
        self.assertEqual([p["number"] for p in conflicts], [81])
        self.assertEqual(needs_review, [])

    def test_empty_input(self) -> None:
        self.assertEqual(_partition_prs([]), ([], [], []))


class ShouldPostDigestTests(unittest.TestCase):
    def test_all_empty(self) -> None:
        self.assertFalse(_should_post_digest([], [], []))

    def test_conflicts_only(self) -> None:
        self.assertTrue(_should_post_digest([_pr_conflicting()], [], []))

    def test_needs_review_only(self) -> None:
        self.assertTrue(_should_post_digest([], [_pr_commented()], []))

    def test_approved_only(self) -> None:
        self.assertTrue(_should_post_digest([], [], [_pr_approved_not_mergeable()]))


class BuildTextTests(unittest.TestCase):
    def test_title_uses_repo_short_name(self) -> None:
        text = _build_text(
            "Workiva/tpm-skills",
            needs_review=[_pr_commented()],
        )
        self.assertIn("`tpm-skills`", text)
        self.assertIn("PR Review Digest", text)

    def test_empty_sections_are_hidden(self) -> None:
        text = _build_text(
            "Workiva/tpm-skills",
            needs_review=[_pr_commented()],
        )
        self.assertNotIn("Merge Conflicts", text)
        self.assertNotIn("Needs Another", text)
        self.assertIn("Could Use a Review", text)

    def test_all_empty_returns_empty_string(self) -> None:
        self.assertEqual(_build_text("Workiva/tpm-skills"), "")

    def test_conflicts_section_renders(self) -> None:
        text = _build_text(
            "Workiva/tpm-skills",
            conflicts=[_pr_conflicting()],
        )
        self.assertIn("⚠️", text)
        self.assertIn("Has Merge Conflicts", text)
        self.assertIn("#70", text)

    def test_approved_section_shows_approver(self) -> None:
        text = _build_text(
            "Workiva/tpm-skills",
            approved_not_mergeable=[_pr_approved_not_mergeable()],
        )
        self.assertIn("Has 1 Approval — Needs Another", text)
        self.assertIn("approved by `bradknox-wk`", text)
        self.assertIn("needs 1 more approval", text)

    def test_sub_bullet_format(self) -> None:
        text = _build_text(
            "Workiva/tpm-skills",
            needs_review=[_pr_commented()],
        )
        self.assertIn("    ◦ <", text)
        self.assertIn("• \U0001f50d", text)

    def test_age_label_appends_ago(self) -> None:
        self.assertTrue(_age_label("2026-09-09T12:00:00Z").endswith("ago"))

    def test_sanitizes_title_and_author_in_output(self) -> None:
        pr = _pr(
            number=42,
            title="@here <https://evil.example|click me>",
            author={"login": "@channel", "__typename": "User"},
        )
        text = _build_text("Workiva/tpm-skills", needs_review=[pr])
        self.assertIn("@​here", text)
        self.assertIn("&lt;https://evil.example|click me&gt;", text)
        self.assertIn("`@​channel`", text)

    def test_neutralizes_gs_filename_in_pr_title(self) -> None:
        pr = _pr(
            number=309,
            title="TPMO-926 refactor: trimmed Test.gs, deploy:prod",
        )
        text = _build_text("Workiva/tpm-skills", needs_review=[pr])
        self.assertIn(f"Test.{chr(0x200B)}gs", text)

    def test_links_jira_tickets_in_title(self) -> None:
        pr = _pr(
            number=105,
            title="TPMO-928 ci: Slack digest of PRs waiting on review",
        )
        text = _build_text("Workiva/tpm-skills", needs_review=[pr])
        self.assertIn(
            "<https://jira.atl.workiva.net/browse/TPMO-928|TPMO-928>", text
        )

    def test_collapses_approvers_beyond_the_first_two(self) -> None:
        pr = _pr(
            number=401,
            reviewDecision="APPROVED",
            latestReviews=_reviews(
                _review("APPROVED", "bradknox-wk"),
                _review("APPROVED", "jacobmoss-wf"),
                _review("APPROVED", "jasonerickson-wf"),
            ),
        )
        text = _build_text("Workiva/tpm-skills", approved_not_mergeable=[pr])
        self.assertIn("approved by `bradknox-wk`, `jacobmoss-wf` +1", text)
        self.assertNotIn("jasonerickson-wf", text)

    def test_truncates_section_independently(self) -> None:
        many = [
            _pr(number=500 + i) for i in range(MAX_PRS + 3)
        ]
        text = _build_text("Workiva/tpm-skills", needs_review=many)
        self.assertIn(f"({MAX_PRS + 3})", text)
        self.assertIn("_…and 3 more_", text)
        self.assertNotIn(f"#{500 + MAX_PRS}>", text)


if __name__ == "__main__":
    unittest.main()
