#!/usr/bin/env python3
"""Create a TPMO Jira task for a new pull request and prepend its key to the title.

RMConsole / Rosie reads Jira keys from the pull request title for merge
requirements. When a PR is opened without a ticket in the title, this script
creates a TPMO Task and prepends the new key via the GitHub API. It also
assigns the GitHub pull request to its author and assigns the Jira task when
the author can be resolved in TPMO: first by the work email on the author's
commits in the PR, then by GitHub display name, then by GitHub login. When none
resolve, the job emits a warning annotation and creates the task unassigned.

Exits 0 when no change is needed. Uses JIRA_API_TOKEN (Bearer) against
Jira Data Center REST v2 and the Agile sprint API. Newly created and
reused TPMO tickets are transitioned to In Progress when that workflow
transition exists, and tagged with the tpm-skills Jira component. A
ticket is added to the active sprint on TPMO board 25565 when this run
creates it, or when a reused ticket has never been on a sprint. Both
the component and sprint checks also run after the key is in the title,
so a failed first attempt is retried on the next push. A later push
leaves a ticket on another sprint, a newer sprint, or the backlog.
Network or HTTP failures during transition, sprint placement, or
component tagging are logged and do not block the PR title update.
"""

from __future__ import annotations

import os
import re
import sys
from collections.abc import Callable
from typing import Any
from urllib.parse import urlparse

import requests

JIRA_TICKET_RE = re.compile(r"\b([A-Z][A-Z0-9]+-\d+)\b")
DEFAULT_JIRA_BASE_URL = "https://jira.atl.workiva.net"
GITHUB_API_BASE_URL = "https://api.github.com"
TPMO_PROJECT_KEY = "TPMO"
TPMO_ISSUE_TYPE = "Task"
GITHUB_PR_LABEL_PREFIX = "gh-pr-"
IN_PROGRESS_STATUS = "In Progress"
TPMO_BOARD_ID = 25565
SKILLS_COMPONENT = "tpm-skills"
REQUEST_TIMEOUT_SECONDS = 30
# Commit email domains that map to a Jira account (local part = Jira username).
WORK_EMAIL_DOMAINS = ("workiva.com", "webfilings.com")


def title_has_jira_key(title: str) -> bool:
    """True when the PR title already includes a Jira-style issue key."""
    return bool(JIRA_TICKET_RE.search(title))


def build_prepended_title(title: str, ticket: str) -> str:
    """Prepend a ticket key to a PR title."""
    ticket = ticket.upper()
    stripped = title.strip()
    if not stripped:
        return ticket
    if re.search(rf"\b{re.escape(ticket)}\b", stripped, re.IGNORECASE):
        return stripped
    return f"{ticket} {stripped}"


def pr_tracking_label(repository: str, pr_number: str) -> str:
    """Stable Jira label for idempotent find-or-create per pull request."""
    slug = repository.replace("/", "-")
    return f"{GITHUB_PR_LABEL_PREFIX}{slug}-{pr_number}"


def repo_slug(repository: str) -> str:
    """Short repo name for Jira labels (e.g. tpm-skills)."""
    return repository.split("/", 1)[-1].lower()


def resolve_jira_base_url(raw: str | None = None) -> str:
    """Return a normalized Jira base URL, falling back to the Workiva default."""
    value = (raw if raw is not None else os.environ.get("JIRA_BASE_URL") or "").strip()
    base = value or DEFAULT_JIRA_BASE_URL
    parsed = urlparse(base)
    if parsed.scheme != "https" or not parsed.netloc:
        raise ValueError(f"Jira base URL must be https with a host: {base!r}")
    return f"{parsed.scheme}://{parsed.netloc}"


def _github_headers(token: str) -> dict[str, str]:
    return {
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {token}",
        "X-GitHub-Api-Version": "2022-11-28",
    }


def _jira_headers(token: str) -> dict[str, str]:
    return {
        "Accept": "application/json",
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }


def _github_request(
    method: str,
    path: str,
    token: str,
    payload: dict[str, Any] | None = None,
    *,
    params: dict[str, str] | None = None,
) -> Any:
    url = f"{GITHUB_API_BASE_URL}{path}"
    response = requests.request(
        method,
        url,
        headers=_github_headers(token),
        params=params,
        json=payload,
        timeout=REQUEST_TIMEOUT_SECONDS,
    )
    response.raise_for_status()
    if not response.content:
        return None
    return response.json()


def _jira_request(
    method: str,
    path: str,
    token: str,
    jira_base_url: str,
    *,
    params: dict[str, str] | None = None,
    payload: dict[str, Any] | None = None,
) -> Any:
    url = f"{jira_base_url.rstrip('/')}{path}"
    response = requests.request(
        method,
        url,
        headers=_jira_headers(token),
        params=params,
        json=payload,
        timeout=REQUEST_TIMEOUT_SECONDS,
    )
    response.raise_for_status()
    if not response.content:
        return None
    return response.json()


