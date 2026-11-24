#!/usr/bin/env python3
"""Unit tests for scripts/skill_test_coverage.py, and the rule applied to this repo's skills."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

import skill_test_coverage as coverage

REPO_ROOT = Path(__file__).resolve().parent.parent
SKILLS = REPO_ROOT / "skills"
PY_TEST = "import unittest\n\n\nclass T(unittest.TestCase):\n    def test_ok(self):\n        pass\n"
JS_TEST = "import test from 'node:test';\n\ntest('works', () => {});\n"


class CoverageCase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.skill = self.root / "skills" / "tpm-sample"
        self.skill.mkdir(parents=True)
        self.template = self.root / "skill_smoke.py"
        self.template.write_text("HARNESS = 1\n", encoding="utf-8")

    def write(self, rel: str, text: str) -> Path:
        path = self.skill / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def errors(self) -> list[str]:
        return coverage.coverage_errors("tpm-sample", self.skill, self.template)


class NoTestsTests(CoverageCase):
    def test_a_skill_with_no_test_directory_fails_with_the_fix(self) -> None:
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("[tpm-sample] ships no tests", errors[0])
        self.assertIn("skills/tpm-sample/tests/test_*.py", errors[0])
        self.assertIn("templates/skill/tests/", errors[0])

    def test_a_test_directory_with_only_fixtures_or_helpers_still_fails(self) -> None:
        self.write("tests/fixtures/data.json", "{}")
        self.write("tests/helpers.py", PY_TEST)
        self.write("tests/notes.md", "tests go here")
        self.assertIn("ships no tests", self.errors()[0])

    def test_python_and_javascript_test_files_each_count(self) -> None:
        self.write("tests/test_skill.py", PY_TEST)
        self.assertEqual(self.errors(), [])
        self.skill.joinpath("tests", "test_skill.py").unlink()
        self.write("tests/thing.test.js", JS_TEST)
        self.assertEqual(self.errors(), [])
        self.skill.joinpath("tests", "thing.test.js").rename(
            self.skill / "tests" / "thing.test.mjs"
        )
        self.assertEqual(self.errors(), [])


class EmptyTestFileTests(CoverageCase):
    def test_a_file_that_defines_no_tests_fails(self) -> None:
        self.write("tests/test_skill.py", "import unittest\n")
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("tests/test_skill.py defines no tests", errors[0])

    def test_a_javascript_file_with_only_imports_fails(self) -> None:
        self.write("tests/a.test.js", "import test from 'node:test';\n")
        self.assertIn("tests/a.test.js defines no tests", self.errors()[0])

    def test_a_package_smoke_subclass_counts_because_the_harness_supplies_the_tests(self) -> None:
        self.write(
            "tests/test_skill.py",
            "import skill_smoke\n\nclass PackageSmoke(skill_smoke.PackageSmoke):\n    skill = 1\n",
        )
        self.write("tests/skill_smoke.py", "HARNESS = 1\n")
        self.assertEqual(self.errors(), [])

    def test_a_commented_out_test_does_not_count(self) -> None:
        self.write("tests/test_skill.py", "# def test_ok(self):\n")
        self.assertIn("defines no tests", self.errors()[0])


class ScriptCoverageTests(CoverageCase):
    def test_a_script_no_test_names_fails(self) -> None:
        self.write("scripts/build.js", "export const x = 1;\n")
        self.write("tests/other.test.js", JS_TEST)
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("[tpm-sample] scripts/build.js has no test", errors[0])

    def test_the_test_file_name_covers_a_script_across_hyphens_and_underscores(self) -> None:
        self.write("scripts/extract_jira.js", "")
        self.write("scripts/prior_review.py", "")
        self.write("scripts/synth.mjs", "")
        self.write("tests/extract-jira.test.js", JS_TEST)
        self.write("tests/test_prior_review.py", PY_TEST)
        self.write("tests/synth.test.js", JS_TEST)
        self.assertEqual(self.errors(), [])

    def test_a_test_that_names_the_script_in_its_text_covers_it(self) -> None:
        self.write("scripts/slides_api.js", "")
        self.write("tests/api.test.js", JS_TEST + "import '../scripts/slides_api.js';\n")
        self.assertEqual(self.errors(), [])

    def test_nested_scripts_are_covered_too(self) -> None:
        self.write("scripts/lib/parse.py", "")
        self.write("tests/test_skill.py", PY_TEST)
        self.assertIn("scripts/lib/parse.py has no test", self.errors()[0])

    def test_non_code_files_under_scripts_are_ignored(self) -> None:
        self.write("scripts/README.md", "notes")
        self.write("scripts/data.json", "{}")
        self.write("tests/test_skill.py", PY_TEST)
        self.assertEqual(self.errors(), [])


class HarnessCopyTests(CoverageCase):
    def test_a_copy_that_drifted_from_the_template_fails(self) -> None:
        self.write("tests/test_skill.py", "import skill_smoke\n" + PY_TEST)
        self.write("tests/skill_smoke.py", "HARNESS = 2\n")
        errors = self.errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn(
            "tests/skill_smoke.py differs from templates/skill/tests/skill_smoke.py", errors[0]
        )

    def test_an_identical_copy_passes(self) -> None:
        self.write("tests/test_skill.py", "import skill_smoke\n" + PY_TEST)
        self.write("tests/skill_smoke.py", "HARNESS = 1\n")
        self.assertEqual(self.errors(), [])

    def test_importing_the_harness_without_shipping_it_fails(self) -> None:
        self.write("tests/test_skill.py", "import skill_smoke\n" + PY_TEST)
        self.assertIn("imports skill_smoke but tests/skill_smoke.py is missing", self.errors()[0])


class RepoSkillsTests(unittest.TestCase):
    """The rule, applied to the real skills: this is what `pnpm validate:skills` enforces."""

    def skill_paths(self) -> list[Path]:
        return sorted(p.parent for p in SKILLS.glob("*/SKILL.md"))

    def test_every_skill_ships_tests(self) -> None:
        paths = self.skill_paths()
        self.assertGreaterEqual(len(paths), 15)
        problems = [e for p in paths for e in coverage.coverage_errors(p.name, p)]
        self.assertEqual(problems, [])

    def test_the_template_harness_exists_and_every_shipped_copy_matches_it(self) -> None:
        template = coverage.HARNESS_TEMPLATE.read_bytes()
        copies = sorted(SKILLS.glob("*/tests/skill_smoke.py"))
        self.assertGreaterEqual(len(copies), 10)
        for copy in copies:
            self.assertEqual(copy.read_bytes(), template, copy.relative_to(REPO_ROOT).as_posix())

    def test_the_template_ships_a_starter_test_that_passes_the_rule(self) -> None:
        starter = REPO_ROOT / "templates" / "skill" / "tests" / "test_skill.py"
        self.assertTrue(coverage.defines_tests(starter))


if __name__ == "__main__":
    unittest.main()
