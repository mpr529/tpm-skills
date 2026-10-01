#!/usr/bin/env python3
"""Unit tests for create_jira_pr_ticket helpers."""

from __future__ import annotations

import io
import os
import unittest
from unittest import mock

import requests

from create_jira_pr_ticket import (
    build_issue_summary,
    build_prepended_title,
    env_flag,
    jira_assignee_search_queries,
    main,
    pick_in_progress_transition_id,
    pick_jira_username,
    pr_tracking_label,
    repo_slug,
    report_transition_failure,
    report_unresolved_assignee,
    resolve_jira_base_url,
    title_has_jira_key,
    title_update_for_ticket,
    transition_jira_issue_to_in_progress,
    work_emails_from_commits,
)


class TitleHasJiraKeyTests(unittest.TestCase):
    def test_detects_leading_key(self) -> None:
        self.assertTrue(title_has_jira_key("TPMO-933 Fix whitespace"))

    def test_detects_embedded_key(self) -> None:
        self.assertTrue(title_has_jira_key("Fix TPMO-933 whitespace"))

    def test_no_key_returns_false(self) -> None:
        self.assertFalse(title_has_jira_key("Fix dashboard list whitespace"))

    def test_lowercase_word_does_not_match(self) -> None:
        self.assertFalse(title_has_jira_key("some random title with word-123"))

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


class TitleUpdateForTicketTests(unittest.TestCase):
    def test_returns_prepended_title(self) -> None:
        self.assertEqual(
            title_update_for_ticket("Add skill validator", "TPMO-940"),
            "TPMO-940 Add skill validator",
        )

    def test_skips_when_key_already_present(self) -> None:
        self.assertIsNone(title_update_for_ticket("TPMO-940 Add skill validator", "TPMO-941"))

    def test_uses_current_title_after_user_edit(self) -> None:
        self.assertEqual(
            title_update_for_ticket("Renamed by author", "TPMO-940"),
            "TPMO-940 Renamed by author",
        )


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


class JiraAssigneeSearchQueriesTests(unittest.TestCase):
    def test_prefers_display_name_before_login(self) -> None:
        self.assertEqual(
            jira_assignee_search_queries("bradknox-wk", "Brad Knox"),
            ["Brad Knox", "bradknox-wk"],
        )

    def test_login_only_when_no_display_name(self) -> None:
        self.assertEqual(jira_assignee_search_queries("bradknox-wk", None), ["bradknox-wk"])

    def test_commit_emails_and_usernames_come_first(self) -> None:
        self.assertEqual(
            jira_assignee_search_queries(
                "jasonerickson-wf", None, ["jason.erickson@workiva.com"]
            ),
            ["jason.erickson@workiva.com", "jason.erickson", "jasonerickson-wf"],
        )


def _commit(login: str | None, email: str) -> dict:
    return {
        "author": {"login": login} if login else None,
        "commit": {"author": {"email": email}},
    }


class WorkEmailsFromCommitsTests(unittest.TestCase):
    def test_keeps_author_work_emails_most_frequent_first(self) -> None:
        commits = [
            _commit("rickmaples-wf", "rick.maples@webfilings.com"),
            _commit("rickmaples-wf", "Rick.Maples@workiva.com"),
            _commit("rickmaples-wf", "rick.maples@workiva.com"),
        ]
        self.assertEqual(
            work_emails_from_commits(commits, "RickMaples-wf"),
            ["rick.maples@workiva.com", "rick.maples@webfilings.com"],
        )

    def test_ignores_other_authors_bots_and_personal_email(self) -> None:
        commits = [
            _commit("jasonerickson-wf", "jason@example.com"),
            _commit("cursoragent", "cursoragent@cursor.com"),
            _commit(None, "someone.else@workiva.com"),
            _commit("bradknox-wk", "brad.knox@workiva.com"),
        ]
        self.assertEqual(work_emails_from_commits(commits, "jasonerickson-wf"), [])

    def test_non_list_response_is_empty(self) -> None:
        self.assertEqual(work_emails_from_commits({"message": "x"}, "a"), [])


