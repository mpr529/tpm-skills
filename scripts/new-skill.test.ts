import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { parse } from 'yaml';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const NAME = 'tpm-sample-scaffold';

/** The scaffold may still be `.mjs` while the TypeScript migration is in flight. */
const newSkillScript = ['new-skill.ts', 'new-skill.mjs']
  .map((file) => join(repoRoot, 'scripts', file))
  .find((path) => existsSync(path));

/**
 * Runs the Python validators in process against `root`, the way `pnpm validate:skills` runs
 * them against the repo; they take their repo root from module globals, not arguments.
 */
const VALIDATE_IN_ROOT = `
import json, sys
from pathlib import Path
from unittest import mock

sys.path.insert(0, sys.argv[1])
import validate_marketplace
import validate_skills

root = Path(sys.argv[2])
with (
    mock.patch.object(validate_skills, "REPO_ROOT", root),
    mock.patch.object(validate_skills, "SKILLS", root / "skills"),
    mock.patch.object(
        validate_skills, "CONFIG_PATH", root / "scripts" / "validate_skills.config.json"
    ),
):
    errors, warnings = validate_skills.collect_errors_and_warnings(strict_duplicate_triggers=True)
manifest_errors = validate_marketplace.collect_errors(
    root / "marketplace.yaml", root, root / "skills"
)
print(json.dumps({"errors": errors, "warnings": warnings, "manifest_errors": manifest_errors}))
`;

interface ValidatorResult {
  errors: string[];
  warnings: string[];
  manifest_errors: string[];
}

interface Marketplace {
  plugins: Record<string, { skills: string[] }>;
}

describe('new-skill scaffold', () => {
  let root = '';

  beforeEach(() => {
    assert.ok(newSkillScript, 'scripts/new-skill.ts (or .mjs) is missing');
    root = realpathSync(mkdtempSync(join(tmpdir(), 'new-skill-')));
    mkdirSync(join(root, 'scripts'));
    mkdirSync(join(root, 'skills'));
    copyFileSync(newSkillScript, join(root, 'scripts', basename(newSkillScript)));
    cpSync(join(repoRoot, 'templates'), join(root, 'templates'), { recursive: true });
    cpSync(join(repoRoot, 'assets'), join(root, 'assets'), { recursive: true });
    for (const name of ['marketplace.yaml', 'README.md']) {
      copyFileSync(join(repoRoot, name), join(root, name));
    }
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function runNewSkill(...args: string[]): SpawnSyncReturns<string> {
    const script = join(root, 'scripts', basename(newSkillScript ?? ''));
    return spawnSync('node', [script, ...args], { cwd: root, encoding: 'utf8' });
  }

  test('scaffold passes the validators', () => {
    const proc = runNewSkill('--', NAME);
    assert.equal(proc.status, 0, proc.stderr);
    const skill = join(root, 'skills', NAME);
    assert.ok(existsSync(join(skill, 'SKILL.md')));
    assert.ok(existsSync(join(skill, 'process-reference.md')));
    assert.ok(!readFileSync(join(skill, 'SKILL.md'), 'utf8').includes('{{'));
    const harness = join('test', 'skill_smoke.py');
    assert.deepEqual(
      readFileSync(join(skill, harness)),
      readFileSync(join(repoRoot, 'templates', 'skill', harness))
    );
    const starter = readFileSync(join(skill, 'test', 'test_skill.py'), 'utf8');
    assert.ok(starter.includes(`Tests for the ${NAME} skill`), starter);
    assert.ok(!starter.includes('{{'));

    const validate = spawnSync(
      'python3',
      ['-c', VALIDATE_IN_ROOT, join(repoRoot, 'scripts'), root],
      { encoding: 'utf8' }
    );
    assert.equal(validate.status, 0, validate.stderr);
    const result = JSON.parse(validate.stdout) as ValidatorResult;
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(
      result.manifest_errors.filter((error) => !error.includes('does not resolve')),
      [],
      result.manifest_errors.join('\n')
    );

    const manifest = parse(readFileSync(join(root, 'marketplace.yaml'), 'utf8')) as Marketplace;
    const listed = Object.values(manifest.plugins).flatMap((plugin) => plugin.skills);
    assert.ok(listed.includes(`skills/${NAME}`), listed.join('\n'));
    assert.deepEqual(listed, [...listed].sort());
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    assert.ok(readme.includes(`| [${NAME}](skills/${NAME}/SKILL.md) |`));
  });

  test('rejects bad or existing names', () => {
    assert.equal(runNewSkill('Bad_Name').status, 1);
    mkdirSync(join(root, 'skills', NAME));
    const proc = runNewSkill(NAME);
    assert.equal(proc.status, 1);
    assert.ok(proc.stderr.includes('already exists'), proc.stderr);
  });

  test('templates are not treated as skills', () => {
    assert.ok(!existsSync(join(repoRoot, 'skills', 'skill')));
    assert.ok(!existsSync(join(repoRoot, 'templates', 'skill', '.no-process-reference')));
  });
});
