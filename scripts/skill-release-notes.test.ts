import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'skill-release-notes.ts');

function makeRepo() {
  const repo = mkdtempSync(join(tmpdir(), 'skill-release-notes-'));
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test User');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'tag.gpgsign', 'false');
  const writeSkill = ({
    name,
    version,
    ciOnly = false,
    legacy = false,
  }: {
    name: string;
    version: string;
    ciOnly?: boolean;
    legacy?: boolean;
  }): void => {
    const dir = join(repo, 'skills', name);
    mkdirSync(dir, { recursive: true });
    const fields = legacy ? `version: ${version}` : `metadata:\n  version: "${version}"`;
    writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\n${fields}\n---\nBody\n`);
    if (ciOnly) writeFileSync(join(dir, '.no-process-reference'), '');
  };
  const commit = (message: string): void => {
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', message);
  };
  const notes = (...args: string[]): string =>
    execFileSync('node', [script, ...args], { cwd: repo, encoding: 'utf8' }).trim();
  return { repo, git, writeSkill, commit, notes };
}

test('lists version changes, added and removed skills since the previous tag', (t) => {
  const { repo, git, writeSkill, commit, notes } = makeRepo();
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  writeSkill({ name: 'tpm-bumped', version: '1.0.0' });
  writeSkill({ name: 'tpm-same', version: '2.0.0' });
  writeSkill({ name: 'tpm-gone', version: '0.1.0' });
  writeSkill({ name: 'ci-only-example', version: '1.0.0', ciOnly: true });
  commit('release 0.1.0');
  git('tag', 'v0.1.0');

  writeSkill({ name: 'tpm-bumped', version: '1.1.0' });
  writeSkill({ name: 'tpm-new', version: '1.0.0' });
  writeSkill({ name: 'ci-only-example', version: '1.1.0', ciOnly: true });
  rmSync(join(repo, 'skills', 'tpm-gone'), { recursive: true });
  commit('changes');

  assert.equal(
    notes(),
    [
      'Skill changes v0.1.0..HEAD:',
      '- tpm-bumped: 1.0.0 → 1.1.0',
      '- tpm-gone: removed (was 0.1.0)',
      '- tpm-new: added at 1.0.0',
    ].join('\n')
  );
});

test('reads a top-level version on the old ref and metadata.version on the new one', (t) => {
  const { repo, git, writeSkill, commit, notes } = makeRepo();
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  writeSkill({ name: 'tpm-moved', version: '1.0.0', legacy: true });
  commit('release 0.1.0');
  git('tag', 'v0.1.0');

  writeSkill({ name: 'tpm-moved', version: '1.0.1' });
  commit('moves the fields under metadata');

  assert.equal(notes(), 'Skill changes v0.1.0..HEAD:\n- tpm-moved: 1.0.0 → 1.0.1');
});

test('uses the tag before HEAD when HEAD is itself tagged, and reports no changes', (t) => {
  const { repo, git, writeSkill, commit, notes } = makeRepo();
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  writeSkill({ name: 'tpm-a', version: '1.0.0' });
  commit('first');
  git('tag', 'v0.1.0');
  writeFileSync(join(repo, 'README.md'), 'ci only\n');
  commit('ci-only merge');
  git('tag', 'v0.1.1');

  assert.equal(notes(), 'Skill changes v0.1.0..HEAD:\n- none');
  assert.equal(notes('--', 'v0.1.0', 'v0.1.1'), 'Skill changes v0.1.0..v0.1.1:\n- none');
});

test('fails on a ref that does not exist instead of reporting every skill as removed', (t) => {
  const { repo, git, writeSkill, commit } = makeRepo();
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  writeSkill({ name: 'tpm-a', version: '1.0.0' });
  commit('first');
  git('tag', 'v0.1.0');

  for (const refs of [
    ['v0.1.0', 'v9.9.9'],
    ['v9.9.9', 'HEAD'],
  ]) {
    const result = spawnSync('node', [script, ...refs], { cwd: repo, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Unknown ref v9\.9\.9.*git fetch --tags/);
  }
});
