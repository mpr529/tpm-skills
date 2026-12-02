import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { SCOPE_RE, compare, measure, wordDiff } from '../preserved.ts';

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
  assert.deepEqual(compare(DOC, edit('single source of truth', 'sole source of truth')), []);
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
  assert.deepEqual(compare(before, before.replace('Wait 30 seconds.', 'Hold 30 seconds.')), []);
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
  assert.deepEqual(
    compare(before, before.replace('Then run the check', 'Then run this check')),
    []
  );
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
    'CONTRIBUTING.md',
    'skills/tpm-raid-log/references/process-reference.md',
    'templates/skill/references/process-reference.md',
  ]) {
    assert.ok(SCOPE_RE.test(ok), ok);
  }
  for (const bad of [
    'AGENTS.md',
    'REVIEW.md',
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
  const result = run(
    '--base',
    'HEAD',
    'README.md',
    'skills/tpm-raid-log/references/process-reference.md'
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const lines = result.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { path: string; ok: boolean });
  assert.deepEqual(
    lines.map((line) => [line.path, line['ok']]),
    [
      ['README.md', true],
      ['skills/tpm-raid-log/references/process-reference.md', true],
    ]
  );
});

test('the CLI refuses paths outside the scope, bad refs, and missing arguments', () => {
  assert.equal(run('--base', 'HEAD', 'SECURITY.md').status, 2);
  assert.equal(run('--base', 'HEAD', 'skills/tpm-raid-log/SKILL.md').status, 2);
  assert.equal(run('--base', 'HEAD', 'AGENTS.md').status, 2);
  assert.equal(run('--base', 'HEAD', 'REVIEW.md').status, 2);
  assert.equal(run('--base', '--upload-pack=x', 'README.md').status, 2);
  assert.equal(run('--base', 'HEAD').status, 2);
  assert.equal(run('README.md').status, 2);
});

test('every file the scope command lists today is one the CLI accepts', () => {
  const listed = spawnSync(
    'git',
    [
      'ls-files',
      '--',
      'README.md',
      'CONTRIBUTING.md',
      ':(glob)skills/*/references/process-reference.md',
      'templates/skill/references/process-reference.md',
    ],
    { cwd: repoRoot, encoding: 'utf8' }
  )
    .stdout.split('\n')
    .filter(Boolean);
  assert.ok(listed.length >= 4);
  for (const path of listed) assert.ok(SCOPE_RE.test(path), path);
  assert.ok(readFileSync(join(repoRoot, 'README.md'), 'utf8').length > 0);
});

const POLICY = `# Report rules

Always post the update in the thread. Never email the update to leadership.

Approval is required before the report goes to leadership.

Wait three business days before you post. Reports with no owner go back to the TPM.

Post the report first, then update the tracker.
`;

const policy = (from: string, to: string): string => {
  assert.ok(POLICY.includes(from), `fixture lacks ${from}`);
  return POLICY.replace(from, to);
};

test('the policy fixture itself passes unchanged and with a wording-only edit', () => {
  assert.deepEqual(compare(POLICY, POLICY), []);
  assert.deepEqual(compare(POLICY, policy('go back to the TPM', 'return to the TPM')), []);
});

test('case 1: swapping Always and Never between two clauses is caught by order', () => {
  const swapped = policy(
    'Always post the update in the thread. Never email the update to leadership.',
    'Never post the update in the thread. Always email the update to leadership.'
  );
  assert.ok(!compare(POLICY, swapped).some((problem) => /guard words/.test(problem)));
  flagged(POLICY, swapped, /meaning words changed order/);
});

test('case 2: deleting a requirement sentence with no guard word is caught', () => {
  const dropped = policy('Approval is required before the report goes to leadership.\n\n', '');
  flagged(POLICY, dropped, /sentences changed: 6 -> 5/);
  flagged(POLICY, dropped, /paragraphs changed: 4 -> 3/);
  flagged(POLICY, dropped, /meaning words \(.*\) changed: .*required \(1 -> 0\)/);
});

test('case 3: required to optional is caught', () => {
  flagged(
    POLICY,
    policy('is required before', 'is optional before'),
    /meaning words \(.*\) changed: .*required \(1 -> 0\).*optional \(0 -> 1\)|meaning words \(.*\) changed: .*optional \(0 -> 1\).*required \(1 -> 0\)/
  );
});

test('case 4: before to after is caught', () => {
  flagged(
    POLICY,
    policy('before you post', 'after you post'),
    /meaning words \(.*\) changed: .*before \(2 -> 1\)|meaning words \(.*\) changed: .*after \(0 -> 1\)/
  );
});

test('case 5: three business days to five business days is caught', () => {
  flagged(
    POLICY,
    policy('three business days', 'five business days'),
    /meaning words \(.*\) changed: .*three \(1 -> 0\)/
  );
  flagged(
    POLICY,
    policy('three business days', 'five business days'),
    /meaning words \(.*\) changed: .*five \(0 -> 1\)/
  );
});

