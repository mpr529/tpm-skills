/**
 * The repo owns no Python: no source, no uv project, no Ruff. Third-party CI tools still run on
 * uv and are not repo code: `scripts/install-skill-evaluator.sh` installs SkillEvaluator,
 * SkillSpector and Bandit with uv in `checks / skill-evaluator`, and `checks / workflow-lint`
 * runs zizmor through `uvx`. Neither tracks a Python file.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const root = join(import.meta.dirname, '..');
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);

test('the repo tracks no Python, ruff or uv files', () => {
  const offenders = tracked.filter((file) =>
    /(^|\/)(pyproject\.toml|uv\.lock|ruff\.toml|requirements[^/]*\.txt)$|\.py$/.test(file)
  );
  assert.deepEqual(offenders, []);
});

test('package.json has no Python scripts', () => {
  const text = readFileSync(join(root, 'package.json'), 'utf8');
  assert.doesNotMatch(text, /lint:py|format:py|test:python|test:github|python3|ruff|pycache|\.pyc/);
});

test('no shell script, hook or workflow runs Python', () => {
  const offenders = tracked
    .filter((file) => /\.(sh|ya?ml)$/.test(file) || file.startsWith('.husky/'))
    .filter((file) =>
      /^#!.*python|\bpython3?\s+(-[cm]?\s|<<|[\w./-]+\.py\b)/m.test(
        readFileSync(join(root, file), 'utf8')
      )
    );
  assert.deepEqual(offenders, []);
});
