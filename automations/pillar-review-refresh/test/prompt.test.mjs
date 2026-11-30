import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..', '..');
const read = (path) => readFileSync(join(repoRoot, path), 'utf8');
const prompt = read('automations/pillar-review-refresh/PROMPT.md');
const readme = read('automations/pillar-review-refresh/README.md');
const FOLDER_ID = '1bw-jLnkvjhmcYocpqzrEtK_UOv7qaB3W';

test('the first line says where the prompt is read from and which test guards it', () => {
  const first = prompt.split('\n')[0];
  assert.match(first, /^<!--.*read from master.*promptVersion.*test\/prompt\.test\.mjs.*-->$/);
});

test('the title carries a promptVersion of the form pillar-review-refresh/<n>', () => {
  const title = prompt.split('\n').find((line) => line.startsWith('# '));
  assert.match(title, /^# Pillar review refresh \(promptVersion: pillar-review-refresh\/[1-9]\d*\)$/);
});

test('every repo path the prompt names exists', () => {
  const named = [...prompt.matchAll(/`([\w.\-/<>]+\.(?:md|py|mjs|json|sh|yml))`/g)].map((m) => m[1]);
  const paths = named.filter(
    (name) => (name.includes('/') || name === 'AGENTS.md') && !name.includes('<')
  );
  assert.ok(paths.length >= 5, 'expected the prompt to name several repo files');
  for (const path of paths) {
    const resolved = path.startsWith('references/')
      ? `skills/tpm-pillar-review-expert/${path}`
      : path;
    assert.ok(existsSync(join(repoRoot, resolved)), `${path} does not exist`);
  }
});

test('the prompt and README name the Pillar Reviews Drive folder', () => {
  assert.ok(prompt.includes(FOLDER_ID));
  assert.ok(readme.includes(FOLDER_ID));
});

test('the discovery queries in refresh.md use the same folder ID', () => {
  const refresh = read('skills/tpm-pillar-review-expert/references/refresh.md');
  assert.ok(refresh.includes(FOLDER_ID));
});

test('the hard rules keep Drive read-only, one PR, and the skill folder only', () => {
  assert.match(prompt, /Google Drive is read-only/);
  assert.match(prompt, /Never create, edit, move, share, or trash a Drive file/);
  assert.match(prompt, /At most one pull request per run/);
  assert.match(prompt, /Edit only `skills\/tpm-pillar-review-expert\/`/);
  assert.match(prompt, /Never push to master/);
});

test('the prompt bumps the skill with the repo command and that command exists', () => {
  assert.match(prompt, /pnpm run bump:skill -- tpm-pillar-review-expert patch/);
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts['bump:skill']);
});

test('the prompt names the manifest, the refresh method, and the skill it maintains', () => {
  for (const file of ['manifest.md', 'refresh.md']) {
    assert.ok(existsSync(join(repoRoot, 'skills/tpm-pillar-review-expert/references', file)));
    assert.ok(prompt.includes(file));
  }
  assert.ok(existsSync(join(repoRoot, 'skills/tpm-pillar-review-expert/SKILL.md')));
});

test('the PR title in the prompt is fixed and carries no Jira key', () => {
  assert.ok(prompt.includes('chore(cursor-refresh): absorb new Pillar Review material'));
  assert.doesNotMatch(prompt, /TPMO-\d+/);
});

test('the README setup matches the prompt path', () => {
  assert.ok(readme.includes('automations/pillar-review-refresh/PROMPT.md'));
});