test('case 6: inserting one new instruction sentence is caught', () => {
  const added = policy(
    'Wait three business days before you post.',
    'Wait three business days before you post. Agents may skip the owner check for small reports.'
  );
  flagged(POLICY, added, /sentences changed: 6 -> 7/);
  flagged(POLICY, added, /meaning words \(.*\) changed: .*may \(0 -> 1\)/);
});

test('case 7: inserting a 30-word policy paragraph is caught', () => {
  const paragraph =
    'Reports for small programs skip the weekly review, and the owner of a program may close any risk that has stayed open for a month without telling anyone else on the team or the sponsor.';
  assert.ok(paragraph.split(' ').length >= 30);
  const added = policy('Post the report first', `${paragraph}\n\nPost the report first`);
  flagged(POLICY, added, /paragraphs changed: 4 -> 5/);
  flagged(POLICY, added, /net word count changed/);
});

test('case 8: dropping Never and changing a digit are still caught', () => {
  flagged(
    POLICY,
    policy('Never email the update', 'Email the update'),
    /guard words.*never \(1 -> 0\)/
  );
  const digits = 'Wait 3 business days before you post.\n';
  flagged(`${POLICY}${digits}`, `${POLICY}${digits.replace('3', '5')}`, /numbers changed/);
});

test('the word cap is about 10 percent, with a floor of three words', () => {
  const body = Array.from(
    { length: 100 },
    (_, i) =>
      `w${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`
  );
  const doc = `${body.join(' ')}.\n`;
  assert.deepEqual(compare(doc, `${body.slice(0, 95).join(' ')}.\n`), []);
  flagged(doc, `${body.slice(0, 85).join(' ')}.\n`, /net word count changed: 100 -> 85 \(limit 10/);
  flagged(doc, `${doc.trim()} ${body.slice(0, 15).join(' ')}.\n`, /net word count changed/);
  assert.deepEqual(compare('Short note here.\n', 'Short note.\n'), []);
});

test('splitting or merging a sentence changes the sentence count', () => {
  const before = 'Check the owner field: it names the DRI. Then file the report.\n';
  flagged(before, before.replace(': it', '. It'), /sentences changed: 2 -> 3/);
  flagged(before, before.replace('DRI. Then file', 'DRI, then file'), /sentences changed: 2 -> 1/);
});

test('a deleted list item or table row changes the paragraph count', () => {
  const before = '- Check the owner field.\n- File the report.\n- Tell the TPM.\n';
  flagged(before, before.replace('- File the report.\n', ''), /paragraphs changed: 3 -> 2/);
  assert.deepEqual(compare(before, before.replace('Tell the TPM', 'Tell the lead TPM')), []);
});

test('wording edits that keep every count and meaning word still pass', () => {
  const before = 'Note that the owner closes the risk.\n';
  assert.deepEqual(compare(before, 'The owner closes the risk.\n'), []);
  assert.deepEqual(compare('Use the tool to do the work.\n', 'Use the tool for the work.\n'), []);
});

test('measure reports words, sentences, and paragraphs before and after', () => {
  const result = measure('One two three.\n\nFour five.\n', 'One two three.\n');
  assert.deepEqual(result, { words: [5, 3], sentences: [2, 1], paragraphs: [2, 1] });
});

test('wordDiff prints removed and added words with context, and nothing when unchanged', () => {
  assert.equal(wordDiff(POLICY, POLICY), '');
  const diff = wordDiff(POLICY, policy('is required before', 'is optional before'));
  assert.ok(diff.includes('Approval is [-required-]{+optional+} before the report'), diff);
  const far = POLICY.replace('Always post', 'Often post').replace('first, then', 'first, and');
  const hunks = wordDiff(POLICY, far).split('\n');
  assert.equal(hunks.length, 2, hunks.join(' | '));
  assert.ok(hunks[0]?.includes('[-Always-]{+Often+}'));
  assert.ok(hunks[1]?.includes('[-then-]{+and+}'));
});

test('wordDiff leaves code blocks, the changelog, and version lines out', () => {
  const before = DOC;
  const bumped = before
    .replace('**Version:** 1.2.0', '**Version:** 1.2.1')
    .replace(
      '| --- | --- | --- | --- |\n',
      '| --- | --- | --- | --- |\n| 1.2.1 | 2026-12-25 | TPM Skills Repository | Edit wording. |\n'
    );
  assert.equal(wordDiff(before, bumped), '');
  assert.equal(wordDiff(before, before.replace('patch "note"', 'minor "note"')), '');
});

test('the CLI prints counts, and a word-level diff only with --diff', () => {
  const plain = run('--base', 'HEAD', 'README.md');
  assert.equal(plain.status, 0, plain.stdout + plain.stderr);
  const line = JSON.parse(plain.stdout.trim()) as Record<string, unknown>;
  assert.equal(line['ok'], true);
  assert.equal(line['diff'], undefined);
  assert.ok(
    Array.isArray(line['words']) &&
      Array.isArray(line['sentences']) &&
      Array.isArray(line['paragraphs'])
  );
  const withDiff = run('--base', 'HEAD', '--diff', 'README.md');
  assert.equal(withDiff.status, 0, withDiff.stdout + withDiff.stderr);
  assert.equal((JSON.parse(withDiff.stdout.trim()) as { diff: string }).diff, '');
});
