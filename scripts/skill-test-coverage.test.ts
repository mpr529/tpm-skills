import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { defined } from './assert-defined.ts';
import {
  coverageErrors,
  definesTests,
  smokeSuiteErrors,
  TS_HARNESS_TEMPLATE,
} from './skill-test-coverage.ts';

const REPO_ROOT = join(import.meta.dirname, '..');
const SKILLS = join(REPO_ROOT, 'skills');
const PY_TEST =
  'import unittest\n\n\nclass T(unittest.TestCase):\n    def test_ok(self):\n        pass\n';
const JS_TEST = "import test from 'node:test';\n\ntest('works', () => {});\n";

let root = '';
let skill = '';
let tsTemplate = '';

function write(rel: string, text: string): string {
  const path = join(skill, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

function errors(): string[] {
  return coverageErrors({
    skillDir: 'tpm-sample',
    skillPath: skill,
    tsHarnessTemplate: tsTemplate,
  });
}

function setUp(): void {
  root = mkdtempSync(join(tmpdir(), 'skill-coverage-'));
  skill = join(root, 'skills', 'tpm-sample');
  mkdirSync(skill, { recursive: true });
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
    assert.match(defined(found[0]), /\[tpm-sample\] ships no tests/);
    assert.ok(defined(found[0]).includes('skills/tpm-sample/tests/skill.test.ts'));
    assert.ok(defined(found[0]).includes('templates/skill/tests/'));
  });

  test('a test directory with only fixtures or helpers still fails', () => {
    write('tests/fixtures/data.json', '{}');
    write('tests/helpers.js', JS_TEST);
    write('tests/notes.md', 'tests go here');
    assert.ok(defined(errors()[0]).includes('ships no tests'));
  });

  test('a python test file no longer counts', () => {
    write('tests/test_skill.py', PY_TEST);
    assert.ok(defined(errors()[0]).includes('ships no tests'));
  });

  test('javascript test files count (.test.js and .test.mjs)', () => {
    write('tests/thing.test.js', JS_TEST);
    assert.deepEqual(errors(), []);
    renameSync(join(skill, 'tests', 'thing.test.js'), join(skill, 'tests', 'thing.test.mjs'));
    assert.deepEqual(errors(), []);
  });

  test('typescript test files count too (.test.ts and .test.mts)', () => {
    write('tests/thing.test.ts', JS_TEST);
    assert.deepEqual(errors(), []);
    renameSync(join(skill, 'tests', 'thing.test.ts'), join(skill, 'tests', 'thing.test.mts'));
    assert.deepEqual(errors(), []);
  });

  test('a .ts file that is not named *.test.ts is not a test file', () => {
    write('tests/helpers.ts', JS_TEST);
    assert.ok(defined(errors()[0]).includes('ships no tests'));
  });
});

describe('empty test file', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  test('a javascript file with only imports fails', () => {
    write('tests/a.test.js', "import test from 'node:test';\n");
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('tests/a.test.js defines no tests'));
  });

  test('a typescript file with only imports fails', () => {
    write('tests/a.test.ts', "import test from 'node:test';\n");
    assert.ok(defined(errors()[0]).includes('tests/a.test.ts defines no tests'));
  });

  test('a registerPackageSmoke call counts because the harness supplies the tests', () => {
    write(
      'tests/skill.test.ts',
      "import { registerPackageSmoke, Skill } from './skill-smoke.ts';\n\n" +
        'registerPackageSmoke(new Skill(import.meta.filename));\n'
    );
    write('tests/skill-smoke.ts', 'export const HARNESS = 1;\n');
    assert.deepEqual(errors(), []);
  });

  test('a commented out test does not count', () => {
    write('tests/skill.test.ts', "// test('works', () => {});\n");
    assert.ok(defined(errors()[0]).includes('defines no tests'));
  });
});

