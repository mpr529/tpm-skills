#!/usr/bin/env python3
"""
Validate `marketplace.yaml`, the manifest the Workiva AI Marketplace installs from.

Checks:
- `version: 1` is declared.
- Every plugin declares a non-empty `name`, `description`, and at least one skill.
- An optional `logo` path, when present, must be a relative file under the repo root.
- Every listed skill path is a real `skills/<name>/` package (contains SKILL.md).
- Every installable skill is listed exactly once. CI-only skills (marked with
  `skills/<name>/.no-process-reference`) are exempt from marketplace listing.
- Every relative `../` path a published Markdown file points at, as a link or a
  backticked path, resolves to a file or folder the same plugin publishes. The
  package leaves out `tests/`, `evals/`, and bytecode (see `files` in package.json).
  This mirrors `checkComponentLinks` in Workiva/ai-marketplace
  `scripts/validate-marketplace.ts`, which fails the nightly Sync Skill Sources
  job on a link like that.

The manifest is parsed with a real YAML parser (the `yaml` npm package, via
scripts/yaml_bridge.py) and then checked against the fixed shape above: unknown
keys and wrong types are reported instead of silently ignored.

Exit codes:
  0 — manifest is valid
  1 — one or more errors
"""

from __future__ import annotations

import posixpath
import re
import sys
from pathlib import Path

import yaml_bridge

REPO_ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = REPO_ROOT / "marketplace.yaml"
SKILLS = REPO_ROOT / "skills"

SUPPORTED_VERSION = 1

TOP_LEVEL_KEYS = ("version", "plugins")
PLUGIN_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]*$")
PLUGIN_STRING_FIELDS = ("name", "description", "logo")
PLUGIN_KEYS = (*PLUGIN_STRING_FIELDS, "skills")

# Same patterns as `linkedPaths` in Workiva/ai-marketplace scripts/validate-marketplace.ts.
MARKDOWN_LINK_RE = re.compile(r'\[[^\]]*\]\(\s*<?([^()<>\s]+)>?(?:\s+"[^"]*")?\s*\)')
BACKTICKED_PATH_RE = re.compile(r"`(\.{1,2}/[^`\s]*(?:\.[A-Za-z0-9]+|/))`")
URI_SCHEME_RE = re.compile(r"^[a-z][a-z0-9+.-]*:", re.IGNORECASE)

# Targets the published package may leave dangling on purpose, as repo-relative paths.
# Keep this list identical to `danglingLinks.skills` for tpm in Workiva/ai-marketplace
# `scripts/skill-sources.ts`. Their validator fails on a dangling link the list does
# not name and on an entry that matches nothing, so adding or removing an entry here
# needs the same change there in the sync pull request that adopts the release.
DANGLING_LINKS: tuple[str, ...] = ()


