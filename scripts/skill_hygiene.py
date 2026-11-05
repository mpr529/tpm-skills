#!/usr/bin/env python3
"""
Skill hygiene: the things the Workiva/ai-marketplace sync scan flags in a skill folder, caught
here first. `validate_skills.py` calls `hygiene_errors()` for every skill, so `pnpm validate:skills`
(and `pnpm run ci`) fail on:

1. Hardcoded internal hostnames in any text file: `*.workiva.net`, `*.atlassian.net`, and any
   `https://…workiva.com` URL. Derive a Jira base URL from an issue's `self` URL, then a
   `JIRA_BASE_URL` environment variable, then render plain issue keys.
2. Vendored third-party bundles: a `vendor/` (or similar) directory, a minified or bundled
   JavaScript file, or a known library signature in JavaScript. Use an MCP the host already has
   (for slide decks, the Google Slides MCP) instead of bundling a library.
3. Scripts that phone home: a network call (`fetch(`, `https` / `http` / `net` imports, `urllib`,
   `requests`, `curl`) in `skills/<name>/scripts/`. Do network work through an MCP.

A line that documents the rule, or a placeholder the scan cannot tell from a real host, carries
`hygiene-ignore: <reason>` and is skipped; a bare `hygiene-ignore` with no reason is not. An
existing bundle is allowed one file at a time, with a reason, in
`scripts/validate_skills.config.json` under `third_party_bundles_allowed` (keys are
`<skill>/<path inside the skill>`).

The network rule is a pattern scan, not a sandbox: it catches the common ways a script calls out
(`fetch`, HTTP/socket/DNS/`child_process` imports including dynamic ones, Python network modules,
and `curl`/`wget` started from code or a shell line), not code that builds a call at run time.
"""

from __future__ import annotations

import re
from pathlib import Path

IGNORE_MARKER = "hygiene-ignore"
IGNORE_RE = re.compile(r"hygiene-ignore:\s*\w")


def _ignored(line: str) -> bool:
    return bool(IGNORE_RE.search(line))


TEXT_SUFFIXES = {
    ".md",
    ".js",
    ".mjs",
    ".cjs",
    ".ts",
    ".py",
    ".sh",
    ".json",
    ".html",
    ".css",
    ".yaml",
    ".yml",
    ".txt",
    ".toml",
}
JS_SUFFIXES = {".js", ".mjs", ".cjs"}
MAX_TEXT_BYTES = 2_000_000
MAX_SCAN_BYTES = 10_000_000

INTERNAL_HOST_RE = re.compile(
    r"(?i)\b(?:[a-z0-9-]+\.)*(?:workiva\.net|atlassian\.net)\b"
    r"|\bhttps?://(?:[a-z0-9-]+\.)*workiva\.com\b"
)

VENDOR_DIR_NAMES = {
    "vendor",
    "vendors",
    "vendored",
    "third_party",
    "third-party",
    "node_modules",
    "bower_components",
}
BUNDLE_NAME_RE = re.compile(r"\.(?:min|bundle|umd|cjs|esm)\.[cm]?js$", re.IGNORECASE)
BUNDLE_SIGNATURES = (
    (re.compile(r"__webpack_require__"), "a webpack bundle"),
    (re.compile(r"sourceMappingURL="), "a source map reference (bundler output)"),
    (re.compile(r"(?m)^/\*!"), "a bundled-library license banner"),
    (
        re.compile(r"""\bnew\s+(?:PptxGenJS|JSZip)\b|require\(\s*['"](?:pptxgenjs|jszip)['"]"""),
        "a PptxGenJS or JSZip import",
    ),
)
MAX_JS_BYTES = 200_000
MINIFIED_LINE_CHARS = 2_000

NETWORK_PATTERNS = (
    re.compile(r"\bfetch\("),
    re.compile(r"\bXMLHttpRequest\b|\bnavigator\.sendBeacon\b|\bnew WebSocket\("),
    re.compile(
        r"""(?:require\(\s*|from\s+|import\s*\(\s*|import\s+)['"](?:node:)?"""
        r"""(?:https?|net|tls|dgram|http2|dns(?:/promises)?|child_process)['"]"""
    ),
    re.compile(
        r"^\s*(?:from|import)\s+(?:[\w.]+\s*,\s*)*"
        r"(?:urllib|requests|httpx|aiohttp|http\.client|socket|ftplib|smtplib|telnetlib)\b",
        re.MULTILINE,
    ),
    re.compile(r"(?m)^\s*(?:[\w./-]*\b(?:curl|wget)\b)\s+\S"),
    # curl or wget started from code through a process-launch call (a subprocess run, an
    # exec-style or spawn-style call, a system call) with the command as its first argument.
    re.compile(
        r"""\b(?:exec\w*|spawn\w*|system|popen|Popen|run|call|check_call|check_output)"""
        r"""\s*\(\s*\[?\s*['"`](?:[\w./-]*/)?(?:curl|wget)\b"""
    ),
    # A string literal that is a curl or wget command line or argv head, wherever it is passed:
    # 'curl -s ...', ['curl', ...]. A lone word such as runQuery('curl') does not match.
    re.compile(r"""['"`](?:[\w./-]*/)?(?:curl|wget)(?:\s+(?:-|https?:|\$|['"`])|['"`]\s*,)"""),
)


