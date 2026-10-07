#!/usr/bin/env python3
"""Unit tests for create_jira_pr_ticket helpers."""

from __future__ import annotations

import contextlib
import io
import os
import unittest
from unittest import mock

import requests

from create_jira_pr_ticket import (
    SKILLS_COMPONENT,
    TPMO_BOARD_ID,
    add_issue_to_active_sprint,
    build_issue_summary,
    build_prepended_title,
    changelog_mentions_sprint,
    component_names_for_repository,
    create_tpmo_task,
    describe_request_error,
    env_flag,
    issue_already_in_sprint,
    issue_changelog_mentions_sprint,
    issue_has_been_in_a_sprint,
    jira_assignee_search_queries,
    main,
    pick_active_sprint,
    pick_in_progress_transition_id,
    pick_jira_username,
    place_issue_on_active_sprint,
    pr_tracking_label,
    repo_slug,
    report_sprint_warning,
    report_transition_failure,
    report_unresolved_assignee,
    resolve_board_id,
    resolve_jira_base_url,
    set_issue_components_if_empty,
    assign_titled_ticket_if_unassigned,
    title_has_jira_key,
    tpmo_key_in_title,
    title_update_for_ticket,
    transition_jira_issue_to_in_progress,
    try_add_issue_to_active_sprint,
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


@contextlib.contextmanager
def _board_patches():
    """Keep main() tests off the sprint and component APIs."""
    with (
        mock.patch(
            "create_jira_pr_ticket.resolve_issue_components",
            return_value=[SKILLS_COMPONENT],
        ),
        mock.patch("create_jira_pr_ticket.place_issue_on_active_sprint") as place_sprint,
        mock.patch("create_jira_pr_ticket.try_set_issue_components_if_empty"),
    ):
        yield place_sprint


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


class TitledTicketAssigneeTests(unittest.TestCase):
    def test_tpmo_key_in_title_skips_other_projects(self) -> None:
        self.assertEqual(tpmo_key_in_title("FEDX-12 TPMO-933 fix"), "TPMO-933")
        self.assertIsNone(tpmo_key_in_title("FEDX-12 fix"))
        self.assertIsNone(tpmo_key_in_title("no key here"))

    def test_assigned_ticket_is_left_alone_without_an_author_lookup(self) -> None:
        resolve = mock.Mock(return_value="brad.knox")
        with mock.patch(
            "create_jira_pr_ticket._jira_request",
            return_value={"fields": {"assignee": {"name": "someone"}}},
        ) as request:
            assign_titled_ticket_if_unassigned("https://jira", "j", "TPMO-1", resolve)
        resolve.assert_not_called()
        self.assertEqual(request.call_count, 1)

    def test_unassigned_ticket_gets_the_author(self) -> None:
        calls: list[tuple[str, str, object]] = []

        def fake_jira(method: str, path: str, *_args: object, **kwargs: object) -> object:
            calls.append((method, path, kwargs.get("payload")))
            return {"fields": {"assignee": None}} if method == "GET" else None

        with mock.patch("create_jira_pr_ticket._jira_request", side_effect=fake_jira):
            assign_titled_ticket_if_unassigned(
                "https://jira", "j", "TPMO-1", lambda: "brad.knox"
            )
        self.assertEqual(
            calls[-1], ("PUT", "/rest/api/2/issue/TPMO-1/assignee", {"name": "brad.knox"})
        )

    def test_unresolved_author_or_no_key_assigns_nobody(self) -> None:
        with mock.patch(
            "create_jira_pr_ticket._jira_request",
            return_value={"fields": {"assignee": None}},
        ) as request:
            assign_titled_ticket_if_unassigned("https://jira", "j", "TPMO-1", lambda: None)
            assign_titled_ticket_if_unassigned("https://jira", "j", None, lambda: "x")
        self.assertEqual([c.args[0] for c in request.call_args_list], ["GET"])

    def test_jira_failure_warns_without_the_request_url(self) -> None:
        stderr = io.StringIO()
        url = "https://jira.example.net/rest/api/2/user/search?username=jacob.moss%40workiva.com"
        error = requests.HTTPError(
            f"403 Client Error: Forbidden for url: {url}",
            response=mock.Mock(status_code=403, reason="Forbidden"),
        )
        with mock.patch("create_jira_pr_ticket._jira_request", side_effect=error):
            with mock.patch("sys.stderr", stderr):
                assign_titled_ticket_if_unassigned("https://jira", "j", "TPMO-1", lambda: "x")
        text = stderr.getvalue()
        self.assertIn("::warning::Could not assign Jira issue TPMO-1: HTTP 403 Forbidden", text)
        self.assertNotIn("jira.example.net", text)
        self.assertNotIn("jacob.moss", text)

    def test_main_checks_the_titled_ticket_and_keeps_the_title(self) -> None:
        pr = {
            "title": "TPMO-777 chore: foo",
            "html_url": "https://github.com/Workiva/tpm-skills/pull/112",
            "user": {"login": "bradknox-wk"},
            "assignees": [],
        }
        with _main_env():
            with mock.patch("create_jira_pr_ticket._github_request", return_value=pr):
                with mock.patch(
                    "create_jira_pr_ticket.resolve_github_display_name",
                    return_value="Brad Knox",
                ):
                    with mock.patch("create_jira_pr_ticket.assign_github_pull_request"):
                        with mock.patch(
                            "create_jira_pr_ticket.assign_titled_ticket_if_unassigned"
                        ) as assign:
                            with mock.patch("create_jira_pr_ticket.retry_ticket_setup") as retry:
                                self.assertEqual(main(), 0)
        self.assertEqual(assign.call_args.args[2], "TPMO-777")
        retry.assert_called_once_with(
            "https://jira.atl.workiva.net", "j", "gh-pr-Workiva-tpm-skills-112"
        )
        stdout = io.StringIO()
        with mock.patch("create_jira_pr_ticket.fetch_author_work_emails", return_value=[]):
            with mock.patch("create_jira_pr_ticket.find_jira_assignee", return_value=None):
                with mock.patch("sys.stdout", stdout):
                    self.assertIsNone(assign.call_args.args[3]())
        self.assertIn("leaving TPMO-777 unassigned", stdout.getvalue())
        self.assertNotIn("creating the TPMO ticket", stdout.getvalue())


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
    def test_emits_github_actions_warning_with_search_count(self) -> None:
        stdout = io.StringIO()
        with mock.patch("sys.stdout", stdout):
            report_unresolved_assignee("jacobmoss-wf", ["jacobmoss-wf"])
        text = stdout.getvalue()
        self.assertIn("::warning title=Jira assignee::", text)
        self.assertIn("'jacobmoss-wf'", text)
        self.assertIn("tried 1 Jira user search)", text)
        self.assertIn("creating the TPMO ticket unassigned", text)

    def test_names_the_outcome_it_is_given(self) -> None:
        stdout = io.StringIO()
        with mock.patch("sys.stdout", stdout):
            report_unresolved_assignee("jacobmoss-wf", [], "leaving TPMO-7 unassigned")
        text = stdout.getvalue()
        self.assertIn("leaving TPMO-7 unassigned", text)
        self.assertNotIn("creating", text)

    def test_never_puts_commit_emails_in_the_public_annotation(self) -> None:
        stdout = io.StringIO()
        queries = [
            "jacob.moss@workiva.com",
            "jacob.moss",
            "Jacob Moss",
            "jacobmoss-wf",
        ]
        with mock.patch("sys.stdout", stdout):
            report_unresolved_assignee("jacobmoss-wf", queries)
        text = stdout.getvalue()
        self.assertNotIn("jacob.moss@workiva.com", text)
        self.assertNotIn("jacob.moss", text)
        self.assertNotIn("Jacob Moss", text)
        self.assertIn("tried 4 Jira user searches, 1 from commit email", text)


class DescribeRequestErrorTests(unittest.TestCase):
    URL = "https://jira.example.net/rest/api/2/user/search?username=jacob.moss%40workiva.com"

    def test_http_error_keeps_status_and_reason_and_drops_the_url(self) -> None:
        response = mock.Mock(status_code=404, reason="Not Found")
        error = requests.HTTPError(
            f"404 Client Error: Not Found for url: {self.URL}", response=response
        )
        self.assertEqual(describe_request_error(error), "HTTP 404 Not Found")

    def test_http_error_without_a_reason(self) -> None:
        response = mock.Mock(status_code=502, reason="")
        error = requests.HTTPError(self.URL, response=response)
        self.assertEqual(describe_request_error(error), "HTTP 502")

    def test_other_request_errors_report_only_their_type(self) -> None:
        error = requests.ConnectionError(f"Max retries exceeded with url: {self.URL}")
        self.assertEqual(describe_request_error(error), "ConnectionError")
        self.assertEqual(describe_request_error(requests.HTTPError(self.URL)), "HTTPError")

    def test_non_request_errors_keep_their_message(self) -> None:
        self.assertEqual(describe_request_error(ValueError("no active sprint")), "no active sprint")

    def test_sprint_and_transition_warnings_drop_the_url(self) -> None:
        response = mock.Mock(status_code=403, reason="Forbidden")
        error = requests.HTTPError(f"403 for url: {self.URL}", response=response)
        stderr = io.StringIO()
        with mock.patch("sys.stderr", stderr):
            report_transition_failure("TPMO-947", error)
            report_sprint_warning("TPMO-947", error)
        text = stderr.getvalue()
        self.assertNotIn("jira.example.net", text)
        self.assertNotIn("workiva.com", text)
        self.assertIn("HTTP 403 Forbidden", text)


class MainTransitionTests(unittest.TestCase):
    def test_transitions_after_creating_ticket(self) -> None:
        pr = {
            "title": "chore: foo",
            "html_url": "https://github.com/Workiva/tpm-skills/pull/112",
            "user": {"login": "bradknox-wk"},
            "assignees": [],
        }
        with _main_env(), _board_patches() as place_sprint:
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
        place_sprint.assert_called_once_with(
            "https://jira.atl.workiva.net",
            "j",
            "TPMO-947",
            created=True,
        )

    def test_transitions_when_reusing_ticket(self) -> None:
        pr = {
            "title": "chore: foo",
            "html_url": "https://github.com/Workiva/tpm-skills/pull/112",
            "user": {"login": "bradknox-wk"},
            "assignees": [],
        }
        with _main_env(), _board_patches() as place_sprint:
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
        place_sprint.assert_called_once_with(
            "https://jira.atl.workiva.net",
            "j",
            "TPMO-947",
            created=False,
        )

    def test_title_still_updates_when_transition_fails(self) -> None:
        pr = {
            "title": "chore: foo",
            "html_url": "https://github.com/Workiva/tpm-skills/pull/112",
            "user": {"login": "bradknox-wk"},
            "assignees": [],
        }
        github = mock.Mock(return_value=pr)
        with _main_env(), _board_patches():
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
        with _main_env(), _board_patches():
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

    def test_title_still_updates_when_component_set_fails(self) -> None:
        pr = {
            "title": "chore: foo",
            "html_url": "https://github.com/Workiva/tpm-skills/pull/112",
            "user": {"login": "bradknox-wk"},
            "assignees": [],
        }
        github = mock.Mock(return_value=pr)
        created = mock.Mock(return_value="TPMO-947")
        stderr = io.StringIO()
        with _main_env(), mock.patch("sys.stderr", stderr):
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
                                "create_jira_pr_ticket.resolve_issue_components",
                                return_value=[SKILLS_COMPONENT],
                            ):
                                with mock.patch(
                                    "create_jira_pr_ticket.place_issue_on_active_sprint"
                                ):
                                    with mock.patch(
                                        "create_jira_pr_ticket.find_existing_ticket",
                                        return_value=None,
                                    ):
                                        with mock.patch(
                                            "create_jira_pr_ticket.create_tpmo_task",
                                            created,
                                        ):
                                            with mock.patch(
                                                "create_jira_pr_ticket.set_issue_components_if_empty",
                                                side_effect=requests.HTTPError("400"),
                                            ):
                                                with mock.patch(
                                                    "create_jira_pr_ticket.transition_jira_issue_to_in_progress"
                                                ):
                                                    with mock.patch(
                                                        "create_jira_pr_ticket.fetch_pull_request_title",
                                                        return_value="chore: foo",
                                                    ):
                                                        self.assertEqual(main(), 0)
        self.assertNotIn("component_names", created.call_args.kwargs)
        self.assertIn("::warning::", stderr.getvalue())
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


