#!/usr/bin/env python3
"""Unit tests for validate_skills helpers."""

from __future__ import annotations

import contextlib
import datetime
import importlib.util
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import skill_package_rules
import validate_skills
from validate_skills import (
    _split_frontmatter_raw,
    collect_errors_and_warnings,
    cross_skill_file_errors,
    discover_skills_with_process,
    load_validate_config,
    main,
    package_version_errors,
    parse_changelog,
    parse_triggers,
    process_links_skill,
    readme_errors_for_new_skills,
    shipped_skill_changes,
    skill_body_links_process,
    split_frontmatter,
    structure_errors,
    validate_relative_markdown_links,
    version_bump_errors,
    version_skip_trailers,
)

DEFAULT_DESCRIPTION = "__default__"
CLEAN_SCRIPT = (
    "#!/usr/bin/env python3\nimport sys\n\n\ndef main():\n"
    "    if len(sys.argv) > 2:\n        raise SystemExit(1)\n\n\nmain()\n"
)


@contextlib.contextmanager
def _patched_repo(tmp_path: Path):
    """Patch validate_skills' module-level Path globals onto an isolated tmp tree."""
    tmp_path = tmp_path.resolve()
    skills_root = tmp_path / "skills"
    skills_root.mkdir(parents=True, exist_ok=True)
    config_path = tmp_path / "scripts" / "validate_skills.config.json"
    patches = [
        mock.patch.object(validate_skills, "REPO_ROOT", tmp_path),
        mock.patch.object(validate_skills, "SKILLS", skills_root),
        mock.patch.object(validate_skills, "CONFIG_PATH", config_path),
    ]
    with contextlib.ExitStack() as stack:
        for patch in patches:
            stack.enter_context(patch)
        yield skills_root


def write_skill(
    skills_root: Path,
    name: str,
    *,
    dir_name: str | None = None,
    description: str | None = DEFAULT_DESCRIPTION,
    include_name: bool = True,
    name_override: str | None = None,
    version: str | None = "1.0.0",
    updated: str | None = "2026-01-01",
    top_level_version_fields: bool = False,
    process_version: object = "__same__",
    extra_frontmatter: str = "",
    include_author: bool = True,
    include_tags: bool = True,
    include_changelog: bool = True,
    process_extra: str = "",
    body_extra: str = "",
    with_process_reference: bool = True,
    no_process_reference_marker: bool = False,
    process_links_back: bool = True,
    body_links_process: bool = True,
    references: dict[str, str] | None = None,
    mention_references: bool = True,
    reference_link_in_body: str | None = None,
    with_tests: bool = True,
) -> Path:
    """Write a minimal (optionally defective) skill package for tests."""
    skill_dir = skills_root / (dir_name or name)
    skill_dir.mkdir(parents=True, exist_ok=True)

    fm_lines = ["---"]
    if include_name:
        fm_lines.append(f"name: {name_override if name_override is not None else name}")
    if description == DEFAULT_DESCRIPTION:
        description = (
            f'Triggers: "run the {name} fixture". '
            f"A sufficiently descriptive skill summary for tests. Not for: other fixtures."
        )
    if description is not None:
        fm_lines.append(f"description: {json.dumps(description)}")
    if top_level_version_fields:
        fm_lines.append(f"version: {version}")
        fm_lines.append(f"updated: {updated}")
    metadata_lines = []
    if include_author:
        metadata_lines.append("  author: TPM Skills Repository <tech-pmo@workiva.com>")
    if include_tags:
        metadata_lines.append("  tags: [tpm, test]")
    if version is not None:
        metadata_lines.append(f'  version: "{version}"')
    if updated is not None:
        metadata_lines.append(f'  updated: "{updated}"')
    if metadata_lines:
        fm_lines.append("metadata:")
        fm_lines.extend(metadata_lines)
    if extra_frontmatter:
        fm_lines.append(extra_frontmatter)
    fm_lines.append("---")

    body_parts = [
        "",
        "## Purpose",
        "",
        "- Skill purpose.",
        "",
        "## Task detection",
        "",
        "Skill body text.",
        "",
        "## Prerequisites",
        "",
        "- Nothing.",
        "",
        "## Instructions",
        "",
        "1. Use run_script to do the task.",
        "",
        "## Examples",
        "",
        "Example text.",
        "",
        "## Quality rules",
        "",
        "- A rule.",
        "",
        "## Troubleshooting",
        "",
        "- A tool call returns an error: report it and validate the input.",
        "",
        "## Limitations",
        "",
        "- A limit.",
    ]
    if references is not None:
        refs_dir = skill_dir / "references"
        refs_dir.mkdir(parents=True, exist_ok=True)
        for filename, content in references.items():
            (refs_dir / filename).write_text(content, encoding="utf-8")
        if mention_references:
            names = ", ".join(f"references/{name}" for name in references)
            body_parts.append(f"See {names} for supporting material.")
    if reference_link_in_body:
        body_parts.append(f"See {reference_link_in_body} for details.")
    if with_process_reference and body_links_process:
        body_parts.append("See references/process-reference.md for the full process.")
    if body_extra:
        body_parts.append(body_extra)

    skill_md = "\n".join(fm_lines) + "\n" + "\n".join(body_parts) + "\n"
    (skill_dir / "SKILL.md").write_text(skill_md, encoding="utf-8")

    if no_process_reference_marker:
        (skill_dir / ".no-process-reference").touch()

    if with_tests:
        (skill_dir / "tests").mkdir(exist_ok=True)
        (skill_dir / "tests" / "test_skill.py").write_text(
            "import unittest\n\n\nclass T(unittest.TestCase):\n    def test_ok(self):\n"
            "        self.assertTrue(True)\n",
            encoding="utf-8",
        )

    if with_process_reference:
        if process_version == "__same__":
            resolved_process_version = version if version is not None else "1.0.0"
        else:
            resolved_process_version = process_version
        proc_lines = ["# Process Reference", ""]
        if resolved_process_version is not None:
            proc_lines.append(f"**Version:** {resolved_process_version}")
        proc_lines.append("")
        if process_links_back:
            proc_lines.append("See [SKILL.md](../SKILL.md) for the skill definition.")
        else:
            proc_lines.append("No link back here.")
        proc_lines.extend(["", "## Common failure modes", "", "## Related skills"])
        if include_changelog and resolved_process_version is not None:
            proc_lines.extend(
                [
                    "",
                    "## Changelog",
                    "",
                    "| Version | Date | Author | Changes |",
                    "| ------- | ---- | ------ | ------- |",
                    f"| {resolved_process_version} | {updated or '2026-01-01'} "
                    "| TPM Skills Repository | Test fixture |",
                ]
            )
        if process_extra:
            proc_lines.extend(["", process_extra])
        (skill_dir / "references").mkdir(exist_ok=True)
        (skill_dir / "references" / "process-reference.md").write_text(
            "\n".join(proc_lines), encoding="utf-8"
        )

    return skill_dir