class EnvFlagTests(unittest.TestCase):
    def test_truthy_values(self) -> None:
        for value in ("true", "True", "1", "yes"):
            with self.subTest(value=value):
                with mock.patch.dict(os.environ, {"PR_IS_DRAFT": value}):
                    self.assertTrue(env_flag("PR_IS_DRAFT"))

    def test_falsey_values(self) -> None:
        for value in ("", "false", "0", "no"):
            with self.subTest(value=value):
                with mock.patch.dict(os.environ, {"PR_IS_DRAFT": value}, clear=False):
                    self.assertFalse(env_flag("PR_IS_DRAFT"))


class PickJiraUsernameTests(unittest.TestCase):
    def test_exact_display_name_match(self) -> None:
        users = [
            {"name": "brad.knox", "displayName": "Brad Knox"},
            {"name": "other.user", "displayName": "Other User"},
        ]
        self.assertEqual(
            pick_jira_username(users, display_name="Brad Knox"),
            "brad.knox",
        )

    def test_single_result_without_display_name(self) -> None:
        users = [{"name": "brad.knox", "displayName": "Brad Knox"}]
        self.assertEqual(pick_jira_username(users, display_name=None), "brad.knox")

    def test_exact_username_query_beats_prefix_matches(self) -> None:
        users = [
            {"name": "jason.erickson", "displayName": "Jason Erickson"},
            {"name": "jason.erickson2", "displayName": "Jason Erickson"},
        ]
        self.assertEqual(
            pick_jira_username(users, display_name=None, query="jason.erickson"),
            "jason.erickson",
        )

    def test_exact_email_query_match(self) -> None:
        users = [
            {"name": "jacob.moss", "emailAddress": "Jacob.Moss@workiva.com"},
            {"name": "jacob.mossman", "emailAddress": "jacob.mossman@workiva.com"},
        ]
        self.assertEqual(
            pick_jira_username(users, display_name=None, query="jacob.moss@workiva.com"),
            "jacob.moss",
        )

    def test_ambiguous_results_return_none(self) -> None:
        users = [
            {"name": "brad.knox", "displayName": "Brad Knox"},
            {"name": "brad.knox2", "displayName": "Brad Knox Jr."},
        ]
        self.assertIsNone(pick_jira_username(users, display_name=None))


class PickInProgressTransitionIdTests(unittest.TestCase):
    def test_picks_transition_whose_to_status_is_in_progress(self) -> None:
        transitions = [
            {"id": "11", "name": "To Do", "to": {"name": "Not Yet Started"}},
            {"id": "21", "name": "Start work", "to": {"name": "In Progress"}},
        ]
        self.assertEqual(pick_in_progress_transition_id(transitions), "21")

    def test_picks_transition_named_in_progress(self) -> None:
        transitions = [
            {"id": "21", "name": "In Progress", "to": {"name": "Working on it"}},
        ]
        self.assertEqual(pick_in_progress_transition_id(transitions), "21")

    def test_returns_none_when_no_in_progress_transition(self) -> None:
        transitions = [
            {"id": "31", "name": "Done", "to": {"name": "Done"}},
        ]
        self.assertIsNone(pick_in_progress_transition_id(transitions))


class TransitionJiraIssueToInProgressTests(unittest.TestCase):
    def test_skips_when_already_in_progress(self) -> None:
        with mock.patch(
            "create_jira_pr_ticket._jira_request",
            return_value={"fields": {"status": {"name": "In Progress"}}},
        ) as request:
            transition_jira_issue_to_in_progress(
                "https://jira.atl.workiva.net",
                "token",
                "TPMO-939",
            )
        request.assert_called_once()
        self.assertEqual(request.call_args.args[0], "GET")
        self.assertIn("/issue/TPMO-939", request.call_args.args[1])

    def test_posts_matching_transition_id(self) -> None:
        responses = [
            {"fields": {"status": {"name": "Not Yet Started"}}},
            {
                "transitions": [
                    {
                        "id": "21",
                        "name": "In Progress",
                        "to": {"name": "In Progress"},
                    }
                ]
            },
            None,
        ]

        def fake_jira(*_args: object, **_kwargs: object) -> object:
            return responses.pop(0)

        with mock.patch(
            "create_jira_pr_ticket._jira_request",
            side_effect=fake_jira,
        ) as request:
            transition_jira_issue_to_in_progress(
                "https://jira.atl.workiva.net",
                "token",
                "TPMO-939",
            )
        self.assertEqual(request.call_count, 3)
        method, path = request.call_args.args[0], request.call_args.args[1]
        self.assertEqual(method, "POST")
        self.assertEqual(path, "/rest/api/2/issue/TPMO-939/transitions")
        self.assertEqual(
            request.call_args.kwargs["payload"],
            {"transition": {"id": "21"}},
        )

    def test_skips_post_when_no_in_progress_transition(self) -> None:
        responses = [
            {"fields": {"status": {"name": "Not Yet Started"}}},
            {"transitions": [{"id": "31", "name": "Done", "to": {"name": "Done"}}]},
        ]

        def fake_jira(*_args: object, **_kwargs: object) -> object:
            return responses.pop(0)

        with mock.patch(
            "create_jira_pr_ticket._jira_request",
            side_effect=fake_jira,
        ) as request:
            transition_jira_issue_to_in_progress(
                "https://jira.atl.workiva.net",
                "token",
                "TPMO-939",
            )
        self.assertEqual(request.call_count, 2)
        self.assertEqual(request.call_args.args[0], "GET")