def fetch_github_user_profile(token: str, login: str) -> dict[str, Any]:
    """Load a GitHub user profile for display-name based Jira lookup."""
    return _github_request("GET", f"/users/{login}", token)


def describe_request_error(exc: BaseException) -> str:
    """A loggable summary of a failed request, without its URL.

    ``str()`` of a ``requests`` exception quotes the request URL, which can carry
    Jira user-search queries (usernames and work emails) and the Jira host. The
    status line is enough to debug from the Actions log.
    """
    if isinstance(exc, requests.HTTPError) and exc.response is not None:
        reason = str(getattr(exc.response, "reason", "") or "").strip()
        return f"HTTP {exc.response.status_code}{f' {reason}' if reason else ''}"
    if isinstance(exc, requests.RequestException):
        return type(exc).__name__
    return str(exc)


def resolve_github_display_name(token: str, login: str) -> str | None:
    """Best-effort GitHub display name for Jira assignee lookup."""
    try:
        profile = fetch_github_user_profile(token, login)
    except requests.HTTPError as exc:
        print(
            f"Could not load GitHub profile for {login} ({describe_request_error(exc)}); "
            "continuing without display name.",
            file=sys.stderr,
        )
        return None
    return str(profile.get("name") or "").strip() or None


def work_emails_from_commits(
    commits: Any, author_login: str
) -> list[str]:
    """Work emails on the PR author's commits, most frequent first.

    GitHub profiles often have no display name and a login like
    ``jasonerickson-wf``, neither of which finds the Jira user. The commit
    author email (``jason.erickson@workiva.com``) does. Only commits GitHub
    links to the PR author count, so a co-author or bot commit cannot pick
    the assignee.
    """
    if not isinstance(commits, list):
        return []
    counts: dict[str, int] = {}
    for commit in commits:
        if not isinstance(commit, dict):
            continue
        login = str((commit.get("author") or {}).get("login", ""))
        if login.casefold() != author_login.casefold():
            continue
        email = str(
            ((commit.get("commit") or {}).get("author") or {}).get("email", "")
        ).strip().lower()
        domain = email.rpartition("@")[2]
        if domain in WORK_EMAIL_DOMAINS:
            counts[email] = counts.get(email, 0) + 1
    return sorted(counts, key=lambda email: (-counts[email], email))


def fetch_author_work_emails(
    token: str, owner: str, repo: str, pr_number: str, author_login: str
) -> list[str]:
    """Best-effort work emails for the PR author from the PR's commits."""
    try:
        commits = _github_request(
            "GET",
            f"/repos/{owner}/{repo}/pulls/{pr_number}/commits?per_page=100",
            token,
        )
    except requests.HTTPError as exc:
        print(
            f"Could not load commits for PR #{pr_number} ({describe_request_error(exc)}); "
            "continuing without commit emails.",
            file=sys.stderr,
        )
        return []
    return work_emails_from_commits(commits, author_login)


def report_unresolved_assignee(
    author_login: str,
    queries: list[str],
    outcome: str = "creating the TPMO ticket unassigned",
) -> None:
    """Warn on the PR checks page that the Jira task will be unassigned.

    The annotation is public to everyone with repo access, so it says how many
    searches ran, not what they were: the queries include commit work emails.
    """
    emails = sum(1 for query in queries if "@" in query)
    tried = f"{len(queries)} Jira user search{'' if len(queries) == 1 else 'es'}"
    if emails:
        tried += f", {emails} from commit email{'' if emails == 1 else 's'}"
    message = (
        f"Could not resolve a unique Jira assignee for GitHub user {author_login!r} "
        f"(tried {tried}); {outcome}. Commit with your "
        "@workiva.com email or set your GitHub profile name to your Jira display name."
    )
    print(f"::warning title=Jira assignee::{message}")


def title_update_for_ticket(current_title: str, ticket: str) -> str | None:
    """Return a prepended PR title when needed, else None."""
    if title_has_jira_key(current_title):
        return None
    new_title = build_prepended_title(current_title, ticket)
    if new_title == current_title.strip():
        return None
    return new_title


def pick_jira_username(
    users: list[dict[str, Any]],
    *,
    display_name: str | None,
    query: str | None = None,
) -> str | None:
    """Pick a Jira username when search results uniquely match the PR author.

    A result whose username or email equals the query wins outright, so a
    ``jason.erickson`` search is not ambiguous because ``jason.erickson2``
    also matched.
    """
    if not users:
        return None
    if query:
        wanted = query.strip().casefold()
        exact = [
            user
            for user in users
            if wanted
            in (
                str(user.get("name", "")).casefold(),
                str(user.get("emailAddress", "")).casefold(),
            )
        ]
        if len(exact) == 1:
            name = str(exact[0].get("name", "")).strip()
            return name or None
    if display_name:
        normalized = display_name.strip().casefold()
        exact = [
            user
            for user in users
            if str(user.get("displayName", "")).casefold() == normalized
        ]
        if len(exact) == 1:
            name = str(exact[0].get("name", "")).strip()
            return name or None
    if len(users) == 1:
        name = str(users[0].get("name", "")).strip()
        return name or None
    return None


