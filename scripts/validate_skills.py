#!/usr/bin/env python3
"""
Validate TPM agent skills: frontmatter (semver version, YYYY-MM-DD updated),
changelog row matching the current version, related-skill names that resolve,
portable references, package pairing, and duplicate quoted trigger phrases
across descriptions.

On pull-request CI, when PR_BASE_SHA and PR_HEAD_SHA are set, also require that
README.md references every newly added skills/<name>/SKILL.md (same rule
as the former Readme Reminder workflow).

Pairing rules (no Python edits for new skills):
- Each skill folder should contain a `process-reference.md` co-located with
  `SKILL.md` inside `skills/<skill-folder>/`.
- CI-only / single-format skills: add empty file `skills/<name>/.no-process-reference`.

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
SKILLS = REPO_ROOT / "skills"
CONFIG_PATH = REPO_ROOT / "scripts" / "validate_skills.config.json"
SHARED_ASSETS_MANIFEST_PATH = REPO_ROOT / "scripts" / "shared_assets.manifest.json"
DUPLICATE_PHRASE_WARNING_PREFIX = "Duplicate quoted phrase"

# Structural patterns (repo layout contract — change only if layout changes).
REF_LINK_RE = re.compile(r"(?<!\/)references/[A-Za-z0-9_./-]+\.md")
MARKDOWN_LINK_RE = re.compile(r'\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)')
REFERENCE_MD_NAME_PATTERN = re.compile(r"^[a-z0-9]+(?:_[a-z0-9]+)*\.md$")
PROCESS_VERSION_RE = re.compile(r"^\*\*Version:\*\*\s*(\S+)", re.MULTILINE)
VERSION_PATTERN = re.compile(r"^\d+\.\d+\.\d+$")
RELATED_HEADING_RE = re.compile(r"^##[ \t]+Related.*$", re.IGNORECASE | re.MULTILINE)
NEXT_H2_RE = re.compile(r"^##[ \t]+", re.MULTILINE)
CHANGELOG_HEADING_RE = re.compile(r"^##[ \t]+Changelog\s*$", re.IGNORECASE | re.MULTILINE)
CHANGELOG_VERSION_RE = re.compile(r"^\|\s*(\d+\.\d+\.\d+)\s*\|", re.MULTILINE)
RELATED_TICK_RE = re.compile(r"`((?:tpm|tpmo|ci)-[a-z0-9]+(?:-[a-z0-9]+)*)`")
RELATED_LINK_RE = re.compile(r"\.\./((?:tpm|tpmo|ci)-[a-z0-9]+(?:-[a-z0-9]+)*)/")

_DEFAULT_SKIP = frozenset(
    {"tags", "author", "updated", "allowed-tools"},
)


def load_validate_config() -> dict:
    defaults = {
        "cursor_description_max": 1024,
        "duplicate_quote_min_length": 8,
        "extra_frontmatter_skip_keys": [],
        "related_skill_allowlist": [],
    }
    cfg = dict(defaults)
    if CONFIG_PATH.is_file():
        raw = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        for k, v in raw.items():
            if k.startswith("_"):
                continue
            if k not in cfg:
                continue
            if k in ("extra_frontmatter_skip_keys", "related_skill_allowlist") and not isinstance(
                v, list
            ):
                continue
            cfg[k] = v
    extra = cfg.get("extra_frontmatter_skip_keys") or []
    cfg["_frontmatter_skip"] = _DEFAULT_SKIP | frozenset(str(x) for x in extra)
    cfg["_related_allowlist"] = frozenset(
        str(x) for x in (cfg.get("related_skill_allowlist") or [])
    )
    return cfg


def dual_format_exempt(skill_dir: str) -> bool:
    """Single-format skills ship `skills/<name>/.no-process-reference` (empty marker)."""
    return (SKILLS / skill_dir / ".no-process-reference").is_file()


_FRONTMATTER_KEY_RE = re.compile(r"^([A-Za-z0-9_-]+)\s*:", re.MULTILINE)
_UPDATED_PATTERN = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def frontmatter_has_key(fm_text: str, key: str) -> bool:
    """Return True when raw frontmatter declares a top-level YAML key."""
    return any(m.group(1) == key for m in _FRONTMATTER_KEY_RE.finditer(fm_text))


def load_shared_asset_manifest(
    repo_root: Path | None = None,
    manifest_path: Path | None = None,
) -> tuple[Path, tuple[Path, ...]]:
    """Load canonical shared asset path and skill copy destinations from manifest."""
    root = repo_root if repo_root is not None else REPO_ROOT
    path = manifest_path or (root / "scripts" / "shared_assets.manifest.json")
    raw = json.loads(path.read_text(encoding="utf-8"))
    canonical = Path(str(raw["canonical"]))
    copies = tuple(Path(str(p)) for p in raw.get("copies", []))
    return canonical, copies


def frontmatter_author_value(fm_text: str) -> str | None:
    match = re.search(r"^author:\s*(.+)$", fm_text, re.MULTILINE)
    if not match:
        return None
    return match.group(1).strip().strip("\"'")


def frontmatter_tag_count(fm_text: str) -> int:
    bracket = re.search(r"^tags:\s*\[([^\]]*)\]", fm_text, re.MULTILINE)
    if bracket:
        inner = bracket.group(1).strip()
        if not inner:
            return 0
        return len([part for part in re.split(r",\s*", inner) if part.strip()])
    block = re.search(r"^tags:\s*\n((?:\s+-\s+.+\n?)+)", fm_text, re.MULTILINE)
    if block:
        return len(re.findall(r"^\s+-\s+", block.group(1), re.MULTILINE))
    return 0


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


def skill_body_links_process(body: str) -> bool:
    """Check that SKILL.md links to the co-located process-reference.md."""
    needles = (
        "process-reference.md",
        "./process-reference.md",
    )
    return any(n in body for n in needles)


_SELF_SKILL_LINK = re.compile(
    r"(?<![a-z0-9_/-])"   # not preceded by a path segment
    r"(?:\./)?"            # optional leading ./
    r"SKILL\.md",
)


def process_links_skill(process_text: str) -> bool:
    """Check that process-reference.md links to its own SKILL.md (not a cross-skill reference)."""
    return bool(_SELF_SKILL_LINK.search(process_text))


def related_section_bodies(text: str) -> list[str]:
    """Return the bodies of `## Related` / `## Related skills` sections."""
    bodies: list[str] = []
    for match in RELATED_HEADING_RE.finditer(text):
        start = match.end()
        nxt = NEXT_H2_RE.search(text, start)
        end = nxt.start() if nxt else len(text)
        bodies.append(text[start:end])
    return bodies


def related_skill_ids(text: str) -> set[str]:
    """Skill folder names mentioned in Related sections (backticks or ../name/ links)."""
    ids: set[str] = set()
    for body in related_section_bodies(text):
        ids.update(RELATED_TICK_RE.findall(body))
        ids.update(RELATED_LINK_RE.findall(body))
    return ids


def changelog_versions(process_text: str) -> set[str] | None:
    """Versions listed in the Changelog table, or None if the section is missing."""
    match = CHANGELOG_HEADING_RE.search(process_text)
    if not match:
        return None
    nxt = NEXT_H2_RE.search(process_text, match.end())
    end = nxt.start() if nxt else len(process_text)
    return set(CHANGELOG_VERSION_RE.findall(process_text[match.end() : end]))


def validate_relative_markdown_links(skill_dir: str, errors: list[str]) -> None:
    """Require relative Markdown links in a skill package to resolve in the repository."""
    package = SKILLS / skill_dir
    for source in sorted(package.rglob("*.md")):
        text = source.read_text(encoding="utf-8")
        for match in MARKDOWN_LINK_RE.finditer(text):
            raw_target = match.group(1)
            if raw_target.startswith(("#", "http://", "https://", "mailto:", "data:", "/")):
                continue
            target_path = raw_target.split("#", 1)[0]
            target = (source.parent / target_path).resolve()
            try:
                target.relative_to(REPO_ROOT)
            except ValueError:
                source_rel = source.relative_to(REPO_ROOT)
                errors.append(
                    f"[{skill_dir}] Markdown link escapes the repository in {source_rel}: "
                    f"{raw_target}"
                )
                continue
            if not target.is_file():
                source_rel = source.relative_to(REPO_ROOT)
                errors.append(
                    f"[{skill_dir}] Broken Markdown link in {source_rel}: "
                    f"{raw_target} (expected file {target})"
                )


def discover_skills_with_process(
    errors: list[str],
) -> set[str]:
    """Return the set of skill dirs that have a co-located process-reference.md."""
    has_process: set[str] = set()
    for skill_dir in sorted(
        p.name for p in SKILLS.iterdir() if p.is_dir() and (p / "SKILL.md").is_file()
    ):
        proc_path = SKILLS / skill_dir / "process-reference.md"
        if proc_path.is_file():
            has_process.add(skill_dir)
        elif not dual_format_exempt(skill_dir):
            errors.append(
                f"[{skill_dir}] Missing `skills/{skill_dir}/process-reference.md`. "
                "Add a process reference doc (see CONTRIBUTING.md), or add "
                f"`skills/{skill_dir}/.no-process-reference` if this skill is intentionally "
                "single-format (CI-only)."
            )
    return has_process


def collect_errors_and_warnings(
    strict_warnings_fail: bool = False,
    strict_duplicate_triggers: bool = False,
) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    cfg = load_validate_config()
    skip_keys: frozenset[str] = cfg["_frontmatter_skip"]
    desc_max = int(cfg["cursor_description_max"])
    dup_min = int(cfg["duplicate_quote_min_length"])
    quoted_re = re.compile(rf'"([^"]{{{dup_min},}})"')
    related_allow = cfg["_related_allowlist"]

    if not SKILLS.is_dir():
        errors.append(f"Missing skills directory: {SKILLS}")
        return errors, warnings

    try:
        canonical_rel, copy_rels = load_shared_asset_manifest()
    except (OSError, json.JSONDecodeError, KeyError, TypeError) as exc:
        errors.append(f"Shared asset manifest invalid: {SHARED_ASSETS_MANIFEST_PATH} ({exc})")
        canonical_rel, copy_rels = Path("shared/assets/tpm_html_theme.css"), ()

    canonical = REPO_ROOT / canonical_rel
    if not canonical.is_file():
        errors.append(f"Shared asset canonical missing: {canonical_rel}")
    else:
        canonical_bytes = canonical.read_bytes()
        for copy_rel in copy_rels:
            copy_path = REPO_ROOT / copy_rel
            if not copy_path.is_file():
                errors.append(
                    f"Shared asset copy missing: {copy_rel} "
                    f"(run scripts/sync-shared-assets.sh from {canonical_rel})"
                )
            elif copy_path.read_bytes() != canonical_bytes:
                errors.append(
                    f"Shared asset copy differs from canonical: {copy_rel} "
                    f"(run scripts/sync-shared-assets.sh)"
                )

    skill_dirs = sorted(
        p.name
        for p in SKILLS.iterdir()
        if p.is_dir() and (p / "SKILL.md").is_file()
    )

    skills_with_process = discover_skills_with_process(errors)

    quoted_phrase_to_skills: dict[str, list[str]] = defaultdict(list)

    for skill_dir in skill_dirs:
        skill_path = SKILLS / skill_dir / "SKILL.md"
        text = skill_path.read_text(encoding="utf-8")
        prefix = f"[{skill_dir}]"
        validate_relative_markdown_links(skill_dir, errors)

        try:
            fm, body = split_frontmatter(text, skip_keys)
        except ValueError as e:
            errors.append(f"{prefix} {e}")
            continue

        if fm is None:
            errors.append(f"{prefix} SKILL.md must start with YAML frontmatter (---).")
            continue

        fm_text, _ = _split_frontmatter_raw(text)
        fm_raw = fm_text or ""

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

        skill_version: str | None = None
        if "version" not in fm or fm["version"] is None or not str(fm["version"]).strip():
            errors.append(f"{prefix} Frontmatter missing required key: version")
        else:
            skill_version = str(fm["version"]).strip()
            if not VERSION_PATTERN.match(skill_version):
                errors.append(
                    f"{prefix} version {skill_version!r} does not match semver X.Y.Z"
                )

        if not dual_format_exempt(skill_dir):
            author_value = frontmatter_author_value(fm_raw)
            if not frontmatter_has_key(fm_raw, "author"):
                errors.append(
                    f"{prefix} Frontmatter missing required key: author "
                    "(use author: TPM Skills Repository for product skills)"
                )
            elif not author_value:
                errors.append(f"{prefix} Frontmatter author must be a non-empty string")
            if not frontmatter_has_key(fm_raw, "tags"):
                errors.append(
                    f"{prefix} Frontmatter missing required key: tags "
                    "(YAML list of discovery keywords)"
                )
            elif frontmatter_tag_count(fm_raw) < 1:
                errors.append(
                    f"{prefix} Frontmatter tags must include at least one keyword"
                )
            if not frontmatter_has_key(fm_raw, "updated"):
                errors.append(f"{prefix} Frontmatter missing required key: updated")
            else:
                updated_match = re.search(
                    r"^updated:\s*(\S+)", fm_raw, re.MULTILINE
                )
                updated_value = (
                    updated_match.group(1).strip().strip("\"'") if updated_match else ""
                )
                if not _UPDATED_PATTERN.match(updated_value):
                    shown = updated_match.group(1) if updated_match else updated_value
                    errors.append(
                        f"{prefix} updated should use YYYY-MM-DD (got {shown!r})"
                    )

        refs_dir = SKILLS / skill_dir / "references"
        reference_docs = sorted(refs_dir.rglob("*.md")) if refs_dir.is_dir() else []
        for reference_doc in reference_docs:
            if not REFERENCE_MD_NAME_PATTERN.fullmatch(reference_doc.name):
                errors.append(
                    f"{prefix} Reference Markdown filename must use lowercase_snake_case: "
                    f"{reference_doc.relative_to(REPO_ROOT)}"
                )
        if reference_docs and "references/" not in body:
            errors.append(
                f"{prefix} SKILL.md must point to its references/ material "
                "(see CONTRIBUTING.md portable package rules)."
            )

        for rel in set(REF_LINK_RE.findall(text)):
            tail = rel[len("references/") :] if rel.startswith("references/") else rel
            target = refs_dir / tail
            if not target.is_file():
                errors.append(f"{prefix} Broken reference link: {rel} (expected file {target})")

        if dual_format_exempt(skill_dir):
            continue

        if skill_dir not in skills_with_process:
            continue

        proc_path = SKILLS / skill_dir / "process-reference.md"
        proc_text = proc_path.read_text(encoding="utf-8")
        process_version_match = PROCESS_VERSION_RE.search(proc_text)
        if not process_version_match:
            errors.append(f"{prefix} process-reference.md must declare **Version:** X.Y.Z")
        elif "version" in fm and fm["version"] is not None:
            process_version = process_version_match.group(1)
            skill_version = str(fm["version"]).strip()
            if process_version != skill_version:
                errors.append(
                    f"{prefix} Version mismatch: SKILL.md={skill_version}, "
                    f"process-reference.md={process_version}"
                )

        if not process_links_skill(proc_text):
            errors.append(
                f"{prefix} process-reference.md must link to "
                f"SKILL.md (or ./SKILL.md variant)."
            )

        if not skill_body_links_process(body):
            errors.append(
                f"{prefix} SKILL.md must point to process-reference.md "
                "(canonical human doc; see CONTRIBUTING.md portable / cross-link rules)."
            )

        if skill_version and VERSION_PATTERN.match(skill_version):
            listed = changelog_versions(proc_text)
            if listed is None:
                errors.append(
                    f"{prefix} process-reference.md must include a ## Changelog "
                    f"table row for {skill_version}"
                )
            elif skill_version not in listed:
                errors.append(
                    f"{prefix} process-reference.md Changelog has no row for version {skill_version}"
                )

        mentioned = related_skill_ids(body) | related_skill_ids(proc_text)
        mentioned.discard(skill_dir)
        known = set(skill_dirs) | related_allow
        for rel_id in sorted(mentioned):
            if rel_id not in known:
                errors.append(
                    f"{prefix} Related skills names {rel_id!r} but "
                    f"skills/{rel_id}/ does not exist"
                )

    for phrase, owners in sorted(quoted_phrase_to_skills.items()):
        unique = sorted(set(owners))
        if len(unique) >= 2:
            warnings.append(
                f"{DUPLICATE_PHRASE_WARNING_PREFIX} across skill descriptions "
                f"({len(unique)} skills): {phrase!r} → {unique}"
            )

    if strict_warnings_fail or strict_duplicate_triggers:
        kept_warnings: list[str] = []
        for warning in warnings:
            is_duplicate_trigger = warning.startswith(DUPLICATE_PHRASE_WARNING_PREFIX)
            if strict_warnings_fail or (strict_duplicate_triggers and is_duplicate_trigger):
                errors.append(warning)
            else:
                kept_warnings.append(warning)
        warnings = kept_warnings

    return errors, warnings


NEW_SKILL_PATH = re.compile(r"^skills/([^/]+)/SKILL\.md$")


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
        needle = f"skills/{skill}/SKILL.md"
        if needle not in readme_text:
            errors.append(
                f"README.md: PR adds `skills/{skill}/SKILL.md` but does not reference "
                f"`{needle}` — add a Skills table row (see CONTRIBUTING.md)."
            )
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--strict-duplicate-triggers",
        action="store_true",
        help="Treat duplicate quoted trigger phrases across descriptions as errors (CI default).",
    )
    parser.add_argument(
        "--strict-warnings",
        action="store_true",
        help="Treat all warnings (duplicate triggers) as errors.",
    )
    args = parser.parse_args()

    errors, warnings = collect_errors_and_warnings(
        strict_warnings_fail=args.strict_warnings,
        strict_duplicate_triggers=args.strict_duplicate_triggers,
    )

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