def _main_env() -> mock._patch:
    return mock.patch.dict(
        os.environ,
        {
            "GITHUB_TOKEN": "g",
            "GITHUB_REPOSITORY": "Workiva/tpm-skills",
            "PR_NUMBER": "112",
            "JIRA_API_TOKEN": "j",
            "JIRA_BASE_URL": "https://jira.atl.workiva.net",
            "PR_IS_DRAFT": "false",
        },
    )


class ReportTransitionFailureTests(unittest.TestCase):
    def test_emits_github_actions_warning(self) -> None:
        stderr = io.StringIO()
        with mock.patch("sys.stderr", stderr):
            report_transition_failure("TPMO-947", requests.HTTPError("403"))
        text = stderr.getvalue()
        self.assertIn("::warning::", text)
        self.assertIn("TPMO-947", text)
        self.assertIn("In Progress", text)


class ReportUnresolvedAssigneeTests(unittest.TestCase):
    def test_emits_github_actions_warning_with_queries(self) -> None:
        stdout = io.StringIO()
        with mock.patch("sys.stdout", stdout):
            report_unresolved_assignee("jacobmoss-wf", ["jacobmoss-wf"])
        text = stdout.getvalue()
        self.assertIn("::warning title=Jira assignee::", text)
        self.assertIn("'jacobmoss-wf'", text)
        self.assertIn("unassigned", text)


