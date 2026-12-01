#!/usr/bin/env python3
"""Unit tests for validate_marketplace."""

from __future__ import annotations

import contextlib
import io
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import validate_marketplace
from validate_marketplace import (
    collect_errors,
    installable_skills,
    linked_paths,
    main,
    parse_manifest,
)

VALID_MANIFEST = """# comment line
version: 1

plugins:
  tpm-skills:
    name: Workiva TPM Skills
    description: Skills for TPMs.
    skills:
      - skills/tpm-status-report
"""


def _write_skill(skills_root: Path, name: str, *, ci_only: bool = False) -> None:
    skill_dir = skills_root / name
    skill_dir.mkdir(parents=True, exist_ok=True)
    (skill_dir / "SKILL.md").write_text("---\nname: x\n---\n", encoding="utf-8")
    if ci_only:
        (skill_dir / ".no-process-reference").write_text("", encoding="utf-8")


@contextlib.contextmanager
def _repo(manifest_text: str, skills: dict[str, bool] | None = None):
    """Build a tmp repo with a manifest and skill folders; yield its paths."""
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        skills_root = root / "skills"
        skills_root.mkdir(parents=True, exist_ok=True)
        for name, ci_only in (skills or {}).items():
            _write_skill(skills_root, name, ci_only=ci_only)
        manifest = root / "marketplace.yaml"
        manifest.write_text(manifest_text, encoding="utf-8")
        yield manifest, root, skills_root


class ParseManifestTests(unittest.TestCase):
    def test_parses_version_and_plugin_fields(self) -> None:
        parsed, errors = parse_manifest(VALID_MANIFEST)
        self.assertEqual(errors, [])
        self.assertEqual(parsed["version"], 1)
        self.assertEqual(
            parsed["plugins"],
            {
                "tpm-skills": {
                    "name": "Workiva TPM Skills",
                    "description": "Skills for TPMs.",
                    "logo": "",
                    "skills": ["skills/tpm-status-report"],
                }
            },
        )

    def test_reports_unexpected_content(self) -> None:
        _, errors = parse_manifest("version: 1\nrogue: value\n")
        self.assertEqual(len(errors), 1)
        self.assertIn("unexpected top-level key", errors[0])
        self.assertIn("rogue", errors[0])

    def test_reports_duplicate_plugin_id(self) -> None:
        text = (
            "version: 1\n"
            "plugins:\n"
            "  dup:\n"
            "    name: One\n"
            "    description: First.\n"
            "    skills:\n"
            "      - skills/a\n"
            "  dup:\n"
            "    name: Two\n"
            "    description: Second.\n"
            "    skills:\n"
            "      - skills/b\n"
        )
        _, errors = parse_manifest(text)
        self.assertTrue(any("keys must be unique" in e for e in errors), errors)

    def test_inline_skills_value_is_rejected(self) -> None:
        text = (
            "version: 1\nplugins:\n  p:\n    name: P\n    description: D.\n    skills: skills/a\n"
        )
        _, errors = parse_manifest(text)
        self.assertTrue(any("skills must be a list" in e for e in errors), errors)

    def test_unknown_plugin_key_is_unexpected(self) -> None:
        text = (
            "version: 1\n"
            "plugins:\n"
            "  p:\n"
            "    name: P\n"
            "    description: D.\n"
            "    icon: x.png\n"
            "    skills:\n"
            "      - skills/a\n"
        )
        _, errors = parse_manifest(text)
        self.assertTrue(any("unexpected plugin key 'icon'" in e for e in errors), errors)

    def test_invalid_yaml_is_reported(self) -> None:
        _, errors = parse_manifest("version: 1\nplugins:\n  p: [unclosed\n")
        self.assertTrue(any("not valid YAML" in e for e in errors), errors)

    def test_non_integer_version_is_reported(self) -> None:
        _, errors = parse_manifest("version: one\nplugins: {}\n")
        self.assertTrue(any("version must be an integer" in e for e in errors), errors)

    def test_quoted_and_flow_style_manifest_parses(self) -> None:
        parsed, errors = parse_manifest(
            'version: 1\nplugins:\n  p: {name: "P", description: "D: colon ok", skills: [skills/a]}\n'
        )
        self.assertEqual(errors, [])
        self.assertEqual(parsed["plugins"]["p"]["description"], "D: colon ok")
        self.assertEqual(parsed["plugins"]["p"]["skills"], ["skills/a"])


