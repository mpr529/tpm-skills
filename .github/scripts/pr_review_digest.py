#!/usr/bin/env python3
"""Post a Slack digest of open PRs grouped by urgency.

Three sections in priority order: merge conflicts, approved PRs that are not
yet merge-ready, and every other open PR (including changes requested), which
lands in "Could Use a Review". Drafts are skipped, and so are approved PRs that
are already merge-ready, since Rosie merges those. Bot-authored PRs are
included. A PR whose base branch is another open PR's head branch is
nested under that PR when both land in the same section. Exits 0 without
posting when the bot token is unset or all queues are empty. Never prints the
Slack bot token.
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

# Approvals from these accounts do not count as human review.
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
_CHILD_INDENT = "      "
STACK_LEGEND = "_\u2514 = stacked on the PR above \u00b7 merge top to bottom_"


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
    defaultBranchRef { name }
    pullRequests(first: 50, states: OPEN, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number
        title
        url
        isDraft
        isCrossRepository
        baseRefName
        headRefName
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


def _is_bot_actor(actor: dict[str, Any] | None) -> bool:
    """Whether a reviewer is an automation account."""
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
    """Any open, non-draft PR that is not already merge-ready.

    _partition_prs checks conflicts and approved-but-blocked first, so this is
    the catch-all: changes requested, an approval from a bot only, or no
    decision yet. A changes-requested PR still needs a re-review once the
    author pushes, so it stays in the digest.
    """
    if pr.get("isDraft"):
        return False
    return not _is_merge_ready(pr)


def _is_approved_not_mergeable(pr: dict[str, Any]) -> bool:
    """Approved by at least one human, but Rosie still blocks the merge."""
    if pr.get("isDraft"):
        return False
    if _has_merge_conflicts(pr):
        return False
    if pr.get("reviewDecision") == "CHANGES_REQUESTED":
        return False
    if _is_merge_ready(pr):
        return False
    return bool(_human_approvers(pr))


def _is_actionable(pr: dict[str, Any]) -> bool:
    """Whether a PR should appear in the digest. Only drafts are left out."""
    return not pr.get("isDraft")


def _stack_parents(
    prs: Sequence[dict[str, Any]],
    default_branch: str = "master",
) -> dict[int, dict[str, Any]]:
    """Map each PR number to the open PR whose head branch it targets.

    A head that is the default branch, or that lives on a fork, is not a stack
    parent. Those names collide with real stacks: a back-merge from the default
    branch, or a fork PR that reuses a branch name.
    """
    by_head = {
        pr.get("headRefName"): pr
        for pr in prs
        if pr.get("headRefName")
        and pr.get("headRefName") != default_branch
        and not pr.get("isCrossRepository")
    }
    parents: dict[int, dict[str, Any]] = {}
    for pr in prs:
        parent = by_head.get(pr.get("baseRefName"))
        if parent is not None and parent is not pr:
            parents[pr["number"]] = parent
    return parents


def _nearest_ancestor_in(
    pr: dict[str, Any],
    parents: dict[int, dict[str, Any]],
    in_section: set[int],
) -> dict[str, Any] | None:
    """The closest PR down the stack that is in this section, if any.

    A middle PR can sit in another section, be merge-ready, or be a draft.
    Skipping it keeps the tip under the stack base instead of above it.
    """
    visited = {pr["number"]}
    parent = parents.get(pr["number"])
    while parent is not None and parent["number"] not in visited:
        if parent["number"] in in_section:
            return parent
        visited.add(parent["number"])
        parent = parents.get(parent["number"])
    return None


def _order_with_stacks(
    prs: Sequence[dict[str, Any]],
    parents: dict[int, dict[str, Any]],
) -> list[tuple[dict[str, Any], int]]:
    """Order a section so each stacked PR follows its parent; returns (pr, depth).

    Depth is 0 for a PR with no ancestor in this section, otherwise 1. A PR
    whose parent is missing from the section nests under the nearest ancestor
    that is present.
    """
    in_section = {pr["number"] for pr in prs}
    children: dict[int, list[dict[str, Any]]] = {}
    roots: list[dict[str, Any]] = []
    for pr in prs:
        ancestor = _nearest_ancestor_in(pr, parents, in_section)
        if ancestor is not None:
            children.setdefault(ancestor["number"], []).append(pr)
        else:
            roots.append(pr)

    ordered: list[tuple[dict[str, Any], int]] = []
    seen: set[int] = set()

    def visit(pr: dict[str, Any], depth: int) -> None:
        if pr["number"] in seen:
            return
        seen.add(pr["number"])
        ordered.append((pr, depth))
        for child in children.get(pr["number"], []):
            visit(child, 1)

    for root in roots:
        visit(root, 0)
    for pr in prs:
        visit(pr, 0)
    return ordered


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


class _OpenPulls(list):
    """Open PRs from one fetch, plus the repository default branch name."""

    default_branch = "master"


def _graphql(token: str, owner: str, name: str) -> _OpenPulls:
    nodes = _OpenPulls()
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
        repo = body["data"]["repository"]
        ref = repo.get("defaultBranchRef") or {}
        if ref.get("name"):
            nodes.default_branch = ref["name"]
        page = repo["pullRequests"]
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


def _approver_line(pr: dict[str, Any], indent: str = "") -> str:
    """Third-level indent with approval attribution."""
    approvers = _human_approvers(pr)
    if not approvers:
        return ""
    shown = [_escape_slack_backtick_value(a) for a in approvers[:MAX_APPROVERS_SHOWN]]
    line = "✅ approved by " + ", ".join(f"`{a}`" for a in shown)
    extra = len(approvers) - len(shown)
    suffix = f" +{extra}" if extra > 0 else ""
    if len(approvers) == 1:
        return f"{indent}    {line}{suffix} — needs 1 more approval"
    return f"{indent}    {line}{suffix}"


def _author_login(pr: dict[str, Any]) -> str:
    return (pr.get("author") or {}).get("login") or "unknown"


def _pr_link(pr: dict[str, Any]) -> str:
    return f"<{pr['url']}|#{pr['number']}>"


def _format_pr_line(
    pr: dict[str, Any],
    *,
    depth: int = 0,
    show_author: bool = True,
    stacked_on: dict[str, Any] | None = None,
    first_label: str = "",
) -> str:
    title = _format_pr_title(str(pr.get("title") or ""))
    parts = [f"{_pr_link(pr)} — {title}"]
    if show_author:
        parts.append(f"`{_escape_slack_backtick_value(_author_login(pr))}`")
    parts.append(_age_label(pr["createdAt"]))
    if pr.get("reviewDecision") == "CHANGES_REQUESTED":
        parts.append("changes requested")
    if stacked_on is not None:
        parts.append(f"stacked on {_pr_link(stacked_on)}")
    line = " — ".join(parts)
    if first_label:
        line += f"  ⬅️ *{first_label}*"
    prefix = f"{_CHILD_INDENT}└ " if depth else "• "
    return prefix + line


def _build_section(
    emoji: str,
    heading: str,
    prs: list[dict[str, Any]],
    *,
    with_approvers: bool = False,
    parents: dict[int, dict[str, Any]] | None = None,
    first_label: str = "",
) -> str:
    parents = parents or {}
    # Cap the newest-first list before stacking. Ordering moves a child under
    # its older parent, so slicing afterward hides that child past MAX_PRS and
    # can show the parent with no first-action marker.
    capped = list(prs[:MAX_PRS])
    extra = len(prs) - len(capped)
    shown = _order_with_stacks(capped, parents)
    lines = [f"{emoji} *{heading}* ({len(prs)})"]
    root: dict[str, Any] | None = None
    previous: dict[str, Any] | None = None
    nested = False
    for index, (pr, depth) in enumerate(shown):
        parent = parents.get(pr["number"])
        if depth == 0:
            root = pr
            has_children = index + 1 < len(shown) and shown[index + 1][1] == 1
            line = _format_pr_line(
                pr,
                stacked_on=parent,
                first_label=first_label if has_children else "",
            )
        else:
            nested = True
            line = _format_pr_line(
                pr,
                depth=1,
                show_author=root is None or _author_login(pr) != _author_login(root),
                stacked_on=parent if parent is not previous else None,
            )
        lines.append(line)
        if with_approvers:
            extra_line = _approver_line(pr, _CHILD_INDENT if depth else "")
            if extra_line:
                lines.append(extra_line)
        previous = pr
    if extra > 0:
        lines.append(f"_…and {extra} more_")
    if nested:
        lines.append(STACK_LEGEND)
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
    parents: dict[int, dict[str, Any]] | None = None,
) -> str:
    name = repo.split("/", 1)[-1] if "/" in repo else repo
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    header = f"*PR Review Digest — {today}* — `{name}`"
    sections: list[str] = [header]
    if conflicts:
        sections.append(
            _build_section(
                "⚠️",
                "Has Merge Conflicts",
                list(conflicts),
                parents=parents,
                first_label="fix first",
            )
        )
    if needs_review:
        sections.append(
            _build_section(
                "\U0001f50d",
                "Could Use a Review",
                list(needs_review),
                parents=parents,
                first_label="review first",
            )
        )
    if approved_not_mergeable:
        sections.append(
            _build_section(
                "⏳",
                "Approved — not merge-ready",
                list(approved_not_mergeable),
                with_approvers=True,
                parents=parents,
                first_label="merge first",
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

    prs = _fetch_prs(gh_token, owner, name)
    conflicts, needs_review, approved_not_mergeable = _partition_prs(prs)
    if not _should_post_digest(conflicts, needs_review, approved_not_mergeable):
        print("No PRs need attention; skipping Slack post")
        return

    text = _build_text(
        repo,
        conflicts,
        needs_review,
        approved_not_mergeable,
        parents=_stack_parents(prs, getattr(prs, "default_branch", "master")),
    )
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
