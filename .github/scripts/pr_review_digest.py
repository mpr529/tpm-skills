#!/usr/bin/env python3
"""Post a Slack digest of open PRs that still need human review.

Exits 0 without posting when the bot token is unset or the queue is empty.
Never prints the Slack bot token.
"""

from __future__ import annotations

import json
import os
import re
import sys
from datetime import datetime, timezone
from typing import Any

import requests

BOT_LOGINS = frozenset(
    {
        "dependabot[bot]",
        "dependabot-preview[bot]",
        "renovate[bot]",
        "github-actions[bot]",
    }
)
JIRA_BASE_URL = "https://jira.atl.workiva.net/browse"
JIRA_TICKET_RE = re.compile(r"\b([A-Z][A-Z0-9]+-\d+)\b")
# Slack autolinks "word.gs" because .gs is the Georgia country TLD.
_GS_FILENAME_RE = re.compile(r"\b([\w][\w.-]*)\.gs\b", re.IGNORECASE)
MAX_PRS = 20
_ZWSP = "\u200b"


def _neutralize_slack_broadcasts(value: str) -> str:
    # Bare @here / @channel / @everyone still notify without angle-bracket syntax.
    return re.sub(
        r"@(?=here|channel|everyone)\b",
        f"@{_ZWSP}",
        value,
        flags=re.IGNORECASE,
    )


def _escape_slack_mrkdwn(value: str) -> str:
    """Sanitize user-controlled strings before embedding in Slack mrkdwn text."""
    if not value:
        return value
    escaped = (
        value.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )
    escaped = _neutralize_slack_broadcasts(escaped)
    for ch in ("\\", "*", "_", "`", "~"):
        escaped = escaped.replace(ch, "\\" + ch)
    return escaped


def _escape_slack_plain_text(value: str) -> str:
    """Escape PR titles for mrkdwn without visible backslashes on underscores."""
    if not value:
        return value
    escaped = (
        value.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
    )
    return _neutralize_slack_broadcasts(escaped)


def _escape_slack_backtick_value(value: str) -> str:
    """Sanitize text embedded inside Slack mrkdwn backticks."""
    if not value:
        return value
    return _neutralize_slack_broadcasts(value.replace("`", "'"))


def _linkify_jira_tickets(text: str) -> str:
    """Replace PROJ-123 tokens with Slack links to Jira."""
    return JIRA_TICKET_RE.sub(
        lambda m: f"<{JIRA_BASE_URL}/{m.group(1)}|{m.group(1)}>", text
    )


def _neutralize_slack_gs_autolinks(text: str) -> str:
    """Keep Apps Script filenames like Test.gs as plain text in Slack mrkdwn."""
    return _GS_FILENAME_RE.sub(lambda m: f"{m.group(1)}.{_ZWSP}gs", text)


def _format_pr_title(title: str) -> str:
    """Escape, link Jira keys, and suppress Slack filename autolinks."""
    formatted = _linkify_jira_tickets(_escape_slack_plain_text(title))
    return _neutralize_slack_gs_autolinks(formatted)


GQL = """
query ($owner: String!, $name: String!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: 50, states: OPEN, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number
        title
        url
        isDraft
        createdAt
        reviewDecision
        author { login }
      }
    }
  }
}
"""


def _die(msg: str, code: int = 1) -> None:
    print(msg, file=sys.stderr)
    raise SystemExit(code)