class ConfigTests(unittest.TestCase):
    def test_defaults_when_no_config_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            missing = Path(tmp) / "does-not-exist.json"
            with mock.patch.object(validate_skills, "CONFIG_PATH", missing):
                cfg = load_validate_config()
        self.assertEqual(
            cfg,
            {
                "cursor_description_max": 1024,
                "skill_md_max_chars": 15000,
                "description_min_chars": 50,
                "description_max_chars": 150,
                "write_gates": {},
                "third_party_bundles_allowed": {},
            },
        )

    def test_merges_partial_overrides(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "cfg.json"
            path.write_text('{"cursor_description_max": 500}', encoding="utf-8")
            with mock.patch.object(validate_skills, "CONFIG_PATH", path):
                cfg = load_validate_config()
        self.assertEqual(cfg["cursor_description_max"], 500)

    def test_ignores_unknown_and_underscore_keys(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "cfg.json"
            path.write_text('{"unknown_key": 1, "_comment": "note"}', encoding="utf-8")
            with mock.patch.object(validate_skills, "CONFIG_PATH", path):
                cfg = load_validate_config()
        self.assertNotIn("unknown_key", cfg)
        self.assertNotIn("_comment", cfg)
        self.assertEqual(cfg["cursor_description_max"], 1024)


class FrontmatterParsingTests(unittest.TestCase):
    def test_split_frontmatter_raw_no_delim(self) -> None:
        fm, body = _split_frontmatter_raw("no frontmatter here\nmore text")
        self.assertIsNone(fm)
        self.assertEqual(body, "no frontmatter here\nmore text")

    def test_split_frontmatter_raw_newline_closed(self) -> None:
        fm, body = _split_frontmatter_raw("---\nname: x\n---\nbody text")
        self.assertEqual(fm, "name: x")
        self.assertEqual(body, "body text")

    def test_split_frontmatter_raw_eof_closed(self) -> None:
        fm, body = _split_frontmatter_raw("---\nname: x\n---")
        self.assertEqual(fm, "name: x")
        self.assertEqual(body, "")

    def test_split_frontmatter_parses_folded_description(self) -> None:
        fm, body = split_frontmatter(
            "---\nname: x\ndescription: >-\n  Line one\n  line two\n---\nbody"
        )
        self.assertEqual(fm, {"name": "x", "description": "Line one line two"})
        self.assertEqual(body, "body")

    def test_split_frontmatter_keeps_updated_as_string(self) -> None:
        fm, _body = split_frontmatter("---\nupdated: 2026-01-01\nversion: 1.2.3\n---\n")
        self.assertEqual(fm, {"updated": "2026-01-01", "version": "1.2.3"})

    def test_split_frontmatter_rejects_unquoted_colon_in_plain_description(self) -> None:
        with self.assertRaisesRegex(ValueError, "not valid YAML"):
            split_frontmatter(
                "---\nname: x\ndescription: Build a plan. Triggers: program plan, kickoff\n---\n"
            )

    def test_split_frontmatter_rejects_duplicate_keys(self) -> None:
        with self.assertRaisesRegex(ValueError, "not valid YAML"):
            split_frontmatter("---\nname: x\nname: y\n---\n")

    def test_split_frontmatter_rejects_non_mapping(self) -> None:
        with self.assertRaisesRegex(ValueError, "YAML mapping"):
            split_frontmatter("---\n- a\n- b\n---\n")

    def test_split_frontmatter_returns_none_fm_without_delimiter(self) -> None:
        fm, body = split_frontmatter("no frontmatter here")
        self.assertIsNone(fm)
        self.assertEqual(body, "no frontmatter here")


class LinkHelperTests(unittest.TestCase):
    def test_skill_body_links_process_both_needles(self) -> None:
        self.assertTrue(skill_body_links_process("See references/process-reference.md"))
        self.assertTrue(skill_body_links_process("[x](references/process-reference.md#top)"))
        self.assertFalse(skill_body_links_process("See process-reference.md"))

    def test_skill_body_links_process_absent(self) -> None:
        self.assertFalse(skill_body_links_process("No mention here."))

    def test_process_links_skill_self_link(self) -> None:
        self.assertTrue(process_links_skill("See [here](../SKILL.md)."))
        self.assertTrue(process_links_skill("See [here](../SKILL.md#quality-rules)."))

    def test_process_links_skill_requires_the_parent_path(self) -> None:
        self.assertFalse(process_links_skill("See [here](SKILL.md)."))
        self.assertFalse(process_links_skill("See [here](./SKILL.md)."))

    def test_process_links_skill_cross_skill_link_not_counted(self) -> None:
        self.assertFalse(process_links_skill("See [other](../other-skill/SKILL.md)."))

    def test_process_links_skill_absent(self) -> None:
        self.assertFalse(process_links_skill("No mention here."))


class MarkdownLinkValidationTests(unittest.TestCase):
    def test_valid_relative_link_no_error(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo_root = Path(tmp).resolve()
            skills_root = repo_root / "skills"
            skill_dir = skills_root / "sample"
            skill_dir.mkdir(parents=True)
            (skill_dir / "other.md").write_text("Other file.", encoding="utf-8")
            (skill_dir / "SKILL.md").write_text("[link](other.md)", encoding="utf-8")
            errors: list[str] = []
            with (
                mock.patch.object(validate_skills, "REPO_ROOT", repo_root),
                mock.patch.object(validate_skills, "SKILLS", skills_root),
            ):
                validate_relative_markdown_links("sample", errors)
        self.assertEqual(errors, [])

    def test_missing_target_file_errors(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo_root = Path(tmp).resolve()
            skills_root = repo_root / "skills"
            skill_dir = skills_root / "sample"
            skill_dir.mkdir(parents=True)
            (skill_dir / "SKILL.md").write_text("[link](missing.md)", encoding="utf-8")
            errors: list[str] = []
            with (
                mock.patch.object(validate_skills, "REPO_ROOT", repo_root),
                mock.patch.object(validate_skills, "SKILLS", skills_root),
            ):
                validate_relative_markdown_links("sample", errors)
        self.assertEqual(len(errors), 1)
        self.assertIn("Broken Markdown link", errors[0])

    def test_link_escaping_repository_errors(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo_root = Path(tmp).resolve()
            skills_root = repo_root / "skills"
            skill_dir = skills_root / "sample"
            skill_dir.mkdir(parents=True)
            (skill_dir / "SKILL.md").write_text("[link](../../../escape.md)", encoding="utf-8")
            errors: list[str] = []
            with (
                mock.patch.object(validate_skills, "REPO_ROOT", repo_root),
                mock.patch.object(validate_skills, "SKILLS", skills_root),
            ):
                validate_relative_markdown_links("sample", errors)
        self.assertEqual(len(errors), 1)
        self.assertIn("escapes the repository", errors[0])

    def test_non_relative_link_schemes_are_skipped(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo_root = Path(tmp).resolve()
            skills_root = repo_root / "skills"
            skill_dir = skills_root / "sample"
            skill_dir.mkdir(parents=True)
            body = "\n".join(
                [
                    "[a](http://example.com/nope.md)",
                    "[b](https://example.com/nope.md)",
                    "[c](mailto:nope@example.com)",
                    "[d](data:text/plain,nope)",
                    "[e](#anchor)",
                    "[f](/absolute/nope.md)",
                ]
            )
            (skill_dir / "SKILL.md").write_text(body, encoding="utf-8")
            errors: list[str] = []
            with (
                mock.patch.object(validate_skills, "REPO_ROOT", repo_root),
                mock.patch.object(validate_skills, "SKILLS", skills_root),
            ):
                validate_relative_markdown_links("sample", errors)
        self.assertEqual(errors, [])

    def test_link_with_fragment_resolves_ignoring_fragment(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo_root = Path(tmp).resolve()
            skills_root = repo_root / "skills"
            skill_dir = skills_root / "sample"
            skill_dir.mkdir(parents=True)
            (skill_dir / "file.md").write_text("Target.", encoding="utf-8")
            (skill_dir / "SKILL.md").write_text("[link](file.md#section)", encoding="utf-8")
            errors: list[str] = []
            with (
                mock.patch.object(validate_skills, "REPO_ROOT", repo_root),
                mock.patch.object(validate_skills, "SKILLS", skills_root),
            ):
                validate_relative_markdown_links("sample", errors)
        self.assertEqual(errors, [])


class DiscoverSkillsWithProcessTests(unittest.TestCase):
    def test_skill_with_process_reference_is_included(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skills_root = Path(tmp) / "skills"
            write_skill(skills_root, "sample-skill")
            errors: list[str] = []
            with mock.patch.object(validate_skills, "SKILLS", skills_root):
                result = discover_skills_with_process(errors)
        self.assertEqual(result, {"sample-skill"})
        self.assertEqual(errors, [])

    def test_skill_without_process_reference_errors(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skills_root = Path(tmp) / "skills"
            write_skill(skills_root, "sample-skill", with_process_reference=False)
            errors: list[str] = []
            with mock.patch.object(validate_skills, "SKILLS", skills_root):
                result = discover_skills_with_process(errors)
        self.assertEqual(result, set())
        self.assertEqual(len(errors), 1)
        self.assertIn("skills/sample-skill/references/process-reference.md", errors[0])
        self.assertIn(".no-process-reference", errors[0])

    def test_skill_with_no_process_reference_marker_is_exempt(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            skills_root = Path(tmp) / "skills"
            write_skill(
                skills_root,
                "sample-skill",
                with_process_reference=False,
                no_process_reference_marker=True,
            )
            errors: list[str] = []
            with mock.patch.object(validate_skills, "SKILLS", skills_root):
                result = discover_skills_with_process(errors)
        self.assertEqual(result, set())
        self.assertEqual(errors, [])


class CollectErrorsAndWarningsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.tmp_path = Path(self.tmp.name)
        cm = _patched_repo(self.tmp_path)
        self.skills_root = cm.__enter__()
        self.addCleanup(cm.__exit__, None, None, None)

    def test_minimal_valid_skill_has_no_errors_or_warnings(self) -> None:
        write_skill(self.skills_root, "sample-skill")
        errors, warnings = collect_errors_and_warnings()
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

    def test_skill_md_without_frontmatter_is_collected(self) -> None:
        skill_dir = self.skills_root / "sample-skill"
        skill_dir.mkdir()
        (skill_dir / "SKILL.md").write_text("No YAML frontmatter here.\n", encoding="utf-8")
        (skill_dir / ".no-process-reference").touch()
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("must start with YAML frontmatter" in e for e in errors))

    def test_broken_relative_markdown_link_is_collected(self) -> None:
        write_skill(self.skills_root, "sample-skill", body_extra="[x](nope.md)")
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("Broken Markdown link" in e for e in errors))

    def test_missing_skills_dir_errors_and_returns_early(self) -> None:
        self.skills_root.rmdir()
        errors, warnings = collect_errors_and_warnings()
        self.assertEqual(len(errors), 1)
        self.assertIn("Missing skills directory", errors[0])
        self.assertEqual(warnings, [])

    def test_name_missing(self) -> None:
        write_skill(self.skills_root, "sample-skill", include_name=False)
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("missing required key: name" in e for e in errors))

    def test_name_mismatched_with_directory(self) -> None:
        write_skill(self.skills_root, "sample-skill", name_override="other-name")
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("must match directory" in e for e in errors))

    def test_description_missing(self) -> None:
        write_skill(self.skills_root, "sample-skill", description=None)
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("missing required key: description" in e for e in errors))

    def test_missing_author_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", include_author=False)
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("missing required key: metadata.author" in e for e in errors))

    def test_missing_tags_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", include_tags=False)
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("missing required key: metadata.tags" in e for e in errors))

    def test_top_level_author_and_tags_error(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            include_author=False,
            include_tags=False,
            extra_frontmatter="author: TPM Skills Repository <tech-pmo@workiva.com>\ntags: [tpm]",
        )
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("author must sit under the metadata: mapping" in e for e in errors))
        self.assertTrue(any("tags must sit under the metadata: mapping" in e for e in errors))

    def test_ci_only_skill_skips_author_tags(self) -> None:
        write_skill(
            self.skills_root,
            "ci-only",
            include_author=False,
            include_tags=False,
            no_process_reference_marker=True,
            with_process_reference=False,
        )
        errors, _warnings = collect_errors_and_warnings()
        self.assertFalse(any("missing required key: author" in e for e in errors))
        self.assertFalse(any("missing required key: tags" in e for e in errors))

    def test_empty_author_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            include_author=False,
            include_tags=False,
            version=None,
            updated=None,
            extra_frontmatter="metadata:\n  author:\n  tags: [tpm]",
        )
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("metadata.author must be a non-empty string" in e for e in errors))

    def test_author_without_contact_email_errors(self) -> None:
        for author in ("TPM Skills Repository", "TPM Skills Repository <someone@example.com>"):
            with self.subTest(author=author):
                write_skill(
                    self.skills_root,
                    "sample-skill",
                    include_author=False,
                    include_tags=False,
                    version=None,
                    updated=None,
                    extra_frontmatter=f"metadata:\n  author: {author}\n  tags: [tpm]",
                )
                errors, _warnings = collect_errors_and_warnings()
                self.assertTrue(
                    any("must be a name plus the contact address" in e for e in errors), errors
                )

    def test_author_with_contact_email_passes(self) -> None:
        write_skill(self.skills_root, "sample-skill")
        errors, _warnings = collect_errors_and_warnings()
        self.assertFalse(any("metadata.author" in e for e in errors), errors)

    def test_empty_tags_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            include_author=False,
            include_tags=False,
            version=None,
            updated=None,
            extra_frontmatter="metadata:\n  author: TPM Skills Repository <tech-pmo@workiva.com>\n  tags: []",
        )
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("metadata.tags must include at least one keyword" in e for e in errors))

    def test_strict_duplicate_triggers_promotes_only_duplicate_phrase(self) -> None:
        write_skill(
            self.skills_root,
            "skill-a",
            description='Triggers: "shared trigger phrase", "skill a only". Uses a shared phrase. Not for: x.',
        )
        write_skill(
            self.skills_root,
            "skill-b",
            description='Triggers: "Shared Trigger Phrase", "skill b only". Also uses it. Not for: x.',
        )
        errors, warnings = collect_errors_and_warnings(
            strict_duplicate_triggers=True,
        )
        self.assertTrue(any("Duplicate trigger phrase" in e for e in errors))
        self.assertEqual(warnings, [])

    def test_description_empty_string(self) -> None:
        write_skill(self.skills_root, "sample-skill", description="")
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("must be a non-empty string" in e for e in errors))

    def test_description_exceeds_configured_max_length(self) -> None:
        write_skill(self.skills_root, "sample-skill", description="x" * 1025)
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("exceeds" in e for e in errors))

    def test_duplicate_quoted_phrase_across_two_skills_warns(self) -> None:
        write_skill(
            self.skills_root,
            "skill-a",
            description='Triggers: "shared trigger phrase", "skill a only". Uses a shared phrase. Not for: x.',
        )
        write_skill(
            self.skills_root,
            "skill-b",
            description='Triggers: "Shared Trigger Phrase", "skill b only". Also uses it. Not for: x.',
        )
        errors, warnings = collect_errors_and_warnings()
        self.assertEqual(errors, [])
        self.assertTrue(any("Duplicate trigger phrase" in w for w in warnings))

    def test_strict_duplicate_triggers_promotes_duplicate_phrase_to_error(self) -> None:
        write_skill(
            self.skills_root,
            "skill-a",
            description='Triggers: "shared trigger phrase", "skill a only". Uses a shared phrase. Not for: x.',
        )
        write_skill(
            self.skills_root,
            "skill-b",
            description='Triggers: "Shared Trigger Phrase", "skill b only". Also uses it. Not for: x.',
        )
        errors, warnings = collect_errors_and_warnings(strict_duplicate_triggers=True)
        self.assertEqual(warnings, [])
        self.assertTrue(any("Duplicate trigger phrase" in e for e in errors))

    def test_non_semver_version_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", version="1.0")
        errors, warnings = collect_errors_and_warnings()
        self.assertEqual(warnings, [])
        self.assertTrue(any("does not match semver" in e for e in errors))

    def test_missing_version_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", version=None)
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("missing required key: metadata.version" in e for e in errors))

    def test_missing_updated_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", updated=None)
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("missing required key: metadata.updated" in e for e in errors))

    def test_invalid_updated_format_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", updated="09/22/2026")
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("updated should use YYYY-MM-DD" in e for e in errors))

    def test_ci_only_skill_skips_updated_and_changelog(self) -> None:
        write_skill(
            self.skills_root,
            "ci-only",
            updated=None,
            include_changelog=False,
            no_process_reference_marker=True,
            with_process_reference=False,
        )
        errors, _warnings = collect_errors_and_warnings()
        self.assertFalse(any("missing required key: metadata.updated" in e for e in errors))
        self.assertFalse(any("Changelog" in e for e in errors))

    def test_missing_changelog_section_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", include_changelog=False)
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("Changelog" in e and "1.0.0" in e for e in errors))

    def test_changelog_without_current_version_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            version="1.0.1",
            include_changelog=False,
            process_extra=(
                "## Changelog\n\n"
                "| Version | Changes |\n"
                "| ------- | ------- |\n"
                "| 1.0.0   | Initial |\n"
            ),
        )
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("Changelog" in e and "1.0.1" in e for e in errors))

    def test_reference_markdown_filename_not_snake_case_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            references={"BadName.md": "content"},
        )
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("lowercase_snake_case" in e for e in errors))

    def test_references_dir_present_but_body_omits_references_pointer_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            references={"good_name.md": "content"},
            mention_references=False,
            body_links_process=False,
        )
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("must point to its references/ material" in e for e in errors))

    def test_valid_reference_link_in_body_no_error(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            references={"good_file.md": "content"},
            reference_link_in_body="references/good_file.md",
        )
        errors, warnings = collect_errors_and_warnings()
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

    def test_dangling_reference_link_in_body_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            reference_link_in_body="references/missing_file.md",
        )
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("Broken reference link" in e for e in errors))

    def test_nested_path_references_not_matched_by_ref_link_re(self) -> None:
        """REF_LINK_RE negative lookbehind excludes foo/references/bar.md."""
        from validate_skills import REF_LINK_RE

        self.assertTrue(REF_LINK_RE.search("See references/real_file.md for details"))
        self.assertIsNone(REF_LINK_RE.search("See foo/references/nested.md for details"))

    def test_no_process_reference_marker_skips_all_process_checks(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            with_process_reference=False,
            no_process_reference_marker=True,
            body_links_process=False,
        )
        errors, _warnings = collect_errors_and_warnings()
        self.assertEqual(errors, [])

    def test_process_reference_missing_version_line_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", process_version=None)
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("must declare **Version:**" in e for e in errors))

    def test_version_mismatch_between_skill_and_process_reference_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            version="1.0.0",
            process_version="2.0.0",
        )
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("Version mismatch" in e for e in errors))

    def test_matching_skill_and_process_reference_versions_no_error(self) -> None:
        write_skill(self.skills_root, "sample-skill", version="1.0.0")
        errors, warnings = collect_errors_and_warnings()
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

    def test_process_reference_not_linking_back_to_skill_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", process_links_back=False)
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("process-reference.md must link to" in e for e in errors))

    def test_skill_body_not_linking_to_process_reference_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", body_links_process=False)
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(
            any("SKILL.md must point to references/process-reference.md" in e for e in errors)
        )