class MainKeyedTitleTests(unittest.TestCase):
    """A title that already has a key still retries components and sprint."""

    def _run_main(
        self,
        find: mock.Mock,
        set_components: mock.Mock | None = None,
    ) -> tuple[int, mock.Mock, mock.Mock]:
        pr = {
            "title": "TPMO-947 chore: foo",
            "html_url": "https://github.com/Workiva/tpm-skills/pull/112",
            "user": {"login": "bradknox-wk"},
            "assignees": [],
        }
        github = mock.Mock(return_value=pr)
        set_components = set_components or mock.Mock()
        with (
            _main_env(),
            mock.patch("create_jira_pr_ticket._github_request", github),
            mock.patch(
                "create_jira_pr_ticket.resolve_github_display_name",
                return_value="Brad Knox",
            ),
            mock.patch("create_jira_pr_ticket.assign_github_pull_request"),
            mock.patch("create_jira_pr_ticket.assign_titled_ticket_if_unassigned"),
            mock.patch("create_jira_pr_ticket.find_existing_ticket", find),
            mock.patch(
                "create_jira_pr_ticket.resolve_issue_components",
                return_value=[SKILLS_COMPONENT],
            ),
            mock.patch(
                "create_jira_pr_ticket.set_issue_components_if_empty",
                set_components,
            ),
            mock.patch("create_jira_pr_ticket.place_issue_on_active_sprint") as place_sprint,
            mock.patch("create_jira_pr_ticket.create_tpmo_task") as create,
        ):
            code = main()
        create.assert_not_called()
        self.assertEqual(
            [call for call in github.call_args_list if call.args[0] == "PATCH"],
            [],
        )
        return code, set_components, place_sprint

    def test_retries_components_and_sprint_for_the_tracked_ticket(self) -> None:
        find = mock.Mock(return_value="TPMO-947")
        code, set_components, place_sprint = self._run_main(find)
        self.assertEqual(code, 0)
        find.assert_called_once_with(
            "https://jira.atl.workiva.net", "j", "gh-pr-Workiva-tpm-skills-112"
        )
        set_components.assert_called_once_with(
            "https://jira.atl.workiva.net",
            "j",
            "TPMO-947",
            [SKILLS_COMPONENT],
        )
        place_sprint.assert_called_once_with(
            "https://jira.atl.workiva.net",
            "j",
            "TPMO-947",
            created=False,
        )

    def test_component_failure_still_retries_sprint(self) -> None:
        stderr = io.StringIO()
        with mock.patch("sys.stderr", stderr):
            code, _, place_sprint = self._run_main(
                mock.Mock(return_value="TPMO-947"),
                mock.Mock(side_effect=requests.HTTPError("400")),
            )
        self.assertEqual(code, 0)
        self.assertIn("::warning::Jira components:", stderr.getvalue())
        place_sprint.assert_called_once()

    def test_no_tracked_ticket_leaves_the_ticket_alone(self) -> None:
        code, set_components, place_sprint = self._run_main(mock.Mock(return_value=None))
        self.assertEqual(code, 0)
        set_components.assert_not_called()
        place_sprint.assert_not_called()

    def test_ticket_lookup_failure_is_a_warning(self) -> None:
        stderr = io.StringIO()
        with mock.patch("sys.stderr", stderr):
            code, set_components, place_sprint = self._run_main(
                mock.Mock(side_effect=requests.ConnectionError("down"))
            )
        self.assertEqual(code, 0)
        set_components.assert_not_called()
        place_sprint.assert_not_called()
        self.assertIn("::warning::", stderr.getvalue())

    def test_ticket_lookup_failure_drops_request_urls(self) -> None:
        url = (
            "https://jira.atl.workiva.net/rest/api/2/search?"
            "jql=labels+%3D+%22gh-pr-Workiva-tpm-skills-112%22"
        )
        stderr = io.StringIO()
        with mock.patch("sys.stderr", stderr):
            self._run_main(
                mock.Mock(
                    side_effect=requests.HTTPError(
                        f"403 Client Error: Forbidden for url: {url}",
                        response=mock.Mock(status_code=403, reason="Forbidden"),
                    )
                )
            )
        text = stderr.getvalue()
        self.assertIn("::warning::", text)
        self.assertIn("HTTP 403 Forbidden", text)
        self.assertNotIn("jira.atl.workiva.net", text)
        self.assertNotIn("workiva.com", text)