def parse_manifest(text: str) -> tuple[dict, list[str]]:
    """Parse the manifest into {version, plugins} and collect shape errors."""
    errors: list[str] = []
    version: int | None = None
    plugins: dict[str, dict] = {}

    value, yaml_error = yaml_bridge.load(text)
    if yaml_error:
        return {"version": None, "plugins": {}}, [
            f"marketplace.yaml is not valid YAML: {yaml_error}"
        ]
    if not isinstance(value, dict):
        return {"version": None, "plugins": {}}, ["marketplace.yaml must be a YAML mapping"]

    for key in value:
        if key not in TOP_LEVEL_KEYS:
            errors.append(f"unexpected top-level key {key!r}")

    raw_version = value.get("version")
    if isinstance(raw_version, int) and not isinstance(raw_version, bool):
        version = raw_version
    elif raw_version is not None:
        errors.append(f"version must be an integer (got {raw_version!r})")

    raw_plugins = value.get("plugins")
    if raw_plugins is not None and not isinstance(raw_plugins, dict):
        errors.append("plugins must be a mapping of plugin id to plugin")
        raw_plugins = None

    for plugin_id, raw_plugin in (raw_plugins or {}).items():
        if not isinstance(plugin_id, str) or not PLUGIN_ID_RE.match(plugin_id):
            errors.append(f"plugin id {plugin_id!r} must be lowercase kebab-case")
        if not isinstance(raw_plugin, dict):
            errors.append(f"[{plugin_id}] plugin must be a mapping")
            continue
        plugin = {"name": "", "description": "", "logo": "", "skills": []}
        for key, field in raw_plugin.items():
            if key not in PLUGIN_KEYS:
                errors.append(f"[{plugin_id}] unexpected plugin key {key!r}")
            elif key == "skills":
                if not isinstance(field, list) or not all(isinstance(i, str) for i in field):
                    errors.append(f"[{plugin_id}] skills must be a list of skill paths")
                else:
                    plugin["skills"] = field
            elif field is not None and not isinstance(field, str):
                errors.append(f"[{plugin_id}] {key} must be a string")
            else:
                plugin[key] = (field or "").strip()
        plugins[str(plugin_id)] = plugin

    return {"version": version, "plugins": plugins}, errors


def installable_skills(skills_root: Path) -> list[str]:
    """Skill folders the marketplace tarball ships (CI-only skills carry the exempt marker)."""
    if not skills_root.is_dir():
        return []
    return sorted(
        path.name
        for path in skills_root.iterdir()
        if path.is_dir()
        and (path / "SKILL.md").is_file()
        and not (path / ".no-process-reference").is_file()
    )


def is_published(rel_path: str) -> bool:
    """Whether a repo-relative path under skills/ ships in the tarball (mirrors package.json `files`)."""
    parts = rel_path.split("/")
    if len(parts) < 3 or parts[0] != "skills":
        return False
    return not (
        parts[2] == "tests"
        or "evals" in parts
        or "__pycache__" in parts
        or rel_path.endswith(".pyc")
    )


def linked_paths(text: str) -> list[str]:
    """Relative paths a Markdown file points at, as links or backticked paths."""
    paths: list[str] = []
    for pattern in (MARKDOWN_LINK_RE, BACKTICKED_PATH_RE):
        for match in pattern.finditer(text):
            target = match.group(1)
            if not target or URI_SCHEME_RE.match(target) or target.startswith(("#", "/")):
                continue
            path = re.split(r"[#?]", target, maxsplit=1)[0]
            if path:
                paths.append(path)
    return paths


def published_link_errors(
    root: Path,
    plugin_skills: dict[str, list[str]],
    dangling: tuple[str, ...] = (),
) -> list[str]:
    """Report `../` paths in published Markdown that the plugin's published files do not cover."""
    errors: list[str] = []
    matched: set[str] = set()
    for plugin_id, skills in plugin_skills.items():
        files: set[str] = set()
        for skill in skills:
            for path in (root / skill).rglob("*"):
                rel = path.relative_to(root).as_posix()
                if path.is_file() and is_published(rel):
                    files.add(rel)
        folders = {posixpath.dirname(f) for f in files}
        folders |= {"/".join(f.split("/")[:i]) for f in folders for i in range(1, f.count("/") + 1)}

        for source in sorted(f for f in files if f.endswith(".md")):
            text = (root / source).read_text(encoding="utf-8")
            for path in linked_paths(text):
                if ".." not in path.split("/"):
                    continue
                target = posixpath.normpath(posixpath.join(posixpath.dirname(source), path))
                if target == ".." or target.startswith("../"):
                    errors.append(
                        f"[{plugin_id}] {source}: {path!r} points outside the plugin, "
                        "so it cannot resolve on a user's disk"
                    )
                    continue
                if target in files or target in folders:
                    continue
                entry = next(
                    (d for d in dangling if target == d or target.startswith(f"{d}/")), None
                )
                if entry:
                    matched.add(entry)
                    continue
                errors.append(
                    f"[{plugin_id}] {source}: {path!r} resolves to {target}, which the "
                    "published package does not ship (it leaves out tests/, evals/, and "
                    "bytecode). The AI Marketplace sync fails on it: drop the link and "
                    "name the file in plain text, without a ./ or ../ prefix."
                )
    for entry in dangling:
        if entry not in matched:
            errors.append(
                f"DANGLING_LINKS entry {entry!r} in scripts/validate_marketplace.py matches no "
                "dangling link. Remove it, and ask the AI Marketplace maintainers to remove the "
                "same entry from danglingLinks in Workiva/ai-marketplace scripts/skill-sources.ts "
                "when they adopt this release."
            )
    return errors