def jira_assignee_search_queries(
    github_login: str,
    github_display_name: str | None,
    work_emails: list[str] | tuple[str, ...] = (),
) -> list[str]:
    """Ordered Jira user-search queries for a GitHub PR author.

    Commit work emails come first (and their ``first.last`` local part, which
    is the Jira username), then the GitHub display name, then the login.
    """
    candidates: list[str] = []
    for email in work_emails:
        candidates.append(email)
        candidates.append(email.partition("@")[0])
    if github_display_name:
        candidates.append(github_display_name)
    candidates.append(github_login)
    queries: list[str] = []
    for candidate in candidates:
        value = candidate.strip()
        if value and value not in queries:
            queries.append(value)
    return queries


def find_jira_assignee(
    jira_base_url: str,
    jira_token: str,
    *,
    github_login: str,
    github_display_name: str | None,
    work_emails: list[str] | tuple[str, ...] = (),
) -> str | None:
    """Resolve a TPMO-assignable Jira username for the GitHub PR author."""
    for query in jira_assignee_search_queries(
        github_login, github_display_name, work_emails
    ):
        try:
            users = _jira_request(
                "GET",
                "/rest/api/2/user/assignable/search",
                jira_token,
                jira_base_url,
                params={
                    "project": TPMO_PROJECT_KEY,
                    "username": query,
                    "maxResults": "10",
                },
            )
        except requests.HTTPError:
            continue
        if not isinstance(users, list):
            continue
        username = pick_jira_username(
            users,
            display_name=github_display_name,
            query=query,
        )
        if username:
            return username
    return None


def pick_in_progress_transition_id(transitions: list[dict[str, Any]]) -> str | None:
    """Return the Jira transition id that moves an issue to In Progress."""
    named: str | None = None
    for transition in transitions:
        to_name = str((transition.get("to") or {}).get("name") or "").strip()
        name = str(transition.get("name") or "").strip()
        transition_id = str(transition.get("id") or "").strip()
        if not transition_id:
            continue
        if to_name.casefold() == IN_PROGRESS_STATUS.casefold():
            return transition_id
        if named is None and name.casefold() == IN_PROGRESS_STATUS.casefold():
            named = transition_id
    return named


def transition_jira_issue_to_in_progress(
    jira_base_url: str,
    jira_token: str,
    issue_key: str,
) -> None:
    """Move a TPMO issue to In Progress when it is not already there."""
    issue = _jira_request(
        "GET",
        f"/rest/api/2/issue/{issue_key}",
        jira_token,
        jira_base_url,
        params={"fields": "status"},
    )
    status_name = str(
        (((issue or {}).get("fields") or {}).get("status") or {}).get("name")
        or ""
    ).strip()
    if status_name.casefold() == IN_PROGRESS_STATUS.casefold():
        print(f"Jira issue {issue_key} is already {IN_PROGRESS_STATUS}; leaving status unchanged.")
        return

    payload = _jira_request(
        "GET",
        f"/rest/api/2/issue/{issue_key}/transitions",
        jira_token,
        jira_base_url,
    )
    transitions = (payload or {}).get("transitions") or []
    if not isinstance(transitions, list):
        transitions = []
    transition_id = pick_in_progress_transition_id(transitions)
    if not transition_id:
        print(
            f"No {IN_PROGRESS_STATUS} transition for {issue_key}; leaving status unchanged.",
            file=sys.stderr,
        )
        return

    _jira_request(
        "POST",
        f"/rest/api/2/issue/{issue_key}/transitions",
        jira_token,
        jira_base_url,
        payload={"transition": {"id": transition_id}},
    )
    print(f"Transitioned Jira issue {issue_key} to {IN_PROGRESS_STATUS}.")


def report_transition_failure(issue_key: str, exc: BaseException) -> None:
    """Log a transition failure and emit a GitHub Actions warning annotation."""
    message = (
        f"Failed to transition Jira issue {issue_key} to {IN_PROGRESS_STATUS}: "
        f"{describe_request_error(exc)}"
    )
    print(f"::warning::{message}", file=sys.stderr)
    print(message, file=sys.stderr)


def try_transition_jira_issue_to_in_progress(
    jira_base_url: str,
    jira_token: str,
    issue_key: str,
) -> None:
    """Best-effort In Progress transition; Jira HTTP/network errors are non-fatal."""
    try:
        transition_jira_issue_to_in_progress(jira_base_url, jira_token, issue_key)
    except requests.RequestException as exc:
        report_transition_failure(issue_key, exc)