def _http_error(status: int, text: str) -> requests.HTTPError:
    response = mock.Mock()
    response.status_code = status
    response.text = text
    error = requests.HTTPError(text)
    error.response = response
    return error


class ActiveSprintTests(unittest.TestCase):
    def test_board_id_defaults_and_honors_override(self) -> None:
        self.assertEqual(resolve_board_id(""), TPMO_BOARD_ID)
        self.assertEqual(resolve_board_id("99"), 99)
        with self.assertRaises(ValueError):
            resolve_board_id("nope")

    def test_pick_active_sprint_uses_latest_start(self) -> None:
        self.assertIsNone(pick_active_sprint([]))
        only = {"id": 1, "name": "only", "startDate": "2026-09-01T00:00:00.000Z"}
        self.assertEqual(pick_active_sprint([only]), only)
        older = {"id": 2, "name": "older", "startDate": "2026-09-01T00:00:00.000Z"}
        newer = {"id": 3, "name": "newer", "startDate": "2026-10-01T00:00:00.000Z"}
        self.assertEqual(pick_active_sprint([older, newer]), newer)

    def test_already_in_sprint_is_a_400_that_says_already(self) -> None:
        self.assertTrue(issue_already_in_sprint(_http_error(400, "Issue is already in sprint")))
        self.assertFalse(issue_already_in_sprint(_http_error(400, "sprint closed")))
        self.assertFalse(issue_already_in_sprint(_http_error(500, "already")))

    def test_add_posts_the_issue_to_the_chosen_sprint(self) -> None:
        pages = [
            {
                "isLast": False,
                "values": [{"id": 1, "name": "old", "startDate": "2026-09-01"}],
            },
            {
                "isLast": True,
                "values": [{"id": 2, "name": "current", "startDate": "2026-10-01"}],
            },
        ]

        def fake_jira(*_args: object, **_kwargs: object) -> object:
            if pages:
                return pages.pop(0)
            return None

        with mock.patch("create_jira_pr_ticket._jira_request", side_effect=fake_jira) as request:
            add_issue_to_active_sprint("https://jira.atl.workiva.net", "token", "TPMO-1")
        post = request.call_args
        self.assertEqual(post.args[0], "POST")
        self.assertIn("/sprint/2/issue", post.args[1])
        self.assertEqual(post.kwargs["payload"], {"issues": ["TPMO-1"]})

    def test_add_treats_already_in_sprint_as_success(self) -> None:
        def fake_jira(method: str, *_args: object, **_kwargs: object) -> object:
            if method == "POST":
                raise _http_error(400, "TPMO-1 is already in the sprint")
            return {"isLast": True, "values": [{"id": 2, "startDate": "2026-10-01"}]}

        with mock.patch("create_jira_pr_ticket._jira_request", side_effect=fake_jira):
            add_issue_to_active_sprint("https://jira.atl.workiva.net", "token", "TPMO-1")

    def test_try_add_warns_when_no_sprint_is_active(self) -> None:
        with mock.patch(
            "create_jira_pr_ticket._jira_request",
            return_value={"isLast": True, "values": []},
        ):
            stderr = io.StringIO()
            with mock.patch("sys.stderr", stderr):
                try_add_issue_to_active_sprint(
                    "https://jira.atl.workiva.net", "token", "TPMO-1"
                )
        self.assertIn("::warning::", stderr.getvalue())
        self.assertIn("no active sprint", stderr.getvalue())

    def test_changelog_sprint_field_is_case_insensitive(self) -> None:
        self.assertFalse(changelog_mentions_sprint([]))
        self.assertFalse(changelog_mentions_sprint([{"items": [{"field": "status"}]}]))
        self.assertTrue(
            changelog_mentions_sprint([{"items": [{"field": "Sprint", "fromString": "S1"}]}])
        )

    def test_current_sprint_counts_without_reading_history(self) -> None:
        with mock.patch(
            "create_jira_pr_ticket._jira_request",
            return_value={"issues": [{"key": "TPMO-1"}]},
        ) as request:
            self.assertTrue(
                issue_has_been_in_a_sprint("https://jira.atl.workiva.net", "token", "TPMO-1")
            )
        self.assertEqual(request.call_count, 1)
        self.assertIn("sprint is not EMPTY", request.call_args.kwargs["params"]["jql"])

    def test_backlog_move_still_counts_as_planned(self) -> None:
        issue = {
            "key": "TPMO-1",
            "changelog": {
                "total": 2,
                "histories": [
                    {"items": [{"field": "status"}]},
                    {"items": [{"field": "Sprint", "fromString": "Sprint 1", "toString": ""}]},
                ],
            },
        }

        def fake_jira(_method: str, path: str, *_args: object, **kwargs: object) -> object:
            if path == "/rest/api/2/search":
                return {"issues": []}
            self.assertEqual(path, "/rest/api/2/issue/TPMO-1")
            self.assertEqual(kwargs["params"]["expand"], "changelog")
            return issue

        with mock.patch("create_jira_pr_ticket._jira_request", side_effect=fake_jira):
            self.assertTrue(
                issue_has_been_in_a_sprint("https://jira.atl.workiva.net", "token", "tpmo-1")
            )

    def test_never_sprinted_ticket_is_not_planned(self) -> None:
        def fake_jira(_method: str, path: str, *_args: object, **_kwargs: object) -> object:
            if path == "/rest/api/2/search":
                return {"issues": []}
            return {"changelog": {"total": 1, "histories": [{"items": [{"field": "status"}]}]}}

        with mock.patch("create_jira_pr_ticket._jira_request", side_effect=fake_jira):
            self.assertFalse(
                issue_has_been_in_a_sprint("https://jira.atl.workiva.net", "token", "TPMO-1")
            )

    def test_partial_or_missing_history_is_left_alone(self) -> None:
        for issue in (
            {"changelog": {"total": 50, "histories": [{"items": [{"field": "status"}]}]}},
            {"changelog": {"histories": [{"items": [{"field": "status"}]}]}},
            {"changelog": {"total": None, "histories": [{"items": [{"field": "status"}]}]}},
            {"changelog": {"total": "n/a", "histories": [{"items": [{"field": "status"}]}]}},
            {"key": "TPMO-1"},
        ):
            with mock.patch("create_jira_pr_ticket._jira_request", return_value=issue):
                self.assertTrue(
                    issue_changelog_mentions_sprint(
                        "https://jira.atl.workiva.net", "token", "TPMO-1"
                    ),
                    issue,
                )

    def test_new_ticket_is_placed_without_a_history_lookup(self) -> None:
        with mock.patch("create_jira_pr_ticket.try_add_issue_to_active_sprint") as add:
            with mock.patch("create_jira_pr_ticket.issue_has_been_in_a_sprint") as planned:
                place_issue_on_active_sprint(
                    "https://jira.atl.workiva.net",
                    "token",
                    "TPMO-1",
                    created=True,
                )
        planned.assert_not_called()
        add.assert_called_once()

    def test_reused_planned_ticket_is_not_moved(self) -> None:
        with mock.patch("create_jira_pr_ticket.try_add_issue_to_active_sprint") as add:
            with mock.patch(
                "create_jira_pr_ticket.issue_has_been_in_a_sprint",
                return_value=True,
            ):
                place_issue_on_active_sprint(
                    "https://jira.atl.workiva.net",
                    "token",
                    "TPMO-1",
                    created=False,
                )
        add.assert_not_called()

    def test_reused_unsprinted_ticket_is_placed(self) -> None:
        with mock.patch("create_jira_pr_ticket.try_add_issue_to_active_sprint") as add:
            with mock.patch(
                "create_jira_pr_ticket.issue_has_been_in_a_sprint",
                return_value=False,
            ):
                place_issue_on_active_sprint(
                    "https://jira.atl.workiva.net",
                    "token",
                    "TPMO-1",
                    created=False,
                )
        add.assert_called_once()

    def test_sprint_lookup_failure_does_not_move_a_reused_ticket(self) -> None:
        with mock.patch("create_jira_pr_ticket.try_add_issue_to_active_sprint") as add:
            with mock.patch(
                "create_jira_pr_ticket.issue_has_been_in_a_sprint",
                side_effect=requests.HTTPError("403"),
            ):
                stderr = io.StringIO()
                with mock.patch("sys.stderr", stderr):
                    place_issue_on_active_sprint(
                        "https://jira.atl.workiva.net",
                        "token",
                        "TPMO-1",
                        created=False,
                    )
        add.assert_not_called()
        self.assertIn("::warning::", stderr.getvalue())


