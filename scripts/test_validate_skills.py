#!/usr/bin/env python3
"""Unit tests for validate_skills helpers."""

from __future__ import annotations

import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import validate_skills
from validate_skills import (
    collect_errors_and_warnings,
    discover_skills_with_process,
    load_shared_asset_manifest,
    load_validate_config,
    main,
    process_links_skill,
    readme_errors_for_new_skills,
    skill_body_links_process,
    split_frontmatter,
    validate_relative_markdown_links,
)
from validate_skills import _parse_simple_frontmatter, _split_frontmatter_raw


def _write_shared_assets_manifest(
    repo_root: Path,
    *,
    canonical: Path,
    copies: tuple[Path, ...],
    canonical_bytes: str = "/* test stub */\n",
) -> None:
    manifest_path = repo_root / "scripts" / "shared_assets.manifest.json"
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(
        json.dumps({"canonical": str(canonical), "copies": [str(p) for p in copies]}),
        encoding="utf-8",
    )
    canonical_path = repo_root / canonical
    canonical_path.parent.mkdir(parents=True, exist_ok=True)
    if not canonical_path.is_file():
        canonical_path.write_text(canonical_bytes, encoding="utf-8")


@contextlib.contextmanager
def _patched_repo(
    tmp_path: Path,
    *,
    shared_asset_canonical: Path | None = None,
    shared_asset_copies: tuple[Path, ...] | None = None,
):
    """Patch validate_skills' module-level Path globals onto an isolated tmp tree."""
    tmp_path = tmp_path.resolve()
    skills_root = tmp_path / "skills"
    skills_root.mkdir(parents=True, exist_ok=True)
    config_path = tmp_path / "scripts" / "validate_skills.config.json"
    canonical = shared_asset_canonical or Path("shared/assets/tpm_html_theme.css")
    copies = shared_asset_copies if shared_asset_copies is not None else ()
    _write_shared_assets_manifest(tmp_path, canonical=canonical, copies=copies)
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
    description: str | None = "A sufficiently descriptive skill summary for tests.",
    include_name: bool = True,
    name_override: str | None = None,
    version: str | None = "1.0.0",
    updated: str | None = "2026-01-01",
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
) -> Path:
    """Write a minimal (optionally defective) skill package for tests."""
    skill_dir = skills_root / (dir_name or name)
    skill_dir.mkdir(parents=True, exist_ok=True)

    fm_lines = ["---"]
    if include_name:
        fm_lines.append(f"name: {name_override if name_override is not None else name}")
    if description is not None:
        fm_lines.append(f"description: {description}")
    if version is not None:
        fm_lines.append(f"version: {version}")
    if updated is not None:
        fm_lines.append(f"updated: {updated}")
    if include_author:
        fm_lines.append("author: TPM Skills Repository")
    if include_tags:
        fm_lines.append("tags: [tpm, test]")
    if extra_frontmatter:
        fm_lines.append(extra_frontmatter)
    fm_lines.append("---")

    body_parts = ["", "Skill body text."]
    if references is not None:
        refs_dir = skill_dir / "references"
        refs_dir.mkdir(parents=True, exist_ok=True)
        for filename, content in references.items():
            (refs_dir / filename).write_text(content, encoding="utf-8")
        if mention_references:
            body_parts.append("See references/ for supporting material.")
    if reference_link_in_body:
        body_parts.append(f"See {reference_link_in_body} for details.")
    if with_process_reference and body_links_process:
        body_parts.append("See process-reference.md for the full process.")
    if body_extra:
        body_parts.append(body_extra)

    skill_md = "\n".join(fm_lines) + "\n" + "\n".join(body_parts) + "\n"
    (skill_dir / "SKILL.md").write_text(skill_md, encoding="utf-8")

    if no_process_reference_marker:
        (skill_dir / ".no-process-reference").touch()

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
            proc_lines.append("See [SKILL.md](./SKILL.md) for the skill definition.")
        else:
            proc_lines.append("No link back here.")
        if include_changelog and resolved_process_version is not None:
            proc_lines.extend(
                [
                    "",
                    "## Changelog",
                    "",
                    "| Version | Date | Author | Changes |",
                    "| ------- | ---- | ------ | ------- |",
                    f"| {resolved_process_version} | 2026-01-01 | — | Test fixture |",
                ]
            )
        if process_extra:
            proc_lines.extend(["", process_extra])
        (skill_dir / "process-reference.md").write_text(
            "\n".join(proc_lines), encoding="utf-8"
        )

    return skill_dir


