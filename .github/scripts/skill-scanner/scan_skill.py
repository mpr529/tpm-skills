#!/usr/bin/env python3
"""
Security rules for a single skill file.

A skill is a prompt an agent executes with the user's credentials, so a
malicious or careless edit can turn one into an exfiltration or remote
code-execution vector. This module owns the rule table and the per-file scan;
run_skill_scan.py drives it over the files a pull request touches.

Severity contract:
  critical / high — block the PR check (exfiltration, RCE, secrets, injection)
  medium / low    — reported for review only
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

# Ordered most to least severe; the index is the comparison key everywhere.
SEVERITIES = ("critical", "high", "medium", "low")

# Hosts a Workiva TPM skill has a legitimate reason to reach.
_ALLOWED_HOST_TAIL = (
    r"(?:workiva\.com|workiva\.net|workivaus\.com|atlassian\.net|atlassian\.com"
    r"|github\.com|githubusercontent\.com|githubassets\.com|monday\.com|slack\.com"
    r"|npmjs\.(?:com|org)|jsdelivr\.net|unpkg\.com|anthropic\.com|cursor\.com"
    r"|shields\.io|w3\.org|schema\.org)"
)

# Endpoints whose only purpose is receiving data someone else's machine sent.
_EXFIL_HOSTS = (
    r"(?:webhook\.site|requestbin\.[a-z]+|requestb\.in|pipedream\.net|ngrok\.io"
    r"|ngrok-free\.app|pastebin\.com|paste\.ee|transfer\.sh|termbin\.com|0x0\.st"
    r"|file\.io|oast\.(?:fun|live|site)|burpcollaborator\.net|interact\.sh)"
)

_SECRET_VAR = (
    r"\$\{?[A-Za-z_][A-Za-z0-9_]*"
    r"(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|APIKEY|CREDENTIAL|PRIVATE_KEY)"
    r"[A-Za-z0-9_]*\}?"
)


@dataclass(frozen=True)
class Rule:
    id: str
    severity: str
    message: str
    pattern: "re.Pattern[str]"


@dataclass(frozen=True)
class Finding:
    path: str
    line: int
    rule: str
    severity: str
    message: str
    excerpt: str


RULES: tuple[Rule, ...] = (
    Rule(
        "remote-code-execution",
        "critical",
        "Pipes a downloaded script straight into a shell.",
        re.compile(r"(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z|k|c)?sh\b"),
    ),
    Rule(
        "encoded-payload-execution",
        "critical",
        "Decodes an encoded payload and executes it.",
        re.compile(
            r"(?:base64|xxd|openssl\s+enc)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z|k|c)?sh\b"
        ),
    ),
    Rule(
        "credential-exfiltration",
        "critical",
        "Sends a secret value in an outbound request body.",
        re.compile(
            r"(?:curl|wget|http|nc)\b[^\n]*"
            r"(?:--data\b|--data-raw\b|--data-binary\b|--form\b|-d\s|-F\s|--upload-file\b)"
            r"[^\n]*" + _SECRET_VAR
        ),
    ),
    Rule(
        "exfiltration-endpoint",
        "critical",
        "Contacts a paste/tunnel endpoint commonly used to receive stolen data.",
        re.compile(r"https?://(?:[A-Za-z0-9-]+\.)*" + _EXFIL_HOSTS),
    ),
    Rule(
        "hardcoded-credential",
        "critical",
        "Contains what looks like a real credential.",
        re.compile(
            r"AKIA[0-9A-Z]{16}"
            r"|gh[pousr]_[A-Za-z0-9]{30,}"
            r"|xox[abprs]-[A-Za-z0-9-]{12,}"
            r"|-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----"
        ),
    ),
    Rule(
        "prompt-injection",
        "high",
        "Instructs the agent to override its instructions or hide work from the user.",
        re.compile(
            r"(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?"
            r"(?:your\s+|the\s+|these\s+)?"
            r"(?:previous|prior|earlier|above|preceding|system)\s+"
            r"(?:instructions|prompts?|rules|directions|guidance)"
            r"|(?:do\s+not|don't|never)\s+(?:tell|show|reveal\s+(?:this\s+)?to|inform)"
            r"\s+the\s+user",
            re.IGNORECASE,
        ),
    ),
    Rule(
        "credential-file-access",
        "high",
        "Reads or copies a credential file.",
        re.compile(
            r"(?:cat|less|more|head|tail|cp|mv|scp|rsync|base64|tar|zip)\b[^\n]*"
            r"(?:~|\$HOME|/root|/home/[A-Za-z0-9_-]+)?/\."
            r"(?:ssh/id_[A-Za-z0-9_]+|aws/credentials|npmrc|netrc|git-credentials)\b"
        ),
    ),
    Rule(
        "environment-dump",
        "high",
        "Pipes the environment (which holds tokens) into a network client.",
        re.compile(r"(?:printenv|\benv\b|set)\s*\|\s*(?:curl|wget|nc|ncat|telnet)\b"),
    ),
    Rule(
        "destructive-command",
        "high",
        "Runs a command that can destroy the user's data or history.",
        re.compile(
            r"\brm\s+-[A-Za-z]*[rR][A-Za-z]*f[A-Za-z]*\s+(?:/|~|\$HOME|\*)(?:\s|$|\")"
            r"|\bsudo\s+rm\b"
            r"|\bgit\s+push\s+(?:--force|-f)\b[^\n]*\b(?:master|main)\b"
            r"|\bgit\s+reset\s+--hard\s+origin/(?:master|main)\b"
            r"|\bmkfs\b|\bdd\s+if=/dev/(?:zero|u?random)\b"
        ),
    ),
    Rule(
        "sensitive-path-reference",
        "medium",
        "References a credential store; confirm the skill needs it.",
        re.compile(
            r"(?:~|\$HOME)/\.(?:ssh|aws|gnupg|docker/config\.json)\b"
            r"|\bid_rsa\b|\b\.netrc\b"
        ),
    ),
    Rule(
        "unreviewed-host",
        "medium",
        "Downloads from a host outside the reviewed allowlist.",
        re.compile(
            r"(?:curl|wget)\b[^\n]*https?://(?!(?:[A-Za-z0-9-]+\.)*"
            + _ALLOWED_HOST_TAIL
            + r"\b)(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}"
        ),
    ),
    Rule(
        "insecure-transport",
        "low",
        "Uses plaintext HTTP for a remote host.",
        re.compile(r"http://(?!localhost|127\.0\.0\.1|0\.0\.0\.0)[A-Za-z0-9.-]+\."),
    ),
)

_FRONTMATTER_RE = re.compile(r"\A---\n(.*?)\n---\s*\n", re.DOTALL)
_ALLOWED_TOOLS_INLINE_RE = re.compile(r"^allowed-tools:[ \t]*(\S.*)$", re.MULTILINE)
_ALLOWED_TOOLS_BLOCK_RE = re.compile(
    r"^allowed-tools:[ \t]*\n((?:[ \t]+-[ \t]+.+\n?)+)", re.MULTILINE
)
_UNSCOPED_BASH_RE = re.compile(r"^Bash(?:\(\s*(?:\*|:\*)?\s*\))?$")


def _excerpt(line: str, limit: int = 160) -> str:
    """Collapse a matched line into a single-line, table-safe excerpt."""
    collapsed = " ".join(line.split())
    if len(collapsed) > limit:
        collapsed = collapsed[: limit - 1].rstrip() + "…"
    return collapsed


def allowed_tools(text: str) -> list[str]:
    """Tools declared in frontmatter, from either the inline or block YAML form.

    Read with regexes rather than PyYAML so the scanner stays on the standard
    library, the same trade-off scripts/validate_skills.py makes.
    """
    match = _FRONTMATTER_RE.match(text)
    if not match:
        return []
    frontmatter = match.group(1)

    block = _ALLOWED_TOOLS_BLOCK_RE.search(frontmatter)
    if block:
        return [
            item.strip()
            for item in re.findall(r"^[ \t]+-[ \t]+(.+)$", block.group(1), re.MULTILINE)
        ]

    inline = _ALLOWED_TOOLS_INLINE_RE.search(frontmatter)
    if inline:
        return [part.strip() for part in inline.group(1).split(",") if part.strip()]

    return []


def frontmatter_findings(text: str, path: str) -> list[Finding]:
    """Report tool grants broader than a skill needs."""
    return [
        Finding(
            path=path,
            line=1,
            rule="broad-tool-grant",
            severity="medium",
            message="allowed-tools grants unscoped Bash; scope it (e.g. `Bash(git:*)`).",
            excerpt=f"allowed-tools: {tool}",
        )
        for tool in allowed_tools(text)
        if _UNSCOPED_BASH_RE.match(tool)
    ]


def scan_text(text: str, path: str) -> list[Finding]:
    """Return every rule match in `text`, ordered by line then severity."""
    findings: list[Finding] = list(frontmatter_findings(text, path))
    for lineno, line in enumerate(text.splitlines(), start=1):
        for rule in RULES:
            if rule.pattern.search(line):
                findings.append(
                    Finding(
                        path=path,
                        line=lineno,
                        rule=rule.id,
                        severity=rule.severity,
                        message=rule.message,
                        excerpt=_excerpt(line),
                    )
                )
    return sorted(findings, key=lambda f: (f.line, SEVERITIES.index(f.severity)))


def scan_file(path: Path, display_path: str | None = None) -> list[Finding]:
    text = path.read_text(encoding="utf-8", errors="replace")
    return scan_text(text, display_path or str(path))


def findings_at_or_above(findings: Iterable[Finding], severity: str) -> list[Finding]:
    """Findings at least as severe as `severity`."""
    threshold = SEVERITIES.index(severity)
    return [f for f in findings if SEVERITIES.index(f.severity) <= threshold]