class ComponentSelectionTests(unittest.TestCase):
    def test_always_uses_tpm_skills(self) -> None:
        self.assertEqual(component_names_for_repository(), [SKILLS_COMPONENT])
        self.assertEqual(
            component_names_for_repository({SKILLS_COMPONENT, "tpm-utility-apps"}),
            [SKILLS_COMPONENT],
        )

    def test_missing_component_leaves_components_unset(self) -> None:
        stderr = io.StringIO()
        with mock.patch("sys.stderr", stderr):
            names = component_names_for_repository({"tpm-utility-apps"})
        self.assertEqual(names, [])
        self.assertIn(SKILLS_COMPONENT, stderr.getvalue())

    def test_create_omits_components(self) -> None:
        with mock.patch(
            "create_jira_pr_ticket._jira_request",
            return_value={"key": "TPMO-1"},
        ) as request:
            create_tpmo_task(
                "https://jira.atl.workiva.net",
                "token",
                summary="summary",
                description="description",
                label="gh-pr-Workiva-tpm-skills-1",
                repository="Workiva/tpm-skills",
            )
        fields = request.call_args.kwargs["payload"]["fields"]
        self.assertNotIn("components", fields)

    def test_reuse_sets_components_only_when_empty(self) -> None:
        with mock.patch(
            "create_jira_pr_ticket._jira_request",
            return_value={"fields": {"components": [{"name": SKILLS_COMPONENT}]}},
        ) as request:
            set_issue_components_if_empty(
                "https://jira.atl.workiva.net",
                "token",
                "TPMO-1",
                [SKILLS_COMPONENT],
            )
        self.assertEqual(request.call_count, 1)

        responses = [
            {"fields": {"components": []}},
            None,
        ]

        def fake_jira(*_args: object, **_kwargs: object) -> object:
            return responses.pop(0)

        with mock.patch("create_jira_pr_ticket._jira_request", side_effect=fake_jira) as request:
            set_issue_components_if_empty(
                "https://jira.atl.workiva.net",
                "token",
                "TPMO-1",
                [SKILLS_COMPONENT],
            )
        self.assertEqual(request.call_args.args[0], "PUT")
        self.assertEqual(
            request.call_args.kwargs["payload"],
            {"fields": {"components": [{"name": SKILLS_COMPONENT}]}},
        )


if __name__ == "__main__":
    unittest.main()