def issue_has_assignee(jira_base_url: str, jira_token: str, issue_key: str) -> bool:
    """True when the Jira issue already has an assignee."""
    issue = _jira_request(
        "GET",
        f"/rest/api/2/issue/{issue_key}",
        jira_token,
        jira_base_url,
        params={"fields": "assignee"},
    )
    return bool((issue or {}).get("fields", {}).get("assignee"))


def tpmo_key_in_title(title: str) -> str | None:
    """The first TPMO key in a PR title, or None. Other projects' keys are left alone."""
    for key in JIRA_TICKET_RE.findall(title):
        if key.startswith(f"{TPMO_PROJECT_KEY}-"):
            return key
    return None


def assign_jira_issue(
    jira_base_url: str,
    jira_token: str,
    issue_key: str,
    jira_username: str,
) -> None:
    """Assign a Jira issue when it has no assignee yet."""
    if issue_has_assignee(jira_base_url, jira_token, issue_key):
        print(f"Jira issue {issue_key} already has an assignee; leaving unchanged.")
        return
    _jira_request(
        "PUT",
        f"/rest/api/2/issue/{issue_key}/assignee",
        jira_token,
        jira_base_url,
        payload={"name": jira_username},
    )
    print(f"Assigned Jira issue {issue_key} to {jira_username}.")


def resolve_board_id(raw: str | None = None) -> int:
    """Board id for the active-sprint lookup. JIRA_BOARD_ID overrides the default."""
    if raw is None:
        raw = os.environ.get("JIRA_BOARD_ID")
    value = (raw or "").strip()
    if not value:
        return TPMO_BOARD_ID
    try:
        board_id = int(value)
    except ValueError as exc:
        raise ValueError(f"JIRA_BOARD_ID must be an integer: {value!r}") from exc
    if board_id < 1:
        raise ValueError(f"JIRA_BOARD_ID must be a positive integer: {value!r}")
    return board_id


