#!/usr/bin/env python3
"""Create a TPMO Jira task for a new pull request and prepend its key to the title.

RMConsole / Rosie reads Jira keys from the pull request title for merge
requirements. When a PR is opened without a ticket in the title, this script
creates a TPMO Task and prepends the new key via the GitHub API.

Exits 0 when no change is needed. Uses ENG_OPS_JIRA_TOKEN (Bearer) against
Jira Data Center REST v2, matching other repo automation.
"""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

JIRA_TICKET_RE = re.compile(r"\b([A-Z][A-Z0-9]+-\d+)\b", re.IGNORECASE)
DEFAULT_JIRA_BASE_URL = "https://jira.atl.workiva.net"
TPMO_PROJECT_KEY = "TPMO"
TPMO_ISSUE_TYPE = "Task"
GITHUB_PR_LABEL_PREFIX = "gh-pr-"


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


def _request_json(
    method: str,
    url: str,
    token: str,
    payload: dict[str, Any] | None = None,
    *,
    github: bool = False,
) -> Any:
    data = None
    headers = {
        "Accept": "application/vnd.github+json" if github else "application/json",
        "Authorization": f"Bearer {token}",
    }
    if github:
        headers["X-GitHub-Api-Version"] = "2022-11-28"
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(request) as response:
        body = response.read().decode("utf-8")
        return json.loads(body) if body else None


def find_existing_ticket(
    jira_base_url: str, jira_token: str, label: str
) -> str | None:
    """Return an existing TPMO issue key tagged for this PR, if any."""
    jql = (
        f'project = {TPMO_PROJECT_KEY} AND labels = "{label}" ORDER BY created DESC'
    )
    query = urllib.parse.urlencode({"jql": jql, "maxResults": "1", "fields": "key"})
    url = f"{jira_base_url.rstrip('/')}/rest/api/2/search?{query}"
    try:
        result = _request_json("GET", url, jira_token)
    except urllib.error.HTTPError:
        return None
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
) -> str:
    """Create a TPMO Task and return its issue key."""
    url = f"{jira_base_url.rstrip('/')}/rest/api/2/issue"
    payload = {
        "fields": {
            "project": {"key": TPMO_PROJECT_KEY},
            "issuetype": {"name": TPMO_ISSUE_TYPE},
            "summary": summary[:255],
            "description": description,
            "labels": [label, "github-pr", repo_slug(repository)],
        }
    }
    result = _request_json("POST", url, jira_token, payload)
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


def main() -> int:
    github_token = os.environ.get("GITHUB_TOKEN")
    repository = os.environ.get("GITHUB_REPOSITORY")
    pr_number = os.environ.get("PR_NUMBER")
    jira_token = os.environ.get("ENG_OPS_JIRA_TOKEN")
    jira_base_url = os.environ.get("JIRA_BASE_URL", DEFAULT_JIRA_BASE_URL)

    missing = [
        name
        for name, value in (
            ("GITHUB_TOKEN", github_token),
            ("GITHUB_REPOSITORY", repository),
            ("PR_NUMBER", pr_number),
            ("ENG_OPS_JIRA_TOKEN", jira_token),
        )
        if not value
    ]
    if missing:
        print(f"Missing required env var(s): {', '.join(missing)}", file=sys.stderr)
        return 1

    owner, repo = repository.split("/", 1)
    pr_api_url = f"https://api.github.com/repos/{owner}/{repo}/pulls/{pr_number}"
    try:
        pr = _request_json("GET", pr_api_url, github_token, github=True)
    except urllib.error.HTTPError as exc:
        print(f"Failed to load pull request #{pr_number}: {exc}", file=sys.stderr)
        return 1

    title = str(pr.get("title", ""))
    if title_has_jira_key(title):
        print("PR title already includes a Jira key; leaving unchanged.")
        return 0

    pr_url = str(pr.get("html_url", ""))
    author = str(pr.get("user", {}).get("login", "unknown"))
    label = pr_tracking_label(repository, pr_number)

    ticket = find_existing_ticket(jira_base_url, jira_token, label)
    if ticket:
        print(f"Reusing existing Jira issue {ticket} for label {label!r}.")
    else:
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
            )
        except urllib.error.HTTPError as exc:
            print(f"Failed to create Jira issue: {exc}", file=sys.stderr)
            return 1
        except RuntimeError as exc:
            print(str(exc), file=sys.stderr)
            return 1
        print(f"Created Jira issue {ticket}.")

    new_title = build_prepended_title(title, ticket)
    if new_title == title.strip():
        print(f"Title already includes {ticket}; leaving unchanged.")
        return 0

    try:
        _request_json(
            "PATCH", pr_api_url, github_token, {"title": new_title}, github=True
        )
    except urllib.error.HTTPError as exc:
        print(
            f"Created {ticket} but failed to update PR title: {exc}",
            file=sys.stderr,
        )
        return 1

    print(f"Updated PR #{pr_number} title to: {new_title}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