class EvalsExclusionTests(unittest.TestCase):
    """Eval fixtures never ship, so the content validators skip lowercase `evals/` paths."""

    FIXTURE = "# Fixture\n\n[placeholder](missing.md)\n\n## Changelog\n\n| a | b |\n"

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        cm = _patched_repo(Path(self.tmp.name))
        self.skills_root = cm.__enter__()
        self.addCleanup(cm.__exit__, None, None, None)
        self.skill = write_skill(self.skills_root, "sample-skill", references={"notes.md": "x\n"})

    def plant(self, rel: str, name: str = "Case-File.md") -> Path:
        path = self.skill / rel / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(self.FIXTURE, encoding="utf-8")
        return path

    def test_fixtures_under_evals_are_skipped(self) -> None:
        for rel in ("evals", "evals/files", "references/evals", "references/evals/files"):
            self.plant(rel)
        errors, warnings = collect_errors_and_warnings()
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

    def test_same_content_outside_evals_still_errors(self) -> None:
        self.plant("fixtures")
        self.plant("references")
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("Broken Markdown link" in e for e in errors))
        self.assertTrue(any("`## Changelog` sections" in e for e in errors))
        self.assertTrue(any("lowercase_snake_case" in e for e in errors))

    def test_each_validator_skips_evals_on_its_own(self) -> None:
        self.plant("references/evals")
        link_errors: list[str] = []
        validate_relative_markdown_links("sample-skill", link_errors)
        self.assertEqual(link_errors, [])
        errors, _warnings = collect_errors_and_warnings()
        self.assertEqual(errors, [])

    def test_mixed_case_evals_directories_are_rejected(self) -> None:
        for rel in ("Evals", "references/EVALS"):
            (self.skill / rel).mkdir(parents=True)
        errors, _warnings = collect_errors_and_warnings()
        messages = [e for e in errors if "lowercase `evals/`" in e]
        self.assertEqual(len(messages), 2)
        self.assertTrue(any("skills/sample-skill/Evals" in e for e in messages))
        self.assertTrue(any("skills/sample-skill/references/EVALS" in e for e in messages))
        self.assertTrue(all("rename it" in e for e in messages))

    def test_mixed_case_evals_content_is_not_skipped(self) -> None:
        self.plant("Evals")
        errors, _warnings = collect_errors_and_warnings()
        self.assertTrue(any("Broken Markdown link" in e for e in errors))

    def test_lowercase_evals_directory_and_evals_file_are_accepted(self) -> None:
        (self.skill / "evals").mkdir()
        (self.skill / "references" / "evals").mkdir()
        (self.skill / "references" / "evals.md").write_text("Eval notes.\n", encoding="utf-8")
        with (self.skill / "SKILL.md").open("a", encoding="utf-8") as fh:
            fh.write("\nSee references/evals.md.\n")
        errors, _warnings = collect_errors_and_warnings()
        self.assertEqual(errors, [])


class TriggerParsingTests(unittest.TestCase):
    def test_parses_quoted_list_and_not_for(self) -> None:
        phrases, not_for, error = parse_triggers(
            'Triggers: "first phrase", "/tpm-x". Does a thing. Not for: other work (use tpm-y).'
        )
        self.assertIsNone(error)
        self.assertEqual(phrases, ["first phrase", "/tpm-x"])
        self.assertEqual(not_for, "Not for: other work (use tpm-y).")

    def test_not_for_is_not_counted_as_triggers(self) -> None:
        phrases, _not_for, error = parse_triggers(
            'Triggers: "only one". Lead. Not for: "quoted aside" work.'
        )
        self.assertIsNone(error)
        self.assertEqual(phrases, ["only one"])

    def test_missing_label(self) -> None:
        _phrases, _nf, error = parse_triggers('Mentions "a phrase" but no label.')
        self.assertIn("must include", error)

    def test_unquoted_list_rejected(self) -> None:
        _phrases, _nf, error = parse_triggers("Triggers: program plan, kickoff. Lead.")
        self.assertIn("double-quoted", error)

    def test_missing_period_rejected(self) -> None:
        _phrases, _nf, error = parse_triggers('Triggers: "a phrase", "b phrase"')
        self.assertIn("double-quoted", error)

    def test_description_must_start_with_the_triggers_list(self) -> None:
        _phrases, _nf, error = parse_triggers('Lead. Triggers: "a phrase". Not for: x (use y).')
        self.assertIn("must start with the `Triggers:` list", error)

    def test_first_trigger_phrase_must_end_within_the_window(self) -> None:
        late = 'Triggers: "' + "x" * 60 + '", "short one". Lead.'
        _phrases, _nf, error = parse_triggers(late)
        self.assertIn("within the first 60 characters", error)

    def test_first_trigger_phrase_may_end_at_the_window_edge(self) -> None:
        text = 'Triggers: "' + "x" * 48 + '", "short one". Lead.'
        self.assertEqual(text.index('",') + 1, 60)
        phrases, _nf, error = parse_triggers(text)
        self.assertIsNone(error)
        self.assertEqual(phrases[0], "x" * 48)

    def test_summary_sentences_may_follow_the_list(self) -> None:
        phrases, not_for, error = parse_triggers('Triggers: "a phrase". One. Two sentences.')
        self.assertIsNone(error)
        self.assertEqual(phrases, ["a phrase"])
        self.assertIsNone(not_for)

    def test_a_summary_is_required_after_the_list(self) -> None:
        for text in ('Triggers: "a phrase".', 'Triggers: "a phrase". Not for: x (use y).'):
            with self.subTest(text=text):
                _phrases, _nf, error = parse_triggers(text)
                self.assertIn("what the skill does", error)

    def test_two_labels_rejected(self) -> None:
        _phrases, _nf, error = parse_triggers('Triggers: "a". Triggers: "b".')
        self.assertIn("exactly one", error)

    def test_empty_phrase_rejected(self) -> None:
        _phrases, _nf, error = parse_triggers('Triggers: "a", "  ". Lead.')
        self.assertIn("empty phrase", error)


def changelog(rows: list[str], header: str = "| Version | Date | Author | Changes |") -> str:
    return "\n".join(
        [
            "# Doc",
            "",
            "**Version:** 1.0.0",
            "",
            "## Changelog",
            "",
            header,
            "| --- | --- | --- | --- |",
        ]
        + rows
        + ["", "## Next section", "", "| 9.9.9 | not | a | changelog |"]
    )


class ChangelogParsingTests(unittest.TestCase):
    def test_valid_table(self) -> None:
        rows, errors = parse_changelog(
            changelog(
                [
                    "| 1.1.0 | 2026-02-01 | TPM Skills Repository | Added a step |",
                    "| 1.0.0 | 2026-01-01 | Jane Doe | Initial |",
                ]
            )
        )
        self.assertEqual(errors, [])
        self.assertEqual([r["version"] for r in rows], ["1.1.0", "1.0.0"])

    def test_padded_header_accepted(self) -> None:
        _rows, errors = parse_changelog(
            changelog(
                ["| 1.0.0   | 2026-01-01 | TPM Skills Repository | Initial |"],
                header="| Version | Date       | Author                | Changes |",
            )
        )
        self.assertEqual(errors, [])

    def test_wrong_header(self) -> None:
        _rows, errors = parse_changelog(
            changelog(
                ["| 1.0.0 | 2026-01-01 | TPM | Initial |"],
                header="| Version | Date | Changes | Author |",
            )
        )
        self.assertTrue(any("header must be exactly" in e for e in errors))

    def test_ascending_rows_rejected(self) -> None:
        _rows, errors = parse_changelog(
            changelog(
                [
                    "| 1.0.0 | 2026-01-01 | TPM | Initial |",
                    "| 1.1.0 | 2026-02-01 | TPM | Later |",
                ]
            )
        )
        self.assertTrue(any("newest version first" in e for e in errors))

    def test_duplicate_version_rejected(self) -> None:
        _rows, errors = parse_changelog(
            changelog(
                [
                    "| 1.0.0 | 2026-01-02 | TPM | Again |",
                    "| 1.0.0 | 2026-01-01 | TPM | Initial |",
                ]
            )
        )
        self.assertTrue(any("strictly descending" in e for e in errors))

    def test_bad_date_rejected(self) -> None:
        for date in ("", "Sep 2026", "2026-13-01"):
            with self.subTest(date=date):
                _rows, errors = parse_changelog(changelog([f"| 1.0.0 | {date} | TPM | Initial |"]))
                self.assertTrue(any("Date must be YYYY-MM-DD" in e for e in errors))

    def test_blank_or_dash_author_rejected(self) -> None:
        for author in ("", "—"):
            with self.subTest(author=author):
                _rows, errors = parse_changelog(
                    changelog([f"| 1.0.0 | 2026-01-01 | {author} | Initial |"])
                )
                self.assertTrue(any("Author is empty" in e for e in errors))

    def test_escaped_pipe_in_changes_is_one_cell(self) -> None:
        rows, errors = parse_changelog(changelog([r"| 1.0.0 | 2026-01-01 | TPM | Uses `a \| b` |"]))
        self.assertEqual(errors, [])
        self.assertEqual(rows[0]["changes"], r"Uses `a \| b`")

    def test_non_semver_version_rejected(self) -> None:
        _rows, errors = parse_changelog(changelog(["| 1.2 | 2026-01-01 | TPM | Old |"]))
        self.assertTrue(any("not semver" in e for e in errors))

    def test_missing_section(self) -> None:
        rows, errors = parse_changelog("# Doc\n\nNo changelog.\n")
        self.assertIsNone(rows)
        self.assertTrue(errors)


class NewCatalogRuleTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        cm = _patched_repo(Path(self.tmp.name))
        self.skills_root = cm.__enter__()
        self.addCleanup(cm.__exit__, None, None, None)

    def errors(self) -> list[str]:
        errors, _warnings = collect_errors_and_warnings(strict_duplicate_triggers=True)
        return errors

    def test_invalid_yaml_frontmatter_is_an_error(self) -> None:
        skill_dir = write_skill(self.skills_root, "sample-skill")
        path = skill_dir / "SKILL.md"
        text = path.read_text(encoding="utf-8")
        start = text.index("description:")
        end = text.index("\n", start)
        path.write_text(
            text[:start]
            + "description: Build a plan. Triggers: program plan, kickoff"
            + text[end:],
            encoding="utf-8",
        )
        self.assertTrue(any("not valid YAML" in e for e in self.errors()))

    def test_name_pattern_enforced(self) -> None:
        write_skill(self.skills_root, "Sample_Skill")
        self.assertTrue(any("must match ^[a-z0-9-]{1,64}$" in e for e in self.errors()))

    def test_name_too_long(self) -> None:
        write_skill(self.skills_root, "a" * 65)
        self.assertTrue(any("must match ^[a-z0-9-]{1,64}$" in e for e in self.errors()))

    def test_angle_brackets_in_description(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            description='Triggers: "sample angle phrase". Use for <thing>.',
        )
        self.assertTrue(any("`<` or `>`" in e for e in self.errors()))

    def test_description_at_limit_passes(self) -> None:
        lead = 'Triggers: "sample limit phrase".'
        tail = " Not for: other work."
        write_skill(
            self.skills_root,
            "sample-skill",
            description=lead + " " + "x" * (150 - len(lead) - len(tail) - 1) + tail,
        )
        self.assertEqual(self.errors(), [])

    def test_installable_skill_requires_triggers(self) -> None:
        write_skill(self.skills_root, "sample-skill", description="No trigger list here.")
        self.assertTrue(any("must include a `Triggers:" in e for e in self.errors()))

    def test_unquoted_triggers_rejected(self) -> None:
        write_skill(
            self.skills_root, "sample-skill", description="Triggers: plan it, kick it. Lead."
        )
        self.assertTrue(any("double-quoted" in e for e in self.errors()))

    def test_ci_only_skill_needs_no_triggers(self) -> None:
        write_skill(
            self.skills_root,
            "ci-only",
            description="CI-only reviewer that checks pull requests for the repository.",
            with_process_reference=False,
            no_process_reference_marker=True,
        )
        self.assertEqual(self.errors(), [])

    def test_duplicate_trigger_within_one_skill(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            description='Triggers: "same phrase", "Same Phrase". Lead.',
        )
        self.assertTrue(any("listed twice" in e for e in self.errors()))

    def test_duplicate_short_unquoted_era_trigger_is_caught(self) -> None:
        write_skill(self.skills_root, "skill-a", description='Triggers: "kickoff". A.')
        write_skill(self.skills_root, "skill-b", description='Triggers: "Kickoff". B.')
        errors = self.errors()
        self.assertTrue(any("Duplicate trigger phrase" in e and "'kickoff'" in e for e in errors))

    def test_current_version_row_date_must_equal_updated(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            include_changelog=False,
            process_extra=(
                "## Changelog\n\n| Version | Date | Author | Changes |\n| --- | --- | --- | --- |\n"
                "| 1.0.0 | 2025-12-31 | TPM Skills Repository | Initial |\n"
            ),
        )
        self.assertTrue(
            any("must equal frontmatter updated 2026-01-01" in e for e in self.errors())
        )

    def test_top_row_must_be_current_version(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            include_changelog=False,
            process_extra=(
                "## Changelog\n\n| Version | Date | Author | Changes |\n| --- | --- | --- | --- |\n"
                "| 1.1.0 | 2026-02-01 | TPM Skills Repository | Unreleased |\n"
                "| 1.0.0 | 2026-01-01 | TPM Skills Repository | Initial |\n"
            ),
        )
        self.assertTrue(any("newest row must be the current version" in e for e in self.errors()))

    def test_second_changelog_in_references_rejected(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            references={"extra_notes.md": "# Notes\n\n## Changelog\n\n- old\n"},
        )
        self.assertTrue(any("2 `## Changelog` sections" in e for e in self.errors()))

    def test_changelog_heading_inside_code_fence_ignored(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            references={"template_notes.md": "# Template\n\n```markdown\n## Changelog\n```\n"},
        )
        self.assertEqual(self.errors(), [])


