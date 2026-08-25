#!/usr/bin/env python3
"""Post a Slack digest of open PRs that still need human review.

Exits 0 without posting when the bot token is unset or the queue is empty.
Never prints the Slack bot token.
"""

from __future__ import annotations

import http.client
import json
import os
import sys
from datetime import datetime, timezone
from typing import Any

BOT_LOGINS = frozenset(
    {
        "dependabot[bot]",
        "dependabot-preview[bot]",
        "renovate[bot]",
        "github-actions[bot]",
    }
)
MAX_PRS = 20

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
    login = ((pr.get("author") or {}) or {}).get("login") or ""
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
        ).encode("utf-8")
        conn = http.client.HTTPSConnection("api.github.com", timeout=30)
        try:
            conn.request(
                "POST",
                "/graphql",
                body=payload,
                headers={
                    "Authorization": f"Bearer {token}",
                    "Accept": "application/json",
                    "Content-Type": "application/json",
                    "User-Agent": "tpm-pr-review-digest",
                },
            )
            resp = conn.getresponse()
            raw = resp.read().decode("utf-8")
            status = resp.status
        finally:
            conn.close()
        if status >= 400:
            _die(f"GitHub GraphQL HTTP {status}", 1)
        body = json.loads(raw)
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
        author = ((pr.get("author") or {}) or {}).get("login") or "unknown"
        lines.append(
            f"• <{pr['url']}|#{pr['number']}> {pr['title']} — `{author}` — {_age_label(pr['createdAt'])}"
        )
    if extra > 0:
        lines.append(f"_…and {extra} more_")
    return "\n".join(lines)


def _post_slack(bot_token: str, channel: str, text: str) -> None:
    payload = json.dumps(
        {
            "channel": channel.lstrip("#"),
            "text": text,
            "unfurl_links": False,
            "unfurl_media": False,
        }
    ).encode("utf-8")
    conn = http.client.HTTPSConnection("slack.com", timeout=30)
    try:
        conn.request(
            "POST",
            "/api/chat.postMessage",
            body=payload,
            headers={
                "Authorization": f"Bearer {bot_token}",
                "Content-Type": "application/json; charset=utf-8",
                "User-Agent": "tpm-pr-review-digest",
            },
        )
        resp = conn.getresponse()
        raw = resp.read().decode("utf-8")
        status = resp.status
    finally:
        conn.close()
    if status >= 400:
        _die(f"Slack chat.postMessage HTTP {status}", 1)
    body = json.loads(raw)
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
