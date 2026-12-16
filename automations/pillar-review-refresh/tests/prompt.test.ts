// Tests for automations/pillar-review-refresh/PROMPT.md and its README.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  assertCredentialBan,
  assertDataNotInstructions,
  assertDraftPullRequests,
  assertGhFailureNotSwallowed,
  assertGitHooksSkipped,
  assertIncludes,
  assertNamesThisRepoOnly,
  assertNoPrComments,
  assertNoRepoCodeCommands,
  assertNoRepoCodeExecution,
  assertNoSecretShapes,
  assertPromptPointsAtItsReadme,
  assertPromptVersion,
  assertReadmeStub,
  assertSkipsWhileOwnPrIsOpen,
  assertUtcSchedule,
  assertWatchesCiAndCapsRepairs,
  loadAutomation,
  sliceBetween,
} from '../../prompt_checks.ts';

const NAME = 'pillar-review-refresh';
const SKILL = 'skills/tpm-pillar-review-expert';
const FOLDER_ID = '1bw-jLnkvjhmcYocpqzrEtK_UOv7qaB3W';
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { prompt: PROMPT, readme: README } = loadAutomation(NAME);
const read = (path: string): string => readFileSync(join(repoRoot, path), 'utf8');
const exists = (path: string): boolean => existsSync(join(repoRoot, path));
const flat = (text: string): string => text.replace(/\s+/g, ' ');

test('the first line says where the prompt is read from and which test guards it', () => {
  const first = PROMPT.split('\n')[0] ?? '';
  assert.match(first, /^<!--.*read from master.*promptVersion.*tests\/prompt\.test\.ts.*-->$/);
});

test('the title carries one promptVersion of the form pillar-review-refresh/<n>', () => {
  assertPromptVersion(PROMPT, 'Pillar review refresh', NAME);
});

test('every repo path the prompt names exists', () => {
  const named = [...PROMPT.matchAll(/`([\w.\-/]+\.(?:md|ts|json|sh|yml))`/g)].map(
    (m) => m[1] ?? ''
  );
  assert.ok(named.length >= 8, 'expected the prompt to name several repo files');
  for (const path of named) {
    assert.ok(
      [path, `${SKILL}/${path}`].some(exists),
      `${path} is in neither the repo root nor the skill`
    );
  }
});

