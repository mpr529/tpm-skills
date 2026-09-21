#!/usr/bin/env python3
"""
Scan the skill files a pull request touches and report findings on the PR.

Usage (see .github/workflows/skill-scan.yml):
    run_skill_scan.py --base <base sha> --comment

Scans every changed file under `skills/` (vendored third-party assets are
skipped), writes a Markdown report, optionally updates one sticky PR comment,
and exits non-zero when a finding is at or above `--fail-on` (default `high`).
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path
from typing import Sequence

import requests

from scan_skill import Finding, SEVERITIES, findings_at_or_above, scan_file

REPO_ROOT = Path(__file__).resolve().parents[3]
SKILLS_PREFIX = "skills/"
SCANNED_SUFFIXES = (".md", ".sh", ".py", ".mjs", ".js", ".yaml", ".yml")
VENDOR_SEGMENT = "/vendor/"
COMMENT_MARKER = "<!-- skill-scan-report -->"
GITHUB_API = "https://api.github.com"
REQUEST_TIMEOUT = 30
COMMENT_PAGE_SIZE = 100
COMMENT_PAGE_LIMIT = 5
# A pathological diff can out-report GitHub's comment size limit; the job log
# and step summary still carry the full list.
MAX_TABLE_ROWS = 50


def is_scannable(rel_path: str) -> bool:
    return (
        rel_path.startswith(SKILLS_PREFIX)
        and rel_path.endswith(SCANNED_SUFFIXES)
        and VENDOR_SEGMENT not in rel_path
    )


def changed_skill_files(base: str, head: str, repo_root: Path) -> list[str]:
    """Skill files added/copied/modified/renamed between `base` and `head`."""
    proc = subprocess.run(
        [
            "git",
            "diff",
            "--name-only",
            "--diff-filter=ACMR",
            f"{base}...{head}",
            "--",
            SKILLS_PREFIX,
        ],
        cwd=repo_root,
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip() or "no output"
        raise RuntimeError(f"git diff failed (exit {proc.returncode}): {detail}")
    return sorted(
        line.strip() for line in proc.stdout.splitlines() if is_scannable(line.strip())
    )


def all_skill_files(repo_root: Path) -> list[str]:
    skills_root = repo_root / "skills"
    if not skills_root.is_dir():
        return []
    return sorted(
        str(path.relative_to(repo_root))
        for path in skills_root.rglob("*")
        if path.is_file() and is_scannable(str(path.relative_to(repo_root)))
    )


def scan_paths(rel_paths: Sequence[str], repo_root: Path) -> list[Finding]:
    findings: list[Finding] = []
    for rel_path in rel_paths:
        path = repo_root / rel_path
        if path.is_file():
            findings.extend(scan_file(path, display_path=rel_path))
    return sorted(
        findings,
        key=lambda f: (SEVERITIES.index(f.severity), f.path, f.line, f.rule),
    )


def _escape_cell(value: str) -> str:
    return value.replace("|", "\\|")


def build_report(
    findings: Sequence[Finding], scanned: Sequence[str], fail_on: str = "high"
) -> str:
    lines = [COMMENT_MARKER, "## Skill security scan", ""]

    if not scanned:
        lines.append("No skill files changed in this pull request.")
        return "\n".join(lines) + "\n"

    if not findings:
        lines.append(f"No findings in {len(scanned)} scanned file(s).")
        return "\n".join(lines) + "\n"

    tally = ", ".join(
        f"{sum(1 for f in findings if f.severity == severity)} {severity}"
        for severity in SEVERITIES
        if any(f.severity == severity for f in findings)
    )
    lines.extend(
        [
            f"{len(findings)} finding(s) in {len(scanned)} scanned file(s): {tally}.",
            "",
            "| Severity | Rule | Location | Detail |",
            "| --- | --- | --- | --- |",
        ]
    )
    for finding in findings[:MAX_TABLE_ROWS]:
        detail = f"{finding.message} — `{_escape_cell(finding.excerpt)}`"
        lines.append(
            f"| {finding.severity} | `{finding.rule}` "
            f"| `{finding.path}:{finding.line}` | {detail} |"
        )
    if len(findings) > MAX_TABLE_ROWS:
        lines.extend(
            [
                "",
                f"Showing the {MAX_TABLE_ROWS} most severe of {len(findings)} "
                "findings; see the check's job summary for the rest.",
            ]
        )

    blocking = (
        "Nothing here fails the check."
        if fail_on == "never"
        else f"Findings at or above {fail_on} severity fail this check; "
        "the rest are informational."
    )
    lines.extend(["", blocking])
    return "\n".join(lines) + "\n"


def post_sticky_comment(report: str, token: str, repository: str, pr_number: str) -> bool:
    """Create or update the single scan comment on the PR. Never raises."""
    headers = {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    issue_url = f"{GITHUB_API}/repos/{repository}/issues/{pr_number}/comments"
    try:
        existing = None
        for page in range(1, COMMENT_PAGE_LIMIT + 1):
            listing = requests.get(
                issue_url,
                headers=headers,
                params={"per_page": COMMENT_PAGE_SIZE, "page": page},
                timeout=REQUEST_TIMEOUT,
            )
            listing.raise_for_status()
            comments = listing.json()
            existing = next(
                (
                    comment
                    for comment in comments
                    if COMMENT_MARKER in (comment.get("body") or "")
                ),
                None,
            )
            if existing or len(comments) < COMMENT_PAGE_SIZE:
                break
        if existing:
            response = requests.patch(
                f"{GITHUB_API}/repos/{repository}/issues/comments/{existing['id']}",
                headers=headers,
                json={"body": report},
                timeout=REQUEST_TIMEOUT,
            )
        else:
            response = requests.post(
                issue_url,
                headers=headers,
                json={"body": report},
                timeout=REQUEST_TIMEOUT,
            )
        response.raise_for_status()
    except requests.RequestException as exc:
        # Fork PRs get a read-only token; the check result still stands.
        print(f"skill-scan: could not post PR comment: {exc}", file=sys.stderr)
        return False
    return True


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", help="Base commit to diff against (PR base sha).")
    parser.add_argument("--head", default="HEAD", help="Head commit (default: HEAD).")
    parser.add_argument(
        "--all", action="store_true", help="Scan every skill file instead of a diff."
    )
    parser.add_argument(
        "--repo-root", default=str(REPO_ROOT), help="Repository root to scan."
    )
    parser.add_argument("--output", help="Write the Markdown report to this path.")
    parser.add_argument(
        "--comment",
        action="store_true",
        help="Create or update the sticky PR comment (needs GITHUB_TOKEN).",
    )
    parser.add_argument(
        "--fail-on",
        default="high",
        choices=(*SEVERITIES, "never"),
        help="Lowest severity that fails the check (default: high).",
    )
    args = parser.parse_args(argv)
    if not args.all and not args.base:
        parser.error("--base is required unless --all is given")
    return args


def main(argv: Sequence[str] | None = None) -> int:
    args = parse_args(argv)
    repo_root = Path(args.repo_root).resolve()

    if args.all:
        scanned = all_skill_files(repo_root)
    else:
        try:
            scanned = changed_skill_files(args.base, args.head, repo_root)
        except RuntimeError as exc:
            print(f"skill-scan: {exc}", file=sys.stderr)
            return 1

    findings = scan_paths(scanned, repo_root)
    report = build_report(findings, scanned, args.fail_on)
    print(report)

    if args.output:
        Path(args.output).write_text(report, encoding="utf-8")

    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary_path:
        with open(summary_path, "a", encoding="utf-8") as summary:
            summary.write(report)

    if args.comment:
        token = os.environ.get("GITHUB_TOKEN", "")
        repository = os.environ.get("GITHUB_REPOSITORY", "")
        pr_number = os.environ.get("PR_NUMBER", "")
        if token and repository and pr_number:
            post_sticky_comment(report, token, repository, pr_number)
        else:
            print(
                "skill-scan: --comment needs GITHUB_TOKEN, GITHUB_REPOSITORY, "
                "and PR_NUMBER; skipping comment.",
                file=sys.stderr,
            )

    if args.fail_on == "never":
        return 0

    blocking = findings_at_or_above(findings, args.fail_on)
    if blocking:
        print(
            f"skill-scan: {len(blocking)} finding(s) at or above {args.fail_on} severity.",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
