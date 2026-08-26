#!/usr/bin/env python3
"""Create a TPMO Jira task for a new pull request and prepend its key to the title.

RMConsole / Rosie reads Jira keys from the pull request title for merge
requirements. When a PR is opened without a ticket in the title, this script
creates a TPMO Task and prepends the new key via the GitHub API.

Exits 0 when no change is needed. Uses JIRA_API_TOKEN or ENG_OPS_JIRA_TOKEN (Bearer)
against Jira Data Center REST v2.
"""

from __future__ import annotations

import os
import re
import sys
from typing import Any
from urllib.parse import urlparse

import requests

JIRA_TICKET_RE = re.compile(r"\b([A-Z][A-Z0-9]+-\d+)\b", re.IGNORECASE)
DEFAULT_JIRA_BASE_URL = "https://jira.atl.workiva.net"
GITHUB_API_BASE_URL = "https://api.github.com"
TPMO_PROJECT_KEY = "TPMO"
TPMO_ISSUE_TYPE = "Task"
GITHUB_PR_LABEL_PREFIX = "gh-pr-"
REQUEST_TIMEOUT_SECONDS = 30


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
) -> Any:
    url = f"{GITHUB_API_BASE_URL}{path}"
    response = requests.request(
        method,
        url,
        headers=_github_headers(token),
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


def find_existing_ticket(
    jira_base_url: str, jira_token: str, label: str
) -> str | None:
    """Return an existing TPMO issue key tagged for this PR, if any."""
    jql = (
        f'project = {TPMO_PROJECT_KEY} AND labels = "{label}" ORDER BY created DESC'
    )
    try:
        result = _jira_request(
            "GET",
            "/rest/api/2/search",
            jira_token,
            jira_base_url,
            params={"jql": jql, "maxResults": "1", "fields": "key"},
        )
    except requests.HTTPError:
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
    payload = {
        "fields": {
            "project": {"key": TPMO_PROJECT_KEY},
            "issuetype": {"name": TPMO_ISSUE_TYPE},
            "summary": summary[:255],
            "description": description,
            "labels": [label, "github-pr", repo_slug(repository)],
        }
    }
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


def main() -> int:
    github_token = os.environ.get("GITHUB_TOKEN")
    repository = os.environ.get("GITHUB_REPOSITORY")
    pr_number = os.environ.get("PR_NUMBER")
    jira_token = os.environ.get("JIRA_API_TOKEN") or os.environ.get("ENG_OPS_JIRA_TOKEN")

    missing = [
        name
        for name, value in (
            ("GITHUB_TOKEN", github_token),
            ("GITHUB_REPOSITORY", repository),
            ("PR_NUMBER", pr_number),
            ("JIRA_API_TOKEN or ENG_OPS_JIRA_TOKEN", jira_token),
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
        except requests.HTTPError as exc:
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
        _github_request("PATCH", pr_path, github_token, {"title": new_title})
    except requests.HTTPError as exc:
        print(
            f"Created {ticket} but failed to update PR title: {exc}",
            file=sys.stderr,
        )
        return 1

    print(f"Updated PR #{pr_number} title to: {new_title}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
