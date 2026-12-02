#!/usr/bin/env python3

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

    def test_importing_a_python_script_covers_it(self) -> None:
        self.write("scripts/extract_jira.py", "")
        self.write("scripts/prior_review.py", "")
        self.write("scripts/pick.py", "")
        self.write(
            "tests/test_scripts.py",
            PY_TEST
            + "import extract_jira\nfrom scripts.prior_review import run\nfrom scripts import pick\n",
        )
        self.assertEqual(self.errors(), [])

    def test_running_a_script_by_name_from_a_python_test_covers_it(self) -> None:
        self.write("scripts/extract_jira.py", "")
        self.write("scripts/slides_api.js", "")
        self.write(
            "tests/test_scripts.py",
            PY_TEST
            + "import subprocess\n"
            + "subprocess.run(['python3', 'scripts/extract_jira.py'])\n"
            + "SCRIPT = ROOT / 'scripts' / 'slides_api.js'\n",
        )
        self.assertEqual(self.errors(), [])

    def test_a_javascript_import_or_spawn_covers_a_script(self) -> None:
        self.write("scripts/slides_api.js", "")
        self.write("scripts/synth.mjs", "")
        self.write("scripts/extract_jira.py", "")
        self.write(
            "tests/api.test.js",
            JS_TEST
            + "import '../scripts/slides_api.js';\n"
            + "const synth = await import('../scripts/synth');\n"
            + "spawnSync('python3', [path.join(root, 'scripts', 'extract_jira.py')]);\n",
        )
        self.assertEqual(self.errors(), [])

    def test_a_url_in_javascript_is_not_mistaken_for_a_comment(self) -> None:
        self.write("scripts/slides_api.js", "")
        self.write(
            "tests/api.test.js",
            JS_TEST + "load('https://example.com', '../scripts/slides_api.js');\n",
        )
        self.assertEqual(self.errors(), [])

    def test_a_test_file_named_for_the_script_but_never_referencing_it_fails(self) -> None:
        self.write("scripts/extract_jira.js", "")
        self.write("scripts/prior_review.py", "")
        self.write("tests/extract-jira.test.js", JS_TEST)
        self.write("tests/test_prior_review.py", PY_TEST)
        errors = self.errors()
        self.assertEqual(len(errors), 2, errors)
        self.assertIn("scripts/extract_jira.js has no test", errors[0])
        self.assertIn("scripts/prior_review.py has no test", errors[1])

    def test_a_python_comment_docstring_or_assertion_naming_the_script_does_not_count(self) -> None:
        self.write("scripts/extract_jira.py", "")
        bodies = (
            "# covers extract_jira.py\n",
            '"""extract_jira.py is tested elsewhere."""\n',
            "def helper():\n    '''Runs scripts/extract_jira.py.'''\n",
            "TEXT = ''\nassert 'extract_jira.py' in TEXT\n",
            "def check(self):\n    self.assertIn('extract_jira.py', '')\n",
            "extract_jira = None\n",
        )
        for body in bodies:
            self.write("tests/test_skill.py", PY_TEST + body)
            errors = self.errors()
            self.assertEqual(len(errors), 1, (body, errors))
            self.assertIn("scripts/extract_jira.py has no test", errors[0])

    def test_a_javascript_comment_or_assertion_naming_the_script_does_not_count(self) -> None:
        self.write("scripts/slides_api.js", "")
        bodies = (
            "// covers ../scripts/slides_api.js\n",
            "/* slides_api.js is tested\n   in another file */\n",
            "assert.ok(text.includes('slides_api.js'));\n",
            "const note = 1; // see 'slides_api.js'\n",
        )
        for body in bodies:
            self.write("tests/api.test.js", JS_TEST + body)
            errors = self.errors()
            self.assertEqual(len(errors), 1, (body, errors))
            self.assertIn("scripts/slides_api.js has no test", errors[0])

    def test_the_error_says_what_counts(self) -> None:
        self.write("scripts/build.js", "")
        self.write("tests/other.test.js", JS_TEST)
        self.assertIn("import it, or run it by name", self.errors()[0])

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


class SmokeSuiteTests(CoverageCase):
    SMOKE = "import skill_smoke\n\nclass PackageSmoke(skill_smoke.PackageSmoke):\n    skill = 1\n"

    def smoke_errors(self) -> list[str]:
        return coverage.smoke_suite_errors("tpm-sample", self.skill)

    def test_a_skill_with_only_script_tests_must_still_run_the_smoke_checks(self) -> None:
        self.write("scripts/build.js", "")
        self.write("tests/build.test.js", JS_TEST + "require('../scripts/build.js');\n")
        errors = self.smoke_errors()
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("[tpm-sample] tests/test_skill.py must define a", errors[0])
        self.assertIn("templates/skill/tests/test_skill.py", errors[0])

    def test_a_test_skill_file_without_the_subclass_fails(self) -> None:
        for body in (PY_TEST, "# class PackageSmoke(skill_smoke.PackageSmoke):\n" + PY_TEST):
            self.write("tests/test_skill.py", body)
            self.assertEqual(len(self.smoke_errors()), 1, body)

    def test_only_a_one_line_single_base_header_at_column_zero_counts(self) -> None:
        headers = (
            "class Smoke(\n    skill_smoke.PackageSmoke\n):\n",
            "class Smoke(skill_smoke.PackageSmoke,\n            Mixin):\n",
            "class Smoke(Mixin, skill_smoke.PackageSmoke):\n",
            "class Smoke(skill_smoke.PackageSmoke, Mixin):\n",
            "if True:\n    class Smoke(skill_smoke.PackageSmoke):\n        skill = 1\n",
        )
        for header in headers:
            self.write("tests/test_skill.py", "import skill_smoke\n\n" + header + PY_TEST)
            errors = self.smoke_errors()
            self.assertEqual(len(errors), 1, header)
            self.assertIn("must define a `skill_smoke.PackageSmoke` subclass", errors[0])
            self.assertIn("copy templates/skill/tests/test_skill.py", errors[0])

    def test_a_dotted_or_bare_base_name_on_one_line_counts(self) -> None:
        for base in ("skill_smoke.PackageSmoke", "tests.skill_smoke.PackageSmoke", "PackageSmoke"):
            self.write("tests/test_skill.py", f"class Smoke({base}):\n    skill = 1\n" + PY_TEST)
            self.assertEqual(self.smoke_errors(), [], base)

    def test_the_subclass_in_another_file_does_not_count(self) -> None:
        self.write("tests/test_other.py", self.SMOKE)
        self.assertEqual(len(self.smoke_errors()), 1)

    def test_a_subclass_in_test_skill_py_passes(self) -> None:
        self.write("tests/test_skill.py", self.SMOKE + PY_TEST)
        self.assertEqual(self.smoke_errors(), [])

    def test_a_skill_with_no_tests_is_left_to_the_ships_no_tests_error(self) -> None:
        self.assertEqual(self.smoke_errors(), [])


class RepoSkillsTests(unittest.TestCase):
    def skill_paths(self) -> list[Path]:
        return sorted(p.parent for p in SKILLS.glob("*/SKILL.md"))

    def test_every_skill_ships_tests(self) -> None:
        paths = self.skill_paths()
        self.assertGreaterEqual(len(paths), 15)
        problems = [e for p in paths for e in coverage.coverage_errors(p.name, p)]
        self.assertEqual(problems, [])

    def test_every_skill_runs_the_shared_smoke_checks(self) -> None:
        problems = [e for p in self.skill_paths() for e in coverage.smoke_suite_errors(p.name, p)]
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
