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

The manifest is parsed with a real YAML parser (the `yaml` npm package, via
scripts/yaml_bridge.py) and then checked against the fixed shape above: unknown
keys and wrong types are reported instead of silently ignored.

Exit codes:
  0 — manifest is valid
  1 — one or more errors
"""

from __future__ import annotations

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


def parse_manifest(text: str) -> tuple[dict, list[str]]:
    """Parse the manifest into {version, plugins} and collect shape errors."""
    errors: list[str] = []
    version: int | None = None
    plugins: dict[str, dict] = {}

    value, yaml_error = yaml_bridge.load(text)
    if yaml_error:
        return {"version": None, "plugins": {}}, [f"marketplace.yaml is not valid YAML: {yaml_error}"]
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
