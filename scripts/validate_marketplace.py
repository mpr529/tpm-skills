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

The manifest is parsed line by line against the fixed shape above rather than
with PyYAML: CI runners here only ship the standard library, and anything that
does not match the expected shape is reported instead of silently ignored.

Exit codes:
  0 — manifest is valid
  1 — one or more errors
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = REPO_ROOT / "marketplace.yaml"
SKILLS = REPO_ROOT / "skills"

SUPPORTED_VERSION = 1

VERSION_RE = re.compile(r"^version:\s*(\d+)$")
PLUGIN_ID_RE = re.compile(r"^ {2}([a-z0-9][a-z0-9-]*):$")
PLUGIN_FIELD_RE = re.compile(r"^ {4}(name|description|logo|skills):(.*)$")
SKILL_ITEM_RE = re.compile(r"^ {6}- (\S+)$")


def parse_manifest(text: str) -> tuple[dict, list[str]]:
    """Parse the manifest into {version, plugins} and collect syntax errors."""
    errors: list[str] = []
    version: int | None = None
    plugins: dict[str, dict] = {}
    current: dict | None = None
    in_plugins = False
    in_skills = False

    for lineno, raw in enumerate(text.splitlines(), start=1):
        line = raw.rstrip()
        if not line.strip() or line.lstrip().startswith("#"):
            continue

        version_match = VERSION_RE.match(line)
        if version_match:
            version = int(version_match.group(1))
            in_plugins = in_skills = False
            continue

        if line == "plugins:":
            in_plugins = True
            in_skills = False
            current = None
            continue

        if in_plugins:
            plugin_match = PLUGIN_ID_RE.match(line)
            if plugin_match:
                plugin_id = plugin_match.group(1)
                if plugin_id in plugins:
                    errors.append(f"line {lineno}: duplicate plugin id {plugin_id!r}")
                current = {"name": "", "description": "", "logo": "", "skills": []}
                plugins[plugin_id] = current
                in_skills = False
                continue

            field_match = PLUGIN_FIELD_RE.match(line)
            if field_match and current is not None:
                key, value = field_match.group(1), field_match.group(2).strip()
                if key == "skills":
                    if value:
                        errors.append(f"line {lineno}: skills must be a block list")
                    in_skills = True
                else:
                    current[key] = value.strip("\"'")
                    in_skills = False
                continue

            item_match = SKILL_ITEM_RE.match(line)
            if item_match and in_skills and current is not None:
                current["skills"].append(item_match.group(1))
                continue

        errors.append(f"line {lineno}: unexpected content {line.strip()!r}")

    return {"version": version, "plugins": plugins}, errors


def installable_skills(skills_root: Path) -> list[str]:
    """Skill folders the installer ships (CI-only skills carry the exempt marker)."""
    if not skills_root.is_dir():
        return []
    return sorted(
        path.name
        for path in skills_root.iterdir()
        if path.is_dir()
        and (path / "SKILL.md").is_file()
        and not (path / ".no-process-reference").is_file()
    )


def collect_errors(
    manifest_path: Path | None = None,
    repo_root: Path | None = None,
    skills_root: Path | None = None,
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
            f"Unsupported manifest version {parsed['version']} "
            f"(expected {SUPPORTED_VERSION})"
        )

    plugins: dict[str, dict] = parsed["plugins"]
    if not plugins:
        errors.append("Manifest must declare at least one plugin under `plugins:`")

    listed: dict[str, str] = {}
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
                    errors.append(
                        f"{prefix} logo must be a relative path under the repo root"
                    )
                elif not resolved.is_file():
                    errors.append(f"{prefix} logo file not found: {logo}")
            except (OSError, RuntimeError, ValueError):
                errors.append(
                    f"{prefix} logo must be a relative path under the repo root"
                )
        if not plugin["skills"]:
            errors.append(f"{prefix} Plugin must list at least one skill")

        for entry in plugin["skills"]:
            if entry in listed:
                errors.append(
                    f"{prefix} Skill {entry} is already listed by plugin "
                    f"{listed[entry]!r}"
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

    for skill in installable_skills(skills):
        if f"skills/{skill}" not in listed:
            errors.append(
                f"marketplace.yaml omits installable skill `skills/{skill}` — "
                "add it to a plugin's skills list so the marketplace ships it."
            )

    return errors


def main() -> int:
    errors = collect_errors()
    for error in errors:
        print(f"ERROR: {error}", file=sys.stderr)
    if errors:
        print(f"\nvalidate_marketplace: {len(errors)} error(s)", file=sys.stderr)
        return 1
    print("validate_marketplace: OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
