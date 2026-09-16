#!/usr/bin/env python3
"""Post a Slack digest of open PRs grouped by urgency.

Three sections in priority order: merge conflicts, PRs needing first review,
and approved PRs that are not yet merge-ready. Exits 0 without posting when the
bot token is unset or all queues are empty. Never prints the Slack bot token.
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
from collections.abc import Callable, Sequence
from datetime import datetime, timezone
from typing import Any

import requests

# ``cursor[bot]`` stays in this set so reviewer filtering treats Cursor as automation;
# author filtering carves it back in via ``_is_digest_excluded_author``.
BOT_LOGINS = frozenset(
    {
        "dependabot[bot]",
        "dependabot-preview[bot]",
        "renovate[bot]",
        "github-actions[bot]",
        "cursor[bot]",
    }
)
BOT_LOGIN_BASES = frozenset(login.removesuffix("[bot]") for login in BOT_LOGINS)
MACHINE_USER_LOGINS = frozenset({"cursoragent"})
MERGE_READY_LABEL = "Merge Requirements Met"
JIRA_TICKET_RE = re.compile(r"\b[A-Z][A-Z0-9]+-\d+\b")
_GS_FILENAME_RE = re.compile(r"\b([\w][\w.-]*)\.gs\b", re.IGNORECASE)
MAX_PRS = 20
MAX_APPROVERS_SHOWN = 2
UNKNOWN_MERGEABLE_RETRY_SECONDS = 2
UNKNOWN_MERGEABLE_MAX_ATTEMPTS = 4
_ZWSP = "\u200b"


def _neutralize_slack_broadcasts(value: str) -> str:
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
    escaped = (
        value.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("`", "'")
    )
    return _neutralize_slack_broadcasts(escaped)


def _strip_jira_prefix(text: str) -> str:
    """Remove a leading PROJ-123 token and following whitespace from a PR title."""
    stripped = text.lstrip()
    match = JIRA_TICKET_RE.match(stripped)
    if not match:
        return stripped
    return stripped[match.end() :].lstrip()


def _neutralize_slack_gs_autolinks(text: str) -> str:
    """Keep Apps Script filenames like Test.gs as plain text in Slack mrkdwn."""
    return _GS_FILENAME_RE.sub(lambda m: f"{m.group(1)}.{_ZWSP}gs", text)


def _format_pr_title(title: str) -> str:
    """Strip Jira prefix, escape, and suppress Slack filename autolinks."""
    stripped = _strip_jira_prefix(title)
    formatted = _escape_slack_plain_text(stripped)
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
        mergeable
        reviewDecision
        author { login __typename }
        labels(first: 100) { nodes { name } }
        latestReviews(first: 100) { nodes { state author { login __typename } } }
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
        return "<1h ago"
    if hours < 48:
        return f"{hours}h ago"
    return f"{hours // 24}d ago"


def _is_cursor_bot_author(actor: dict[str, Any] | None) -> bool:
    """Whether the PR author is Cursor Automation (included in the digest)."""
    actor = actor or {}
    login = (actor.get("login") or "").strip().lower()
    if login == "cursor[bot]":
        return True
    return login == "cursor" and actor.get("__typename") == "Bot"


def _is_digest_excluded_author(actor: dict[str, Any] | None) -> bool:
    """Whether a PR author should be omitted from the digest entirely."""
    if _is_cursor_bot_author(actor):
        return False
    return _is_bot_actor(actor)


def _is_bot_actor(actor: dict[str, Any] | None) -> bool:
    """Whether a PR author or reviewer is an automation account."""
    actor = actor or {}
    typename = actor.get("__typename") or ""
    if typename == "Bot":
        return True
    login = (actor.get("login") or "").strip()
    if not login:
        return False
    lowered = login.lower()
    if lowered.endswith("[bot]"):
        return True
    if lowered in MACHINE_USER_LOGINS:
        return True
    if not typename:
        return lowered.removesuffix("[bot]") in BOT_LOGIN_BASES
    return False


def _has_merge_conflicts(pr: dict[str, Any]) -> bool:
    return pr.get("mergeable") == "CONFLICTING"


def _is_mergeable_unknown(pr: dict[str, Any]) -> bool:
    return pr.get("mergeable") == "UNKNOWN"


def _pr_labels(pr: dict[str, Any]) -> list[str]:
    nodes = (pr.get("labels") or {}).get("nodes") or []
    return [(node or {}).get("name") or "" for node in nodes]


def _is_merge_ready(pr: dict[str, Any]) -> bool:
    return MERGE_READY_LABEL in _pr_labels(pr)


def _human_approvers(pr: dict[str, Any]) -> list[str]:
    """Logins whose latest review on this PR is an approval, bots excluded."""
    approvers: list[str] = []
    for node in (pr.get("latestReviews") or {}).get("nodes") or []:
        node = node or {}
        if node.get("state") != "APPROVED":
            continue
        author = node.get("author") or {}
        if _is_bot_actor(author):
            continue
        login = author.get("login") or ""
        if login and login not in approvers:
            approvers.append(login)
    return approvers


def _needs_review(pr: dict[str, Any]) -> bool:
    if pr.get("isDraft"):
        return False
    if _is_digest_excluded_author(pr.get("author")):
        return False
    decision = pr.get("reviewDecision")
    return decision in (None, "REVIEW_REQUIRED")


def _is_approved_not_mergeable(pr: dict[str, Any]) -> bool:
    """Approved by at least one human, but Rosie still blocks the merge."""
    if pr.get("isDraft"):
        return False
    if _is_digest_excluded_author(pr.get("author")):
        return False
    if _has_merge_conflicts(pr):
        return False
    if pr.get("reviewDecision") == "CHANGES_REQUESTED":
        return False
    if _is_merge_ready(pr):
        return False
    return bool(_human_approvers(pr))


def _is_actionable(pr: dict[str, Any]) -> bool:
    """Whether a PR should appear in the digest (not draft; excludes automation authors except Cursor)."""
    if pr.get("isDraft"):
        return False
    return not _is_digest_excluded_author(pr.get("author"))


def _partition_prs(
    prs: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Split open PRs into three digest sections.

    Priority: merge conflicts first, then approved-but-blocked, then needs-review.
    A PR with merge conflicts always lands in the conflicts bucket regardless
    of its review state. ``UNKNOWN`` mergeability is treated as not conflicting
    (see ``_fetch_prs``) so a PR still appears in a review section.
    """
    conflicts: list[dict[str, Any]] = []
    needs_review: list[dict[str, Any]] = []
    approved_not_mergeable: list[dict[str, Any]] = []
    for pr in prs:
        if not _is_actionable(pr):
            continue
        if _has_merge_conflicts(pr):
            conflicts.append(pr)
        elif _is_approved_not_mergeable(pr):
            approved_not_mergeable.append(pr)
        elif _needs_review(pr):
            needs_review.append(pr)
    return conflicts, needs_review, approved_not_mergeable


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