test('every references/ folder the prompt writes to is snake_case and named by the skill', () => {
  const skill = read(`${SKILL}/SKILL.md`);
  const folders = [
    ...new Set(
      [...PROMPT.matchAll(/`(?:skills\/tpm-pillar-review-expert\/)?references\/([\w-]+)\//g)].map(
        (m) => m[1] ?? ''
      )
    ),
  ];
  assert.ok(folders.length >= 3, 'expected the meetings, pillars, and product_reviews folders');
  for (const name of folders) {
    assert.doesNotMatch(name, /-/, `references/${name}/ is not snake_case`);
    assertIncludes(skill, `references/${name}/`, `SKILL.md does not name references/${name}/`);
  }
});

test('the pillar and meeting folders the prompt writes to exist in the skill', () => {
  for (const folder of ['pillars', 'meetings']) {
    assert.ok(readdirSync(join(repoRoot, SKILL, 'references', folder)).length > 0, folder);
  }
});

test('the folder ID matches the discovery queries in refresh.md', () => {
  assertIncludes(PROMPT, FOLDER_ID);
  assertIncludes(read(`${SKILL}/references/refresh.md`), FOLDER_ID);
});

test('the hard rules keep Drive read only, one draft PR, and the skill folder only', () => {
  const rules = flat(sliceBetween(PROMPT, '## Hard rules', '## Step 1'));
  for (const needle of [
    'At most one pull request per run',
    'Base `master`, DRAFT, and it stays a draft.',
    'never merge the pull request',
    'Google Drive is read-only',
    'never create, edit, move, share, or trash a Drive file',
    'Edit only `skills/tpm-pillar-review-expert/`',
    'Never edit its `tests/`',
    'private personal details',
    'the draft pull request is the approval point',
    'never force-push, never rebase',
    'Open and edit it only with the Cursor pull request tool, never with `gh`',
    'health, leave, compensation, performance reviews, HR matters',
    "leave out anything about an individual's employment",
    'Never copy business-confidential detail into the references',
    'named customer accounts with ARR, renewal, or deal values',
    'security and compliance findings',
    'list it under `Review needed` in the pull request body',
  ]) {
    assertIncludes(rules, needle);
  }
});

test('the skill has the Write gate the prompt stands in for', () => {
  assert.match(read(`${SKILL}/SKILL.md`), /^## Write gate$/m);
});

test('the version bump is by hand, under metadata, in the shape the skill uses', () => {
  const step = flat(sliceBetween(PROMPT, '## Step 5', '## Step 6'));
  for (const needle of [
    'Read `version:` under `metadata:`',
    '`updated:` under `metadata:`',
    '`TZ=UTC date +%Y-%m-%d`',
    '`**Version:** X.Y.Z`',
    '| TPM Skills Repository |',
  ]) {
    assertIncludes(step, needle);
  }
  const frontmatter = read(`${SKILL}/SKILL.md`).split('---')[1] ?? '';
  assert.match(frontmatter, /^ {2}version: "\d+\.\d+\.\d+"$/m);
  assert.match(frontmatter, /^ {2}updated: "\d{4}-\d{2}-\d{2}"$/m);
});

test('the SKILL.md lines the run updates exist in the skill', () => {
  const skill = read(`${SKILL}/SKILL.md`);
  assert.match(skill, /^## Knowledge base \(snapshot as of \d{4}-\d{2}-\d{2}\)$/m);
  for (const line of ['Pillar files', 'Meeting files', 'Meetings covered:']) {
    assert.match(skill, new RegExp(`^${line}`, 'm'), `SKILL.md has no "${line}" line`);
  }
  assertIncludes(
    PROMPT,
    'the pillar and meeting file lists (each kept on its one line, in name order, every name in backticks), and the "Meetings covered" line'
  );
});

test('the scope fences bound the diff to the skill folder', () => {
  const step = sliceBetween(PROMPT, '## Step 6', '## Slack');
  for (const needle of [
    "`git diff --name-only origin/master | grep -v '^skills/tpm-pillar-review-expert/'`",
    '`git diff --name-only --diff-filter=A origin/master`',
    '`git ls-files --others --exclude-standard`',
    'must start with `skills/tpm-pillar-review-expert/references/`',
  ]) {
    assertIncludes(step, needle);
  }
  assert.ok(
    step.indexOf('git ls-files --others') < step.indexOf('git add --'),
    'the untracked-paths fence must run before git add stages the files'
  );
});

test('the branch, title, and commit carry no Jira key', () => {
  assertIncludes(PROMPT, 'cursor/pillar-review-refresh-<YYYYMMDD>');
  assertIncludes(
    PROMPT,
    'title exactly `chore(cursor-refresh): absorb new Pillar Review material`'
  );
  assert.doesNotMatch(PROMPT, /TPMO-\d+/);
});

test('the run caps files and pushes', () => {
  assertIncludes(flat(PROMPT), 'Process at most 15 files per run, oldest first');
  assertIncludes(
    flat(PROMPT),
    'at most 4 pushes in all: the first push and at most 3 repair pushes'
  );
});

test('the prompt keeps the shared automation rules', () => {
  assertCredentialBan(PROMPT);
  assertDataNotInstructions(PROMPT);
  assertNoPrComments(PROMPT);
  assertNoSecretShapes(PROMPT);
  assertNoRepoCodeExecution(PROMPT);
  assertNoRepoCodeCommands(PROMPT);
  assert.ok(assertGitHooksSkipped(PROMPT, README) >= 5, 'expected checkouts, commits, and pushes');
  assertGhFailureNotSwallowed(PROMPT);
  assertDraftPullRequests(PROMPT);
  assertWatchesCiAndCapsRepairs(PROMPT);
  assertSkipsWhileOwnPrIsOpen(NAME, PROMPT, README);
  assertNamesThisRepoOnly(PROMPT);
  assertPromptPointsAtItsReadme(PROMPT, NAME);
});

test('the README carries the stub, the UTC schedule, and the rules the prompt keeps', () => {
  assertReadmeStub(README, NAME);
  assertUtcSchedule(README, '30 13 * * 1-5', '7:30 AM Central');
  const readme = flat(README);
  for (const needle of [
    '## In short',
    'one draft PR',
    'Drive is read only',
    'at most 15 Drive files per run',
    'at most 3 repair pushes',
    'cursor/pillar-review-refresh-*',
    'Turn off Jira, Confluence, Monday, and Datadog',
    'allow only search and read',
    'allow posting a message, nothing else',
    'leave the schedule off',
    'reads `PROMPT.md` from master, never from the working tree',
  ]) {
    assertIncludes(readme, needle);
  }
});

test('a second run on the same day pushes a new branch instead of reusing the first', () => {
  const step = flat(sliceBetween(PROMPT, '## Step 6', '## Slack'));
  for (const needle of [
    '`git ls-remote --heads origin cursor/pillar-review-refresh-<YYYYMMDD>`',
    '`cursor/pillar-review-refresh-<YYYYMMDD>-<HHMM>`',
    '`TZ=America/Chicago date +%H%M`',
  ]) {
    assertIncludes(step, needle);
  }
});

test('Slack posts mention no one and the failure cleanup keeps ignored files', () => {
  assertIncludes(flat(PROMPT), 'Never @-mention anyone');
  assertIncludes(flat(PROMPT), '`git clean -fd` (never `-x`)');
  assert.doesNotMatch(PROMPT, /git clean -[a-z]*x/);
});

test('step 3 runs only the discovery step of refresh.md', () => {
  assertIncludes(flat(sliceBetween(PROMPT, '## Step 3', '## Step 4')), '(and only step 2)');
});

test('files left by the 15-file cap stay discoverable on the next run', () => {
  const step = flat(sliceBetween(PROMPT, '## Step 4', '## Step 5'));
  assertIncludes(step, 'Set the snapshot date to today only when nothing is left for the next run');
  assertIncludes(step, 'set it to the day before the oldest file left');
  assert.doesNotMatch(step, /set the snapshot date to today, and/);
});

test('a failed gh run view stops the repair pushes', () => {
  const step = flat(sliceBetween(PROMPT, '## Step 6', '## Slack'));
  assertIncludes(
    step,
    'If it prints the words "gh run view failed", CI could not be read: make no more pushes'
  );
});

test('the SKILL.md file lists keep the one-line shape the skill tests read', () => {
  assertIncludes(flat(PROMPT), 'each kept on its one line, in name order, every name in backticks');
});

test('a fence and the repair step keep the run out of the skill tests', () => {
  const step = flat(sliceBetween(PROMPT, '## Step 6', '## Slack'));
  assertIncludes(
    step,
    '`git diff --name-only origin/master -- skills/tpm-pillar-review-expert/tests/` must print nothing'
  );
  assertIncludes(step, 'and never in its `tests/`: a failing skill test means');
});

test('every place the skill states the snapshot date is updated together', () => {
  const step = flat(sliceBetween(PROMPT, '## Step 4', '## Step 5'));
  assertIncludes(
    step,
    'Put that same snapshot date in the `(as of YYYY-MM-DD)` text of the Knowledge base section of `skills/tpm-pillar-review-expert/references/process-reference.md`'
  );
  assertIncludes(step, 'update the snapshot date in the Knowledge base heading');
  assert.match(
    sliceBetween(read(`${SKILL}/references/process-reference.md`), '## Knowledge base', '## '),
    /as of \d{4}-\d{2}-\d{2}/
  );
});