def collect_errors(
    manifest_path: Path | None = None,
    repo_root: Path | None = None,
    skills_root: Path | None = None,
    dangling: tuple[str, ...] = (),
) -> list[str]:
    manifest = manifest_path or MANIFEST_PATH
    root = repo_root or REPO_ROOT
    skills = skills_root or SKILLS

    if not manifest.is_file():
        return [f"Missing marketplace manifest: {manifest}"]

    parsed, errors = parse_manifest(manifest.read_text(encoding="utf-8"))

    if parsed["version"] is None:
        errors.append(f"Manifest must declare `version: {SUPPORTED_VERSION}`")
    elif parsed["version"] != SUPPORTED_VERSION:
        errors.append(
            f"Unsupported manifest version {parsed['version']} (expected {SUPPORTED_VERSION})"
        )

    plugins: dict[str, dict] = parsed["plugins"]
    if not plugins:
        errors.append("Manifest must declare at least one plugin under `plugins:`")

    listed: dict[str, str] = {}
    plugin_skills: dict[str, list[str]] = {}
    for plugin_id, plugin in plugins.items():
        prefix = f"[{plugin_id}]"
        if not plugin["name"]:
            errors.append(f"{prefix} Plugin must declare a non-empty name")
        if not plugin["description"]:
            errors.append(f"{prefix} Plugin must declare a non-empty description")
        logo = plugin.get("logo", "")
        if logo:
            try:
                resolved = (root / logo).resolve()
                if not resolved.is_relative_to(root.resolve()):
                    errors.append(f"{prefix} logo must be a relative path under the repo root")
                elif not resolved.is_file():
                    errors.append(f"{prefix} logo file not found: {logo}")
            except (OSError, RuntimeError, ValueError):
                errors.append(f"{prefix} logo must be a relative path under the repo root")
        if not plugin["skills"]:
            errors.append(f"{prefix} Plugin must list at least one skill")

        for entry in plugin["skills"]:
            if entry in listed:
                errors.append(
                    f"{prefix} Skill {entry} is already listed by plugin {listed[entry]!r}"
                )
                continue
            listed[entry] = plugin_id
            if not entry.startswith("skills/"):
                errors.append(f"{prefix} Skill path must start with `skills/`: {entry}")
            elif not (root / entry / "SKILL.md").is_file():
                errors.append(
                    f"{prefix} Skill path does not resolve to a skill package: "
                    f"{entry} (expected {entry}/SKILL.md)"
                )
            else:
                plugin_skills.setdefault(plugin_id, []).append(entry)

    for skill in installable_skills(skills):
        if f"skills/{skill}" not in listed:
            errors.append(
                f"marketplace.yaml omits installable skill `skills/{skill}` — "
                "add it to a plugin's skills list so the marketplace ships it."
            )

    errors.extend(published_link_errors(root, plugin_skills, dangling))
    return errors


def main() -> int:
    errors = collect_errors(dangling=DANGLING_LINKS)
    for error in errors:
        print(f"ERROR: {error}", file=sys.stderr)
    if errors:
        print(f"\nvalidate_marketplace: {len(errors)} error(s)", file=sys.stderr)
        return 1
    print("validate_marketplace: OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