describe('script coverage', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  test('a script no test names fails', () => {
    write('scripts/build.js', 'export const x = 1;\n');
    write('tests/other.test.js', JS_TEST);
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('[tpm-sample] scripts/build.js has no test'));
  });

  test('an import, a spawn or a path join in a test covers a script', () => {
    write('scripts/slides_api.js', '');
    write('scripts/extract_jira.ts', '');
    write('scripts/synth.mjs', '');
    write(
      'tests/api.test.js',
      `${JS_TEST}import '../scripts/slides_api.js';\n` +
        "const synth = await import('../scripts/synth');\n" +
        "spawnSync('node', [path.join(root, 'scripts', 'extract_jira.ts')]);\n"
    );
    assert.deepEqual(errors(), []);
  });

  test('a url in a test is not mistaken for a comment', () => {
    write('scripts/slides_api.js', '');
    write(
      'tests/api.test.js',
      `${JS_TEST}spawnSync('node', ['https://example.com', '../scripts/slides_api.js']);\n`
    );
    assert.deepEqual(errors(), []);
  });

  test('a test file named for the script that never references it fails', () => {
    write('scripts/extract_jira.js', '');
    write('scripts/prior_review.ts', '');
    write('tests/extract-jira.test.js', JS_TEST);
    write('tests/prior-review.test.ts', JS_TEST);
    const found = errors();
    assert.equal(found.length, 2, found.join('\n'));
    assert.ok((found[0] ?? '').includes('scripts/extract_jira.js has no test'));
    assert.ok((found[1] ?? '').includes('scripts/prior_review.ts has no test'));
  });

  test('a comment or an assertion naming the script does not count', () => {
    write('scripts/slides_api.js', '');
    const bodies = [
      '// covers ../scripts/slides_api.js\n',
      '/* slides_api.js is tested\n   in another file */\n',
      "assert.ok(text.includes('slides_api.js'));\n",
      "const note = 1; // see 'slides_api.js'\n",
    ];
    for (const body of bodies) {
      write('tests/api.test.js', JS_TEST + body);
      const found = errors();
      assert.equal(found.length, 1, `${body}${found.join('\n')}`);
      assert.ok((found[0] ?? '').includes('scripts/slides_api.js has no test'));
    }
  });

  test('a test title that names the script does not count', () => {
    write('scripts/build.js', '');
    const titles = [
      "test('build.js builds the deck', () => {});\n",
      "it('runs build.js', () => {});\n",
      "describe('build.js', () => {});\n",
      "test.skip('build.js', () => {});\n",
      "test.only(\n  'scripts/build.js',\n  () => {}\n);\n",
      'test(`build.js ${1}`, () => {});\n',
      "test('build', () => {});\n",
    ];
    for (const title of titles) {
      write('tests/build.test.js', JS_TEST + title);
      const found = errors();
      assert.equal(found.length, 1, `${title}${found.join('\n')}`);
      assert.ok(found[0]?.includes('scripts/build.js has no test'), title);
    }
  });

  test('a title does not hide a real reference in the same test', () => {
    write('scripts/build.js', '');
    write(
      'tests/build.test.js',
      `${JS_TEST}test('build.js runs', () => {\n  spawnSync('node', [join(root, 'scripts', 'build.js')]);\n});\n`
    );
    assert.deepEqual(errors(), []);
  });

  test('a string that only a test title, a variable or an assertion holds does not count', () => {
    write('scripts/build.js', '');
    const bodies = [
      "const SCRIPT = 'scripts/build.js';\n",
      "assert.ok(existsSync('scripts/build.js'));\n",
      "console.log('scripts/build.js');\n",
      "test('runs', () => assert.equal(readText('build.js'), ''));\n",
    ];
    for (const body of bodies) {
      write('tests/build.test.js', JS_TEST + body);
      const found = errors();
      assert.equal(found.length, 1, `${body}${found.join('\n')}`);
    }
  });

  test('a spawn, exec, require, url or import reference counts across lines', () => {
    write('scripts/a.js', '');
    write('scripts/b.js', '');
    write('scripts/c.js', '');
    write('scripts/d.js', '');
    write('scripts/e.js', '');
    write(
      'tests/refs.test.js',
      `${JS_TEST}spawnSync(\n  'node',\n  [\n    'scripts/a.js',\n  ],\n);\n` +
        "execFileSync('node', [resolve(here, '../scripts/b.js')]);\n" +
        "const c = require('../scripts/c.js');\n" +
        "const d = new URL('../scripts/d.js', import.meta.url);\n" +
        "import {\n  e,\n} from '../scripts/e.js';\n"
    );
    assert.deepEqual(errors(), []);
  });

  test('the error says what counts', () => {
    write('scripts/build.js', '');
    write('tests/other.test.js', JS_TEST);
    assert.ok((errors()[0] ?? '').includes('import it, or run it by name'));
  });

  test('nested scripts are covered too', () => {
    write('scripts/lib/parse.js', '');
    write('tests/skill.test.ts', JS_TEST);
    const found = errors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(
      (found[0] ?? '').startsWith('[tpm-sample] scripts/lib/parse.js has no test: import it')
    );
    assert.ok((found[0] ?? '').includes('(for example tests/parse.test.ts)'));
  });

  test('non code files under scripts are ignored, python included', () => {
    write('scripts/README.md', 'notes');
    write('scripts/data.json', '{}');
    write('scripts/build.py', 'X = 1\n');
    write('tests/skill.test.ts', JS_TEST);
    assert.deepEqual(errors(), []);
  });

  test('typescript scripts need a test, and the fix names a .test.ts file', () => {
    write('scripts/build_deck.ts', 'export const x = 1;\n');
    write('scripts/lib/parse.mts', 'export const y = 1;\n');
    write('tests/other.test.ts', JS_TEST);
    const found = errors();
    assert.equal(found.length, 2, found.join('\n'));
    assert.ok(
      (found[0] ?? '').startsWith('[tpm-sample] scripts/build_deck.ts has no test: import it')
    );
    assert.ok((found[0] ?? '').includes('(for example tests/build_deck.test.ts)'));
    assert.ok(
      (found[1] ?? '').startsWith('[tpm-sample] scripts/lib/parse.mts has no test: import it')
    );
    assert.ok((found[1] ?? '').includes('(for example tests/parse.test.ts)'));
  });

  test('a .test.ts file covers typescript scripts by importing them', () => {
    write('scripts/build_deck.ts', '');
    write('scripts/slides_api.ts', '');
    write('tests/deck.test.ts', `${JS_TEST}import '../scripts/build_deck.ts';\n`);
    write('tests/api.test.ts', `${JS_TEST}import '../scripts/slides_api.ts';\n`);
    assert.deepEqual(errors(), []);
  });
});

