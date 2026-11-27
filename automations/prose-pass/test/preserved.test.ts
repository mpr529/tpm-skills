import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { SCOPE_RE, compare } from '../preserved.ts';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, '..', 'preserved.ts');
const repoRoot = join(here, '..', '..', '..');

const DOC = `# tpm-sample — process reference

**Version:** 1.2.0

---

## Purpose

A RAID log is the single source of truth for a program. It is important to note that it does not replace status reports.

Run \`pnpm validate:skills\` before you push. See [CONTRIBUTING.md](../../CONTRIBUTING.md#adding-a-skill) and https://example.com/guide.

Every risk must have an owner, and only the TPM closes it within 5 business days.

| Field | Meaning |
| --- | --- |
| Owner | Who closes it |
| Due | 10 days after raise |

\`\`\`bash
pnpm run bump:skill -- tpm-sample patch "note"
\`\`\`

<!-- hygiene-ignore: documents the rule -->

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.2.0 | 2026-11-01 | TPM Skills Repository | First release. |
`;

const edit = (from: string, to: string): string => {
  assert.ok(DOC.includes(from), `fixture lacks ${from}`);
  return DOC.replace(from, to);
};

test('an unchanged file and a wording-only edit pass', () => {
  assert.deepEqual(compare(DOC, DOC), []);
  assert.deepEqual(
    compare(DOC, edit('It is important to note that it does not', 'It does not')),
    []
  );
  assert.deepEqual(compare(DOC, edit('single source of truth', 'one source of truth')), []);
});

test('a contraction is the same negation as its long form', () => {
  assert.deepEqual(compare(DOC, edit('does not replace', "doesn't replace")), []);
});

test('a bump:skill release passes: new changelog row, new version line', () => {
  const bumped = DOC.replace('**Version:** 1.2.0', '**Version:** 1.2.1').replace(
    '| --- | --- | --- | --- |\n',
    '| --- | --- | --- | --- |\n| 1.2.1 | 2026-12-25 | TPM Skills Repository | Edit wording. |\n'
  );
  assert.deepEqual(compare(DOC, bumped), []);
});

test('each kind of meaning change is rejected', () => {
  const cases: [string, string, string, RegExp][] = [
    ['a dropped negation', 'does not replace', 'replaces', /guard words.*not \(1 -> 0\)/],
    ['a dropped must', 'must have', 'has', /guard words.*must/],
    ['a dropped only', 'only the TPM', 'the TPM', /guard words.*only/],
    ['a changed number', '5 business days', '3 business days', /numbers changed/],
    ['a changed command', '`pnpm validate:skills`', '`pnpm test`', /inline code changed/],
    ['a changed link', '#adding-a-skill)', '#adding-skills)', /link targets changed/],
    ['a changed URL', 'https://example.com/guide', 'https://example.com/docs', /URLs changed/],
    ['a renamed heading', '## Purpose', '## Why this exists', /headings changed/],
    ['a changed code block', 'patch "note"', 'minor "note"', /fenced code block changed/],
    ['a removed table row', '| Due | 10 days after raise |\n', '', /table gained or lost/],
    ['a removed marker', '<!-- hygiene-ignore: documents the rule -->', '', /tool-read markers/],
    ['an edited changelog row', 'First release.', 'Initial release.', /changelog lines/],
  ];
  for (const [label, from, to, expected] of cases) {
    const problems = compare(DOC, edit(from, to));
    assert.ok(
      problems.some((p) => expected.test(p)),
      `${label} was not caught: ${JSON.stringify(problems)}`
    );
  }
});

test('frontmatter and shared blocks must stay exactly the same', () => {
  const withMeta = `---\nname: x\nversion: 1.0.0\nupdated: 2026-11-01\n---\n${DOC}`;
  assert.deepEqual(
    compare(withMeta, withMeta.replace('updated: 2026-11-01', 'updated: 2026-12-25')),
    []
  );
  assert.ok(
    compare(withMeta, withMeta.replace('name: x', 'name: y')).includes('frontmatter changed')
  );
  const shared = edit(
    '## Changelog',
    '<!-- shared-block:chooser -->\nPick one.\n<!-- /shared-block:chooser -->\n\n## Changelog'
  );
  assert.ok(
    compare(shared, shared.replace('Pick one.', 'Choose one.')).some((p) =>
      p.startsWith('tool-read markers')
    )
  );
});

test('the scope pattern admits only the prose files the prompt names', () => {
  for (const ok of [
    'README.md',
    'AGENTS.md',
    'REVIEW.md',
    'CONTRIBUTING.md',
    'skills/tpm-raid-log/process-reference.md',
    'templates/skill/process-reference.md',
  ]) {
    assert.ok(SCOPE_RE.test(ok), ok);
  }
  for (const bad of [
    'SECURITY.md',
    '.github/pull_request_template.md',
    '.cursor/BUGBOT.md',
    'skills/tpm-raid-log/SKILL.md',
    'skills/tpm-raid-log/references/raid_references.md',
    'automations/prose-pass/README.md',
    'templates/skill/SKILL.md',
    '../README.md',
    'skills/../AGENTS.md/process-reference.md',
  ]) {
    assert.ok(!SCOPE_RE.test(bad), bad);
  }
});

const run = (...args: string[]) =>
  spawnSync('node', [script, ...args], { cwd: repoRoot, encoding: 'utf8' });

test('the CLI passes every in-scope file on HEAD and prints one JSON line each', () => {
  const result = run('--base', 'HEAD', 'AGENTS.md', 'skills/tpm-raid-log/process-reference.md');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const lines = result.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { path: string; ok: boolean });
  assert.deepEqual(
    lines.map((line) => [line.path, line.ok]),
    [
      ['AGENTS.md', true],
      ['skills/tpm-raid-log/process-reference.md', true],
    ]
  );
});

test('the CLI refuses paths outside the scope, bad refs, and missing arguments', () => {
  assert.equal(run('--base', 'HEAD', 'SECURITY.md').status, 2);
  assert.equal(run('--base', 'HEAD', 'skills/tpm-raid-log/SKILL.md').status, 2);
  assert.equal(run('--base', '--upload-pack=x', 'AGENTS.md').status, 2);
  assert.equal(run('--base', 'HEAD').status, 2);
  assert.equal(run('AGENTS.md').status, 2);
});

test('every file the scope command lists today is one the CLI accepts', () => {
  const listed = spawnSync(
    'git',
    [
      'ls-files',
      '--',
      'README.md',
      'AGENTS.md',
      'REVIEW.md',
      'CONTRIBUTING.md',
      ':(glob)skills/*/process-reference.md',
      'templates/skill/process-reference.md',
    ],
    { cwd: repoRoot, encoding: 'utf8' }
  )
    .stdout.split('\n')
    .filter(Boolean);
  assert.ok(listed.length >= 6);
  for (const path of listed) assert.ok(SCOPE_RE.test(path), path);
  assert.ok(readFileSync(join(repoRoot, 'AGENTS.md'), 'utf8').length > 0);
});
