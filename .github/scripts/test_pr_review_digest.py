#!/usr/bin/env python3
"""Unit tests for pr_review_digest helpers."""

from __future__ import annotations

import unittest
from io import StringIO
from typing import Any
from unittest.mock import patch

from pr_review_digest import (
    GQL,
    MAX_PRS,
    UNKNOWN_MERGEABLE_MAX_ATTEMPTS,
    UNKNOWN_MERGEABLE_RETRY_SECONDS,
    _age_label,
    _build_text,
    _escape_slack_backtick_value,
    _escape_slack_mrkdwn,
    _escape_slack_plain_text,
    _fetch_prs,
    _format_pr_title,
    _has_merge_conflicts,
    _human_approvers,
    _is_actionable,
    _is_bot_actor,
    _is_digest_excluded_author,
    _is_merge_ready,
    _strip_jira_prefix,
    _is_approved_not_mergeable,
    _neutralize_slack_gs_autolinks,
    _needs_review,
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


def _pr_342_draft() -> dict[str, Any]:
    return _pr(
        number=342,
        isDraft=True,
        latestReviews=_reviews(_review("COMMENTED", "github-actions", "Bot")),
    )


def _pr_350_dismissed() -> dict[str, Any]:
    return _pr(
        number=350,
        latestReviews=_reviews(_review("DISMISSED", "bradknox-wk")),
    )


def _pr_352_merge_ready() -> dict[str, Any]:
    return _pr(
        number=352,
        reviewDecision="APPROVED",
        labels=_labels(MERGE_MET),
        latestReviews=_reviews(_review("APPROVED", "bradknox-wk")),
    )


def _pr_360_commented() -> dict[str, Any]:
    return _pr(
        number=360,
        author={"login": "bradknox-wk", "__typename": "User"},
        latestReviews=_reviews(
            _review("COMMENTED", "cursor", "Bot"),
            _review("COMMENTED", "github-actions", "Bot"),
        ),
    )


def _pr_363_draft() -> dict[str, Any]:
    return _pr(number=363, isDraft=True)


def _pr_364_approved_not_mergeable() -> dict[str, Any]:
    return _pr(
        number=364,
        title="TPMO-998 Make Initiative Dashboard launch tracking generally available",
        url="https://github.com/Workiva/tpm-skills/pull/364",
        reviewDecision="APPROVED",
        author={"login": "jasonerickson-wf", "__typename": "User"},
        labels=_labels(MERGE_UNMET, "risk: medium"),
        latestReviews=_reviews(
            _review("COMMENTED", "github-actions", "Bot"),
            _review("COMMENTED", "cursor", "Bot"),
            _review("APPROVED", "bradknox-wk"),
        ),
    )


def _pr_365_changes_requested() -> dict[str, Any]:
    return _pr(
        number=365,
        reviewDecision="CHANGES_REQUESTED",
        latestReviews=_reviews(_review("CHANGES_REQUESTED", "bradknox-wk")),
    )


def _pr_conflicting() -> dict[str, Any]:
    return _pr(
        number=400,
        mergeable="CONFLICTING",
        title="TPMO-1021 feat(dashboard): add Pillar lens",
        url="https://github.com/Workiva/tpm-skills/pull/400",
        author={"login": "jasonerickson-wf", "__typename": "User"},
    )


def _pr_conflicting_with_approval() -> dict[str, Any]:
    return _pr(
        number=376,
        mergeable="CONFLICTING",
        title="TPMO-1020 fix(dashboard): Committed completion date fallback",
        url="https://github.com/Workiva/tpm-skills/pull/376",
        reviewDecision="APPROVED",
        author={"login": "jasonerickson-wf", "__typename": "User"},
        latestReviews=_reviews(_review("APPROVED", "bradknox-wk")),
    )


class EscapeSlackMrkdwnTests(unittest.TestCase):
    def test_escapes_angle_brackets_and_ampersand(self) -> None:
        self.assertEqual(
            _escape_slack_mrkdwn("A & B <@U123|evil>"),
            "A &amp; B &lt;@U123|evil&gt;",
        )

    def test_neutralizes_here_channel_everyone(self) -> None:
        zwsp = "\u200b"
        self.assertIn(f"@{zwsp}here", _escape_slack_mrkdwn("@here please review"))
        self.assertIn(f"@{zwsp}channel", _escape_slack_mrkdwn("@channel ping"))
        self.assertIn(f"@{zwsp}EVERYONE", _escape_slack_mrkdwn("@EVERYONE"))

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


class StripJiraPrefixTests(unittest.TestCase):
    def test_strips_leading_ticket(self) -> None:
        self.assertEqual(
            _strip_jira_prefix("TPMO-928 add feature"),
            "add feature",
        )

    def test_strips_only_first_ticket(self) -> None:
        self.assertEqual(
            _strip_jira_prefix("TPMO-928 fix FEAT-42 regression"),
            "fix FEAT-42 regression",
        )

    def test_no_ticket_unchanged(self) -> None:
        self.assertEqual(_strip_jira_prefix("no tickets here"), "no tickets here")

    def test_leaves_non_leading_ticket(self) -> None:
        self.assertEqual(
            _strip_jira_prefix("fix(x): TPMO-926 cleanup"),
            "fix(x): TPMO-926 cleanup",
        )


class NeutralizeSlackGsAutolinksTests(unittest.TestCase):
    def test_breaks_gs_filename_autolink(self) -> None:
        result = _neutralize_slack_gs_autolinks("trimmed Test.gs, deploy:prod")
        self.assertIn(f"Test.{chr(0x200B)}gs", result)
        self.assertNotIn("Test.gs", result)

    def test_format_pr_title_strips_jira_and_neutralizes_gs(self) -> None:
        title = (
            "TPMO-926 refactor(ijh): tech debt cleanup — trimmed Test.gs, "
            "deploy:prod"
        )
        result = _format_pr_title(title)
        self.assertNotIn("TPMO-926", result)
        self.assertIn("refactor(ijh)", result)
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

    def test_includes_cursor_bot_authors(self) -> None:
        self.assertTrue(
            _needs_review(
                {
                    "isDraft": False,
                    "author": {"login": "cursor[bot]", "__typename": "Bot"},
                    "reviewDecision": "REVIEW_REQUIRED",
                }
            )
        )
        self.assertTrue(
            _needs_review(
                {
                    "isDraft": False,
                    "author": {"login": "cursor", "__typename": "Bot"},
                    "reviewDecision": "REVIEW_REQUIRED",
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


class IsDigestExcludedAuthorTests(unittest.TestCase):
    def test_includes_cursor_bot_authors(self) -> None:
        self.assertFalse(
            _is_digest_excluded_author({"login": "cursor[bot]", "__typename": "Bot"})
        )
        self.assertFalse(
            _is_digest_excluded_author({"login": "cursor", "__typename": "Bot"})
        )

    def test_excludes_other_bot_authors(self) -> None:
        self.assertTrue(
            _is_digest_excluded_author({"login": "dependabot[bot]", "__typename": "Bot"})
        )
        self.assertTrue(
            _is_digest_excluded_author({"login": "custom-bot[bot]"})
        )


class IsActionableTests(unittest.TestCase):
    def test_excludes_drafts(self) -> None:
        self.assertFalse(_is_actionable({"isDraft": True, "author": {"login": "human"}}))

    def test_includes_cursor_bot_authors(self) -> None:
        self.assertTrue(
            _is_actionable(
                {
                    "isDraft": False,
                    "author": {"login": "cursor[bot]", "__typename": "Bot"},
                }
            )
        )
        self.assertTrue(
            _is_actionable(
                {
                    "isDraft": False,
                    "author": {"login": "cursor", "__typename": "Bot"},
                }
            )
        )

    def test_excludes_other_bot_authors(self) -> None:
        self.assertFalse(
            _is_actionable(
                {
                    "isDraft": False,
                    "author": {"login": "dependabot[bot]", "__typename": "Bot"},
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
        self.assertTrue(_is_merge_ready(_pr_352_merge_ready()))

    def test_merge_requirements_unmet(self) -> None:
        self.assertFalse(_is_merge_ready(_pr_364_approved_not_mergeable()))

    def test_missing_labels_key(self) -> None:
        pr = _pr()
        del pr["labels"]
        self.assertFalse(_is_merge_ready(pr))

    def test_null_label_nodes(self) -> None:
        self.assertFalse(_is_merge_ready(_pr(labels={"nodes": None})))


class HumanApproversTests(unittest.TestCase):
    def test_returns_human_approver_login(self) -> None:
        self.assertEqual(_human_approvers(_pr_364_approved_not_mergeable()), ["bradknox-wk"])

    def test_ignores_bot_approvals(self) -> None:
        pr = _pr(latestReviews=_reviews(_review("APPROVED", "cursor", "Bot")))
        self.assertEqual(_human_approvers(pr), [])

    def test_ignores_dismissed_reviews(self) -> None:
        self.assertEqual(_human_approvers(_pr_350_dismissed()), [])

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


class IsApprovedNotMergeableTests(unittest.TestCase):
    def test_includes_approved_but_not_merge_ready(self) -> None:
        self.assertTrue(_is_approved_not_mergeable(_pr_364_approved_not_mergeable()))

    def test_excludes_merge_ready(self) -> None:
        self.assertFalse(_is_approved_not_mergeable(_pr_352_merge_ready()))

    def test_excludes_dismissed_approval(self) -> None:
        self.assertFalse(_is_approved_not_mergeable(_pr_350_dismissed()))

    def test_excludes_changes_requested(self) -> None:
        self.assertFalse(_is_approved_not_mergeable(_pr_365_changes_requested()))

    def test_excludes_drafts_with_an_approval(self) -> None:
        pr = _pr_364_approved_not_mergeable()
        pr["isDraft"] = True
        self.assertFalse(_is_approved_not_mergeable(pr))

    def test_excludes_bot_authored_prs_with_an_approval(self) -> None:
        pr = _pr_364_approved_not_mergeable()
        pr["author"] = {"login": "dependabot", "__typename": "Bot"}
        self.assertFalse(_is_approved_not_mergeable(pr))

    def test_includes_cursor_bot_authored_prs_with_human_approval(self) -> None:
        pr = _pr_364_approved_not_mergeable()
        pr["author"] = {"login": "cursor[bot]", "__typename": "Bot"}
        self.assertTrue(_is_approved_not_mergeable(pr))

    def test_excludes_merge_conflicts(self) -> None:
        self.assertFalse(_is_approved_not_mergeable(_pr_conflicting_with_approval()))

    def test_includes_unknown_mergeable(self) -> None:
        pr = _pr_364_approved_not_mergeable()
        pr["mergeable"] = "UNKNOWN"
        self.assertTrue(_is_approved_not_mergeable(pr))


class HasMergeConflictsTests(unittest.TestCase):
    def test_conflicting_pr(self) -> None:
        self.assertTrue(_has_merge_conflicts(_pr(mergeable="CONFLICTING")))

    def test_mergeable_pr(self) -> None:
        self.assertFalse(_has_merge_conflicts(_pr(mergeable="MERGEABLE")))

    def test_unknown_mergeable(self) -> None:
        self.assertFalse(_has_merge_conflicts(_pr(mergeable="UNKNOWN")))

    def test_missing_mergeable(self) -> None:
        pr = _pr()
        del pr["mergeable"]
        self.assertFalse(_has_merge_conflicts(pr))


class GraphqlQueryTests(unittest.TestCase):
    def test_requests_labels_and_latest_reviews(self) -> None:
        self.assertIn("labels(first: 100)", GQL)
        self.assertIn("latestReviews(first: 100)", GQL)
        self.assertIn("__typename", GQL)

    def test_requests_mergeable(self) -> None:
        self.assertIn("mergeable", GQL)


class PartitionPrsTests(unittest.TestCase):
    def test_classifies_review_required_with_dismissed_review(self) -> None:
        prs = [
            _pr_342_draft(),
            _pr_350_dismissed(),
            _pr_352_merge_ready(),
            _pr_360_commented(),
            _pr_363_draft(),
            _pr_364_approved_not_mergeable(),
            _pr_365_changes_requested(),
        ]
        conflicts, needs_review, approved_not_mergeable = _partition_prs(prs)
        self.assertEqual(conflicts, [])
        self.assertEqual([pr["number"] for pr in needs_review], [350, 360])
        self.assertEqual([pr["number"] for pr in approved_not_mergeable], [364])

    def test_overlapping_pr_lands_only_in_approved_bucket(self) -> None:
        overlap = _pr(
            number=400,
            reviewDecision="REVIEW_REQUIRED",
            latestReviews=_reviews(_review("APPROVED", "bradknox-wk")),
        )
        conflicts, needs_review, approved_not_mergeable = _partition_prs([overlap])
        self.assertEqual(conflicts, [])
        self.assertEqual(needs_review, [])
        self.assertEqual([pr["number"] for pr in approved_not_mergeable], [400])

    def test_merge_conflict_trumps_all_other_sections(self) -> None:
        conflicting = _pr_conflicting()
        conflicts, needs_review, approved_not_mergeable = _partition_prs([conflicting])
        self.assertEqual([pr["number"] for pr in conflicts], [400])
        self.assertEqual(needs_review, [])
        self.assertEqual(approved_not_mergeable, [])

    def test_merge_conflict_with_approval_still_in_conflicts(self) -> None:
        pr = _pr_conflicting_with_approval()
        conflicts, needs_review, approved_not_mergeable = _partition_prs([pr])
        self.assertEqual([pr["number"] for pr in conflicts], [376])
        self.assertEqual(needs_review, [])
        self.assertEqual(approved_not_mergeable, [])

    def test_mixed_partition(self) -> None:
        prs = [
            _pr_conflicting(),
            _pr_360_commented(),
            _pr_364_approved_not_mergeable(),
            _pr_conflicting_with_approval(),
        ]
        conflicts, needs_review, approved_not_mergeable = _partition_prs(prs)
        self.assertEqual([pr["number"] for pr in conflicts], [400, 376])
        self.assertEqual([pr["number"] for pr in needs_review], [360])
        self.assertEqual([pr["number"] for pr in approved_not_mergeable], [364])

    def test_empty_input(self) -> None:
        self.assertEqual(_partition_prs([]), ([], [], []))

    def test_unknown_mergeable_lands_in_needs_review(self) -> None:
        pr = _pr(number=90, mergeable="UNKNOWN")
        conflicts, needs_review, approved_not_mergeable = _partition_prs([pr])
        self.assertEqual(conflicts, [])
        self.assertEqual([item["number"] for item in needs_review], [90])
        self.assertEqual(approved_not_mergeable, [])

    def test_unknown_with_approval_lands_in_approved(self) -> None:
        pr = _pr_364_approved_not_mergeable()
        pr["mergeable"] = "UNKNOWN"
        conflicts, needs_review, approved_not_mergeable = _partition_prs([pr])
        self.assertEqual(conflicts, [])
        self.assertEqual(needs_review, [])
        self.assertEqual([item["number"] for item in approved_not_mergeable], [364])


class AgeLabelTests(unittest.TestCase):
    def test_age_label_includes_ago_suffix(self) -> None:
        self.assertTrue(_age_label("2026-09-03T20:03:03Z").endswith(" ago"))


class ShouldPostDigestTests(unittest.TestCase):
    def test_all_empty_returns_false(self) -> None:
        self.assertFalse(_should_post_digest([], [], []))

    def test_conflicts_only(self) -> None:
        self.assertTrue(_should_post_digest([_pr_conflicting()], [], []))

    def test_needs_review_only(self) -> None:
        self.assertTrue(_should_post_digest([], [_pr_360_commented()], []))

    def test_approved_only(self) -> None:
        self.assertTrue(
            _should_post_digest([], [], [_pr_364_approved_not_mergeable()])
        )


class BuildTextTests(unittest.TestCase):
    @patch("pr_review_digest.datetime")
    def test_header_uses_repo_name_not_full_path(self, mock_dt: Any) -> None:
        from datetime import datetime as real_dt, timezone as real_tz

        mock_dt.now.return_value = real_dt(2026, 9, 10, 12, 0, tzinfo=real_tz.utc)
        mock_dt.fromisoformat = real_dt.fromisoformat
        text = _build_text(
            "tpm-skills",
            needs_review=[_pr_360_commented()],
        )
        self.assertIn("*PR Review Digest — 2026-09-10* — `tpm-skills`", text)

    @patch("pr_review_digest.datetime")
    def test_bullet_sub_bullet_format(self, mock_dt: Any) -> None:
        from datetime import datetime as real_dt, timezone as real_tz

        mock_dt.now.return_value = real_dt(2026, 9, 10, 12, 0, tzinfo=real_tz.utc)
        mock_dt.fromisoformat = real_dt.fromisoformat
        text = _build_text(
            "tpm-skills",
            needs_review=[_pr_360_commented()],
        )
        self.assertIn("\U0001f50d *Could Use a Review* (1)", text)
        self.assertIn("• <", text)

    @patch("pr_review_digest.datetime")
    def test_empty_sections_are_hidden(self, mock_dt: Any) -> None:
        from datetime import datetime as real_dt, timezone as real_tz

        mock_dt.now.return_value = real_dt(2026, 9, 10, 12, 0, tzinfo=real_tz.utc)
        mock_dt.fromisoformat = real_dt.fromisoformat
        text = _build_text(
            "tpm-skills",
            needs_review=[_pr_360_commented()],
        )
        self.assertNotIn("Has Merge Conflicts", text)
        self.assertNotIn("Approved — not merge-ready", text)

    def test_all_empty_returns_empty_string(self) -> None:
        self.assertEqual(_build_text("tpm-skills"), "")

    @patch("pr_review_digest.datetime")
    def test_conflicts_section_renders_first(self, mock_dt: Any) -> None:
        from datetime import datetime as real_dt, timezone as real_tz

        mock_dt.now.return_value = real_dt(2026, 9, 10, 12, 0, tzinfo=real_tz.utc)
        mock_dt.fromisoformat = real_dt.fromisoformat
        text = _build_text(
            "tpm-skills",
            conflicts=[_pr_conflicting()],
            needs_review=[_pr_360_commented()],
            approved_not_mergeable=[_pr_364_approved_not_mergeable()],
        )
        conflict_pos = text.index("Has Merge Conflicts")
        review_pos = text.index("Could Use a Review")
        approval_pos = text.index("Approved — not merge-ready")
        self.assertLess(conflict_pos, review_pos)
        self.assertLess(review_pos, approval_pos)

    @patch("pr_review_digest.datetime")
    def test_approval_section_shows_approver_line(self, mock_dt: Any) -> None:
        from datetime import datetime as real_dt, timezone as real_tz

        mock_dt.now.return_value = real_dt(2026, 9, 10, 12, 0, tzinfo=real_tz.utc)
        mock_dt.fromisoformat = real_dt.fromisoformat
        text = _build_text(
            "tpm-skills",
            approved_not_mergeable=[_pr_364_approved_not_mergeable()],
        )
        self.assertIn("Approved — not merge-ready", text)
        self.assertIn("✅ approved by `bradknox-wk`", text)
        self.assertIn("needs 1 more approval", text)
        self.assertNotIn("Has 1 Approval — Needs Another", text)

    @patch("pr_review_digest.datetime")
    def test_collapses_approvers_beyond_the_first_two(self, mock_dt: Any) -> None:
        from datetime import datetime as real_dt, timezone as real_tz

        mock_dt.now.return_value = real_dt(2026, 9, 10, 12, 0, tzinfo=real_tz.utc)
        mock_dt.fromisoformat = real_dt.fromisoformat
        pr = _pr(
            number=401,
            reviewDecision="APPROVED",
            latestReviews=_reviews(
                _review("APPROVED", "bradknox-wk"),
                _review("APPROVED", "jacobmoss-wf"),
                _review("APPROVED", "jasonerickson-wf"),
            ),
        )
        text = _build_text("tpm-skills", approved_not_mergeable=[pr])
        self.assertIn("approved by `bradknox-wk`, `jacobmoss-wf` +1", text)
        self.assertNotIn("jasonerickson-wf", text)
        self.assertNotIn("needs 1 more approval", text)

    @patch("pr_review_digest.datetime")
    def test_truncates_section_independently(self, mock_dt: Any) -> None:
        from datetime import datetime as real_dt, timezone as real_tz

        mock_dt.now.return_value = real_dt(2026, 9, 10, 12, 0, tzinfo=real_tz.utc)
        mock_dt.fromisoformat = real_dt.fromisoformat
        many = [
            _pr(
                number=500 + i,
                reviewDecision="APPROVED",
                latestReviews=_reviews(_review("APPROVED", "bradknox-wk")),
            )
            for i in range(MAX_PRS + 3)
        ]
        text = _build_text("tpm-skills", approved_not_mergeable=many)
        self.assertIn(f"({MAX_PRS + 3})", text)
        self.assertIn("…and 3 more_", text)

    @patch("pr_review_digest.datetime")
    def test_sanitizes_title_and_author(self, mock_dt: Any) -> None:
        from datetime import datetime as real_dt, timezone as real_tz

        mock_dt.now.return_value = real_dt(2026, 9, 10, 12, 0, tzinfo=real_tz.utc)
        mock_dt.fromisoformat = real_dt.fromisoformat
        pr = _pr(
            number=42,
            title="@here <https://evil.example|click me>",
            url="https://github.com/Workiva/tpm-skills/pull/42",
            author={"login": "@channel", "__typename": "User"},
        )
        text = _build_text("tpm-skills", needs_review=[pr])
        zwsp = "\u200b"
        self.assertIn(f"@{zwsp}here", text)
        self.assertIn("&lt;https://evil.example|click me&gt;", text)
        self.assertIn(f"`@{zwsp}channel`", text)

    @patch("pr_review_digest.datetime")
    def test_neutralizes_gs_filename_in_pr_title(self, mock_dt: Any) -> None:
        from datetime import datetime as real_dt, timezone as real_tz

        mock_dt.now.return_value = real_dt(2026, 9, 10, 12, 0, tzinfo=real_tz.utc)
        mock_dt.fromisoformat = real_dt.fromisoformat
        pr = _pr(
            number=309,
            title="TPMO-926 refactor: trimmed Test.gs, deploy:prod",
            url="https://github.com/Workiva/tpm-skills/pull/309",
        )
        text = _build_text("tpm-skills", needs_review=[pr])
        self.assertIn(f"Test.{chr(0x200B)}gs", text)
        self.assertNotIn("TPMO-926", text)
        self.assertIn("refactor:", text)

    @patch("pr_review_digest.datetime")
    def test_header_splits_owner_name(self, mock_dt: Any) -> None:
        from datetime import datetime as real_dt, timezone as real_tz

        mock_dt.now.return_value = real_dt(2026, 9, 10, 12, 0, tzinfo=real_tz.utc)
        mock_dt.fromisoformat = real_dt.fromisoformat
        text = _build_text(
            "Workiva/tpm-skills",
            needs_review=[_pr_360_commented()],
        )
        self.assertIn("`tpm-skills`", text)
        self.assertNotIn("`Workiva/tpm-skills`", text)


class FetchPrsTests(unittest.TestCase):
    @patch("pr_review_digest._graphql")
    def test_retries_once_when_actionable_pr_is_unknown(self, mock_gql: Any) -> None:
        unknown = _pr(mergeable="UNKNOWN")
        resolved = _pr(mergeable="MERGEABLE")
        mock_gql.side_effect = [[unknown], [resolved]]
        slept: list[float] = []
        result = _fetch_prs("t", "o", "n", _sleep=slept.append)
        self.assertEqual(slept, [UNKNOWN_MERGEABLE_RETRY_SECONDS])
        self.assertEqual(result, [resolved])
        self.assertEqual(mock_gql.call_count, 2)

    @patch("pr_review_digest._graphql")
    def test_does_not_retry_when_no_unknown(self, mock_gql: Any) -> None:
        prs = [_pr()]
        mock_gql.return_value = prs
        slept: list[float] = []
        self.assertEqual(_fetch_prs("t", "o", "n", _sleep=slept.append), prs)
        self.assertEqual(slept, [])
        self.assertEqual(mock_gql.call_count, 1)

    @patch("pr_review_digest._graphql")
    def test_does_not_retry_unknown_on_drafts(self, mock_gql: Any) -> None:
        draft = _pr_342_draft()
        draft["mergeable"] = "UNKNOWN"
        mock_gql.return_value = [draft]
        slept: list[float] = []
        self.assertEqual(_fetch_prs("t", "o", "n", _sleep=slept.append), [draft])
        self.assertEqual(slept, [])

    @patch("pr_review_digest._graphql")
    def test_retries_until_max_attempts_when_still_unknown(
        self, mock_gql: Any
    ) -> None:
        unknown = _pr(number=90, mergeable="UNKNOWN")
        mock_gql.return_value = [unknown]
        slept: list[float] = []
        with patch("sys.stderr", new_callable=StringIO):
            result = _fetch_prs("t", "o", "n", _sleep=slept.append)
        extra = UNKNOWN_MERGEABLE_MAX_ATTEMPTS - 1
        self.assertEqual(slept, [UNKNOWN_MERGEABLE_RETRY_SECONDS] * extra)
        self.assertEqual(result, [unknown])
        self.assertEqual(mock_gql.call_count, UNKNOWN_MERGEABLE_MAX_ATTEMPTS)

    @patch("pr_review_digest._graphql")
    def test_warns_when_unknown_persists(self, mock_gql: Any) -> None:
        unknown = _pr(number=90, mergeable="UNKNOWN")
        mock_gql.return_value = [unknown]
        with patch("sys.stderr", new_callable=StringIO) as err:
            _fetch_prs("t", "o", "n", _sleep=lambda _: None)
        logged = err.getvalue()
        self.assertIn("#90", logged)
        self.assertIn("UNKNOWN", logged)


if __name__ == "__main__":
    unittest.main()