def _has_actionable_unknown(prs: Sequence[dict[str, Any]]) -> bool:
    return any(_is_actionable(pr) and _is_mergeable_unknown(pr) for pr in prs)


def _warn_unknown_mergeable(prs: Sequence[dict[str, Any]], attempts: int) -> None:
    remaining = [
        pr for pr in prs if _is_actionable(pr) and _is_mergeable_unknown(pr)
    ]
    if not remaining:
        return
    nums = ", ".join(f"#{pr.get('number')}" for pr in remaining)
    print(
        f"warning: mergeability still UNKNOWN after {attempts} fetch(es) "
        f"for {nums}; including in digest without conflict classification",
        file=sys.stderr,
    )


def _fetch_prs(
    token: str,
    owner: str,
    name: str,
    *,
    _sleep: Callable[[float], None] = time.sleep,
) -> list[dict[str, Any]]:
    """Load open PRs, retrying while GitHub has not computed mergeability."""
    prs = _graphql(token, owner, name)
    attempts = 1
    while (
        _has_actionable_unknown(prs) and attempts < UNKNOWN_MERGEABLE_MAX_ATTEMPTS
    ):
        _sleep(UNKNOWN_MERGEABLE_RETRY_SECONDS)
        prs = _graphql(token, owner, name)
        attempts += 1
    _warn_unknown_mergeable(prs, attempts)
    return prs