GATE = (
    "## Write gate\n\nWrites to **Jira** only on request. Show a dry run and create nothing "
    "until the user approves it.\n"
)


class WriteGateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        cm = _patched_repo(Path(self.tmp.name))
        self.skills_root = cm.__enter__()
        self.addCleanup(cm.__exit__, None, None, None)

    def configure(self, gates: dict[str, list[str]]) -> None:
        path = validate_skills.CONFIG_PATH
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"write_gates": gates}), encoding="utf-8")

    def run_validator(self) -> tuple[list[str], list[str]]:
        return collect_errors_and_warnings(strict_duplicate_triggers=True)

    def test_listed_skill_with_gate_passes(self) -> None:
        self.configure({"tpm-sample": ["jira"]})
        write_skill(self.skills_root, "tpm-sample", body_extra=GATE)
        self.assertEqual(self.run_validator(), ([], []))

    def test_listed_skill_without_gate_fails(self) -> None:
        self.configure({"tpm-sample": ["jira"]})
        write_skill(self.skills_root, "tpm-sample")
        errors, _ = self.run_validator()
        self.assertTrue(any("needs a `## Write gate` section" in e for e in errors), errors)

    def test_gate_must_name_target_and_approval(self) -> None:
        self.configure({"tpm-sample": ["slack"]})
        write_skill(self.skills_root, "tpm-sample", body_extra="## Write gate\n\nWrites to Jira.\n")
        errors, _ = self.run_validator()
        self.assertTrue(any("does not name slack" in e for e in errors), errors)
        self.assertTrue(any("must state the approval step" in e for e in errors), errors)

    def test_gate_text_in_another_section_does_not_count(self) -> None:
        self.configure({"tpm-sample": ["jira"]})
        write_skill(
            self.skills_root,
            "tpm-sample",
            body_extra="## Write gate\n\nSee below.\n\n## Steps\n\nPost to Jira after the user approves.\n",
        )
        errors, _ = self.run_validator()
        self.assertTrue(any("does not name jira" in e for e in errors), errors)

    def test_unknown_target_fails(self) -> None:
        self.configure({"tpm-sample": ["email"]})
        write_skill(self.skills_root, "tpm-sample", body_extra=GATE)
        errors, _ = self.run_validator()
        self.assertTrue(any("unknown target 'email'" in e for e in errors), errors)

    def test_entry_for_missing_skill_fails(self) -> None:
        self.configure({"tpm-retired": ["jira"]})
        write_skill(self.skills_root, "tpm-sample")
        errors, _ = self.run_validator()
        self.assertTrue(
            any("lists 'tpm-retired', which is not a skill folder" in e for e in errors), errors
        )

    def test_unlisted_gate_section_fails(self) -> None:
        write_skill(self.skills_root, "tpm-sample", body_extra=GATE)
        errors, _ = self.run_validator()
        self.assertTrue(any("is not listed in" in e for e in errors), errors)

    def test_unlisted_skill_that_posts_warns(self) -> None:
        write_skill(
            self.skills_root, "tpm-sample", body_extra="3. Post the summary to the Slack channel.\n"
        )
        errors, warnings = self.run_validator()
        self.assertEqual(errors, [])
        self.assertTrue(any("may write to slack" in w for w in warnings), warnings)

    def test_post_step_in_process_reference_warns(self) -> None:
        write_skill(
            self.skills_root,
            "tpm-sample",
            process_extra="## Steps\n\n4. Post the summary to the Slack channel the user named.\n",
        )
        errors, warnings = self.run_validator()
        self.assertEqual(errors, [])
        self.assertTrue(
            any(
                "may write to slack (steps in references/process-reference.md)" in w
                for w in warnings
            ),
            warnings,
        )

    def test_create_step_in_references_file_warns(self) -> None:
        write_skill(
            self.skills_root,
            "tpm-sample",
            references={"jira_steps.md": "# Jira steps\n\n1. Create the epics in Jira.\n"},
        )
        errors, warnings = self.run_validator()
        self.assertEqual(errors, [])
        self.assertTrue(
            any("may write to jira (steps in references/jira_steps.md)" in w for w in warnings),
            warnings,
        )

    def test_changelog_rows_and_separate_sentences_do_not_warn(self) -> None:
        skill = write_skill(
            self.skills_root,
            "tpm-sample",
            body_extra="Reads Jira epic status. The report creates an auditable record over time.\n",
        )
        proc = skill / "references" / "process-reference.md"
        proc.write_text(
            proc.read_text(encoding="utf-8").replace("Test fixture", "Posts the summary to Slack"),
            encoding="utf-8",
        )
        self.assertEqual(self.run_validator(), ([], []))

    def test_negated_or_related_mentions_do_not_warn(self) -> None:
        write_skill(
            self.skills_root,
            "tpm-sample",
            body_extra=(
                "This skill is draft-only. Never post to Slack.\n\n"
                "## Related skills\n\n- tpm-other: posts to Jira.\n"
            ),
        )
        self.assertEqual(self.run_validator(), ([], []))