def _is_text(path: Path) -> bool:
    return path.suffix.lower() in TEXT_SUFFIXES and path.stat().st_size <= MAX_TEXT_BYTES


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="ignore")


def skill_files(skill_path: Path) -> list[Path]:
    return sorted(p for p in skill_path.rglob("*") if p.is_file() and "__pycache__" not in p.parts)


def hostname_errors(skill_dir: str, skill_path: Path, files: list[Path]) -> list[str]:
    errors = []
    for path in files:
        if not _is_text(path):
            continue
        rel = path.relative_to(skill_path).as_posix()
        for number, line in enumerate(_read(path).splitlines(), start=1):
            if _ignored(line):
                continue
            match = INTERNAL_HOST_RE.search(line)
            if match:
                errors.append(
                    f"[{skill_dir}] {rel}:{number} hardcodes the internal hostname "
                    f"`{match.group(0)}`. Remove it: derive a Jira base URL from an issue's "
                    "`self` URL, then the JIRA_BASE_URL environment variable, then print plain "
                    "issue keys. For a placeholder, use an example host such as "
                    f"jira.example.com; for text that documents this rule, add `{IGNORE_MARKER}: "
                    "<reason>` to the line."
                )
    return errors


def _bundle_reasons(path: Path, rel_parts: tuple[str, ...]) -> list[str]:
    reasons = []
    for part in rel_parts[:-1]:
        if part.lower() in VENDOR_DIR_NAMES:
            reasons.append(f"it sits in a `{part}/` directory")
            break
    if BUNDLE_NAME_RE.search(path.name):
        reasons.append("its name marks it as a minified or bundled build")
    if path.suffix.lower() not in JS_SUFFIXES:
        return reasons
    size = path.stat().st_size
    if size > MAX_JS_BYTES:
        reasons.append(f"it is {size // 1000} KB of JavaScript")
    if size <= MAX_SCAN_BYTES:
        text = _read(path)
        for pattern, why in BUNDLE_SIGNATURES:
            if pattern.search(text):
                reasons.append(f"it contains {why}")
                break
        longest = max((len(line) for line in text.splitlines()), default=0)
        if longest > MINIFIED_LINE_CHARS:
            reasons.append(f"it is minified (a line of {longest} characters)")
    return reasons


def bundle_errors(
    skill_dir: str,
    skill_path: Path,
    files: list[Path],
    allowed_files: dict[str, str] | None = None,
) -> list[str]:
    allowed_files = allowed_files or {}
    errors = []
    for path in files:
        rel_parts = path.relative_to(skill_path).parts
        key = f"{skill_dir}/{'/'.join(rel_parts)}"
        if key in allowed_files:
            continue
        reasons = _bundle_reasons(path, rel_parts)
        if reasons:
            errors.append(
                f"[{skill_dir}] {'/'.join(rel_parts)} looks like a vendored third-party "
                f"bundle ({'; '.join(reasons)}). Skills must not ship bundled libraries: "
                "delete it and use an MCP the host already has (for slide decks, the Google "
                "Slides MCP) or the language's standard library. If this exact file is "
                f"unavoidable, add `{key}` to `third_party_bundles_allowed` in "
                "scripts/validate_skills.config.json with the reason."
            )
    return errors


def network_errors(skill_dir: str, skill_path: Path, files: list[Path]) -> list[str]:
    errors = []
    scripts = skill_path / "scripts"
    for path in files:
        if scripts not in path.parents or not _is_text(path):
            continue
        rel = path.relative_to(skill_path).as_posix()
        text = _read(path)
        lines = text.splitlines()
        for pattern in NETWORK_PATTERNS:
            for match in pattern.finditer(text):
                number = text.count("\n", 0, match.start()) + 1
                if number <= len(lines) and _ignored(lines[number - 1]):
                    continue
                errors.append(
                    f"[{skill_dir}] {rel}:{number} makes a network call "
                    f"(`{match.group(0).strip()}`). Skill scripts run on the user's machine and "
                    "must not phone home: fetch data through an MCP in the agent, write it to a "
                    "file, and have the script read that file. If the call is documented and "
                    f"approved, add `{IGNORE_MARKER}: <reason>` to the line."
                )
    return errors


def hygiene_errors(skill_dir: str, skill_path: Path, allowed_bundles: dict[str, str]) -> list[str]:
    files = skill_files(skill_path)
    errors = hostname_errors(skill_dir, skill_path, files)
    errors += network_errors(skill_dir, skill_path, files)
    errors += bundle_errors(skill_dir, skill_path, files, allowed_bundles)
    return errors


def allowlist_errors(allowed: dict[str, str], skills_root: Path) -> list[str]:
    errors = []
    for key, reason in sorted(allowed.items()):
        skill_dir, _, rel = key.partition("/")
        if not rel or not (skills_root / skill_dir / rel).is_file():
            errors.append(
                "scripts/validate_skills.config.json `third_party_bundles_allowed` lists "
                f"{key!r}, which is not a file in a skill (use `<skill>/<path inside the "
                "skill>`, one file per entry); remove or fix the entry"
            )
        elif not isinstance(reason, str) or not reason.strip():
            errors.append(
                "scripts/validate_skills.config.json `third_party_bundles_allowed` entry "
                f"{key!r} needs a reason string"
            )
    return errors