def _approver_line(pr: dict[str, Any]) -> str:
    """Third-level indent with approval attribution."""
    approvers = _human_approvers(pr)
    if not approvers:
        return ""
    shown = [_escape_slack_backtick_value(a) for a in approvers[:MAX_APPROVERS_SHOWN]]
    line = "✅ approved by " + ", ".join(f"`{a}`" for a in shown)
    extra = len(approvers) - len(shown)
    suffix = f" +{extra}" if extra > 0 else ""
    if len(approvers) == 1:
        return f"    {line}{suffix} — needs 1 more approval"
    return f"    {line}{suffix}"


def _format_pr_line(pr: dict[str, Any]) -> str:
    author = (pr.get("author") or {}).get("login") or "unknown"
    title = _format_pr_title(str(pr.get("title") or ""))
    author = _escape_slack_backtick_value(author)
    return (
        f"• <{pr['url']}|#{pr['number']}> — {title}"
        f" — `{author}` — {_age_label(pr['createdAt'])}"
    )


def _build_section(
    emoji: str,
    heading: str,
    prs: list[dict[str, Any]],
    *,
    with_approvers: bool = False,
) -> str:
    shown = prs[:MAX_PRS]
    extra = len(prs) - len(shown)
    lines = [f"{emoji} *{heading}* ({len(prs)})"]
    for pr in shown:
        lines.append(_format_pr_line(pr))
        if with_approvers:
            extra_line = _approver_line(pr)
            if extra_line:
                lines.append(extra_line)
    if extra > 0:
        lines.append(f"_…and {extra} more_")
    return "\n".join(lines)


def _should_post_digest(
    conflicts: Sequence[dict[str, Any]],
    needs_review: Sequence[dict[str, Any]],
    approved_not_mergeable: Sequence[dict[str, Any]],
) -> bool:
    return bool(conflicts or needs_review or approved_not_mergeable)


def _build_text(
    repo: str,
    conflicts: Sequence[dict[str, Any]] = (),
    needs_review: Sequence[dict[str, Any]] = (),
    approved_not_mergeable: Sequence[dict[str, Any]] = (),
) -> str:
    name = repo.split("/", 1)[-1] if "/" in repo else repo
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    header = f"*PR Review Digest — {today}* — `{name}`"
    sections: list[str] = [header]
    if conflicts:
        sections.append(
            _build_section("⚠️", "Has Merge Conflicts", list(conflicts))
        )
    if needs_review:
        sections.append(
            _build_section("\U0001f50d", "Could Use a Review", list(needs_review))
        )
    if approved_not_mergeable:
        sections.append(
            _build_section(
                "⏳",
                "Approved — not merge-ready",
                list(approved_not_mergeable),
                with_approvers=True,
            )
        )
    if len(sections) == 1:
        return ""
    return "\n\n".join(sections)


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

    conflicts, needs_review, approved_not_mergeable = _partition_prs(
        _fetch_prs(gh_token, owner, name)
    )
    if not _should_post_digest(conflicts, needs_review, approved_not_mergeable):
        print("No PRs need attention; skipping Slack post")
        return

    text = _build_text(repo, conflicts, needs_review, approved_not_mergeable)
    if os.environ.get("PR_DIGEST_DRY_RUN") == "1":
        print(text)
        return
    _post_slack(bot_token, channel, text)
    print(
        f"Posted digest: {len(conflicts)} conflict(s), "
        f"{len(needs_review)} needing review, "
        f"{len(approved_not_mergeable)} approved but not merge-ready"
    )


if __name__ == "__main__":
    main()