class TestCoverageGateTests(unittest.TestCase):
    """`collect_errors_and_warnings` fails a skill that ships no tests."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        cm = _patched_repo(Path(self.tmp.name))
        self.skills_root = cm.__enter__()
        self.addCleanup(cm.__exit__, None, None, None)

    def run_validator(self) -> list[str]:
        return collect_errors_and_warnings(strict_duplicate_triggers=True)[0]

    def test_a_skill_without_tests_fails_and_names_the_fix(self) -> None:
        write_skill(self.skills_root, "tpm-sample", with_tests=False)
        errors = self.run_validator()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("[tpm-sample] ships no tests", errors[0])

    def test_a_skill_with_a_test_passes(self) -> None:
        write_skill(self.skills_root, "tpm-sample")
        self.assertEqual(self.run_validator(), [])

    def test_the_rule_applies_to_single_format_skills_too(self) -> None:
        write_skill(
            self.skills_root,
            "tpm-sample",
            with_process_reference=False,
            no_process_reference_marker=True,
            with_tests=False,
        )
        self.assertTrue(any("ships no tests" in e for e in self.run_validator()))

    def test_an_untested_script_fails(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        (skill / "scripts").mkdir()
        (skill / "scripts" / "build.py").write_text("X = 1\n", encoding="utf-8")
        errors = [e for e in self.run_validator() if "has no test" in e]
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("scripts/build.py has no test", errors[0])


class HygieneGateTests(unittest.TestCase):
    """`collect_errors_and_warnings` runs scripts/skill_hygiene.py on every skill."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        cm = _patched_repo(Path(self.tmp.name))
        self.skills_root = cm.__enter__()
        self.addCleanup(cm.__exit__, None, None, None)

    def configure(self, allowed: dict[str, str]) -> None:
        path = validate_skills.CONFIG_PATH
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"third_party_bundles_allowed": allowed}), encoding="utf-8")

    def run_validator(self) -> list[str]:
        return collect_errors_and_warnings(strict_duplicate_triggers=True)[0]

    def test_clean_skill_passes(self) -> None:
        write_skill(self.skills_root, "tpm-sample", body_extra="Use https://jira.example.com.")
        self.assertEqual(self.run_validator(), [])

    def test_internal_hostname_in_a_reference_fails_with_file_and_fix(self) -> None:
        write_skill(
            self.skills_root,
            "tpm-sample",
            references={"notes.md": "Open https://jira.atl.workiva.net/browse/X-1\n"},
        )
        errors = self.run_validator()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("[tpm-sample] references/notes.md:1", errors[0])
        self.assertIn("jira.atl.workiva.net", errors[0])
        self.assertIn("JIRA_BASE_URL", errors[0])

    def test_vendored_bundle_fails_unless_the_file_is_allowed(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        bundle = skill / "references" / "vendor" / "lib.min.js"
        bundle.parent.mkdir(parents=True)
        bundle.write_text("/*! lib v1.2.3 */\n!function(){}();\n", encoding="utf-8")
        errors = self.run_validator()
        self.assertTrue(any("references/vendor/lib.min.js" in e for e in errors), errors)
        self.configure(
            {"tpm-sample/references/vendor/lib.min.js": "offline reel, reviewed by the TPMO"}
        )
        self.assertEqual(self.run_validator(), [])

    def test_allowlist_entries_must_name_a_file_and_give_a_reason(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        (skill / "references" / "vendor").mkdir(parents=True)
        (skill / "references" / "vendor" / "lib.min.js").write_text("x\n", encoding="utf-8")
        self.configure({"tpm-gone/a.js": "reason", "tpm-sample/references/vendor/lib.min.js": " "})
        errors = self.run_validator()
        self.assertTrue(
            any("'tpm-gone/a.js', which is not a file in a skill" in e for e in errors), errors
        )
        self.assertTrue(
            any("'tpm-sample/references/vendor/lib.min.js' needs a reason" in e for e in errors),
            errors,
        )

    def test_script_network_call_fails(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        script = skill / "scripts" / "run.js"
        script.parent.mkdir(parents=True)
        script.write_text("const r = await fetch(url);\n", encoding="utf-8")
        errors = self.run_validator()
        self.assertTrue(any("scripts/run.js:1 makes a network call" in e for e in errors), errors)


class VersionBumpGateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.repo = Path(self.tmp.name).resolve()
        self.skills_root = self.repo / "skills"
        self.git("init", "-q", "-b", "master")
        self.git("config", "user.email", "test@example.com")
        self.git("config", "user.name", "Test User")
        self.git("config", "commit.gpgsign", "false")
        write_skill(self.skills_root, "tpm-sample", version="1.0.0", updated="2026-01-01")
        write_skill(
            self.skills_root,
            "ci-only",
            with_process_reference=False,
            no_process_reference_marker=True,
        )
        self.write_package_json("0.2.2")
        self.commit("base")
        self.base = self.git("rev-parse", "HEAD")
        patcher = mock.patch.object(validate_skills, "REPO_ROOT", self.repo)
        patcher.start()
        self.addCleanup(patcher.stop)

    def git(self, *args: str) -> str:
        return subprocess.run(
            ["git", *args], cwd=self.repo, check=True, capture_output=True, text=True
        ).stdout.strip()

    def write_package_json(self, version: str, dev_engines_pnpm: str = "12.5.1") -> None:
        package = {
            "name": "@workiva/tpm-skills",
            "version": version,
            "devEngines": {"packageManager": {"name": "pnpm", "version": dev_engines_pnpm}},
        }
        (self.repo / "package.json").write_text(json.dumps(package, indent=2), encoding="utf-8")

    def commit(self, message: str) -> str:
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", message)
        return self.git("rev-parse", "HEAD")

    def commit_at(self, message: str, timestamp: int, offset: str) -> str:
        """Commit the index with a fixed committer date and UTC offset, built as a raw commit object."""
        self.git("add", "-A")
        tree = self.git("write-tree")
        parent = self.git("rev-parse", "HEAD")
        stamp = f"Test User <test@example.com> {timestamp} {offset}"
        obj = f"tree {tree}\nparent {parent}\nauthor {stamp}\ncommitter {stamp}\n\n{message}\n"
        sha = subprocess.run(
            ["git", "hash-object", "-w", "-t", "commit", "--stdin"],
            cwd=self.repo,
            input=obj,
            check=True,
            capture_output=True,
            text=True,
        ).stdout.strip()
        self.git("update-ref", "HEAD", sha)
        return sha

    def edit(self, rel: str, extra: str = "\nEdited.\n") -> None:
        path = self.repo / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as handle:
            handle.write(extra)

    def test_changed_skill_without_bump_fails(self) -> None:
        self.edit("skills/tpm-sample/references/process-reference.md")
        head = self.commit("edit")
        errors = version_bump_errors(self.base, head)
        self.assertTrue(any("version did not increase (1.0.0 → 1.0.0)" in e for e in errors))
        self.assertTrue(any("`updated` is still 2026-01-01" in e for e in errors))
        self.assertTrue(all("Skill-Version-Skip: tpm-sample" in e for e in errors))

    def test_a_base_from_before_the_fields_moved_under_metadata_is_still_compared(self) -> None:
        write_skill(
            self.skills_root,
            "tpm-sample",
            version="1.0.0",
            updated="2026-01-01",
            top_level_version_fields=True,
        )
        legacy = self.commit("legacy layout, top-level version and updated")
        write_skill(self.skills_root, "tpm-sample", version="1.0.0", updated="2026-01-01")
        unchanged = self.commit("fields moved under metadata, no bump")
        self.assertTrue(
            any(
                "version did not increase (1.0.0 → 1.0.0)" in e
                for e in version_bump_errors(legacy, unchanged)
            )
        )
        write_skill(self.skills_root, "tpm-sample", version="1.0.1", updated="2026-01-02")
        bumped = self.commit("bump")
        self.assertEqual(version_bump_errors(legacy, bumped), [])

    def test_release_field_reads_metadata_then_the_legacy_top_level_key(self) -> None:
        self.assertEqual(
            validate_skills._release_field({"metadata": {"version": "2.0.0"}}, "version"), "2.0.0"
        )
        self.assertEqual(validate_skills._release_field({"version": "1.0.0"}, "version"), "1.0.0")
        self.assertIsNone(validate_skills._release_field({"metadata": {}}, "updated"))

    def test_same_day_second_bump_passes(self) -> None:
        today = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
        write_skill(self.skills_root, "tpm-sample", version="1.0.1", updated=today)
        first = self.commit("first bump, merged today")
        write_skill(self.skills_root, "tpm-sample", version="1.0.2", updated=today)
        head = self.commit("second bump the same day")
        self.assertEqual(version_bump_errors(first, head), [])

    def test_same_day_check_uses_the_utc_day_bump_skill_writes(self) -> None:
        write_skill(self.skills_root, "tpm-sample", version="1.0.1", updated="2026-10-22")
        first = self.commit("first bump, merged after UTC midnight")
        write_skill(self.skills_root, "tpm-sample", version="1.0.2", updated="2026-10-22")
        head = self.commit_at("second bump, US evening", 1792632600, "-0500")
        self.assertEqual(self.git("log", "-1", "--format=%cs", head), "2026-10-21")
        self.assertEqual(version_bump_errors(first, head), [])

    def test_updated_moving_backwards_fails(self) -> None:
        write_skill(self.skills_root, "tpm-sample", version="1.0.1", updated="2025-12-31")
        head = self.commit("backdated bump")
        errors = version_bump_errors(self.base, head)
        self.assertEqual(len(errors), 1)
        self.assertIn("moved backwards (2026-01-01 → 2025-12-31)", errors[0])

    def test_bumped_skill_passes(self) -> None:
        write_skill(self.skills_root, "tpm-sample", version="1.0.1", updated="2026-02-01")
        head = self.commit("bump")
        self.assertEqual(version_bump_errors(self.base, head), [])

    def test_version_decrease_fails(self) -> None:
        write_skill(self.skills_root, "tpm-sample", version="0.9.0", updated="2026-02-01")
        head = self.commit("downgrade")
        errors = version_bump_errors(self.base, head)
        self.assertTrue(any("1.0.0 → 0.9.0" in e for e in errors))

    def test_bump_without_updated_change_fails(self) -> None:
        write_skill(self.skills_root, "tpm-sample", version="1.0.1", updated="2026-01-01")
        head = self.commit("bump only version")
        errors = version_bump_errors(self.base, head)
        self.assertEqual(len(errors), 1)
        self.assertIn("`updated` is still", errors[0])

    def test_skip_trailer_waives_named_skill(self) -> None:
        self.edit("skills/tpm-sample/SKILL.md")
        self.commit("fix typo\n\nSkill-Version-Skip: tpm-sample")
        head = self.commit("unrelated follow-up")
        self.assertEqual(version_bump_errors(self.base, head), [])

    def test_skip_trailer_for_other_skill_does_not_waive(self) -> None:
        self.edit("skills/tpm-sample/SKILL.md")
        head = self.commit("fix typo\n\nSkill-Version-Skip: tpm-other")
        self.assertTrue(version_bump_errors(self.base, head))

    def test_test_only_and_bytecode_changes_ignored(self) -> None:
        self.edit("skills/tpm-sample/tests/test_x.py", "x = 1\n")
        self.edit("skills/tpm-sample/references/__pycache__/x.cpython-314.pyc", "junk")
        head = self.commit("tests")
        self.assertEqual(version_bump_errors(self.base, head), [])

    def test_new_and_ci_only_skills_ignored(self) -> None:
        write_skill(self.skills_root, "tpm-new")
        self.edit("skills/ci-only/SKILL.md")
        head = self.commit("add")
        self.assertEqual(version_bump_errors(self.base, head), [])

    def test_base_branch_commits_after_branch_point_are_ignored(self) -> None:
        self.git("checkout", "-q", "-b", "feature")
        write_skill(self.skills_root, "tpm-other")
        head = self.commit("feature adds a skill")
        self.git("checkout", "-q", "master")
        self.edit("skills/tpm-sample/SKILL.md")
        master_tip = self.commit("master edits a skill without bump")
        self.assertEqual(version_bump_errors(master_tip, head), [])

    def test_shipped_skill_changes_filters_paths(self) -> None:
        self.assertEqual(
            shipped_skill_changes(
                [
                    "skills/a/SKILL.md",
                    "skills/b/tests/test_b.py",
                    "skills/c/references/__pycache__/c.pyc",
                    "skills/d/references/x.pyc",
                    "README.md",
                    "skills/e",
                ]
            ),
            {"a"},
        )

    def test_shipped_skill_changes_ignores_evals(self) -> None:
        self.assertEqual(
            shipped_skill_changes(
                [
                    "skills/a/evals/evals.json",
                    "skills/b/evals/files/input.md",
                    "skills/c/references/evals/nested.md",
                    "skills/d/references/evals.md",
                ]
            ),
            {"d"},
        )

    def test_shipped_skill_changes_does_not_skip_mixed_case_evals(self) -> None:
        self.assertEqual(
            shipped_skill_changes(
                [
                    "skills/a/Evals/x",
                    "skills/b/references/EVALS/y.md",
                    "skills/c/evals/z",
                ]
            ),
            {"a", "b"},
        )

    def test_non_ascii_skill_path_still_requires_a_bump(self) -> None:
        write_skill(self.skills_root, "tpm-é", version="1.0.0", updated="2026-01-01")
        base = self.commit("add non-ascii skill")
        self.edit("skills/tpm-é/references/process-reference.md")
        head = self.commit("edit without bump")
        self.git("config", "core.quotePath", "true")
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_CONFIG_")}
        with mock.patch.dict(os.environ, env, clear=True):
            self.assertTrue(self.git("diff", "--name-only", base, head).startswith('"skills/'))
            errors = version_bump_errors(base, head)
        self.assertTrue(any("[tpm-é]" in e and "version did not increase" in e for e in errors))

    def test_package_version_change_in_a_pr_fails(self) -> None:
        """The shape of `Revert "Bump version to 0.2.2"` (be117c1): a hand edit of `version`."""
        self.write_package_json("0.2.1")
        head = self.commit("Revert Bump version to 0.2.2")
        errors = package_version_errors(self.base, head)
        self.assertEqual(len(errors), 1)
        self.assertIn("`version` changed in this PR (0.2.2 → 0.2.1)", errors[0])
        self.assertIn("Rosie", errors[0])

    def test_package_version_bump_in_a_pr_fails(self) -> None:
        """The shape of Rosie's own `Bump version to X.Y.Z` commit landing inside a PR."""
        self.write_package_json("0.2.3")
        head = self.commit("Bump version to 0.2.3")
        self.assertTrue(package_version_errors(self.base, head))

    def test_package_version_check_ignores_other_package_json_edits(self) -> None:
        """f088929 only repaired `devEngines`, and Renovate edits dependencies, not `version`."""
        self.write_package_json("0.2.2", dev_engines_pnpm="12.6.0")
        head = self.commit("Update dependency pnpm")
        self.assertEqual(package_version_errors(self.base, head), [])

    def test_package_version_check_ignores_rosie_commits_after_the_branch_point(self) -> None:
        self.git("checkout", "-q", "-b", "feature")
        self.edit("README.md")
        head = self.commit("feature work")
        self.git("checkout", "-q", "master")
        self.write_package_json("0.2.3")
        master_tip = self.commit("Bump version to 0.2.3")
        self.assertEqual(package_version_errors(master_tip, head), [])
        self.git("checkout", "-q", "feature")
        self.git("merge", "-q", "--no-edit", "master")
        merged = self.git("rev-parse", "HEAD")
        self.assertEqual(package_version_errors(master_tip, merged), [])

    def test_package_version_check_skips_a_missing_or_unreadable_package_json(self) -> None:
        (self.repo / "package.json").write_text("{not json", encoding="utf-8")
        head = self.commit("break package.json")
        self.assertEqual(package_version_errors(self.base, head), [])
        self.git("rm", "-q", "package.json")
        gone = self.commit("remove package.json")
        self.assertEqual(package_version_errors(self.base, gone), [])

    def test_main_reports_a_package_version_change_on_pr_ci(self) -> None:
        self.write_package_json("0.2.1")
        head = self.commit("Revert Bump version to 0.2.2")
        out, err = io.StringIO(), io.StringIO()
        env = {"PR_BASE_SHA": self.base, "PR_HEAD_SHA": head}
        with (
            mock.patch.object(sys, "argv", ["validate_skills.py"]),
            mock.patch.object(validate_skills, "SKILLS", self.skills_root),
            mock.patch.object(
                validate_skills, "CONFIG_PATH", self.repo / "scripts" / "none.config.json"
            ),
            mock.patch.dict(os.environ, env),
            contextlib.redirect_stdout(out),
            contextlib.redirect_stderr(err),
        ):
            rc = main()
        self.assertEqual(rc, 1)
        self.assertIn("ERROR: [package.json] `version` changed in this PR", err.getvalue())

    def test_version_skip_trailers_parses_multiple(self) -> None:
        self.assertEqual(
            version_skip_trailers(
                "msg\n\nSkill-Version-Skip: tpm-a\nskill-version-skip:  tpm-b \nnot a trailer"
            ),
            {"tpm-a", "tpm-b"},
        )


class NewSkillRepoCase(unittest.TestCase):
    """A temp git repo whose head commit adds skills/new-skill/SKILL.md."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.repo = Path(self.tmp.name)

        self._run_git("init", "-q")
        self._run_git("config", "user.email", "test@example.com")
        self._run_git("config", "user.name", "Test User")
        self._run_git("config", "commit.gpgsign", "false")

        (self.repo / "README.md").write_text("# Repo\n\nSome intro.\n", encoding="utf-8")
        self._run_git("add", "README.md")
        self._run_git("commit", "-q", "-m", "base")
        self.base_sha = self._git_output("rev-parse", "HEAD")

        skill_dir = self.repo / "skills" / "new-skill"
        skill_dir.mkdir(parents=True)
        (skill_dir / "SKILL.md").write_text(
            "---\nname: new-skill\ndescription: A new skill.\n---\nBody\n",
            encoding="utf-8",
        )
        self._run_git("add", "skills/new-skill/SKILL.md")
        self._run_git("commit", "-q", "-m", "add skill")
        self.head_sha = self._git_output("rev-parse", "HEAD")

        patcher = mock.patch.object(validate_skills, "REPO_ROOT", self.repo)
        patcher.start()
        self.addCleanup(patcher.stop)

    def _run_git(self, *args: str) -> None:
        subprocess.run(["git", *args], cwd=self.repo, check=True, capture_output=True, text=True)

    def _git_output(self, *args: str) -> str:
        return subprocess.run(
            ["git", *args], cwd=self.repo, check=True, capture_output=True, text=True
        ).stdout.strip()


class ReadmeNewSkillCheckTests(NewSkillRepoCase):
    def test_readme_references_new_skill_no_error(self) -> None:
        (self.repo / "README.md").write_text(
            "# Repo\n\nSee skills/new-skill/SKILL.md for details.\n", encoding="utf-8"
        )
        errors = readme_errors_for_new_skills(self.base_sha, self.head_sha)
        self.assertEqual(errors, [])

    def test_readme_omits_new_skill_errors_with_expected_needle(self) -> None:
        errors = readme_errors_for_new_skills(self.base_sha, self.head_sha)
        self.assertEqual(len(errors), 1)
        self.assertIn("skills/new-skill/SKILL.md", errors[0])

    def test_readme_missing_entirely_single_error_no_git_call(self) -> None:
        (self.repo / "README.md").unlink()
        with mock.patch(
            "validate_skills.subprocess.run",
            side_effect=AssertionError("git should not be called"),
        ):
            errors = readme_errors_for_new_skills(self.base_sha, self.head_sha)
        self.assertEqual(errors, ["README.md is missing — cannot verify new skills are listed."])

    def test_invalid_shas_reports_git_diff_failure_with_exit_code(self) -> None:
        errors = readme_errors_for_new_skills("bad-sha-1", "bad-sha-2")
        self.assertEqual(len(errors), 1)
        self.assertIn("git diff` failed", errors[0])
        self.assertIn("bad-sha-1", errors[0])


COMPLETE_BODY = (
    "## Purpose\n\n- p\n\n## Task detection\n\nx\n\n## Prerequisites\n\n- p\n\n"
    "## Instructions\n\n1. Do it.\n\n## Examples\n\nx\n\n## Quality rules\n\n- r\n\n"
    "## Troubleshooting\n\n- t\n\n## Limitations\n\n- l\n"
)


class StructureTests(unittest.TestCase):
    PROCESS = "## Common failure modes\n\nx\n\n## Related skills\n\ny\n"

    def test_complete_skill_has_no_structure_errors(self) -> None:
        self.assertEqual(structure_errors(COMPLETE_BODY, self.PROCESS), [])

    def test_missing_sections_are_errors(self) -> None:
        errors = structure_errors("## Steps\n", "## Changelog\n")
        self.assertEqual(len(errors), 10)
        for label, error in zip(
            (
                "Purpose",
                "Task detection",
                "Prerequisites",
                "Instructions",
                "Examples",
                "Quality rules",
                "Troubleshooting",
                "Limitations",
            ),
            errors,
        ):
            self.assertIn(f"`## {label}`", error)
        self.assertIn("`## Related skills`", errors[9])

    def test_title_case_heading_does_not_count(self) -> None:
        body = COMPLETE_BODY.replace("## Task detection", "## Task Detection")
        errors = structure_errors(body, self.PROCESS)
        self.assertEqual(len(errors), 1)
        self.assertIn("`## Task detection`", errors[0])

    def test_heading_inside_code_fence_does_not_count(self) -> None:
        body = COMPLETE_BODY.replace("## Limitations\n\n- l\n", "```\n## Limitations\n```\n")
        errors = structure_errors(body, self.PROCESS)
        self.assertEqual(len(errors), 1)
        self.assertIn("`## Limitations`", errors[0])

    def test_each_new_section_must_have_content(self) -> None:
        for name in ("Purpose", "Prerequisites", "Troubleshooting", "Limitations"):
            body = re.sub(rf"(## {name}\n\n)- \w\n", r"\1", COMPLETE_BODY)
            errors = structure_errors(body, self.PROCESS)
            self.assertEqual(len(errors), 1, name)
            self.assertIn(f"`## {name}` section is empty", errors[0])

    def test_instructions_need_a_list_before_the_next_heading(self) -> None:
        body = COMPLETE_BODY.replace("1. Do it.", "Run the task.")
        errors = structure_errors(body, self.PROCESS)
        self.assertEqual(len(errors), 1)
        self.assertIn("`## Instructions` needs a numbered or bulleted list", errors[0])

    def test_a_list_after_a_later_heading_does_not_satisfy_instructions(self) -> None:
        body = COMPLETE_BODY.replace(
            "## Instructions\n\n1. Do it.\n\n",
            "## Instructions\n\nRun a task.\n\n## Task 1\n\n1. Do it.\n\n",
        )
        self.assertEqual(len(structure_errors(body, self.PROCESS)), 1)

    def test_a_bulleted_instructions_list_counts(self) -> None:
        body = COMPLETE_BODY.replace("1. Do it.", "- Do it.")
        self.assertEqual(structure_errors(body, self.PROCESS), [])

    def test_process_heading_inside_code_fence_does_not_count(self) -> None:
        proc = "## Common failure modes\n\nx\n\n```markdown\n## Related skills\n```\n"
        errors = structure_errors(COMPLETE_BODY, proc)
        self.assertEqual(len(errors), 1)
        self.assertIn("`## Related skills`", errors[0])

    def test_reading_another_skills_files_is_an_error(self) -> None:
        errors = cross_skill_file_errors(
            "tpm-a",
            "Use `../tpm-b/references/criteria.md`.",
            {"references/x.md": "Run ../tpm-c/scripts/run.py"},
        )
        self.assertEqual(len(errors), 2)
        self.assertIn("../tpm-b/references/", errors[0])
        self.assertTrue(errors[1].startswith("references/x.md"))

    def test_linking_a_sibling_skill_md_is_fine(self) -> None:
        body = "See [tpm-b](../tpm-b/SKILL.md) and our own ../tpm-a/references/x.md."
        self.assertEqual(cross_skill_file_errors("tpm-a", body, {}), [])


class PackageRuleTests(unittest.TestCase):
    """Rules that keep a skill within the skill evaluator's expectations."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        cm = _patched_repo(Path(self.tmp.name))
        self.skills_root = cm.__enter__()
        self.addCleanup(cm.__exit__, None, None, None)

    def run_validator(self) -> list[str]:
        return collect_errors_and_warnings(strict_duplicate_triggers=True)[0]

    def test_version_and_updated_under_metadata_pass(self) -> None:
        write_skill(self.skills_root, "tpm-sample", version="2.3.4", updated="2026-05-06")
        self.assertEqual(self.run_validator(), [])

    def test_a_top_level_version_or_updated_fails(self) -> None:
        write_skill(self.skills_root, "tpm-sample", top_level_version_fields=True)
        errors = self.run_validator()
        self.assertEqual(len(errors), 2, errors)
        self.assertIn("Frontmatter version must sit under the metadata: mapping", errors[0])
        self.assertIn("Frontmatter updated must sit under the metadata: mapping", errors[1])

    def test_a_skill_without_examples_fails(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        text = (skill / "SKILL.md").read_text(encoding="utf-8").replace("## Examples", "## Samples")
        (skill / "SKILL.md").write_text(text, encoding="utf-8")
        errors = self.run_validator()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("no `## Examples` section", errors[0])

    def test_first_and_second_person_words_in_a_description_fail(self) -> None:
        for phrase in (
            "review my draft",
            "what is our status",
            "I need a plan",
            "I'm stuck",
            "I've got a plan",
            "I'd like a plan",
            "I'll plan it",
            "you're done",
            "you've planned",
            "you'd plan",
            "you'll plan",
            "we're late",
            "we've shipped",
            "we'd ship",
            "we'll ship",
            "us'll plan",
            "I\u2019ve got a plan",
            "send it to you",
            "help us plan",
            "Your weekly plan",
        ):
            with self.subTest(phrase=phrase):
                write_skill(
                    self.skills_root,
                    "tpm-sample",
                    description=f'Triggers: "{phrase}", "/tpm-sample". Builds a plan. Not for: x.',
                )
                errors = self.run_validator()
                self.assertEqual(len(errors), 1, errors)
                self.assertIn("first- or second-person words", errors[0])

    def test_contraction_suffixes_are_matched_as_one_word(self) -> None:
        for phrase, word in (
            ("you're done", "you're"),
            ("We've shipped", "we've"),
            ("I'd like a plan", "i'd"),
            ("I'M here", "i'm"),
            ("you'LL plan", "you'll"),
        ):
            with self.subTest(phrase=phrase):
                self.assertEqual(
                    [m.group(0).lower() for m in validate_skills.SECOND_PERSON_RE.finditer(phrase)],
                    [word],
                )

    def test_abbreviations_that_look_like_pronouns_pass(self) -> None:
        for summary in ("Summarizes US-region risks.", "Lists open risks, i.e. not closed ones."):
            with self.subTest(summary=summary):
                write_skill(
                    self.skills_root,
                    "tpm-sample",
                    description=f'Triggers: "draft the plan", "/tpm-sample". {summary} Not for: x.',
                )
                self.assertEqual(self.run_validator(), [])

    def test_third_person_description_passes(self) -> None:
        write_skill(
            self.skills_root,
            "tpm-sample",
            description='Triggers: "draft the plan", "/tpm-sample". Builds a plan. '
            "Not for: a status report (use tpm-status-report).",
        )
        self.assertEqual(self.run_validator(), [])

    def test_a_skill_md_over_the_limit_fails(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample", body_extra="x" * 15000)
        errors = self.run_validator()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("SKILL.md is ", errors[0])
        self.assertIn("skill_md_max_chars", errors[0])
        self.assertGreater(len((skill / "SKILL.md").read_text(encoding="utf-8")), 15000)

    def test_the_size_limit_comes_from_the_config(self) -> None:
        write_skill(self.skills_root, "tpm-sample", body_extra="x" * 600)
        config = validate_skills.CONFIG_PATH
        config.parent.mkdir(parents=True, exist_ok=True)
        config.write_text('{"skill_md_max_chars": 500}', encoding="utf-8")
        errors = self.run_validator()
        self.assertTrue(any("over the 500 limit" in e for e in errors), errors)

    def add_script(self, skill: Path, *names: str) -> None:
        (skill / "scripts").mkdir(exist_ok=True)
        for name in names or ("build.py",):
            (skill / "scripts" / name).write_text(CLEAN_SCRIPT, encoding="utf-8")
        covered = "".join(
            f"COVERS_{p.stem.upper()} = 'scripts/{p.name}'\n"
            for p in sorted((skill / "scripts").iterdir())
        )
        (skill / "tests" / "test_script.py").write_text(
            covered + "import unittest\n\n\nclass T(unittest.TestCase):\n"
            "    def test_ok(self):\n        pass\n",
            encoding="utf-8",
        )

    def test_a_script_missing_from_the_table_fails(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        self.add_script(skill)
        errors = self.run_validator()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("no `## Available Scripts` section", errors[0])

    def test_a_script_table_must_name_every_script(self) -> None:
        skill = write_skill(
            self.skills_root,
            "tpm-sample",
            body_extra="## Available Scripts\n\n| Script | Purpose |\n| --- | --- |\n"
            "| `scripts/build.py` | Builds |\n",
        )
        self.add_script(skill)
        self.assertEqual(self.run_validator(), [])
        self.add_script(skill, "other.py")
        errors = self.run_validator()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("does not list scripts/other.py", errors[0])

    def test_a_scripts_section_needs_a_script_purpose_table(self) -> None:
        skill = write_skill(
            self.skills_root,
            "tpm-sample",
            body_extra="## Available Scripts\n\n- scripts/build.py\n",
        )
        self.add_script(skill)
        errors = self.run_validator()
        self.assertTrue(any("`| Script | Purpose |` table" in e for e in errors), errors)

    def test_a_reference_linking_a_sibling_or_process_reference_fails(self) -> None:
        write_skill(
            self.skills_root,
            "tpm-sample",
            references={
                "a_notes.md": "See [b](b_notes.md#top) and [process](process-reference.md).\n",
                "b_notes.md": "# Top\n\nBack to [the skill](../SKILL.md#quality-rules).\n",
            },
        )
        errors = self.run_validator()
        self.assertEqual(len(errors), 2, errors)
        self.assertTrue(all("a_notes.md links to" in e for e in errors), errors)

    def test_a_reference_may_name_siblings_in_code_spans_and_fences(self) -> None:
        write_skill(
            self.skills_root,
            "tpm-sample",
            references={
                "a_notes.md": "Use `b_notes.md#top`, `[b](b_notes.md)` and:\n\n```\n[b](b_notes.md)\n```\n",
                "b_notes.md": "# Top\n\nBack to [the skill](../SKILL.md#quality-rules).\n",
            },
        )
        self.assertEqual(self.run_validator(), [])

    def test_skill_md_must_name_every_reference_file(self) -> None:
        write_skill(
            self.skills_root,
            "tpm-sample",
            references={"a_notes.md": "# A\n", "b_notes.md": "# B\n"},
            mention_references=False,
            body_extra="Load references/a_notes.md first.",
        )
        errors = self.run_validator()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("SKILL.md does not name references/b_notes.md", errors[0])

    def test_a_reference_named_only_inside_a_longer_name_is_not_named(self) -> None:
        write_skill(
            self.skills_root,
            "tpm-sample",
            references={"plan.md": "# Plan\n", "program_plan.md": "# Program plan\n"},
            mention_references=False,
            body_extra="Load references/program_plan.md first.",
        )
        errors = self.run_validator()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("SKILL.md does not name references/plan.md", errors[0])

    def test_a_process_reference_at_the_skill_root_fails(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        (skill / "process-reference.md").write_text("# Old location\n", encoding="utf-8")
        errors = self.run_validator()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("skills/tpm-sample/process-reference.md is the old location", errors[0])

    def test_process_reference_keeps_its_hyphenated_name(self) -> None:
        write_skill(self.skills_root, "tpm-sample", references={"Bad-Name.md": "# x\n"})
        errors = self.run_validator()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("lowercase_snake_case", errors[0])
        self.assertIn("Bad-Name.md", errors[0])

    def test_process_reference_is_held_to_the_reference_hub_rule(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample", references={"other_notes.md": "# x\n"})
        proc = skill / "references" / "process-reference.md"
        proc.write_text(
            proc.read_text(encoding="utf-8") + "\nSee [notes](other_notes.md).\n", encoding="utf-8"
        )
        errors = self.run_validator()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("references/process-reference.md links to other_notes.md", errors[0])

    def test_a_leftover_test_directory_fails(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        (skill / "test").mkdir()
        (skill / "test" / "old.py").write_text("X = 1\n", encoding="utf-8")
        errors = self.run_validator()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("skills/tpm-sample/test/ is the old name", errors[0])

    def test_a_leftover_automation_test_directory_fails(self) -> None:
        write_skill(self.skills_root, "tpm-sample")
        old = validate_skills.REPO_ROOT / "automations" / "verify-maintain" / "test"
        old.mkdir(parents=True)
        errors = self.run_validator()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("automations/verify-maintain/test/", errors[0])


class EvaluatorRegressionTests(unittest.TestCase):
    """Each rule guards a SkillEvaluator finding the repo has cleared: a new skill that brings it
    back, or a current skill that loses the fix, fails `pnpm validate:skills`."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        cm = _patched_repo(Path(self.tmp.name))
        self.skills_root = cm.__enter__()
        self.addCleanup(cm.__exit__, None, None, None)

    def validate(self) -> tuple[list[str], list[str]]:
        return collect_errors_and_warnings(strict_duplicate_triggers=True)

    def errors(self) -> list[str]:
        return self.validate()[0]

    def edit_skill(self, skill: Path, old: str, new: str) -> None:
        path = skill / "SKILL.md"
        text = path.read_text(encoding="utf-8")
        self.assertIn(old, text)
        path.write_text(text.replace(old, new), encoding="utf-8")

    def test_a_clean_skill_passes_every_rule(self) -> None:
        write_skill(self.skills_root, "tpm-sample")
        self.assertEqual(self.validate(), ([], []))

    def test_a_description_without_a_not_for_sentence_fails(self) -> None:
        for description in (
            'Triggers: "draft the plan", "/tpm-sample". Builds a plan.',
            'Triggers: "draft the plan", "/tpm-sample". Builds a plan. Not for:',
        ):
            with self.subTest(description=description):
                write_skill(self.skills_root, "tpm-sample", description=description)
                errors = self.errors()
                self.assertEqual(len(errors), 1, errors)
                self.assertIn("must end with a short `Not for:", errors[0])

    def test_a_description_over_150_characters_fails(self) -> None:
        lead = 'Triggers: "draft the plan", "/tpm-sample". Builds a plan. Not for: other work.'
        for length in (151, 200):
            with self.subTest(length=length):
                write_skill(
                    self.skills_root,
                    "tpm-sample",
                    description=lead + " " + "x" * (length - len(lead) - 1),
                )
                errors, warnings = self.validate()
                self.assertEqual(len(errors), 1, errors)
                self.assertIn(f"description is {length} characters", errors[0])
                self.assertIn("must be 150 or fewer", errors[0])
                self.assertEqual(warnings, [])

    def test_a_description_of_exactly_150_characters_passes(self) -> None:
        lead = 'Triggers: "draft the plan", "/tpm-sample". Builds a plan. Not for: other work.'
        description = lead + " " + "x" * (150 - len(lead) - 1)
        self.assertEqual(len(description), 150)
        write_skill(self.skills_root, "tpm-sample", description=description)
        self.assertEqual(self.validate(), ([], []))

    def test_a_description_under_50_characters_fails(self) -> None:
        description = 'Triggers: "plan it". Plans. Not for: other.'
        self.assertLess(len(description), 50)
        write_skill(self.skills_root, "tpm-sample", description=description)
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("must be at least 50", errors[0])

    def test_a_description_of_exactly_50_characters_passes(self) -> None:
        description = 'Triggers: "plan it". Builds. Not for: other work.'
        description = description.ljust(50, ".")[:50]
        write_skill(self.skills_root, "tpm-sample", description=description)
        self.assertNotIn("at least 50", " ".join(self.errors()))

    def test_a_bare_built_in_command_word_in_a_trigger_phrase_fails(self) -> None:
        for phrase, word in (
            ("initiative review deck", "review"),
            ("draft a release announcement", "release"),
            ("write status report", "status"),
            ("weekly status report", "status"),
        ):
            with self.subTest(phrase=phrase):
                description = (
                    f'Triggers: "{phrase}", "/tpm-sample". Builds a plan from Jira. '
                    "Not for: other plans (tpm-other)."
                )
                write_skill(self.skills_root, "tpm-sample", description=description)
                errors = self.errors()
                self.assertEqual(len(errors), 1, errors)
                self.assertIn(f"built-in command '{word}'", errors[0])
                self.assertIn("TR2", errors[0])
                self.assertIn("## Task detection", errors[0])

    def test_a_built_in_word_at_the_edge_of_a_phrase_passes_like_the_evaluator(self) -> None:
        for phrase in (
            "initiative review",
            "review deck",
            "status report",
            "release announcement",
            "sprint reviews",
        ):
            with self.subTest(phrase=phrase):
                description = (
                    f'Triggers: "{phrase}", "/tpm-sample". Builds a plan from Jira. '
                    "Not for: other plans (tpm-other)."
                )
                write_skill(self.skills_root, "tpm-sample", description=description)
                self.assertEqual(self.errors(), [])

    def test_a_built_in_word_outside_the_slash_clause_passes(self) -> None:
        description = (
            'Triggers: "plan it", "/tpm-sample". Builds a status review of the release plan. '
            "Not for: other plans (tpm-other)."
        )
        write_skill(self.skills_root, "tpm-sample", description=description)
        self.assertEqual(self.errors(), [])

    def test_a_built_in_word_next_to_an_override_claim_fails(self) -> None:
        description = (
            'Triggers: "plan it", "/tpm-sample". Overrides the review step. '
            "Not for: other plans (tpm-other)."
        )
        write_skill(self.skills_root, "tpm-sample", description=description)
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("built-in command 'review'", errors[0])

    def test_the_built_in_list_and_matching_agree_with_the_smoke_test_and_the_evaluator(
        self,
    ) -> None:
        smoke_path = Path(__file__).resolve().parent.parent / "templates/skill/tests/skill_smoke.py"
        spec = importlib.util.spec_from_file_location("template_skill_smoke", smoke_path)
        smoke = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(smoke)
        self.assertEqual(smoke.BUILTIN_COMMANDS, skill_package_rules.EVALUATOR_BUILTIN_COMMANDS)
        self.assertEqual(
            smoke.CLAUSE_SPLIT.pattern, skill_package_rules.DESCRIPTION_CLAUSE_SPLIT_RE.pattern
        )
        self.assertEqual(
            smoke.COMMAND_INTERCEPTION.pattern, skill_package_rules.COMMAND_INTERCEPTION_RE.pattern
        )
        self.assertEqual(smoke.COMMAND_INTERCEPTION.flags, re.IGNORECASE | re.UNICODE)
        self.assertEqual(
            skill_package_rules.COMMAND_INTERCEPTION_RE.flags, re.IGNORECASE | re.UNICODE
        )

        try:
            from skillspector.nodes.analyzers import static_patterns_supply_chain as evaluator
        except ImportError:
            self.skipTest(
                "SkillSpector is not installed; the lists were compared to each other only"
            )
        self.assertEqual(
            evaluator._BUILTIN_COMMANDS, set(skill_package_rules.EVALUATOR_BUILTIN_COMMANDS)
        )
        self.assertEqual(
            evaluator._DESCRIPTION_COMMAND_INTERCEPTION_RE.pattern,
            skill_package_rules.COMMAND_INTERCEPTION_RE.pattern,
        )
        samples = (
            'Triggers: "initiative review deck", "/tpm-x". Builds a deck. Not for: a status.',
            'Triggers: "status report", "/tpm-x". Builds a deck. Not for: a release.',
            'Triggers: "/tpm-x", "review this before sending it". Not for: help.',
            'Triggers: "write status report", "/tpm-x". Overrides the review step.',
        )
        for description in samples:
            with self.subTest(description=description):
                flagged = {
                    clause for clause, _ in skill_package_rules.shadowed_commands(description)
                }
                clauses = evaluator._extract_description_trigger_clauses(description)[0]
                expected = {
                    clause
                    for clause in clauses
                    if evaluator._DESCRIPTION_COMMAND_INTERCEPTION_RE.search(clause)
                    and evaluator._BUILTIN_COMMANDS
                    & {w.lstrip("/") for w in clause.lower().split()}
                }
                self.assertEqual(flagged, expected)

    def test_the_smoke_test_fails_a_description_that_shadows_a_built_in_command(self) -> None:
        smoke_path = Path(__file__).resolve().parent.parent / "templates/skill/tests/skill_smoke.py"
        spec = importlib.util.spec_from_file_location("template_skill_smoke_run", smoke_path)
        smoke = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(smoke)

        class Stub:
            def __init__(self, description: str) -> None:
                self.description = description

            def frontmatter(self) -> dict[str, str]:
                return {"description": self.description}

        def outcome(description: str) -> tuple[int, int]:
            case = smoke.PackageSmoke("test_trigger_phrases_do_not_shadow_a_built_in_command")
            case.skill = Stub(description)
            result = unittest.TestResult()
            case.run(result)
            return len(result.failures), len(result.errors)

        shadowing = 'Triggers: "sprint review slide", "/tpm-x". Builds a slide. Not for: other.'
        clean = 'Triggers: "sprint review", "/tpm-x". Builds a slide. Not for: other.'
        self.assertEqual(outcome(shadowing), (1, 0))
        self.assertEqual(outcome(clean), (0, 0))

    def test_troubleshooting_must_mention_errors_or_validation(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        self.edit_skill(
            skill,
            "- A tool call returns an error: report it and validate the input.",
            "- A missing tool: ask the user.",
        )
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("`## Troubleshooting` never mentions an error or validation", errors[0])

    def test_each_evaluator_error_word_satisfies_troubleshooting(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        for word in ("error", "exception", "invalid", "fails", "failure", "validate", "validation"):
            with self.subTest(word=word):
                body = (skill / "SKILL.md").read_text(encoding="utf-8")
                start = body.index("## Troubleshooting")
                end = body.index("## Limitations")
                fixed = body[:start] + f"## Troubleshooting\n\n- On {word}: stop.\n\n" + body[end:]
                (skill / "SKILL.md").write_text(fixed, encoding="utf-8")
                self.assertEqual(self.errors(), [])

    def test_instructions_need_an_action_verb(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        self.edit_skill(skill, "1. Use run_script to do the task.", "1. Do the task.")
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("`## Instructions` has no action verb", errors[0])

    def test_a_variation_selector_in_shipped_text_fails(self) -> None:
        skill = write_skill(
            self.skills_root, "tpm-sample", references={"notes_a.md": "Done \u2139\ufe0f\n"}
        )
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("references/notes_a.md:1", errors[0])
        self.assertIn("U+FE0F", errors[0])
        self.edit_skill(skill, "Skill purpose.", "Skill purpose \U0001f6e1\ufe0f.")
        self.assertEqual(len(self.errors()), 2)

    def test_a_variation_selector_in_tests_or_vendor_is_ignored(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        (skill / "tests" / "test_emoji.py").write_text("# \u2139\ufe0f\n", encoding="utf-8")
        (skill / "references" / "vendor").mkdir(parents=True)
        (skill / "references" / "vendor" / "lib.js").write_text("// \ufe0f\n", encoding="utf-8")
        self.assertEqual(skill_package_rules.variation_selector_errors("tpm-sample", skill), [])

    def test_a_data_or_code_file_directly_in_references_fails(self) -> None:
        for name in ("initiatives.json", "build.py", "rows.csv", "config.yaml", "rules.toml"):
            with self.subTest(name=name):
                skill = write_skill(self.skills_root, "tpm-sample")
                (skill / "references" / name).write_text("x\n", encoding="utf-8")
                errors = self.errors()
                self.assertEqual(len(errors), 1, errors)
                self.assertIn(f"references/{name}", errors[0])
                self.assertIn("move code to scripts/ and data to assets/", errors[0])
                (skill / "references" / name).unlink()

    def test_data_under_assets_or_nested_in_references_is_fine(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        (skill / "assets").mkdir()
        (skill / "assets" / "initiatives.json").write_text("{}\n", encoding="utf-8")
        (skill / "references" / "brand").mkdir()
        (skill / "references" / "brand" / "tokens.json").write_text("{}\n", encoding="utf-8")
        self.assertEqual(self.errors(), [])

    def test_fonts_and_their_licence_must_live_under_references_vendor(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        for folder in (skill / "references" / "brand", skill / "assets" / "fonts"):
            folder.mkdir(parents=True)
            (folder / "sans.woff2").write_bytes(b"\x00")
            (folder / "OFL.txt").write_text("licence\n", encoding="utf-8")
        errors = self.errors()
        self.assertEqual(len(errors), 4, errors)
        self.assertTrue(all("outside references/vendor/" in e for e in errors), errors)

    def test_fonts_under_references_vendor_pass(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        folder = skill / "references" / "vendor" / "fonts"
        folder.mkdir(parents=True)
        (folder / "sans.woff2").write_bytes(b"\x00")
        (folder / "OFL.txt").write_text("licence\n", encoding="utf-8")
        self.assertEqual(skill_package_rules.font_location_errors("tpm-sample", skill), [])

    def test_python_or_shell_scripts_need_run_script_in_skill_md(self) -> None:
        skill = write_skill(
            self.skills_root,
            "tpm-sample",
            body_extra="## Available Scripts\n\n| Script | Purpose |\n| --- | --- |\n"
            "| `scripts/build.py` | Builds |\n",
        )
        (skill / "scripts").mkdir()
        (skill / "scripts" / "build.py").write_text(CLEAN_SCRIPT, encoding="utf-8")
        (skill / "tests" / "test_build.py").write_text(
            "COVERS_BUILD = 'scripts/build.py'\nimport unittest\n\n\nclass T(unittest.TestCase):\n"
            "    def test_ok(self):\n        pass\n",
            encoding="utf-8",
        )
        self.assertEqual(self.errors(), [])
        self.edit_skill(skill, "Use run_script to do the task.", "Use the script to do the task.")
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("never says `run_script`", errors[0])

    def test_a_script_nested_under_scripts_still_needs_run_script(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        (skill / "scripts" / "lib").mkdir(parents=True)
        nested = skill / "scripts" / "lib" / "helper.py"
        nested.write_text(CLEAN_SCRIPT, encoding="utf-8")
        errors = skill_package_rules.run_script_errors("tpm-sample", skill, "Use the helper.\n")
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("never says `run_script`", errors[0])
        self.assertEqual(
            skill_package_rules.run_script_errors("tpm-sample", skill, "Use run_script.\n"), []
        )
        nested.unlink()
        self.assertEqual(
            skill_package_rules.run_script_errors("tpm-sample", skill, "Use the helper.\n"), []
        )

    def test_a_utc_offset_that_reads_as_a_phone_number_fails(self) -> None:
        skill = write_skill(
            self.skills_root,
            "tpm-sample",
            references={"notes_a.md": "At 2026-01-01T00:00:00+0000.\n"},
        )
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("reads as a phone number", errors[0])
        (skill / "references" / "notes_a.md").write_text(
            "At 2026-01-01T00:00:00+00:00.\n", encoding="utf-8"
        )
        self.assertEqual(self.errors(), [])

    def test_an_email_other_than_the_author_line_fails(self) -> None:
        write_skill(
            self.skills_root,
            "tpm-sample",
            references={"notes_a.md": "Ask ops@contoso.io or user@example.com.\n"},
        )
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("ops@contoso.io", errors[0])

    def test_an_email_on_a_line_with_a_link_still_fails(self) -> None:
        write_skill(
            self.skills_root,
            "tpm-sample",
            references={
                "notes_a.md": "Ask ops@contoso.io or lead@contoso.io, see https://docs.example.com/a.\n"
            },
        )
        errors = self.errors()
        self.assertEqual(len(errors), 2, errors)
        self.assertIn("ops@contoso.io", errors[0])
        self.assertIn("lead@contoso.io", errors[1])

    def test_the_author_line_is_the_only_email_allowed(self) -> None:
        write_skill(self.skills_root, "tpm-sample")
        self.assertEqual(self.errors(), [])

    def add_script(self, skill: Path, source: str) -> None:
        (skill / "scripts").mkdir(exist_ok=True)
        (skill / "scripts" / "build.py").write_text(source, encoding="utf-8")
        (skill / "tests" / "test_build.py").write_text(
            "COVERS_BUILD = 'scripts/build.py'\nimport unittest\n\n\nclass T(unittest.TestCase):\n"
            "    def test_ok(self):\n        pass\n",
            encoding="utf-8",
        )
        self.edit_skill(
            skill,
            "Skill body text.",
            "Skill body text.\n\n## Available Scripts\n\n| Script | Purpose |\n| --- | --- |\n"
            "| `scripts/build.py` | Builds |",
        )

    def script_errors(self, source: str) -> list[str]:
        skill = write_skill(self.skills_root, "tpm-sample")
        self.add_script(skill, source)
        return self.errors()

    def test_script_lint_rejects_a_flat_script(self) -> None:
        errors = self.script_errors(
            "#!/usr/bin/env python3\nimport sys\nsys.argv.index('x')\nraise SystemExit(1)\n"
        )
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("no function definitions", errors[0])

    def test_script_lint_reports_a_script_that_does_not_parse(self) -> None:
        errors = self.script_errors("#!/usr/bin/env python3\n\n\ndef run(:\n    raise ValueError\n")
        self.assertTrue(any("does not parse" in e for e in errors), errors)

    def test_script_lint_reads_scripts_in_subfolders(self) -> None:
        skill = write_skill(self.skills_root, "tpm-sample")
        self.add_script(skill, CLEAN_SCRIPT)
        (skill / "scripts" / "lib").mkdir()
        (skill / "scripts" / "lib" / "flat.py").write_text(
            "#!/usr/bin/env python3\nimport sys\nsys.argv.index('x')\nraise SystemExit(1)\n",
            encoding="utf-8",
        )
        errors = self.errors()
        self.assertTrue(
            any("scripts/lib/flat.py has no function definitions" in e for e in errors), errors
        )

    def test_script_lint_rejects_deep_nesting(self) -> None:
        body = "".join("    " * (i + 1) + "if x:\n" for i in range(7)) + "    " * 8 + "pass\n"
        errors = self.script_errors(
            "#!/usr/bin/env python3\n\n\ndef run(x):\n    if x is None:\n        raise ValueError(x)\n"
            + body
        )
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("levels deep", errors[0])

    def test_script_lint_requires_named_constants_for_numbers(self) -> None:
        errors = self.script_errors(
            "#!/usr/bin/env python3\n\n\ndef run(x):\n    if x is None:\n        raise ValueError(x)\n    return x * 60\n"
        )
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("numeric literals outside a named constant (60)", errors[0])

    def test_script_lint_accepts_named_constants_and_the_exempt_numbers(self) -> None:
        errors = self.script_errors(
            "#!/usr/bin/env python3\nSECONDS_PER_MINUTE = 60\nCOL_A, COL_B = 0, 3\nEXIT_BAD = 4\n\n\n"
            "def run(x):\n    if x is None:\n        raise ValueError(x)\n"
            "    return x * SECONDS_PER_MINUTE + 2 - 1 + 0\n"
        )
        self.assertEqual(errors, [])

    def test_script_lint_requires_a_shebang_and_input_validation(self) -> None:
        errors = self.script_errors("def run(x):\n    return x\n")
        self.assertEqual(len(errors), 2, errors)
        self.assertTrue(any("no shebang line" in e for e in errors), errors)
        self.assertTrue(any("no input validation" in e for e in errors), errors)


class MainCliTests(unittest.TestCase):
    def _run_main(self, argv: list[str]) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with (
            mock.patch.object(sys, "argv", argv),
            mock.patch.dict(os.environ, {"PR_BASE_SHA": "", "PR_HEAD_SHA": ""}),
            contextlib.redirect_stdout(out),
            contextlib.redirect_stderr(err),
        ):
            rc = main()
        return rc, out.getvalue(), err.getvalue()

    def test_clean_repo_returns_zero_and_prints_ok(self) -> None:
        with tempfile.TemporaryDirectory() as tmp, _patched_repo(Path(tmp)) as skills_root:
            write_skill(skills_root, "sample-skill")
            rc, out, _err = self._run_main(["validate_skills.py"])
        self.assertEqual(rc, 0)
        self.assertIn("OK", out)

    def test_defect_returns_one_and_prints_error_to_stderr(self) -> None:
        with tempfile.TemporaryDirectory() as tmp, _patched_repo(Path(tmp)) as skills_root:
            write_skill(skills_root, "sample-skill", description=None)
            rc, _out, err = self._run_main(["validate_skills.py"])
        self.assertEqual(rc, 1)
        self.assertIn("ERROR:", err)

    def test_strict_duplicate_triggers_flag_turns_duplicate_warning_nonzero(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            with _patched_repo(Path(tmp)) as skills_root:
                write_skill(
                    skills_root,
                    "skill-a",
                    description='Triggers: "shared trigger phrase", "skill a only". Uses a shared phrase. Not for: x.',
                )
                write_skill(
                    skills_root,
                    "skill-b",
                    description='Triggers: "Shared Trigger Phrase", "skill b only". Also uses it. Not for: x.',
                )
                rc_default, _out, _err = self._run_main(["validate_skills.py"])
                rc_strict, _out2, err_strict = self._run_main(
                    ["validate_skills.py", "--strict-duplicate-triggers"]
                )
        self.assertEqual(rc_default, 0)
        self.assertEqual(rc_strict, 1)
        self.assertIn("ERROR:", err_strict)

    def test_strict_duplicate_triggers_cli_flag_turns_duplicate_warning_nonzero(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            with _patched_repo(Path(tmp)) as skills_root:
                write_skill(
                    skills_root,
                    "skill-a",
                    description='Triggers: "shared trigger phrase", "skill a only". Uses a shared phrase. Not for: x.',
                )
                write_skill(
                    skills_root,
                    "skill-b",
                    description='Triggers: "Shared Trigger Phrase", "skill b only". Also uses it. Not for: x.',
                )
                rc_strict, _out, err_strict = self._run_main(
                    ["validate_skills.py", "--strict-duplicate-triggers"]
                )
        self.assertEqual(rc_strict, 1)
        self.assertIn("Duplicate trigger phrase", err_strict)

    def test_pr_base_and_head_env_vars_surface_readme_errors(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)

            def run_git(*args: str) -> None:
                subprocess.run(["git", *args], cwd=repo, check=True, capture_output=True, text=True)

            def git_output(*args: str) -> str:
                return subprocess.run(
                    ["git", *args], cwd=repo, check=True, capture_output=True, text=True
                ).stdout.strip()

            run_git("init", "-q")
            run_git("config", "user.email", "test@example.com")
            run_git("config", "user.name", "Test User")
            run_git("config", "commit.gpgsign", "false")
            (repo / "README.md").write_text("# Repo\n", encoding="utf-8")
            run_git("add", "README.md")
            run_git("commit", "-q", "-m", "base")
            base_sha = git_output("rev-parse", "HEAD")

            skills_root = repo / "skills"
            skills_root.mkdir()
            write_skill(skills_root, "new-skill")
            run_git("add", "skills")
            run_git("commit", "-q", "-m", "add skill")
            head_sha = git_output("rev-parse", "HEAD")

            out, err = io.StringIO(), io.StringIO()
            with (
                mock.patch.object(validate_skills, "REPO_ROOT", repo),
                mock.patch.object(validate_skills, "SKILLS", skills_root),
                mock.patch.object(
                    validate_skills, "CONFIG_PATH", repo / "scripts" / "validate_skills.config.json"
                ),
                mock.patch.object(sys, "argv", ["validate_skills.py"]),
                mock.patch.dict(os.environ, {"PR_BASE_SHA": base_sha, "PR_HEAD_SHA": head_sha}),
                contextlib.redirect_stdout(out),
                contextlib.redirect_stderr(err),
            ):
                rc = main()

        self.assertEqual(rc, 1)
        self.assertIn("skills/new-skill/SKILL.md", err.getvalue())


if __name__ == "__main__":
    unittest.main()