def _age_label(created_at: str) -> str:
    created = datetime.fromisoformat(created_at.replace("Z", "+00:00"))
    delta = datetime.now(timezone.utc) - created
    hours = int(delta.total_seconds() // 3600)
    if hours < 1:
        return "<1h"
    if hours < 48:
        return f"{hours}h"
    return f"{hours // 24}d"


def _needs_review(pr: dict[str, Any]) -> bool:
    if pr.get("isDraft"):
        return False
    login = (pr.get("author") or {}).get("login") or ""
    if login in BOT_LOGINS or login.endswith("[bot]"):
        return False
    decision = pr.get("reviewDecision")
    # APPROVED: done. CHANGES_REQUESTED: waiting on author, not reviewers.
    return decision in (None, "REVIEW_REQUIRED")


def _graphql(token: str, owner: str, name: str) -> list[dict[str, Any]]:
    nodes: list[dict[str, Any]] = []
    cursor = None
    while True:
        payload = json.dumps(
            {
                "query": GQL,
                "variables": {"owner": owner, "name": name, "cursor": cursor},
            }
        )
        response = requests.post(
            "https://api.github.com/graphql",
            data=payload,
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/json",
                "Content-Type": "application/json",
                "User-Agent": "tpm-pr-review-digest",
            },
            timeout=30,
        )
        if response.status_code >= 400:
            _die(f"GitHub GraphQL HTTP {response.status_code}", 1)
        body = response.json()
        if body.get("errors"):
            _die(f"GitHub GraphQL errors: {body['errors']}", 1)
        page = body["data"]["repository"]["pullRequests"]
        nodes.extend(page["nodes"] or [])
        if not page["pageInfo"]["hasNextPage"]:
            break
        cursor = page["pageInfo"]["endCursor"]
    return nodes


def _build_text(repo: str, prs: list[dict[str, Any]]) -> str:
    shown = prs[:MAX_PRS]
    extra = len(prs) - len(shown)
    lines = [f"*{repo} — PRs needing review* ({len(prs)})"]
    for pr in shown:
        author = (pr.get("author") or {}).get("login") or "unknown"
        title = _format_pr_title(str(pr.get("title") or ""))
        author = _escape_slack_backtick_value(author)
        lines.append(
            f"• <{pr['url']}|#{pr['number']}> {title} — `{author}` — {_age_label(pr['createdAt'])}"
        )
    if extra > 0:
        lines.append(f"_…and {extra} more_")
    return "\n".join(lines)


def _post_slack(bot_token: str, channel: str, text: str) -> None:
    payload = {
        "channel": channel.lstrip("#"),
        "text": text,
        "unfurl_links": False,
        "unfurl_media": False,
    }
    response = requests.post(
        "https://slack.com/api/chat.postMessage",
        json=payload,
        headers={
            "Authorization": f"Bearer {bot_token}",
            "User-Agent": "tpm-pr-review-digest",
        },
        timeout=30,
    )
    if response.status_code >= 400:
        _die(f"Slack chat.postMessage HTTP {response.status_code}", 1)
    body = response.json()
    if not body.get("ok"):
        _die(f"Slack chat.postMessage failed: {body.get('error', 'unknown')}", 1)


def main() -> None:
    bot_token = (os.environ.get("SLACK_PR_REVIEW_DIGEST_BOT_TOKEN") or "").strip()
    if not bot_token:
        print("SLACK_PR_REVIEW_DIGEST_BOT_TOKEN unset; skipping digest")
        return

    channel = (os.environ.get("SLACK_PR_REVIEW_DIGEST_CHANNEL") or "").strip()
    if not channel:
        _die("SLACK_PR_REVIEW_DIGEST_CHANNEL is required when the bot token is set")

    gh_token = (os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or "").strip()
    if not gh_token:
        _die("GITHUB_TOKEN is required")

    repo = os.environ.get("GITHUB_REPOSITORY") or ""
    if "/" not in repo:
        _die("GITHUB_REPOSITORY must be owner/name")
    owner, name = repo.split("/", 1)

    waiting = [pr for pr in _graphql(gh_token, owner, name) if _needs_review(pr)]
    if not waiting:
        print("No PRs need review; skipping Slack post")
        return

    text = _build_text(repo, waiting)
    if os.environ.get("PR_DIGEST_DRY_RUN") == "1":
        print(text)
        return
    _post_slack(bot_token, channel, text)
    print(f"Posted digest for {len(waiting)} PR(s)")


if __name__ == "__main__":
    main()