class InstallableSkillsTests(unittest.TestCase):
    def test_skips_ci_only_and_non_skill_folders(self) -> None:
        with _repo(VALID_MANIFEST, {"tpm-a": False, "ci-only-example": True}) as (
            _,
            _,
            skills_root,
        ):
            (skills_root / "not-a-skill").mkdir()
            self.assertEqual(installable_skills(skills_root), ["tpm-a"])

    def test_missing_skills_directory(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(installable_skills(Path(tmp) / "absent"), [])


class CollectErrorsTests(unittest.TestCase):
    def test_valid_manifest_has_no_errors(self) -> None:
        with _repo(VALID_MANIFEST, {"tpm-status-report": False, "ci-only-example": True}) as (
            manifest,
            root,
            skills_root,
        ):
            self.assertEqual(collect_errors(manifest, root, skills_root), [])

    def test_missing_manifest(self) -> None:
        with _repo(VALID_MANIFEST) as (manifest, root, skills_root):
            manifest.unlink()
            errors = collect_errors(manifest, root, skills_root)
            self.assertEqual(len(errors), 1)
            self.assertIn("Missing marketplace manifest", errors[0])

    def test_unsupported_version(self) -> None:
        text = VALID_MANIFEST.replace("version: 1", "version: 2")
        with _repo(text, {"tpm-status-report": False}) as (
            manifest,
            root,
            skills_root,
        ):
            errors = collect_errors(manifest, root, skills_root)
            self.assertTrue(any("Unsupported manifest version 2" in e for e in errors))

    def test_missing_version(self) -> None:
        text = VALID_MANIFEST.replace("version: 1\n", "")
        with _repo(text, {"tpm-status-report": False}) as (
            manifest,
            root,
            skills_root,
        ):
            errors = collect_errors(manifest, root, skills_root)
            self.assertTrue(any("must declare `version: 1`" in e for e in errors))

    def test_no_plugins(self) -> None:
        with _repo("version: 1\nplugins:\n") as (manifest, root, skills_root):
            errors = collect_errors(manifest, root, skills_root)
            self.assertTrue(any("at least one plugin" in e for e in errors), errors)

    def test_plugin_missing_metadata(self) -> None:
        text = "version: 1\nplugins:\n  tpm-skills:\n    name:\n    description:\n    skills:\n"
        with _repo(text) as (manifest, root, skills_root):
            errors = collect_errors(manifest, root, skills_root)
            self.assertTrue(any("non-empty name" in e for e in errors), errors)
            self.assertTrue(any("non-empty description" in e for e in errors), errors)
            self.assertTrue(any("at least one skill" in e for e in errors), errors)

    def test_skill_path_must_resolve(self) -> None:
        with _repo(VALID_MANIFEST) as (manifest, root, skills_root):
            errors = collect_errors(manifest, root, skills_root)
            self.assertTrue(any("does not resolve to a skill package" in e for e in errors), errors)

    def test_skill_path_outside_skills_directory(self) -> None:
        text = VALID_MANIFEST.replace("      - skills/tpm-status-report", "      - shared/assets")
        with _repo(text) as (manifest, root, skills_root):
            errors = collect_errors(manifest, root, skills_root)
            self.assertTrue(any("must start with `skills/`" in e for e in errors), errors)

    def test_skill_listed_twice_across_plugins(self) -> None:
        text = VALID_MANIFEST + (
            "  tpm-extras:\n"
            "    name: Extras\n"
            "    description: More skills.\n"
            "    skills:\n"
            "      - skills/tpm-status-report\n"
        )
        with _repo(text, {"tpm-status-report": False}) as (
            manifest,
            root,
            skills_root,
        ):
            errors = collect_errors(manifest, root, skills_root)
            self.assertTrue(any("already listed by plugin" in e for e in errors), errors)

    def test_accepts_optional_logo(self) -> None:
        text = VALID_MANIFEST.replace(
            "    description: Skills for TPMs.",
            "    description: Skills for TPMs.\n    logo: assets/logo.png",
        )
        with _repo(text, {"tpm-status-report": False}) as (
            manifest,
            root,
            skills_root,
        ):
            logo = root / "assets" / "logo.png"
            logo.parent.mkdir(parents=True)
            logo.write_bytes(b"png")
            self.assertEqual(collect_errors(manifest, root, skills_root), [])

    def test_rejects_logo_path_outside_repo_root(self) -> None:
        text = VALID_MANIFEST.replace(
            "    description: Skills for TPMs.",
            "    description: Skills for TPMs.\n    logo: ../outside.png",
        )
        with _repo(text, {"tpm-status-report": False}) as (
            manifest,
            root,
            skills_root,
        ):
            outside = root.parent / "outside.png"
            outside.write_bytes(b"png")
            try:
                errors = collect_errors(manifest, root, skills_root)
                self.assertTrue(
                    any("logo must be a relative path under the repo root" in e for e in errors),
                    errors,
                )
            finally:
                outside.unlink(missing_ok=True)

    def test_rejects_missing_logo_file(self) -> None:
        text = VALID_MANIFEST.replace(
            "    description: Skills for TPMs.",
            "    description: Skills for TPMs.\n    logo: assets/missing.png",
        )
        with _repo(text, {"tpm-status-report": False}) as (
            manifest,
            root,
            skills_root,
        ):
            errors = collect_errors(manifest, root, skills_root)
            self.assertTrue(any("logo file not found: assets/missing.png" in e for e in errors))

    def test_installable_skill_must_be_listed(self) -> None:
        with _repo(VALID_MANIFEST, {"tpm-status-report": False, "tpm-raid-log": False}) as (
            manifest,
            root,
            skills_root,
        ):
            errors = collect_errors(manifest, root, skills_root)
            self.assertTrue(
                any("omits installable skill `skills/tpm-raid-log`" in e for e in errors),
                errors,
            )


class PublishedLinkTests(unittest.TestCase):
    """Mirrors checkComponentLinks in Workiva/ai-marketplace scripts/validate-marketplace.ts."""

    REF = "skills/tpm-status-report/references/guide.md"

    def _errors(self, text: str, files: dict[str, str] | None = None, dangling=()):
        with _repo(VALID_MANIFEST, {"tpm-status-report": False}) as (manifest, root, skills_root):
            for rel, body in {self.REF: text, **(files or {})}.items():
                path = root / rel
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(body, encoding="utf-8")
            return collect_errors(manifest, root, skills_root, dangling)

    def test_link_into_test_folder_is_reported(self) -> None:
        errors = self._errors(
            "[sample](../tests/fixtures/sample.json)",
            {"skills/tpm-status-report/tests/fixtures/sample.json": "{}"},
        )
        self.assertEqual(len(errors), 1)
        self.assertIn("skills/tpm-status-report/tests/fixtures/sample.json", errors[0])
        self.assertIn("does not ship", errors[0])

    def test_backticked_relative_path_into_test_folder_is_reported(self) -> None:
        errors = self._errors("See `../tests/fixtures/sample.json`.")
        self.assertEqual(len(errors), 1)

    def test_link_into_evals_folder_is_reported(self) -> None:
        errors = self._errors(
            "[case](../evals/case.md)", {"skills/tpm-status-report/evals/case.md": "x"}
        )
        self.assertEqual(len(errors), 1)

    def test_link_outside_the_plugin_is_reported(self) -> None:
        errors = self._errors("[readme](../../../../README.md)")
        self.assertEqual(len(errors), 1)
        self.assertIn("points outside the plugin", errors[0])

    def test_link_to_a_skill_the_plugin_does_not_list_is_reported(self) -> None:
        errors = self._errors(
            "[other](../../other-skill/SKILL.md)", {"skills/other-skill/README.md": "x"}
        )
        self.assertEqual(len(errors), 1)

    def test_published_targets_and_plain_names_pass(self) -> None:
        text = (
            "[skill](../SKILL.md), `../references/`, [web](https://example.com/a/../b), "
            "[anchor](#top), and the `tests/fixtures/` folder are fine."
        )
        self.assertEqual(self._errors(text), [])

    def test_allowlisted_dangling_link_passes(self) -> None:
        target = "skills/tpm-status-report/tests/fixtures/sample.json"
        errors = self._errors("[s](../tests/fixtures/sample.json)", dangling=(target,))
        self.assertEqual(errors, [])

    def test_stale_allowlist_entry_is_reported(self) -> None:
        errors = self._errors("No links.", dangling=("skills/tpm-status-report/tests/x.json",))
        self.assertEqual(len(errors), 1)
        self.assertIn("matches no dangling link", errors[0])

    def test_linked_paths_strips_anchors_and_skips_urls(self) -> None:
        self.assertEqual(
            linked_paths("[a](../b.md#c) [d](mailto:x@y.z) [e](/abs) `./f.json`"),
            ["../b.md", "./f.json"],
        )


class MainTests(unittest.TestCase):
    def test_main_reports_ok(self) -> None:
        with _repo(VALID_MANIFEST, {"tpm-status-report": False}) as (
            manifest,
            root,
            skills_root,
        ):
            patches = [
                mock.patch.object(validate_marketplace, "MANIFEST_PATH", manifest),
                mock.patch.object(validate_marketplace, "REPO_ROOT", root),
                mock.patch.object(validate_marketplace, "SKILLS", skills_root),
                mock.patch.object(validate_marketplace, "DANGLING_LINKS", ()),
            ]
            with contextlib.ExitStack() as stack:
                for patch in patches:
                    stack.enter_context(patch)
                out = io.StringIO()
                with contextlib.redirect_stdout(out):
                    code = main()
            self.assertEqual(code, 0)
            self.assertIn("validate_marketplace: OK", out.getvalue())

    def test_main_applies_dangling_links(self) -> None:
        target = "skills/tpm-status-report/tests/fixtures/sample.json"
        with _repo(VALID_MANIFEST, {"tpm-status-report": False}) as (
            manifest,
            root,
            skills_root,
        ):
            ref = skills_root / "tpm-status-report" / "references" / "guide.md"
            ref.parent.mkdir(parents=True)
            ref.write_text("[s](../tests/fixtures/sample.json)", encoding="utf-8")
            patches = [
                mock.patch.object(validate_marketplace, "MANIFEST_PATH", manifest),
                mock.patch.object(validate_marketplace, "REPO_ROOT", root),
                mock.patch.object(validate_marketplace, "SKILLS", skills_root),
                mock.patch.object(validate_marketplace, "DANGLING_LINKS", (target,)),
            ]
            with contextlib.ExitStack() as stack:
                for patch in patches:
                    stack.enter_context(patch)
                out, err = io.StringIO(), io.StringIO()
                with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                    code = main()
            self.assertEqual(code, 0, err.getvalue())
            self.assertIn("validate_marketplace: OK", out.getvalue())

    def test_main_reports_errors(self) -> None:
        with _repo(VALID_MANIFEST) as (manifest, root, skills_root):
            patches = [
                mock.patch.object(validate_marketplace, "MANIFEST_PATH", manifest),
                mock.patch.object(validate_marketplace, "REPO_ROOT", root),
                mock.patch.object(validate_marketplace, "SKILLS", skills_root),
            ]
            with contextlib.ExitStack() as stack:
                for patch in patches:
                    stack.enter_context(patch)
                err = io.StringIO()
                with contextlib.redirect_stderr(err):
                    code = main()
            self.assertEqual(code, 1)
            self.assertIn("ERROR:", err.getvalue())


if __name__ == "__main__":
    unittest.main()