def pick_active_sprint(sprints: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Choose the active sprint with the latest start date."""
    if not sprints:
        return None

    def sort_key(sprint: dict[str, Any]) -> tuple[str, int]:
        start = str(sprint.get("startDate") or "")
        try:
            sprint_id = int(sprint.get("id") or 0)
        except (TypeError, ValueError):
            sprint_id = 0
        return (start, sprint_id)

    return max(sprints, key=sort_key)


def list_active_sprints(
    jira_base_url: str,
    jira_token: str,
    board_id: int,
) -> list[dict[str, Any]]:
    """Every sprint in state=active on the board."""
    start_at = 0
    sprints: list[dict[str, Any]] = []
    while True:
        payload = _jira_request(
            "GET",
            f"/rest/agile/1.0/board/{board_id}/sprint",
            jira_token,
            jira_base_url,
            params={"state": "active", "startAt": str(start_at), "maxResults": "50"},
        )
        values = (payload or {}).get("values") or []
        if not isinstance(values, list) or not values:
            break
        sprints.extend(item for item in values if isinstance(item, dict))
        if (payload or {}).get("isLast", True):
            break
        start_at += len(values)
    return sprints


def issue_already_in_sprint(exc: requests.HTTPError) -> bool:
    """True when Jira rejected the move because the issue is already in the sprint."""
    response = getattr(exc, "response", None)
    if response is None or response.status_code != 400:
        return False
    try:
        body = response.text or ""
    except Exception:
        body = ""
    return "already" in body.casefold()


def report_sprint_warning(issue_key: str, detail: object) -> None:
    """Log a sprint-placement failure without failing the ticket job."""
    if isinstance(detail, BaseException):
        detail = describe_request_error(detail)
    message = (
        f"Failed to add Jira issue {issue_key} to the active TPMO sprint: {detail}"
    )
    print(f"::warning::{message}", file=sys.stderr)
    print(message, file=sys.stderr)


def add_issue_to_active_sprint(
    jira_base_url: str,
    jira_token: str,
    issue_key: str,
) -> None:
    """Move an issue onto the board's active sprint."""
    board_id = resolve_board_id()
    chosen = pick_active_sprint(list_active_sprints(jira_base_url, jira_token, board_id))
    if not chosen or chosen.get("id") in (None, ""):
        raise RuntimeError(f"no active sprint on board {board_id}")
    sprint_id = chosen["id"]
    try:
        _jira_request(
            "POST",
            f"/rest/agile/1.0/sprint/{sprint_id}/issue",
            jira_token,
            jira_base_url,
            payload={"issues": [issue_key]},
        )
    except requests.HTTPError as exc:
        if issue_already_in_sprint(exc):
            print(f"Jira issue {issue_key} is already in sprint {sprint_id}.")
            return
        raise
    label = chosen.get("name") or sprint_id
    print(f"Added Jira issue {issue_key} to sprint {label} ({sprint_id}).")


def try_add_issue_to_active_sprint(
    jira_base_url: str,
    jira_token: str,
    issue_key: str,
) -> None:
    """Best-effort sprint placement; HTTP and lookup errors are non-fatal."""
    try:
        add_issue_to_active_sprint(jira_base_url, jira_token, issue_key)
    except (requests.RequestException, RuntimeError, ValueError) as exc:
        report_sprint_warning(issue_key, exc)


def _issue_key(issue_key: str) -> str:
    """Return a Jira key safe to interpolate into JQL and REST paths."""
    key = issue_key.strip().upper()
    if not JIRA_TICKET_RE.fullmatch(key):
        raise ValueError(f"invalid Jira issue key: {issue_key!r}")
    return key


def changelog_mentions_sprint(histories: Any) -> bool:
    """True when a changelog page records a Sprint field change."""
    if not isinstance(histories, list):
        return False
    for history in histories:
        if not isinstance(history, dict):
            continue
        items = history.get("items") or []
        if not isinstance(items, list):
            continue
        for item in items:
            if isinstance(item, dict) and str(item.get("field") or "").casefold() == "sprint":
                return True
    return False


def issue_is_in_a_sprint(
    jira_base_url: str,
    jira_token: str,
    issue_key: str,
) -> bool:
    """True when the issue's sprint field is set, including a closed sprint."""
    key = _issue_key(issue_key)
    result = _jira_request(
        "GET",
        "/rest/api/2/search",
        jira_token,
        jira_base_url,
        params={
            "jql": f"key = {key} AND sprint is not EMPTY",
            "maxResults": "1",
            "fields": "key",
        },
    )
    return bool((result or {}).get("issues"))


def issue_changelog_mentions_sprint(
    jira_base_url: str,
    jira_token: str,
    issue_key: str,
) -> bool:
    """True when Sprint appears in the issue history.

    Moving a ticket to the backlog clears the open sprint, so an empty
    sprint field does not mean the ticket was never planned. Jira Data
    Center has no /issue/{key}/changelog route; the history comes from the
    issue itself with expand=changelog. A history Jira did not return in
    full counts as planned, so a later push does not move a ticket whose
    sprint change sits past what we read.
    """
    key = _issue_key(issue_key)
    issue = (
        _jira_request(
            "GET",
            f"/rest/api/2/issue/{key}",
            jira_token,
            jira_base_url,
            params={"expand": "changelog", "fields": "summary"},
        )
        or {}
    )
    changelog = issue.get("changelog")
    if not isinstance(changelog, dict):
        return True
    histories = changelog.get("histories")
    if not isinstance(histories, list):
        return True
    if changelog_mentions_sprint(histories):
        return True
    try:
        total = int(changelog.get("total"))
    except (TypeError, ValueError):
        return True
    return total > len(histories)


def issue_has_been_in_a_sprint(
    jira_base_url: str,
    jira_token: str,
    issue_key: str,
) -> bool:
    """True when the issue is on a sprint or was removed from one."""
    if issue_is_in_a_sprint(jira_base_url, jira_token, issue_key):
        return True
    return issue_changelog_mentions_sprint(jira_base_url, jira_token, issue_key)


def place_issue_on_active_sprint(
    jira_base_url: str,
    jira_token: str,
    issue_key: str,
    *,
    created: bool,
) -> None:
    """Add a new ticket to the active sprint.

    The ticket job also runs on every push. A reused ticket is added only
    when it has never been on a sprint, so a later push cannot put it back
    on the latest active sprint after someone moved it.
    """
    if not created:
        try:
            planned = issue_has_been_in_a_sprint(jira_base_url, jira_token, issue_key)
        except (requests.RequestException, ValueError) as exc:
            report_sprint_warning(issue_key, exc)
            return
        if planned:
            print(
                f"Jira issue {issue_key} is already on a sprint or was moved off one; "
                "leaving sprint unchanged."
            )
            return
    try_add_issue_to_active_sprint(jira_base_url, jira_token, issue_key)


def report_component_warning(detail: str) -> None:
    """Log a component-tagging problem without failing the ticket job."""
    message = f"Jira components: {detail}"
    print(f"::warning::{message}", file=sys.stderr)
    print(message, file=sys.stderr)


def list_project_component_names(jira_base_url: str, jira_token: str) -> set[str]:
    """Component names that exist on the TPMO project."""
    payload = _jira_request(
        "GET",
        f"/rest/api/2/project/{TPMO_PROJECT_KEY}/components",
        jira_token,
        jira_base_url,
    )
    if not isinstance(payload, list):
        return set()
    return {
        str(item.get("name"))
        for item in payload
        if isinstance(item, dict) and item.get("name")
    }


def component_names_for_repository(known_names: set[str] | None = None) -> list[str]:
    """The tpm-skills component, or none when Jira does not have it."""
    if known_names is not None and SKILLS_COMPONENT not in known_names:
        report_component_warning(
            f"{SKILLS_COMPONENT!r} is not a TPMO component; leaving components unset."
        )
        return []
    return [SKILLS_COMPONENT]


def resolve_issue_components(
    *,
    jira_base_url: str,
    jira_token: str,
) -> list[str]:
    """Components to set on the TPMO task for this pull request."""
    known_names: set[str] | None = None
    try:
        known_names = list_project_component_names(jira_base_url, jira_token)
    except requests.RequestException as exc:
        report_component_warning(
            f"could not list TPMO components ({describe_request_error(exc)}); "
            f"using {SKILLS_COMPONENT}."
        )
    return component_names_for_repository(known_names)


def component_field(names: list[str]) -> list[dict[str, str]]:
    """Jira create/update payload for a list of component names."""
    return [{"name": name} for name in names]


def set_issue_components_if_empty(
    jira_base_url: str,
    jira_token: str,
    issue_key: str,
    component_names: list[str],
) -> None:
    """Set components when the issue has none."""
    if not component_names:
        print(f"No Jira components to set on {issue_key}.")
        return
    issue = _jira_request(
        "GET",
        f"/rest/api/2/issue/{issue_key}",
        jira_token,
        jira_base_url,
        params={"fields": "components"},
    )
    existing = ((issue or {}).get("fields") or {}).get("components") or []
    if existing:
        print(f"Jira issue {issue_key} already has components; leaving unchanged.")
        return
    _jira_request(
        "PUT",
        f"/rest/api/2/issue/{issue_key}",
        jira_token,
        jira_base_url,
        payload={"fields": {"components": component_field(component_names)}},
    )
    print(f"Set Jira components on {issue_key}: {', '.join(component_names)}.")


def try_set_issue_components_if_empty(
    jira_base_url: str,
    jira_token: str,
    issue_key: str,
    component_names: list[str],
) -> None:
    """Best-effort component update; HTTP errors are non-fatal."""
    try:
        set_issue_components_if_empty(
            jira_base_url, jira_token, issue_key, component_names
        )
    except requests.RequestException as exc:
        report_component_warning(
            f"failed to set components on {issue_key}: {describe_request_error(exc)}"
        )


def retry_ticket_setup(jira_base_url: str, jira_token: str, label: str) -> None:
    """Finish component and sprint setup after this PR's key is in the title.

    Once the title has a key, later runs skip ticket creation. Without this
    step, a component update or sprint add that failed on the first run, or
    a sprint add that ran before a sprint was active, would never be tried
    again. Components are set only when the ticket has none, and a ticket
    that has been on a sprint is left where it is.
    """
    try:
        ticket = find_existing_ticket(jira_base_url, jira_token, label)
    except requests.RequestException as exc:
        message = (
            f"Failed to look up the Jira issue tagged {label}: "
            f"{describe_request_error(exc)}"
        )
        print(f"::warning::{message}", file=sys.stderr)
        print(message, file=sys.stderr)
        return
    if not ticket:
        return
    component_names = resolve_issue_components(
        jira_base_url=jira_base_url,
        jira_token=jira_token,
    )
    try_set_issue_components_if_empty(
        jira_base_url, jira_token, ticket, component_names
    )
    place_issue_on_active_sprint(jira_base_url, jira_token, ticket, created=False)


def assign_github_pull_request(
    token: str,
    owner: str,
    repo: str,
    pr_number: str,
    author_login: str,
    existing_assignees: list[str],
) -> None:
    """Assign the pull request to its author when not already assigned."""
    if author_login in existing_assignees:
        print(f"PR #{pr_number} already assigned to {author_login}.")
        return
    _github_request(
        "POST",
        f"/repos/{owner}/{repo}/issues/{pr_number}/assignees",
        token,
        {"assignees": [author_login]},
    )
    print(f"Assigned PR #{pr_number} to {author_login}.")


def find_existing_ticket(
    jira_base_url: str, jira_token: str, label: str
) -> str | None:
    """Return an existing TPMO issue key tagged for this PR, if any."""
    jql = (
        f'project = {TPMO_PROJECT_KEY} AND labels = "{label}" ORDER BY created DESC'
    )
    result = _jira_request(
        "GET",
        "/rest/api/2/search",
        jira_token,
        jira_base_url,
        params={"jql": jql, "maxResults": "1", "fields": "key"},
    )
    issues = result.get("issues", [])
    if not issues:
        return None
    return str(issues[0].get("key", "")).upper() or None


def create_tpmo_task(
    jira_base_url: str,
    jira_token: str,
    *,
    summary: str,
    description: str,
    label: str,
    repository: str,
    assignee_name: str | None = None,
) -> str:
    """Create a TPMO Task and return its issue key.

    Components are applied afterward so a rejected component field does not
    fail issue creation or the pull-request title update.
    """
    fields: dict[str, Any] = {
        "project": {"key": TPMO_PROJECT_KEY},
        "issuetype": {"name": TPMO_ISSUE_TYPE},
        "summary": summary[:255],
        "description": description,
        "labels": [label, "github-pr", repo_slug(repository)],
    }
    if assignee_name:
        fields["assignee"] = {"name": assignee_name}
    payload = {"fields": fields}
    result = _jira_request(
        "POST",
        "/rest/api/2/issue",
        jira_token,
        jira_base_url,
        payload=payload,
    )
    key = str(result.get("key", "")).upper()
    if not key:
        raise RuntimeError("Jira create response did not include an issue key.")
    return key


def build_issue_summary(pr_title: str, pr_number: str, repository: str) -> str:
    """Jira summary from PR metadata."""
    title = pr_title.strip() or f"Pull request #{pr_number}"
    prefix = f"{repository}#{pr_number}: "
    max_len = 255 - len(prefix)
    if len(title) > max_len:
        title = title[: max_len - 1].rstrip() + "…"
    return f"{prefix}{title}"


def build_issue_description(
    *,
    repository: str,
    pr_number: str,
    pr_title: str,
    pr_url: str,
    author: str,
) -> str:
    """Plain-text Jira description with PR context."""
    lines = [
        "Auto-created when this pull request was opened.",
        "",
        f"Repository: {repository}",
        f"Pull request: #{pr_number}",
        f"Title: {pr_title}",
        f"Author: {author}",
        f"URL: {pr_url}",
    ]
    return "\n".join(lines)


def assign_titled_ticket_if_unassigned(
    jira_base_url: str,
    jira_token: str,
    issue_key: str | None,
    resolve_assignee: Callable[[], str | None],
) -> None:
    """Assign the TPMO ticket already in the PR title when it has no assignee.

    The author is looked up only when the ticket is unassigned, so a later push
    costs one Jira read. Failures are logged and never fail the job.
    """
    if not issue_key:
        return
    try:
        if issue_has_assignee(jira_base_url, jira_token, issue_key):
            print(f"Jira issue {issue_key} already has an assignee; leaving unchanged.")
            return
        jira_assignee = resolve_assignee()
        if not jira_assignee:
            return
        _jira_request(
            "PUT",
            f"/rest/api/2/issue/{issue_key}/assignee",
            jira_token,
            jira_base_url,
            payload={"name": jira_assignee},
        )
        print(f"Assigned Jira issue {issue_key} to {jira_assignee}.")
    except requests.RequestException as exc:
        print(
            f"::warning::Could not assign Jira issue {issue_key}: "
            f"{describe_request_error(exc)}",
            file=sys.stderr,
        )


def env_flag(name: str) -> bool:
    """True when an environment variable is a common truthy string."""
    return os.environ.get(name, "").strip().lower() in ("1", "true", "yes")


def fetch_pull_request_title(
    token: str,
    owner: str,
    repo: str,
    pr_number: str,
) -> str:
    """Load the current pull request title from GitHub."""
    pr_path = f"/repos/{owner}/{repo}/pulls/{pr_number}"
    pr = _github_request("GET", pr_path, token)
    return str(pr.get("title", ""))


def main() -> int:
    github_token = os.environ.get("GITHUB_TOKEN")
    repository = os.environ.get("GITHUB_REPOSITORY")
    pr_number = os.environ.get("PR_NUMBER")
    jira_token = os.environ.get("JIRA_API_TOKEN")

    missing = [
        name
        for name, value in (
            ("GITHUB_TOKEN", github_token),
            ("GITHUB_REPOSITORY", repository),
            ("PR_NUMBER", pr_number),
            ("JIRA_API_TOKEN", jira_token),
        )
        if not value
    ]
    if missing:
        print(f"Missing required env var(s): {', '.join(missing)}", file=sys.stderr)
        return 1

    try:
        jira_base_url = resolve_jira_base_url()
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 1

    owner, repo = repository.split("/", 1)
    pr_path = f"/repos/{owner}/{repo}/pulls/{pr_number}"
    try:
        pr = _github_request("GET", pr_path, github_token)
    except requests.HTTPError as exc:
        print(
            f"Failed to load pull request #{pr_number}: {describe_request_error(exc)}",
            file=sys.stderr,
        )
        return 1

    title = str(pr.get("title", ""))
    pr_url = str(pr.get("html_url", ""))
    author = str(pr.get("user", {}).get("login", "unknown"))
    author_display_name = resolve_github_display_name(github_token, author)
    existing_assignees = [
        str(assignee.get("login", ""))
        for assignee in pr.get("assignees", [])
        if assignee.get("login")
    ]

    try:
        assign_github_pull_request(
            github_token,
            owner,
            repo,
            pr_number,
            author,
            existing_assignees,
        )
    except requests.HTTPError as exc:
        print(
            f"Failed to assign PR #{pr_number} to {author}: {describe_request_error(exc)}",
            file=sys.stderr,
        )

    is_draft = env_flag("PR_IS_DRAFT")
    if is_draft:
        print("Draft pull request; assigned on GitHub and skipping Jira ticket creation.")
        return 0

    def resolve_assignee(
        unresolved_outcome: str = "creating the TPMO ticket unassigned",
    ) -> str | None:
        work_emails = fetch_author_work_emails(
            github_token, owner, repo, pr_number, author
        )
        found = find_jira_assignee(
            jira_base_url,
            jira_token,
            github_login=author,
            github_display_name=author_display_name,
            work_emails=work_emails,
        )
        if found:
            print(f"Resolved Jira assignee {found!r} for GitHub user {author!r}.")
        else:
            report_unresolved_assignee(
                author,
                jira_assignee_search_queries(author, author_display_name, work_emails),
                unresolved_outcome,
            )
        return found

    label = pr_tracking_label(repository, pr_number)
    if title_has_jira_key(title):
        print("PR title already includes a Jira key; leaving title unchanged.")
        titled_key = tpmo_key_in_title(title)
        assign_titled_ticket_if_unassigned(
            jira_base_url,
            jira_token,
            titled_key,
            lambda: resolve_assignee(f"leaving {titled_key} unassigned"),
        )
        retry_ticket_setup(jira_base_url, jira_token, label)
        return 0

    jira_assignee = resolve_assignee()

    component_names = resolve_issue_components(
        jira_base_url=jira_base_url,
        jira_token=jira_token,
    )

    ticket = find_existing_ticket(jira_base_url, jira_token, label)
    created = ticket is None
    if ticket:
        print(f"Reusing existing Jira issue {ticket} for label {label!r}.")
        if jira_assignee:
            try:
                assign_jira_issue(
                    jira_base_url, jira_token, ticket, jira_assignee
                )
            except requests.HTTPError as exc:
                print(
                    f"Failed to assign Jira issue {ticket}: {describe_request_error(exc)}",
                    file=sys.stderr,
                )
        try_transition_jira_issue_to_in_progress(jira_base_url, jira_token, ticket)
        try_set_issue_components_if_empty(
            jira_base_url, jira_token, ticket, component_names
        )
    else:
        try:
            title = fetch_pull_request_title(github_token, owner, repo, pr_number)
        except requests.HTTPError as exc:
            print(
                f"Failed to reload PR #{pr_number} title before Jira create: "
                f"{describe_request_error(exc)}",
                file=sys.stderr,
            )
            return 1
        if title_has_jira_key(title):
            print(
                "PR title now includes a Jira key; skipping ticket creation.",
            )
            return 0
        try:
            ticket = create_tpmo_task(
                jira_base_url,
                jira_token,
                summary=build_issue_summary(title, pr_number, repository),
                description=build_issue_description(
                    repository=repository,
                    pr_number=pr_number,
                    pr_title=title,
                    pr_url=pr_url,
                    author=author,
                ),
                label=label,
                repository=repository,
                assignee_name=jira_assignee,
            )
        except requests.HTTPError as exc:
            print(f"Failed to create Jira issue: {describe_request_error(exc)}", file=sys.stderr)
            return 1
        except RuntimeError as exc:
            print(str(exc), file=sys.stderr)
            return 1
        assignee_note = (
            f" (assignee: {jira_assignee})" if jira_assignee else " (unassigned)"
        )
        print(f"Created Jira issue {ticket}{assignee_note}.")
        try_transition_jira_issue_to_in_progress(jira_base_url, jira_token, ticket)
        try_set_issue_components_if_empty(
            jira_base_url, jira_token, ticket, component_names
        )

    place_issue_on_active_sprint(
        jira_base_url, jira_token, ticket, created=created
    )

    try:
        current_title = fetch_pull_request_title(github_token, owner, repo, pr_number)
    except requests.HTTPError as exc:
        print(
            f"Created {ticket} but failed to reload PR #{pr_number} title: "
            f"{describe_request_error(exc)}",
            file=sys.stderr,
        )
        return 1

    new_title = title_update_for_ticket(current_title, ticket)
    if not new_title:
        print("PR title already includes a Jira key or ticket prefix; leaving unchanged.")
        return 0

    try:
        _github_request("PATCH", pr_path, github_token, {"title": new_title})
    except requests.HTTPError as exc:
        print(
            f"Created {ticket} but failed to update PR title: {describe_request_error(exc)}",
            file=sys.stderr,
        )
        return 1

    print(f"Updated PR #{pr_number} title to: {new_title}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