class ConfigTests(unittest.TestCase):
    def test_defaults_when_no_config_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            missing = Path(tmp) / "does-not-exist.json"
            with mock.patch.object(validate_skills, "CONFIG_PATH", missing):
                cfg = load_validate_config()
        self.assertEqual(cfg["cursor_description_max"], 1024)
        self.assertEqual(cfg["duplicate_quote_min_length"], 8)
        self.assertEqual(cfg["_frontmatter_skip"], validate_skills._DEFAULT_SKIP)

    def test_merges_partial_overrides(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "cfg.json"
            path.write_text('{"cursor_description_max": 500}', encoding="utf-8")
            with mock.patch.object(validate_skills, "CONFIG_PATH", path):
                cfg = load_validate_config()
        self.assertEqual(cfg["cursor_description_max"], 500)
        self.assertEqual(cfg["duplicate_quote_min_length"], 8)

    def test_ignores_unknown_and_underscore_keys(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "cfg.json"
            path.write_text(
                '{"unknown_key": 1, "_comment": "note"}', encoding="utf-8"
            )
            with mock.patch.object(validate_skills, "CONFIG_PATH", path):
                cfg = load_validate_config()
        self.assertNotIn("unknown_key", cfg)
        self.assertNotIn("_comment", cfg)
        self.assertEqual(cfg["cursor_description_max"], 1024)

    def test_non_list_extra_skip_keys_falls_back_to_default(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "cfg.json"
            path.write_text(
                '{"extra_frontmatter_skip_keys": "not-a-list"}', encoding="utf-8"
            )
            with mock.patch.object(validate_skills, "CONFIG_PATH", path):
                cfg = load_validate_config()
        self.assertEqual(cfg["extra_frontmatter_skip_keys"], [])
        self.assertEqual(cfg["_frontmatter_skip"], validate_skills._DEFAULT_SKIP)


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

    def test_parse_simple_frontmatter_plain_description(self) -> None:
        out = _parse_simple_frontmatter('description: "Hello world"', frozenset())
        self.assertEqual(out["description"], "Hello world")

    def test_parse_simple_frontmatter_folded_block_gt_dash(self) -> None:
        fm_text = "description: >-\n  Line one\n  line two"
        out = _parse_simple_frontmatter(fm_text, frozenset())
        self.assertEqual(out["description"], "Line one line two")

    def test_parse_simple_frontmatter_literal_block_pipe(self) -> None:
        fm_text = "description: |\n  Line one\n  line two"
        out = _parse_simple_frontmatter(fm_text, frozenset())
        self.assertEqual(out["description"], "Line one\nline two")

    def test_parse_simple_frontmatter_skips_comments_and_blank_lines(self) -> None:
        fm_text = "# a comment\n\nname: sample\n"
        out = _parse_simple_frontmatter(fm_text, frozenset())
        self.assertEqual(out, {"name": "sample"})

    def test_parse_simple_frontmatter_respects_skip_keys(self) -> None:
        fm_text = "tags: foo\nname: bar"
        out = _parse_simple_frontmatter(fm_text, frozenset({"tags"}))
        self.assertEqual(out, {"name": "bar"})

    def test_parse_simple_frontmatter_captures_version(self) -> None:
        out = _parse_simple_frontmatter("version: 1.2.3", frozenset())
        self.assertEqual(out["version"], "1.2.3")

    def test_split_frontmatter_returns_none_fm_without_delimiter(self) -> None:
        fm, body = split_frontmatter("no frontmatter here", frozenset())
        self.assertIsNone(fm)
        self.assertEqual(body, "no frontmatter here")


class LinkHelperTests(unittest.TestCase):
    def test_skill_body_links_process_both_needles(self) -> None:
        self.assertTrue(skill_body_links_process("See process-reference.md"))
        self.assertTrue(skill_body_links_process("See ./process-reference.md"))

    def test_skill_body_links_process_absent(self) -> None:
        self.assertFalse(skill_body_links_process("No mention here."))

    def test_process_links_skill_self_link(self) -> None:
        self.assertTrue(process_links_skill("See [here](SKILL.md)."))

    def test_process_links_skill_dot_self_link(self) -> None:
        self.assertTrue(process_links_skill("See [here](./SKILL.md)."))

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
            (skill_dir / "SKILL.md").write_text(
                "[link](other.md)", encoding="utf-8"
            )
            errors: list[str] = []
            with mock.patch.object(validate_skills, "REPO_ROOT", repo_root), mock.patch.object(
                validate_skills, "SKILLS", skills_root
            ):
                validate_relative_markdown_links("sample", errors)
        self.assertEqual(errors, [])

    def test_missing_target_file_errors(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo_root = Path(tmp).resolve()
            skills_root = repo_root / "skills"
            skill_dir = skills_root / "sample"
            skill_dir.mkdir(parents=True)
            (skill_dir / "SKILL.md").write_text(
                "[link](missing.md)", encoding="utf-8"
            )
            errors: list[str] = []
            with mock.patch.object(validate_skills, "REPO_ROOT", repo_root), mock.patch.object(
                validate_skills, "SKILLS", skills_root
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
            (skill_dir / "SKILL.md").write_text(
                "[link](../../../escape.md)", encoding="utf-8"
            )
            errors: list[str] = []
            with mock.patch.object(validate_skills, "REPO_ROOT", repo_root), mock.patch.object(
                validate_skills, "SKILLS", skills_root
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
            with mock.patch.object(validate_skills, "REPO_ROOT", repo_root), mock.patch.object(
                validate_skills, "SKILLS", skills_root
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
            (skill_dir / "SKILL.md").write_text(
                "[link](file.md#section)", encoding="utf-8"
            )
            errors: list[str] = []
            with mock.patch.object(validate_skills, "REPO_ROOT", repo_root), mock.patch.object(
                validate_skills, "SKILLS", skills_root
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
        self.assertIn("skills/sample-skill/process-reference.md", errors[0])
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


class SharedAssetTests(unittest.TestCase):
    def test_identical_bytes_no_error(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo_root = Path(tmp).resolve()
            (repo_root / "shared/assets").mkdir(parents=True)
            (repo_root / "shared/assets/canonical.txt").write_text(
                "same bytes", encoding="utf-8"
            )
            (repo_root / "copy.txt").write_text("same bytes", encoding="utf-8")
            with _patched_repo(
                repo_root,
                shared_asset_canonical=Path("shared/assets/canonical.txt"),
                shared_asset_copies=(Path("copy.txt"),),
            ):
                errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertEqual(errors, [])

    def test_differing_bytes_errors(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo_root = Path(tmp).resolve()
            (repo_root / "shared/assets").mkdir(parents=True)
            (repo_root / "shared/assets/canonical.txt").write_text(
                "canonical bytes", encoding="utf-8"
            )
            (repo_root / "copy.txt").write_text("different bytes", encoding="utf-8")
            with _patched_repo(
                repo_root,
                shared_asset_canonical=Path("shared/assets/canonical.txt"),
                shared_asset_copies=(Path("copy.txt"),),
            ):
                errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("Shared asset copy differs" in e for e in errors))

    def test_missing_copy_errors(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo_root = Path(tmp).resolve()
            (repo_root / "shared/assets").mkdir(parents=True)
            (repo_root / "shared/assets/canonical.txt").write_text(
                "canonical bytes", encoding="utf-8"
            )
            with _patched_repo(
                repo_root,
                shared_asset_canonical=Path("shared/assets/canonical.txt"),
                shared_asset_copies=(Path("copy.txt"),),
            ):
                errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("Shared asset copy missing" in e for e in errors))

    def test_real_shared_assets_are_in_sync(self) -> None:
        """Smoke test: canonical shared asset matches every skill copy."""
        canonical_rel, copy_rels = load_shared_asset_manifest()
        canonical_path = validate_skills.REPO_ROOT / canonical_rel
        self.assertTrue(canonical_path.is_file(), f"Shared asset canonical missing: {canonical_rel}")
        canonical_bytes = canonical_path.read_bytes()
        for copy_rel in copy_rels:
            copy_path = validate_skills.REPO_ROOT / copy_rel
            self.assertTrue(copy_path.is_file(), f"Shared asset copy missing: {copy_rel}")
            self.assertEqual(
                copy_path.read_bytes(),
                canonical_bytes,
                f"Shared asset copy differs: {copy_rel}",
            )


class CollectErrorsAndWarningsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.tmp_path = Path(self.tmp.name)
        cm = _patched_repo(self.tmp_path, shared_asset_copies=())
        self.skills_root = cm.__enter__()
        self.addCleanup(cm.__exit__, None, None, None)

    def test_minimal_valid_skill_has_no_errors_or_warnings(self) -> None:
        write_skill(self.skills_root, "sample-skill")
        errors, warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

    def test_skill_md_without_frontmatter_is_collected(self) -> None:
        skill_dir = self.skills_root / "sample-skill"
        skill_dir.mkdir()
        (skill_dir / "SKILL.md").write_text("No YAML frontmatter here.\n", encoding="utf-8")
        (skill_dir / ".no-process-reference").touch()
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("must start with YAML frontmatter" in e for e in errors))

    def test_broken_relative_markdown_link_is_collected(self) -> None:
        write_skill(self.skills_root, "sample-skill", body_extra="[x](nope.md)")
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("Broken Markdown link" in e for e in errors))

    def test_missing_skills_dir_errors_and_returns_early(self) -> None:
        self.skills_root.rmdir()
        errors, warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertEqual(len(errors), 1)
        self.assertIn("Missing skills directory", errors[0])
        self.assertEqual(warnings, [])

    def test_name_missing(self) -> None:
        write_skill(self.skills_root, "sample-skill", include_name=False)
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("missing required key: name" in e for e in errors))

    def test_name_mismatched_with_directory(self) -> None:
        write_skill(self.skills_root, "sample-skill", name_override="other-name")
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("must match directory" in e for e in errors))

    def test_description_missing(self) -> None:
        write_skill(self.skills_root, "sample-skill", description=None)
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("missing required key: description" in e for e in errors))

    def test_missing_author_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", include_author=False)
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("missing required key: author" in e for e in errors))

    def test_missing_tags_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", include_tags=False)
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("missing required key: tags" in e for e in errors))

    def test_ci_only_skill_skips_author_tags(self) -> None:
        write_skill(
            self.skills_root,
            "ci-only",
            include_author=False,
            include_tags=False,
            no_process_reference_marker=True,
            with_process_reference=False,
        )
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertFalse(any("missing required key: author" in e for e in errors))
        self.assertFalse(any("missing required key: tags" in e for e in errors))

    def test_empty_author_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            include_author=False,
            extra_frontmatter="author:",
        )
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("author must be a non-empty string" in e for e in errors))

    def test_empty_tags_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            include_tags=False,
            extra_frontmatter="tags: []",
        )
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("tags must include at least one keyword" in e for e in errors))

    def test_strict_duplicate_triggers_promotes_only_duplicate_phrase(self) -> None:
        write_skill(
            self.skills_root,
            "skill-a",
            description='Uses "shared trigger phrase" for testing.',
        )
        write_skill(
            self.skills_root,
            "skill-b",
            description='Also uses "shared trigger phrase" elsewhere.',
        )
        errors, warnings = collect_errors_and_warnings(
            strict_warnings_fail=False,
            strict_duplicate_triggers=True,
        )
        self.assertTrue(any("Duplicate quoted phrase" in e for e in errors))
        self.assertEqual(warnings, [])

    def test_description_empty_string(self) -> None:
        write_skill(self.skills_root, "sample-skill", description="")
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("must be a non-empty string" in e for e in errors))

    def test_description_exceeds_configured_max_length(self) -> None:
        write_skill(self.skills_root, "sample-skill", description="x" * 1025)
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("exceeds" in e for e in errors))

    def test_duplicate_quoted_phrase_across_two_skills_warns(self) -> None:
        write_skill(
            self.skills_root,
            "skill-a",
            description='Uses "shared trigger phrase" for testing.',
        )
        write_skill(
            self.skills_root,
            "skill-b",
            description='Also uses "shared trigger phrase" elsewhere.',
        )
        errors, warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertEqual(errors, [])
        self.assertTrue(any("Duplicate quoted phrase" in w for w in warnings))

    def test_strict_warnings_promotes_duplicate_phrase_to_error(self) -> None:
        write_skill(
            self.skills_root,
            "skill-a",
            description='Uses "shared trigger phrase" for testing.',
        )
        write_skill(
            self.skills_root,
            "skill-b",
            description='Also uses "shared trigger phrase" elsewhere.',
        )
        errors, warnings = collect_errors_and_warnings(strict_warnings_fail=True)
        self.assertEqual(warnings, [])
        self.assertTrue(any("Duplicate quoted phrase" in e for e in errors))

    def test_non_semver_version_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", version="1.0")
        errors, warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertEqual(warnings, [])
        self.assertTrue(any("does not match semver" in e for e in errors))

    def test_missing_version_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", version=None)
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("missing required key: version" in e for e in errors))

    def test_missing_updated_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", updated=None)
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("missing required key: updated" in e for e in errors))

    def test_invalid_updated_format_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", updated="09/22/2026")
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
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
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertFalse(any("missing required key: updated" in e for e in errors))
        self.assertFalse(any("Changelog" in e for e in errors))

    def test_missing_changelog_section_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", include_changelog=False)
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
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
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("Changelog" in e and "1.0.1" in e for e in errors))

    def test_ghost_related_skill_folder_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            process_extra="## Related skills\n\n- `tpm-does-not-exist` — missing package\n",
        )
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("tpm-does-not-exist" in e for e in errors))

    def test_allowlisted_external_related_skill_ok(self) -> None:
        config_path = self.tmp_path / "scripts" / "validate_skills.config.json"
        config_path.parent.mkdir(parents=True, exist_ok=True)
        config_path.write_text(
            json.dumps({"related_skill_allowlist": ["tpm-external-brief"]}),
            encoding="utf-8",
        )
        write_skill(
            self.skills_root,
            "sample-skill",
            process_extra="## Related skills\n\n- `tpm-external-brief` — allowlisted\n",
        )
        errors, warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

    def test_related_link_to_existing_sibling_ok(self) -> None:
        write_skill(self.skills_root, "tpm-alpha")
        write_skill(
            self.skills_root,
            "tpm-beta",
            process_extra=(
                "## Related skills\n\n"
                "- [`tpm-alpha`](../tpm-alpha/SKILL.md)\n"
            ),
        )
        errors, warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

    def test_reference_markdown_filename_not_snake_case_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            references={"BadName.md": "content"},
        )
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(
            any("lowercase_snake_case" in e for e in errors)
        )

    def test_references_dir_present_but_body_omits_references_pointer_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            references={"good_name.md": "content"},
            mention_references=False,
        )
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("must point to its references/ material" in e for e in errors))

    def test_valid_reference_link_in_body_no_error(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            references={"good_file.md": "content"},
            reference_link_in_body="references/good_file.md",
        )
        errors, warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

    def test_dangling_reference_link_in_body_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            reference_link_in_body="references/missing_file.md",
        )
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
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
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertEqual(errors, [])

    def test_process_reference_missing_version_line_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", process_version=None)
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("must declare **Version:**" in e for e in errors))

    def test_version_mismatch_between_skill_and_process_reference_errors(self) -> None:
        write_skill(
            self.skills_root,
            "sample-skill",
            version="1.0.0",
            process_version="2.0.0",
        )
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(any("Version mismatch" in e for e in errors))

    def test_matching_skill_and_process_reference_versions_no_error(self) -> None:
        write_skill(self.skills_root, "sample-skill", version="1.0.0")
        errors, warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

    def test_process_reference_not_linking_back_to_skill_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", process_links_back=False)
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(
            any("process-reference.md must link to" in e for e in errors)
        )

    def test_skill_body_not_linking_to_process_reference_errors(self) -> None:
        write_skill(self.skills_root, "sample-skill", body_links_process=False)
        errors, _warnings = collect_errors_and_warnings(strict_warnings_fail=False)
        self.assertTrue(
            any("SKILL.md must point to process-reference.md" in e for e in errors)
        )


