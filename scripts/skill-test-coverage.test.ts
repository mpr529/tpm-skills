import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import {
  coverageErrors,
  definesTests,
  HARNESS_TEMPLATE,
  TS_HARNESS_TEMPLATE,
} from './skill-test-coverage.ts';

const REPO_ROOT = join(import.meta.dirname, '..');
const SKILLS = join(REPO_ROOT, 'skills');
const PY_TEST =
  'import unittest\n\n\nclass T(unittest.TestCase):\n    def test_ok(self):\n        pass\n';
const JS_TEST = "import test from 'node:test';\n\ntest('works', () => {});\n";

let root = '';
let skill = '';
let template = '';
let tsTemplate = '';

function write(rel: string, text: string): string {
  const path = join(skill, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

function errors(): string[] {
  return coverageErrors('tpm-sample', skill, template, tsTemplate);
}

function setUp(): void {
  root = mkdtempSync(join(tmpdir(), 'skill-coverage-'));
  skill = join(root, 'skills', 'tpm-sample');
  mkdirSync(skill, { recursive: true });
  template = join(root, 'skill_smoke.py');
  writeFileSync(template, 'HARNESS = 1\n');
  tsTemplate = join(root, 'skill-smoke.ts');
  writeFileSync(tsTemplate, 'export const HARNESS = 1;\n');
}

function tearDown(): void {
  rmSync(root, { recursive: true, force: true });
}

describe('no tests', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  test('a skill with no test directory fails with the fix', () => {
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.match(found[0]!, /\[tpm-sample\] ships no tests/);
    assert.ok(found[0]!.includes('skills/tpm-sample/test/skill.test.ts'));
    assert.ok(found[0]!.includes('templates/skill/test/'));
  });

  test('a test directory with only fixtures or helpers still fails', () => {
    write('test/fixtures/data.json', '{}');
    write('test/helpers.py', PY_TEST);
    write('test/notes.md', 'tests go here');
    assert.ok(errors()[0]!.includes('ships no tests'));
  });

  test('python and javascript test files each count', () => {
    write('test/test_skill.py', PY_TEST);
    assert.deepEqual(errors(), []);
    unlinkSync(join(skill, 'test', 'test_skill.py'));
    write('test/thing.test.js', JS_TEST);
    assert.deepEqual(errors(), []);
    renameSync(join(skill, 'test', 'thing.test.js'), join(skill, 'test', 'thing.test.mjs'));
    assert.deepEqual(errors(), []);
  });

  test('typescript test files count too (.test.ts and .test.mts)', () => {
    write('test/thing.test.ts', JS_TEST);
    assert.deepEqual(errors(), []);
    renameSync(join(skill, 'test', 'thing.test.ts'), join(skill, 'test', 'thing.test.mts'));
    assert.deepEqual(errors(), []);
  });

  test('a .ts file that is not named *.test.ts is not a test file', () => {
    write('test/helpers.ts', JS_TEST);
    assert.ok(errors()[0]!.includes('ships no tests'));
  });
});

describe('empty test file', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  test('a file that defines no tests fails', () => {
    write('test/test_skill.py', 'import unittest\n');
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(found[0]!.includes('test/test_skill.py defines no tests'));
  });

  test('a javascript file with only imports fails', () => {
    write('test/a.test.js', "import test from 'node:test';\n");
    assert.ok(errors()[0]!.includes('test/a.test.js defines no tests'));
  });

  test('a typescript file with only imports fails', () => {
    write('test/a.test.ts', "import test from 'node:test';\n");
    assert.ok(errors()[0]!.includes('test/a.test.ts defines no tests'));
  });

  test('a package smoke subclass counts because the harness supplies the tests', () => {
    write(
      'test/test_skill.py',
      'import skill_smoke\n\nclass PackageSmoke(skill_smoke.PackageSmoke):\n    skill = 1\n'
    );
    write('test/skill_smoke.py', 'HARNESS = 1\n');
    assert.deepEqual(errors(), []);
  });

  test('a registerPackageSmoke call counts because the harness supplies the tests', () => {
    write(
      'test/skill.test.ts',
      "import { registerPackageSmoke, Skill } from './skill-smoke.ts';\n\n" +
        'registerPackageSmoke(new Skill(import.meta.filename));\n'
    );
    write('test/skill-smoke.ts', 'export const HARNESS = 1;\n');
    assert.deepEqual(errors(), []);
  });

  test('a commented out test does not count', () => {
    write('test/test_skill.py', '# def test_ok(self):\n');
    assert.ok(errors()[0]!.includes('defines no tests'));
  });
});