describe('harness copy', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  test('a skill-smoke.ts copy that drifted from the typescript template fails', () => {
    write('tests/skill.test.ts', `import { HARNESS } from './skill-smoke.ts';\n${JS_TEST}`);
    write('tests/skill-smoke.ts', 'export const HARNESS = 2;\n');
    assert.deepEqual(errors(), [
      '[tpm-sample] tests/skill-smoke.ts differs from templates/skill/tests/skill-smoke.ts; ' +
        'edit the template, then copy it into every skill that ships it',
    ]);
  });

  test('an identical skill-smoke.ts copy passes', () => {
    write('tests/skill.test.ts', `import { HARNESS } from './skill-smoke.ts';\n${JS_TEST}`);
    write('tests/skill-smoke.ts', 'export const HARNESS = 1;\n');
    assert.deepEqual(errors(), []);
  });

  test('a skill-smoke.ts copy with no typescript template to match fails', () => {
    rmSync(tsTemplate);
    write('tests/skill.test.ts', JS_TEST);
    write('tests/skill-smoke.ts', 'export const HARNESS = 1;\n');
    assert.deepEqual(errors(), [
      '[tpm-sample] tests/skill-smoke.ts differs from templates/skill/tests/skill-smoke.ts; ' +
        'edit the template, then copy it into every skill that ships it',
    ]);
  });

  test('importing skill-smoke.ts without shipping it fails', () => {
    write('tests/skill.test.ts', `import { HARNESS } from './skill-smoke.ts';\n${JS_TEST}`);
    assert.deepEqual(errors(), [
      '[tpm-sample] tests/skill.test.ts imports ./skill-smoke.ts but tests/skill-smoke.ts is missing',
    ]);
  });
});