class MainTransitionTests(unittest.TestCase):
    def test_transitions_after_creating_ticket(self) -> None:
        pr = {
            "title": "chore: foo",
            "html_url": "https://github.com/Workiva/tpm-skills/pull/112",
            "user": {"login": "bradknox-wk"},
            "assignees": [],
        }
        with _main_env():
            with mock.patch(
                "create_jira_pr_ticket._github_request",
                return_value=pr,
            ):
                with mock.patch(
                    "create_jira_pr_ticket.resolve_github_display_name",
                    return_value="Brad Knox",
                ):
                    with mock.patch("create_jira_pr_ticket.assign_github_pull_request"):
                        with mock.patch(
                            "create_jira_pr_ticket.find_jira_assignee",
                            return_value="brad.knox",
                        ):
                            with mock.patch(
                                "create_jira_pr_ticket.find_existing_ticket",
                                return_value=None,
                            ):
                                with mock.patch(
                                    "create_jira_pr_ticket.create_tpmo_task",
                                    return_value="TPMO-947",
                                ):
                                    with mock.patch(
                                        "create_jira_pr_ticket.transition_jira_issue_to_in_progress"
                                    ) as transition:
                                        with mock.patch(
                                            "create_jira_pr_ticket.fetch_pull_request_title",
                                            return_value="chore: foo",
                                        ):
                                            self.assertEqual(main(), 0)
        transition.assert_called_once_with(
            "https://jira.atl.workiva.net",
            "j",
            "TPMO-947",
        )

    def test_transitions_when_reusing_ticket(self) -> None:
        pr = {
            "title": "chore: foo",
            "html_url": "https://github.com/Workiva/tpm-skills/pull/112",
            "user": {"login": "bradknox-wk"},
            "assignees": [],
        }
        with _main_env():
            with mock.patch(
                "create_jira_pr_ticket._github_request",
                return_value=pr,
            ):
                with mock.patch(
                    "create_jira_pr_ticket.resolve_github_display_name",
                    return_value="Brad Knox",
                ):
                    with mock.patch("create_jira_pr_ticket.assign_github_pull_request"):
                        with mock.patch(
                            "create_jira_pr_ticket.find_jira_assignee",
                            return_value="brad.knox",
                        ):
                            with mock.patch(
                                "create_jira_pr_ticket.find_existing_ticket",
                                return_value="TPMO-947",
                            ):
                                with mock.patch("create_jira_pr_ticket.assign_jira_issue"):
                                    with mock.patch(
                                        "create_jira_pr_ticket.transition_jira_issue_to_in_progress"
                                    ) as transition:
                                        with mock.patch(
                                            "create_jira_pr_ticket.fetch_pull_request_title",
                                            return_value="chore: foo",
                                        ):
                                            self.assertEqual(main(), 0)
        transition.assert_called_once_with(
            "https://jira.atl.workiva.net",
            "j",
            "TPMO-947",
        )

    def test_title_still_updates_when_transition_fails(self) -> None:
        pr = {
            "title": "chore: foo",
            "html_url": "https://github.com/Workiva/tpm-skills/pull/112",
            "user": {"login": "bradknox-wk"},
            "assignees": [],
        }
        github = mock.Mock(return_value=pr)
        with _main_env():
            with mock.patch(
                "create_jira_pr_ticket._github_request",
                github,
            ):
                with mock.patch(
                    "create_jira_pr_ticket.resolve_github_display_name",
                    return_value="Brad Knox",
                ):
                    with mock.patch("create_jira_pr_ticket.assign_github_pull_request"):
                        with mock.patch(
                            "create_jira_pr_ticket.find_jira_assignee",
                            return_value="brad.knox",
                        ):
                            with mock.patch(
                                "create_jira_pr_ticket.find_existing_ticket",
                                return_value=None,
                            ):
                                with mock.patch(
                                    "create_jira_pr_ticket.create_tpmo_task",
                                    return_value="TPMO-947",
                                ):
                                    with mock.patch(
                                        "create_jira_pr_ticket.transition_jira_issue_to_in_progress",
                                        side_effect=requests.HTTPError("403"),
                                    ):
                                        with mock.patch(
                                            "create_jira_pr_ticket.fetch_pull_request_title",
                                            return_value="chore: foo",
                                        ):
                                            self.assertEqual(main(), 0)
        patch_calls = [
            call
            for call in github.call_args_list
            if call.args and call.args[0] == "PATCH"
        ]
        self.assertEqual(len(patch_calls), 1)
        self.assertEqual(
            patch_calls[0].args[3],
            {"title": "TPMO-947 chore: foo"},
        )

    def test_title_still_updates_when_transition_times_out(self) -> None:
        pr = {
            "title": "chore: foo",
            "html_url": "https://github.com/Workiva/tpm-skills/pull/112",
            "user": {"login": "bradknox-wk"},
            "assignees": [],
        }
        github = mock.Mock(return_value=pr)
        with _main_env():
            with mock.patch(
                "create_jira_pr_ticket._github_request",
                github,
            ):
                with mock.patch(
                    "create_jira_pr_ticket.resolve_github_display_name",
                    return_value="Brad Knox",
                ):
                    with mock.patch("create_jira_pr_ticket.assign_github_pull_request"):
                        with mock.patch(
                            "create_jira_pr_ticket.find_jira_assignee",
                            return_value="brad.knox",
                        ):
                            with mock.patch(
                                "create_jira_pr_ticket.find_existing_ticket",
                                return_value=None,
                            ):
                                with mock.patch(
                                    "create_jira_pr_ticket.create_tpmo_task",
                                    return_value="TPMO-947",
                                ):
                                    with mock.patch(
                                        "create_jira_pr_ticket.transition_jira_issue_to_in_progress",
                                        side_effect=requests.Timeout("timed out"),
                                    ):
                                        with mock.patch(
                                            "create_jira_pr_ticket.fetch_pull_request_title",
                                            return_value="chore: foo",
                                        ):
                                            self.assertEqual(main(), 0)
        patch_calls = [
            call
            for call in github.call_args_list
            if call.args and call.args[0] == "PATCH"
        ]
        self.assertEqual(len(patch_calls), 1)
        self.assertEqual(
            patch_calls[0].args[3],
            {"title": "TPMO-947 chore: foo"},
        )


if __name__ == "__main__":
    unittest.main()