describe('script coverage', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  test('a script no test names fails', () => {
    write('scripts/build.js', 'export const x = 1;\n');
    write('test/other.test.js', JS_TEST);
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(found[0]!.includes('[tpm-sample] scripts/build.js has no test'));
  });

  test('the test file name covers a script across hyphens and underscores', () => {
    write('scripts/extract_jira.js', '');
    write('scripts/prior_review.py', '');
    write('scripts/synth.mjs', '');
    write('test/extract-jira.test.js', JS_TEST);
    write('test/test_prior_review.py', PY_TEST);
    write('test/synth.test.js', JS_TEST);
    assert.deepEqual(errors(), []);
  });

  test('a test that names the script in its text covers it', () => {
    write('scripts/slides_api.js', '');
    write('test/api.test.js', `${JS_TEST}import '../scripts/slides_api.js';\n`);
    assert.deepEqual(errors(), []);
  });

  test('nested scripts are covered too', () => {
    write('scripts/lib/parse.py', '');
    write('test/test_skill.py', PY_TEST);
    assert.ok(errors()[0]!.includes('scripts/lib/parse.py has no test'));
  });

  test('non code files under scripts are ignored', () => {
    write('scripts/README.md', 'notes');
    write('scripts/data.json', '{}');
    write('test/test_skill.py', PY_TEST);
    assert.deepEqual(errors(), []);
  });

  test('typescript scripts need a test, and the fix names a .test.ts file', () => {
    write('scripts/build_deck.ts', 'export const x = 1;\n');
    write('scripts/lib/parse.mts', 'export const y = 1;\n');
    write('test/other.test.ts', JS_TEST);
    assert.deepEqual(errors(), [
      '[tpm-sample] scripts/build_deck.ts has no test: name it in a test file under test/ ' +
        '(for example test/build_deck.test.ts)',
      '[tpm-sample] scripts/lib/parse.mts has no test: name it in a test file under test/ ' +
        '(for example test/parse.test.ts)',
    ]);
  });

  test('a .test.ts file covers a typescript script by name or by text', () => {
    write('scripts/build_deck.ts', '');
    write('scripts/slides_api.ts', '');
    write('test/build-deck.test.ts', JS_TEST);
    write('test/api.test.ts', `${JS_TEST}import '../scripts/slides_api.ts';\n`);
    assert.deepEqual(errors(), []);
  });
});

describe('harness copy', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  test('a copy that drifted from the template fails', () => {
    write('test/test_skill.py', `import skill_smoke\n${PY_TEST}`);
    write('test/skill_smoke.py', 'HARNESS = 2\n');
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(
      found[0]!.includes('test/skill_smoke.py differs from templates/skill/test/skill_smoke.py')
    );
  });

  test('an identical copy passes', () => {
    write('test/test_skill.py', `import skill_smoke\n${PY_TEST}`);
    write('test/skill_smoke.py', 'HARNESS = 1\n');
    assert.deepEqual(errors(), []);
  });

  test('importing the harness without shipping it fails', () => {
    write('test/test_skill.py', `import skill_smoke\n${PY_TEST}`);
    assert.ok(errors()[0]!.includes('imports skill_smoke but test/skill_smoke.py is missing'));
  });

  test('a skill-smoke.ts copy that drifted from the typescript template fails', () => {
    write('test/skill.test.ts', `import { HARNESS } from './skill-smoke.ts';\n${JS_TEST}`);
    write('test/skill-smoke.ts', 'export const HARNESS = 2;\n');
    assert.deepEqual(errors(), [
      '[tpm-sample] test/skill-smoke.ts differs from templates/skill/test/skill-smoke.ts; ' +
        'edit the template, then copy it into every skill that ships it',
    ]);
  });

  test('an identical skill-smoke.ts copy passes', () => {
    write('test/skill.test.ts', `import { HARNESS } from './skill-smoke.ts';\n${JS_TEST}`);
    write('test/skill-smoke.ts', 'export const HARNESS = 1;\n');
    assert.deepEqual(errors(), []);
  });

  test('a skill-smoke.ts copy with no typescript template to match fails', () => {
    rmSync(tsTemplate);
    write('test/skill.test.ts', JS_TEST);
    write('test/skill-smoke.ts', 'export const HARNESS = 1;\n');
    assert.deepEqual(errors(), [
      '[tpm-sample] test/skill-smoke.ts differs from templates/skill/test/skill-smoke.ts; ' +
        'edit the template, then copy it into every skill that ships it',
    ]);
  });

  test('the skill_smoke.py rule only applies while the python template exists', () => {
    rmSync(template);
    write('test/test_skill.py', `import skill_smoke\n${PY_TEST}`);
    write('test/skill_smoke.py', 'HARNESS = 2\n');
    assert.deepEqual(errors(), []);
  });

  test('importing skill-smoke.ts without shipping it fails', () => {
    write('test/skill.test.ts', `import { HARNESS } from './skill-smoke.ts';\n${JS_TEST}`);
    assert.deepEqual(errors(), [
      '[tpm-sample] test/skill.test.ts imports ./skill-smoke.ts but test/skill-smoke.ts is missing',
    ]);
  });
});

describe('repo skills', () => {
  const skillPaths = readdirSync(SKILLS)
    .filter((name) => existsSync(join(SKILLS, name, 'SKILL.md')))
    .sort()
    .map((name) => join(SKILLS, name));

  test('every skill ships tests', () => {
    assert.ok(skillPaths.length >= 15, `${skillPaths.length} skills`);
    const problems = skillPaths.flatMap((path) => coverageErrors(basename(path), path));
    assert.deepEqual(problems, []);
  });

  test('the template harness exists and every shipped copy matches it', () => {
    const harness = readFileSync(HARNESS_TEMPLATE);
    const copies = skillPaths
      .map((path) => join(path, 'test', 'skill_smoke.py'))
      .filter((path) => existsSync(path));
    assert.ok(copies.length >= 10, `${copies.length} copies`);
    for (const copy of copies) assert.ok(readFileSync(copy).equals(harness), copy);
  });

  test('every shipped skill-smoke.ts matches the typescript template', () => {
    const copies = skillPaths
      .map((path) => join(path, 'test', 'skill-smoke.ts'))
      .filter((path) => existsSync(path));
    assert.ok(copies.length >= 2, `${copies.length} copies`);
    const harness = readFileSync(TS_HARNESS_TEMPLATE);
    for (const copy of copies) assert.ok(readFileSync(copy).equals(harness), copy);
  });

  test('the template ships a starter test that passes the rule', () => {
    assert.ok(definesTests(join(REPO_ROOT, 'templates', 'skill', 'test', 'skill.test.ts')));
  });
});
