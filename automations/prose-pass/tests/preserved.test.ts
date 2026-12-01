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

const QUERY = 'issue in linkedIssues("TPMO-1329", "depends upon")';
const CODE_CHANGED = /fenced code block changed/;

function flagged(before: string, after: string, expected: RegExp): void {
  const problems = compare(before, after);
  assert.ok(
    problems.some((problem) => expected.test(problem)),
    `not caught: ${JSON.stringify(problems)}`
  );
}

test('a fence nested in a list item is code: a changed command is caught, a re-indent is not', () => {
  const before = `1. Run the query:\n\n    \`\`\`\n    ${QUERY}\n    \`\`\`\n`;
  flagged(before, before.replace('depends upon', 'blocks'), CODE_CHANGED);
  assert.deepEqual(compare(before, before.replace(/^ {4}/gm, '   ')), []);
  assert.deepEqual(compare(before, before.replace('Run the query', 'Run this query')), []);
});

test('a nested heading is a heading, so renaming it is caught', () => {
  const before = '- Item\n\n    ## Sub\n';
  flagged(before, before.replace('Sub', 'Part'), /headings changed/);
});

test('an indented fence inside an open fence stays content', () => {
  const before = `Example:\n\n\`\`\`md\n1. Run:\n\n    \`\`\`\n    ${QUERY}\n    \`\`\`\n\`\`\`\n\nAfter 3.\n`;
  flagged(before, before.replace('depends upon', 'blocks'), CODE_CHANGED);
  flagged(before, before.replace('After 3.', 'After 4.'), /numbers changed/);
});

test('a fence line with an info string inside an open fence stays content', () => {
  const longer = '````md\n```bash\necho hi\n```\n````\n';
  flagged(longer, longer.replace('echo hi', 'echo bye'), CODE_CHANGED);
  const infoLine = '```\nrun this\n```bash\necho hi\n```\n';
  flagged(infoLine, infoLine.replace('echo hi', 'echo bye'), CODE_CHANGED);
});

test('triple-backtick inline code at the start of a line is inline code, not a fence', () => {
  const before = `- Use\n\n    \`\`\`npm ci\`\`\` first.\n\n## Next\n\nWait 30 seconds.\n\n\`\`\`\n${QUERY}\n\`\`\`\n`;
  flagged(before, before.replace('depends upon', 'blocks'), CODE_CHANGED);
  flagged(before, before.replace('Wait 30', 'Wait 31'), /numbers changed/);
  flagged(before, before.replace('## Next', '## Then'), /headings changed/);
  assert.deepEqual(
    compare(before, before.replace('Wait 30 seconds.', 'Wait 30 seconds, then go on.')),
    []
  );
});

test('a 4-space indented block outside a list is code, not headings or prose', () => {
  const before = 'Install:\n\n    # install deps\n    npm ci 2\n\nAfter 3.\n';
  flagged(before, before.replace('npm ci', 'npm install'), CODE_CHANGED);
  const problems = compare(before, before.replace('install deps', 'get deps'));
  assert.ok(problems.some((problem) => CODE_CHANGED.test(problem)));
  assert.ok(!problems.some((problem) => /headings changed/.test(problem)), 'not a heading');
  assert.deepEqual(compare(before, before.replace('Install:', 'To install:')), []);
});

test('a column-0 paragraph right after a list fence ends the list', () => {
  const before = '- Step\n\n  ```sh\n  npm ci\n  ```\nThen run the check:\n    ## Sub\n    text\n';
  assert.deepEqual(compare(before, before.replace('## Sub', '## Other')), []);
  flagged(before, before.replace('npm ci', 'npm install'), CODE_CHANGED);
  assert.deepEqual(compare(before, before.replace('Then run', 'Next, run')), []);
  const later = `${before}\nAfter that:\n\n    ${QUERY}\n`;
  flagged(later, later.replace('depends upon', 'blocks'), CODE_CHANGED);
});

test('an indented line that continues a paragraph is prose', () => {
  const before = 'Wait 30\n    seconds, then 2 more.\n';
  assert.deepEqual(compare(before, before.replace('then 2 more', 'then 2 more times')), []);
  flagged(before, before.replace('Wait 30', 'Wait 31'), /numbers changed/);
  flagged(before, before.replace('then 2', 'then 3'), /numbers changed/);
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
    'skills/tpm-raid-log/references/process-reference.md',
    'templates/skill/references/process-reference.md',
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
    'skills/../AGENTS.md/references/process-reference.md',
  ]) {
    assert.ok(!SCOPE_RE.test(bad), bad);
  }
});

const run = (...args: string[]) =>
  spawnSync('node', [script, ...args], { cwd: repoRoot, encoding: 'utf8' });

test('the CLI passes every in-scope file on HEAD and prints one JSON line each', () => {
  const result = run('--base', 'HEAD', 'AGENTS.md', 'skills/tpm-raid-log/references/process-reference.md');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const lines = result.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { path: string; ok: boolean });
  assert.deepEqual(
    lines.map((line) => [line.path, line.ok]),
    [
      ['AGENTS.md', true],
      ['skills/tpm-raid-log/references/process-reference.md', true],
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
      ':(glob)skills/*/references/process-reference.md',
      'templates/skill/references/process-reference.md',
    ],
    { cwd: repoRoot, encoding: 'utf8' }
  )
    .stdout.split('\n')
    .filter(Boolean);
  assert.ok(listed.length >= 6);
  for (const path of listed) assert.ok(SCOPE_RE.test(path), path);
  assert.ok(readFileSync(join(repoRoot, 'AGENTS.md'), 'utf8').length > 0);
});