describe('smoke suite', () => {
  beforeEach(setUp);
  afterEach(tearDown);

  const SMOKE =
    "import { registerPackageSmoke, Skill } from './skill-smoke.ts';\n\n" +
    'registerPackageSmoke(new Skill(import.meta.filename));\n';

  function smokeErrors(): string[] {
    return smokeSuiteErrors('tpm-sample', skill);
  }

  test('a skill with only script tests must still run the smoke checks', () => {
    write('scripts/build.ts', '');
    write('tests/build.test.ts', `${JS_TEST}import '../scripts/build.ts';\n`);
    const found = smokeErrors();
    assert.equal(found.length, 1, found.join('\n'));
    assert.ok(defined(found[0]).includes('[tpm-sample] tests/skill.test.ts must call'));
    assert.ok(defined(found[0]).includes('templates/skill/tests/skill.test.ts'));
  });

  test('a skill.test.ts without the registerPackageSmoke call fails', () => {
    for (const body of [JS_TEST, `// registerPackageSmoke(skill);\n${JS_TEST}`]) {
      write('tests/skill.test.ts', body);
      assert.equal(smokeErrors().length, 1, body);
    }
  });

  test('the call in another test file does not count', () => {
    write('tests/other.test.ts', SMOKE);
    assert.equal(smokeErrors().length, 1);
  });

  test('the call in skill.test.ts passes', () => {
    write('tests/skill.test.ts', SMOKE + JS_TEST);
    assert.deepEqual(smokeErrors(), []);
  });

  test('a skill with no tests is left to the ships-no-tests error', () => {
    assert.deepEqual(smokeErrors(), []);
  });
});

describe('repo skills', () => {
  const skillPaths = readdirSync(SKILLS)
    .filter((name) => existsSync(join(SKILLS, name, 'SKILL.md')))
    .sort()
    .map((name) => join(SKILLS, name));

  test('every skill ships tests', () => {
    assert.ok(skillPaths.length >= 15, `${skillPaths.length} skills`);
    const problems = skillPaths.flatMap((path) =>
      coverageErrors({ skillDir: basename(path), skillPath: path })
    );
    assert.deepEqual(problems, []);
  });

  test('every skill runs the shared smoke checks', () => {
    const problems = skillPaths.flatMap((path) => smokeSuiteErrors(basename(path), path));
    assert.deepEqual(problems, []);
  });

  test('no skill ships the retired python harness', () => {
    const left = skillPaths.filter(
      (path) =>
        existsSync(join(path, 'tests', 'skill_smoke.py')) ||
        existsSync(join(path, 'tests', 'test_skill.py'))
    );
    assert.deepEqual(left, []);
    assert.ok(!existsSync(join(REPO_ROOT, 'templates', 'skill', 'tests', 'skill_smoke.py')));
  });

  test('every shipped skill-smoke.ts matches the typescript template', () => {
    const copies = skillPaths
      .map((path) => join(path, 'tests', 'skill-smoke.ts'))
      .filter((path) => existsSync(path));
    assert.ok(copies.length >= 12, `${copies.length} copies`);
    const harness = readFileSync(TS_HARNESS_TEMPLATE);
    for (const copy of copies) assert.ok(readFileSync(copy).equals(harness), copy);
  });

  test('the template ships a starter test that passes the rule', () => {
    assert.ok(definesTests(join(REPO_ROOT, 'templates', 'skill', 'tests', 'skill.test.ts')));
  });
});
