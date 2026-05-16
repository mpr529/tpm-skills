#!/usr/bin/env python3
"""
Validate TPM agent skills: frontmatter, portable references, dual-format links,
and (optional warnings) duplicate quoted trigger phrases across descriptions.

On pull-request CI, when PR_BASE_SHA and PR_HEAD_SHA are set, also require that
README.md references every newly added agent-skills/<name>/SKILL.md (same rule
as the former Readme Reminder workflow).

Pairing rules (no Python edits for new skills):
- Each `process-reference/*.md` declares its agent skill via the canonical
  `agent-skills/<skill-folder>/SKILL.md` link in the first N lines (N from config).
- Reference-only process docs (no paired agent skill): put the HTML comment
  `<!-- validate-skills: no-agent-skill-pairing -->` in the first N lines.
- CI-only / single-format skills: add empty file `agent-skills/<name>/.no-process-reference`.

Tunables: `scripts/validate_skills.config.json` (optional keys merge onto defaults).

Exit codes:
  0 — no errors (warnings may have been printed)
  1 — one or more errors
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
AGENT_SKILLS = REPO_ROOT / "agent-skills"
PROCESS_REF = REPO_ROOT / "process-reference"
CONFIG_PATH = REPO_ROOT / "scripts" / "validate_skills.config.json"

# Structural patterns (repo layout contract — change only if layout changes).
AGENT_SKILL_LINK_IN_HEADER = re.compile(
    r"(?:\.\./)*agent-skills/([a-z0-9-]+)/SKILL\.md",
    re.IGNORECASE,
)
REF_LINK_RE = re.compile(r"(?<!\/)references/[A-Za-z0-9_./-]+\.md")
VERSION_PATTERN = re.compile(r"^\d+\.\d+\.\d+$")

# process-reference/*.md only: suppress "paired skill" expectation (must appear in first N lines).
NO_AGENT_SKILL_PAIRING_MARKER = "<!-- validate-skills: no-agent-skill-pairing -->"

_DEFAULT_SKIP = frozenset(
    {"tags", "triggers", "author", "updated", "allowed-tools"},
)


def load_validate_config() -> dict:
    defaults = {
        "process_header_lines": 40,
        "cursor_description_max": 1024,
        "duplicate_quote_min_length": 8,
        "extra_frontmatter_skip_keys": [],
        "process_pair_overrides": {},
    }
    cfg = dict(defaults)
    if CONFIG_PATH.is_file():
        raw = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        for k, v in raw.items():
            if k.startswith("_"):
                continue
            if k not in cfg:
                continue
            if k == "extra_frontmatter_skip_keys" and not isinstance(v, list):
                continue
            if k == "process_pair_overrides" and not isinstance(v, dict):
                continue
            cfg[k] = v
    extra = cfg.get("extra_frontmatter_skip_keys") or []
    cfg["_frontmatter_skip"] = _DEFAULT_SKIP | frozenset(str(x) for x in extra)
    overrides = cfg.get("process_pair_overrides") or {}
    cfg["_process_pair_overrides"] = {str(a): str(b) for a, b in overrides.items()}
    return cfg


def dual_format_exempt(skill_dir: str) -> bool:
    """Single-format skills ship `agent-skills/<name>/.no-process-reference` (empty marker)."""
    return (AGENT_SKILLS / skill_dir / ".no-process-reference").is_file()


def _split_frontmatter_raw(text: str) -> tuple[str | None, str]:
    if not text.startswith("---"):
        return None, text
    rest = text[3:].lstrip("\n")
    # Prefer newline after closing `---` (usual); allow closing `---` at EOF with no trailing newline.
    for sep in ("\n---\n", "\r\n---\r\n", "\n---", "\r\n---"):
        i = rest.find(sep)
        if i != -1:
            return rest[:i], rest[i + len(sep) :]
    return None, text


def _parse_simple_frontmatter(fm_text: str, skip_keys: frozenset[str]) -> dict[str, str]:
    out: dict[str, str] = {}
    lines = fm_text.splitlines()
    i = 0
    while i < len(lines):
        raw = lines[i]
        if not raw.strip() or raw.lstrip().startswith("#"):
            i += 1
            continue
        if ":" not in raw:
            i += 1
            continue
        key, _, rhs = raw.partition(":")
        key = key.strip()
        rhs = rhs.strip()
        if key in skip_keys:
            i += 1
            continue
        if key == "name":
            out["name"] = rhs.strip().strip("\"'")
            i += 1
            continue
        if key == "version":
            out["version"] = rhs.strip().strip("\"'")
            i += 1
            continue
        if key == "description":
            if rhs in (">-", ">|", ">", "|"):
                i += 1
                block: list[str] = []
                while i < len(lines):
                    ln = lines[i]
                    if ln.startswith("  ") or ln == "":
                        if ln.startswith("  "):
                            block.append(ln[2:])
                        i += 1
                        continue
                    if not ln.strip():
                        i += 1
                        continue
                    break
                if rhs == "|":
                    joined = "\n".join(block).strip()
                else:
                    joined = " ".join(b.strip() for b in block if b.strip())
                out["description"] = joined
                continue
            out["description"] = rhs.strip().strip("\"'")
            i += 1
            continue
        i += 1
    return out


def split_frontmatter(text: str, skip_keys: frozenset[str]) -> tuple[dict | None, str]:
    fm_text, body = _split_frontmatter_raw(text)
    if fm_text is None:
        return None, text
    try:
        fm = _parse_simple_frontmatter(fm_text, skip_keys)
    except Exception as e:  # noqa: BLE001
        raise ValueError(f"Could not parse frontmatter: {e}") from e
    return fm, body


def agent_skill_link_pattern(skill_dir: str) -> re.Pattern[str]:
    escaped = re.escape(skill_dir)
    return re.compile(
        rf"(?:\.\./)*agent-skills/{escaped}/SKILL\.md",
        re.MULTILINE,
    )


def skill_body_links_process(_skill_dir: str, process_file: str, body: str) -> bool:
    needles = (
        f"process-reference/{process_file}",
        f"../../process-reference/{process_file}",
        f"../process-reference/{process_file}",
    )
    return any(n in body for n in needles)


def process_links_agent(process_text: str, skill_dir: str) -> bool:
    return bool(agent_skill_link_pattern(skill_dir).search(process_text))


def discover_skill_to_process(
    cfg: dict, errors: list[str], warnings: list[str]
) -> dict[str, str]:
    header_lines = int(cfg["process_header_lines"])
    skill_to_file: dict[str, str] = {}
    for proc_path in sorted(PROCESS_REF.glob("*.md")):
        lines = proc_path.read_text(encoding="utf-8").splitlines()[:header_lines]
        head = "\n".join(lines)
        if NO_AGENT_SKILL_PAIRING_MARKER in head:
            continue
        found = set(AGENT_SKILL_LINK_IN_HEADER.findall(head))
        if not found:
            warnings.append(
                f"process-reference/{proc_path.name}: no `agent-skills/<skill>/SKILL.md` link in "
                f"first {header_lines} lines — not paired to any skill (add Format banner per "
                "skill_authoring_skill.md, or remove if obsolete)."
            )
            continue
        if len(found) > 1:
            errors.append(
                f"process-reference/{proc_path.name}: ambiguous header — multiple agent skill links "
                f"{sorted(found)!r}. Keep a single canonical link in the header."
            )
            continue
        skill = next(iter(found))
        if skill in skill_to_file:
            errors.append(
                f"Skill {skill!r} is linked from both process-reference/{skill_to_file[skill]} "
                f"and process-reference/{proc_path.name}. One process doc per skill."
            )
            continue
        skill_to_file[skill] = proc_path.name

    skill_to_file.update(cfg["_process_pair_overrides"])
    return skill_to_file


def collect_errors_and_warnings(
    strict_warnings_fail: bool,
) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    cfg = load_validate_config()
    skip_keys: frozenset[str] = cfg["_frontmatter_skip"]
    header_lines = int(cfg["process_header_lines"])
    desc_max = int(cfg["cursor_description_max"])
    dup_min = int(cfg["duplicate_quote_min_length"])
    quoted_re = re.compile(rf'"([^"]{{{dup_min},}})"')

    if not AGENT_SKILLS.is_dir():
        errors.append(f"Missing agent-skills directory: {AGENT_SKILLS}")
        return errors, warnings

    skill_dirs = sorted(
        p.name
        for p in AGENT_SKILLS.iterdir()
        if p.is_dir() and (p / "SKILL.md").is_file()
    )

    skill_to_process = discover_skill_to_process(cfg, errors, warnings)

    for name in skill_dirs:
        if dual_format_exempt(name):
            continue
        if name not in skill_to_process:
            errors.append(
                f"[{name}] No process-reference/*.md links to "
                f"`agent-skills/{name}/SKILL.md` in the first {header_lines} lines of that file. "
                "Add the standard Format banner (see skill_authoring_skill.md), add "
                "`process_pair_overrides` in scripts/validate_skills.config.json for rare cases, "
                "or add `agent-skills/<name>/.no-process-reference` if this skill is intentionally "
                "single-format (CI-only)."
            )

    quoted_phrase_to_skills: dict[str, list[str]] = defaultdict(list)

    for skill_dir in skill_dirs:
        skill_path = AGENT_SKILLS / skill_dir / "SKILL.md"
        text = skill_path.read_text(encoding="utf-8")
        prefix = f"[{skill_dir}]"

        try:
            fm, body = split_frontmatter(text, skip_keys)
        except ValueError as e:
            errors.append(f"{prefix} {e}")
            continue

        if fm is None:
            errors.append(f"{prefix} SKILL.md must start with YAML frontmatter (---).")
            continue

        if "name" not in fm:
            errors.append(f"{prefix} Frontmatter missing required key: name")
        elif fm["name"] != skill_dir:
            errors.append(
                f"{prefix} Frontmatter name={fm['name']!r} must match directory {skill_dir!r}"
            )

        if "description" not in fm:
            errors.append(f"{prefix} Frontmatter missing required key: description")
        else:
            desc = fm["description"]
            if not isinstance(desc, str) or not desc.strip():
                errors.append(f"{prefix} description must be a non-empty string")
            else:
                if len(desc) > desc_max:
                    errors.append(
                        f"{prefix} description length {len(desc)} exceeds "
                        f"{desc_max} (see scripts/validate_skills.config.json: cursor_description_max)"
                    )
                for m in quoted_re.finditer(desc):
                    phrase = m.group(1).strip()
                    if len(phrase) >= dup_min:
                        quoted_phrase_to_skills[phrase.lower()].append(skill_dir)

        if "version" in fm and fm["version"] is not None:
            ver = str(fm["version"]).strip()
            if not VERSION_PATTERN.match(ver):
                warnings.append(
                    f"{prefix} version {ver!r} does not match semver X.Y.Z (optional convention)"
                )

        full_scan = text
        refs_dir = AGENT_SKILLS / skill_dir / "references"
        for rel in set(REF_LINK_RE.findall(full_scan)):
            tail = rel[len("references/") :] if rel.startswith("references/") else rel
            target = refs_dir / tail
            if not target.is_file():
                errors.append(f"{prefix} Broken reference link: {rel} (expected file {target})")

        if dual_format_exempt(skill_dir):
            continue

        if skill_dir not in skill_to_process:
            continue

        process_file = skill_to_process[skill_dir]
        proc_path = PROCESS_REF / process_file
        if not proc_path.is_file():
            errors.append(
                f"{prefix} Missing process-reference file: process-reference/{process_file}"
            )
            continue

        proc_text = proc_path.read_text(encoding="utf-8")
        if not process_links_agent(proc_text, skill_dir):
            errors.append(
                f"{prefix} process-reference/{process_file} must link to "
                f"agent-skills/{skill_dir}/SKILL.md (or ../agent-skills/... variant)."
            )

        if not skill_body_links_process(skill_dir, process_file, body):
            errors.append(
                f"{prefix} SKILL.md must point to process-reference/{process_file} "
                "(canonical human doc; see CONTRIBUTING.md portable / cross-link rules)."
            )

    for phrase, owners in sorted(quoted_phrase_to_skills.items()):
        unique = sorted(set(owners))
        if len(unique) >= 2:
            warnings.append(
                "Duplicate quoted phrase across skill descriptions "
                f"({len(unique)} skills): {phrase!r} → {unique}"
            )

    if strict_warnings_fail and warnings:
        errors.extend(warnings)
        warnings = []

    return errors, warnings


NEW_SKILL_PATH = re.compile(r"^agent-skills/([^/]+)/SKILL\.md$")


def readme_errors_for_new_skills(base_sha: str, head_sha: str) -> list[str]:
    """Fail CI when the PR adds a new SKILL.md but README omits that skill folder."""
    readme = REPO_ROOT / "README.md"
    if not readme.is_file():
        return ["README.md is missing — cannot verify new skills are listed."]

    proc = subprocess.run(
        ["git", "diff", "--name-only", "--diff-filter=A", base_sha, head_sha],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip() or "no output"
        return [
            "README new-skill check: `git diff` failed "
            f"(exit {proc.returncode}, base={base_sha}, head={head_sha}): {err}"
        ]

    readme_text = readme.read_text(encoding="utf-8")
    errors: list[str] = []
    for line in proc.stdout.splitlines():
        raw = line.strip()
        m = NEW_SKILL_PATH.match(raw)
        if not m:
            continue
        skill = m.group(1)
        needle = f"agent-skills/{skill}/SKILL.md"
        if needle not in readme_text:
            errors.append(
                f"README.md: PR adds `agent-skills/{skill}/SKILL.md` but does not reference "
                f"`{needle}` — add a Skills table row (see CONTRIBUTING.md)."
            )
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--strict-warnings",
        action="store_true",
        help="Treat duplicate-phrase warnings as errors (for tightening CI later).",
    )
    args = parser.parse_args()

    errors, warnings = collect_errors_and_warnings(strict_warnings_fail=args.strict_warnings)

    base = os.environ.get("PR_BASE_SHA", "").strip()
    head = os.environ.get("PR_HEAD_SHA", "").strip()
    if base and head:
        errors.extend(readme_errors_for_new_skills(base, head))

    for w in warnings:
        print(f"WARNING: {w}", file=sys.stderr)
    for e in errors:
        print(f"ERROR: {e}", file=sys.stderr)

    if errors:
        print(
            f"\nvalidate_skills: {len(errors)} error(s), {len(warnings)} warning(s)",
            file=sys.stderr,
        )
        return 1
    print(f"validate_skills: OK ({len(warnings)} warning(s))")
    return 0


if __name__ == "__main__":
    sys.exit(main())