class ReadmeNewSkillCheckTests(unittest.TestCase):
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
        self.assertEqual(
            errors, ["README.md is missing — cannot verify new skills are listed."]
        )

    def test_invalid_shas_reports_git_diff_failure_with_exit_code(self) -> None:
        errors = readme_errors_for_new_skills("bad-sha-1", "bad-sha-2")
        self.assertEqual(len(errors), 1)
        self.assertIn("git diff` failed", errors[0])
        self.assertIn("bad-sha-1", errors[0])


class MainCliTests(unittest.TestCase):
    def _run_main(self, argv: list[str]) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with mock.patch.object(sys, "argv", argv), mock.patch.dict(
            os.environ, {"PR_BASE_SHA": "", "PR_HEAD_SHA": ""}
        ), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            rc = main()
        return rc, out.getvalue(), err.getvalue()

    def test_clean_repo_returns_zero_and_prints_ok(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            with _patched_repo(Path(tmp)) as skills_root:
                write_skill(skills_root, "sample-skill")
                rc, out, _err = self._run_main(["validate_skills.py"])
        self.assertEqual(rc, 0)
        self.assertIn("OK", out)

    def test_defect_returns_one_and_prints_error_to_stderr(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            with _patched_repo(Path(tmp)) as skills_root:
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
                    description='Uses "shared trigger phrase" for testing.',
                )
                write_skill(
                    skills_root,
                    "skill-b",
                    description='Also uses "shared trigger phrase" elsewhere.',
                )
                rc_default, _out, _err = self._run_main(["validate_skills.py"])
                rc_strict, _out2, err_strict = self._run_main(
                    ["validate_skills.py", "--strict-duplicate-triggers"]
                )
        self.assertEqual(rc_default, 0)
        self.assertEqual(rc_strict, 1)
        self.assertIn("ERROR:", err_strict)

    def test_strict_warnings_flag_turns_all_warnings_nonzero(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            with _patched_repo(Path(tmp)) as skills_root:
                write_skill(
                    skills_root,
                    "sample-skill",
                    version="1.0",
                )
                rc_strict, _out, err_strict = self._run_main(
                    ["validate_skills.py", "--strict-warnings"]
                )
        self.assertEqual(rc_strict, 1)
        self.assertIn("does not match semver", err_strict)

    def test_pr_base_and_head_env_vars_surface_readme_errors(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp)

            def run_git(*args: str) -> None:
                subprocess.run(
                    ["git", *args], cwd=repo, check=True, capture_output=True, text=True
                )

            def git_output(*args: str) -> str:
                return subprocess.run(
                    ["git", *args], cwd=repo, check=True, capture_output=True, text=True
                ).stdout.strip()

            _write_shared_assets_manifest(repo, canonical=Path("shared/assets/tpm_html_theme.css"), copies=())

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
            with mock.patch.object(validate_skills, "REPO_ROOT", repo), mock.patch.object(
                validate_skills, "SKILLS", skills_root
            ), mock.patch.object(
                validate_skills, "CONFIG_PATH", repo / "scripts" / "validate_skills.config.json"
            ), mock.patch.object(
                sys, "argv", ["validate_skills.py"]
            ), mock.patch.dict(
                os.environ, {"PR_BASE_SHA": base_sha, "PR_HEAD_SHA": head_sha}
            ), contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                rc = main()

        self.assertEqual(rc, 1)
        self.assertIn("skills/new-skill/SKILL.md", err.getvalue())


if __name__ == "__main__":
    unittest.main()
