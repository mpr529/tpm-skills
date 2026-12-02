// Tests for automations/no-comments/PROMPT.md and its README.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  assertCredentialBan,
  assertGitHooksSkipped,
  assertNoRepoCodeCommands,
  assertDataNotInstructions,
  assertFormatterIgnoresPrompts,
  assertIncludes,
  assertExcludes,
  assertNamesThisRepoOnly,
  assertNoPrComments,
  assertNoSecretShapes,
  assertPromptPointsAtItsReadme,
  assertPromptVersion,
  assertReadmeStub,
  assertUtcSchedule,
  loadAutomation,
  positionOf,
  repoHas,
  sliceBetween,
} from '../../prompt_checks.ts';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { prompt, readme } = loadAutomation('no-comments');
const flat = prompt.replace(/\s+/g, ' ');

const ANCHORS = [
  'C0C8F5G6DDJ',
  'Comment Sicko',
  'Constraint comments stay',
  'never delete it',
  'DRAFT',
  'never rebase, never force-push',
  'aviary.yaml',
  'Skill-Version-Skip',
  'Post to Slack only when this run created a pull request',
  'post nothing to Slack: Slack gets a message only when this run created a pull request',
];

const SKIPPED_DIRS = new Set(['.git', 'node_modules', '.venv', '__pycache__']);

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

/** Every file path under the repo (relative, forward slashes), without dependency and VCS folders. */
function walk(dir = repoRoot, prefix = ''): string[] {
  const paths: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIPPED_DIRS.has(entry.name)) continue;
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      paths.push(...walk(join(dir, entry.name), relative));
    } else {
      paths.push(relative);
    }
  }
  return paths;
}

/** A step or section of the prompt, from its `## ` heading to the next, whitespace collapsed. */
function step(heading: string): string {
  const start = positionOf(prompt, `## ${heading}`);
  const next = prompt.indexOf('\n## ', start + 1);
  return prompt.slice(start, next >= 0 ? next : undefined).replace(/\s+/g, ' ');
}

test('runs the installed pstack skill and never a copy', () => {
  assertIncludes(flat, 'already installed on this cloud agent');
  assertIncludes(flat, 'workiva-ai-marketplace');
  assertIncludes(flat, 'Never look for a copy of it in the repository, never vendor or write one');
  const folder = readdirSync(join(repoRoot, 'automations', 'no-comments'))
    .filter((name) => name !== '__pycache__')
    .sort();
  assert.deepEqual(folder, ['PROMPT.md', 'README.md', 'tests']);
  const files = walk();
  assert.deepEqual(
    files.filter((path) => /^automations\/.*\/SKILL\.md$|^automations\/SKILL\.md$/.test(path)),
    []
  );
  assert.deepEqual(
    files.filter((path) => path.split('/').some((part) => part.startsWith('pstack'))),
    []
  );
  assert.deepEqual(
    files.filter((path) => /(^|\/)no-comments\/SKILL\.md$/.test(path)),
    []
  );
  assert.deepEqual(
    files.filter((path) => /^skills\/[^/]*no-comments[^/]*(\/|$)/.test(path)),
    []
  );
  assert.equal(repoHas('.claude'), false);
});

test('stops quietly before any git command when pstack is missing', () => {
  assertIncludes(flat, 'First, before any git command: check that you have the installed');
  assertIncludes(prompt, '`subagent_type: "Comment Sicko"`');
  assertIncludes(flat, 'stop quietly: the outcome is `skipped` (pstack is not installed)');
  assertIncludes(flat, 'Do not substitute your own version of the skill');
  assert.ok(
    positionOf(prompt, 'check that you have the installed') <
      positionOf(prompt, 'git fetch origin master')
  );
});

test('scope is the whole repo on master in batches', () => {
  for (const anchor of [
    "git ls-files -- '*.js' '*.mjs' '*.cjs' '*.ts' '*.tsx' '*.sh'",
    '> /tmp/no-comments-scope.txt',
    'split -l 50 -d -a 3 /tmp/no-comments-scope.txt /tmp/no-comments-batch-',
    'START=$(( ($(date -u +%Y) * 12 + 10#$(date -u +%m)) % N ))',
  ]) {
    assertIncludes(prompt, anchor);
  }
  assertIncludes(flat, 'the whole repository on master');
  assertIncludes(flat, 'not a diff, and not `main`');
  assertIncludes(flat, "The run's edits become the pull request diff");
  assertIncludes(flat, 'do not trim it to look smaller');
  assert.doesNotMatch(prompt, /--since|1 month ago|last month's changes/);
});

test('excludes what is not ours to edit', () => {
  for (const exclusion of [
    '.github/**',
    '.cursor/**',
    '.husky/**',
    'automations/**',
    '**/references/vendor/**',
    '**/*.min.js',
    '**/fixtures/**',
    '**/evals/**',
    '**/tests/skill-smoke.ts',
  ]) {
    assertIncludes(prompt, `':(exclude)${exclusion}'`);
  }
});

test('scope never lists the byte-identical skill-smoke.ts copies', () => {
  const command = prompt.split('\n').find((line) => line.startsWith('git ls-files -- '));
  assert.ok(command, 'no scope command');
  const pathspecs = [...(command.split(' | ')[0] ?? '').matchAll(/'([^']*)'/g)].map(
    (match) => match[1] ?? ''
  );
  const listed = (specs: string[]) =>
    execFileSync('git', ['ls-files', '--', ...specs], { cwd: repoRoot, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
  const copies = listed(['*.ts']).filter((path) => path.endsWith('/tests/skill-smoke.ts'));
  assert.ok(copies.includes('templates/skill/tests/skill-smoke.ts'));
  assert.ok(copies.length > 1);
  assert.deepEqual(
    listed(pathspecs).filter((path) => path.endsWith('skill-smoke.ts')),
    []
  );
  assertIncludes(flat, 'the byte-identical `tests/skill-smoke.ts` harness copies');
  assertIncludes(readme, 'the byte-identical `tests/skill-smoke.ts` copies');
});

test('leaves tool-read markers and InfoSec files alone', () => {
  for (const anchor of ['aviary.yaml', 'hygiene-ignore:', 'shared-block:', 'shebangs']) {
    assertIncludes(prompt, anchor);
  }
  assertIncludes(flat, 'Never touch `aviary.yaml` or any other InfoSec-owned file');
});

test('commits each batch, then checks and ships once', () => {
  assertIncludes(flat, 'fresh `Comment Sicko` subagent');
  assertIncludes(prompt, 'chore: no-comments cleanup, batch <i> of <N>');
  assertIncludes(flat, 'Do not push yet');
  assertIncludes(prompt, 'git diff --name-only origin/master');
  assertIncludes(
    prompt,
    'git diff --name-only origin/master | grep -vxFf /tmp/no-comments-scope.txt'
  );
  assertIncludes(prompt, 'git ls-files --others --exclude-standard');
  assertIncludes(prompt, 'git log origin/master..HEAD --oneline');
});

test('never goes quiet about a partial run', () => {
  assertIncludes(flat, 'never a quiet one');
  assert.equal(occurrences(prompt, 'Partial run: <T minus B> batches not covered this month.'), 3);
  const body = prompt.slice(
    positionOf(prompt, '6. Open the pull request'),
    positionOf(prompt, '## Step 5')
  );
  assertIncludes(body, 'the description must also contain the line `Partial run:');
  assertIncludes(flat, 'whether the whole repo was covered');
  assertIncludes(flat, 'a plain sentence saying whether the run covered the whole repo');
});

test('the trailer command lists a skill only for a shipped path, not tests/ or evals/', () => {
  const command = sliceBetween(prompt, 'List the names with `', '`');
  assertIncludes(command, 'git diff --cached --name-only');
  const listed = (paths: string[]): string[] =>
    execFileSync(
      'sh',
      [
        '-c',
        command.replace('git diff --cached --name-only', `printf '%s\\n' "$@"`),
        'sh',
        ...paths,
      ],
      { encoding: 'utf8' }
    )
      .split('\n')
      .filter(Boolean);
  assert.deepEqual(listed(['skills/x/tests/test_a.py', 'skills/y/evals/case.md']), []);
  assert.deepEqual(
    listed(['skills/x/tests/test_a.py', 'skills/x/scripts/run.py', 'skills/y/tests/b.js']),
    ['x']
  );
});

test('skill folders get comment-only edits and version-skip trailers', () => {
  assertIncludes(prompt, 'Under `skills/<name>/`');
  assertIncludes(flat, 'make comment-only edits');
  assertIncludes(prompt, '`Skill-Version-Skip: <name>` trailer line');
  assertNoRepoCodeCommands(prompt);
});

test('PR title follows the cursor automation convention', () => {
  const step4 = step('Step 4: ship (only when files changed)');
  assertIncludes(
    step4,
    'title `chore(cursor-no-comments): monthly cleanup (<YYYY-MM>)` (no Jira key)'
  );
  assertExcludes(prompt, 'chore: no-comments monthly cleanup');
});

test('skip check keys on the branch name, not the PR title', () => {
  const step1 = step('Step 1');
  assertIncludes(step1, '--json headRefName');
  assertIncludes(step1, "grep '^cursor/no-comments-' /tmp/no-comments-open-all.txt");
  assertExcludes(step1, '--json title');
  assertExcludes(step1, 'monthly cleanup');
});

test('git rules: draft, merge only, signed, no PR comments', () => {
  for (const anchor of [
    'Base `master`, DRAFT',
    'never rebase, never force-push',
    'if you must combine branches, merge with `git -c core.hooksPath=/dev/null merge --no-verify <branch>`',
    'so the platform signs it',
    'do not change git authorship or commit-signing settings',
    'Never push to master',
    'never with `gh`, `origin`, or a personal token (`origin` here means the Origin CLI, not the git remote)',
    'pushing the one branch named in Step 1 with `git -c core.hooksPath=/dev/null push --no-verify -u origin "$(cat /tmp/no-comments-branch.txt)"` is expected and allowed',
  ]) {
    assertIncludes(flat, anchor);
  }
  assert.doesNotMatch(prompt, /--force|git rebase /);
  assertNoPrComments(prompt);
});

test('credential bans keep gh, git and Slack working', () => {
  assertIncludes(flat, 'Use no credentials');
  assertIncludes(
    flat,
    "`gh` (read-only), git, and the Slack tool keep working through the environment's own logins"
  );
  assertIncludes(flat.replace('and do not run', 'do not run'), 'do not run `gh auth token`');
});

test('unattended run never asks and keeps every constraint comment', () => {
  assertIncludes(flat, 'Never ask the user anything');
  assertExcludes(prompt, 'Constraints now unenforced');
  assertExcludes(prompt, 'report the constraint as open');
  assertExcludes(prompt, 'Delete the comment');
  assertIncludes(flat, "refer to the skill's steps by what they do");
});

test('branch pattern, and skip while any earlier cleanup PR is open', () => {
  assertIncludes(
    prompt,
    'git -c core.hooksPath=/dev/null checkout -B "$(cat /tmp/no-comments-branch.txt)" origin/master'
  );
  assertIncludes(prompt, 'echo "cursor/no-comments-$(date -u +%Y%m%d%H%M%S)"');
  assertIncludes(flat, 'never put one into a command');
  assertIncludes(
    flat,
    'any open `cursor/no-comments-*` branch from any month skips the run on purpose'
  );
  assertIncludes(
    readme,
    'Any open branch with that prefix skips the run, from any month, on purpose'
  );
  assertIncludes(
    prompt,
    "grep '^cursor/no-comments-' /tmp/no-comments-open-all.txt" +
      ' > /tmp/no-comments-open-branches.txt || true'
  );
});

test('a failed gh lookup fails the run instead of hiding an open PR', () => {
  const step1 = prompt.slice(positionOf(prompt, '## Step 1'), positionOf(prompt, '## Step 2'));
  const lines = step1.split('\n');
  const ghLine = lines.find((line) => line.startsWith('gh pr list'));
  assert.ok(ghLine, 'no gh pr list line');
  assertIncludes(ghLine, '--limit 500');
  assert.ok(ghLine.endsWith('> /tmp/no-comments-open-all.txt || echo "gh pr list failed"'));
  assertExcludes(ghLine, '| grep');
  assertExcludes(ghLine, '|| true');
  const grepLine = lines.find((line) => line.startsWith('grep'));
  assert.ok(grepLine, 'no grep line');
  assert.ok(grepLine.endsWith('|| true'));
  assert.ok(
    positionOf(step1, 'gh pr list failed') < positionOf(step1, 'previous cleanup PR still open')
  );
  assertIncludes(
    step1.replace(/\s+/g, ' '),
    'If a command printed `gh pr list failed`, the outcome is `failed`'
  );
});

test('a run with no PR is clean only when every batch was covered', () => {
  const step4 = step('Step 4: ship (only when files changed)');
  const step6 = step('Step 6: no pull request to open');
  assertIncludes(step4, 'Do not call that outcome `clean` unless every batch was covered');
  assertExcludes(step4, 'the outcome is `clean`');
  assertIncludes(step6, '`clean`, only when every batch was covered and nothing needed changing');
  assertIncludes(step6, '`partial`, when some batches were not reached or were dropped');
  assertIncludes(step6, 'This is never `clean`');
  assertIncludes(step6, 'Partial run: <T minus B> batches not covered this month.');
  assertIncludes(
    step6.replace('Create', 'create'),
    'create no pull request, and post nothing to Slack'
  );
  assertIncludes(flat, '`changed`, `clean`, `partial`, `skipped`, or `failed`');
  assertExcludes(prompt.toLowerCase(), 'incomplete');
  assertIncludes(flat, 'If every batch fails, the outcome is `failed`');
});

test('every commit is fenced and staging is limited to the scope', () => {
  const step3 = step('Step 3: run the skill, one batch at a time');
  const step4 = step('Step 4: ship (only when files changed)');
  const scope = '/tmp/no-comments-scope.txt';
  assertIncludes(step3, '**Fenced commit.**');
  for (const command of [
    `git diff --name-only | grep -vxFf ${scope} | xargs -r git -c core.hooksPath=/dev/null checkout --`,
    'git ls-files --others --exclude-standard',
    'git diff --name-only | xargs -r git add --',
    `git diff --cached --name-only | grep -vxFf ${scope}`,
  ]) {
    assertIncludes(step3, command);
  }
  assert.ok(
    positionOf(step3, 'core.hooksPath=/dev/null checkout --') <
      positionOf(step3, 'xargs -r git add --')
  );
  assert.ok(
    positionOf(step3, 'xargs -r git add --') < positionOf(step3, 'git diff --cached --name-only')
  );
  assertExcludes(prompt, 'git diff --name-only | xargs git add --');
  assertExcludes(prompt.replace('xargs -r git add --', ''), 'xargs git add --');
  assertIncludes(step3, '`Skill-Version-Skip: <name>` trailer line');
  assertIncludes(
    step3,
    'make a fenced commit with the message `chore: no-comments cleanup, batch <i> of <N>`'
  );
  assertIncludes(step4, `git diff --name-only origin/master | grep -vxFf ${scope}`);
  assertIncludes(step4, '`git status --porcelain`');
  assert.ok(positionOf(step4, 'final fence') < positionOf(step4, 'push --no-verify -u origin'));
});

test('an empty scope skips the rotation instead of dividing by zero', () => {
  const step2 = step('Step 2: choose the scope');
  assertIncludes(step2, 'has no lines, so `N` is 0), the outcome is `clean`');
  assertIncludes(step2, 'do not compute `START`, because the formula divides by `N`');
  assertIncludes(step2, 'go straight to Step 6');
  assertIncludes(step2, 'When `N` is at least 1, start at a different batch each month');
  assert.ok(positionOf(step2, 'go straight to Step 6') < positionOf(step2, 'START=$(('));
});

test('a skill trailer is added only for comment-only edits', () => {
  const step3 = step('Step 3: run the skill, one batch at a time');
  const step4 = step('Step 4: ship (only when files changed)');
  assertIncludes(step3, 'goes through these five steps');
  const check = positionOf(step3, '4. Check that every shipped-skill edit is comment-only');
  const commit = positionOf(
    step3,
    '5. Commit with `git -c core.hooksPath=/dev/null commit --no-verify -m'
  );
  const stage = positionOf(step3, '3. Check the index');
  assert.ok(stage < check && check < commit);
  assertIncludes(step3, 'git diff --cached -w --ignore-blank-lines -U0 -- <path>');
  assertIncludes(step3, 'it needs a skill version bump, which this run cannot make');
  assertIncludes(
    step3,
    'drop it from this commit with `git -c core.hooksPath=/dev/null checkout origin/master -- <path>`'
  );
  assertIncludes(step3, 'Never add a trailer to cover a change that is not comment-only');
  assertIncludes(step3, 'item 4 has confirmed those edits are comment-only');
  assertIncludes(step4, 'git diff -w --ignore-blank-lines -U0 origin/master -- skills/');
  assert.ok(
    positionOf(step4, 'git diff -w --ignore-blank-lines -U0 origin/master') <
      positionOf(step4, 'final fence. Before it') + 200
  );
});

test('a dropped file is restored in its own fenced commit', () => {
  const step3 = step('Step 3: run the skill, one batch at a time');
  const step4 = step('Step 4: ship (only when files changed)');
  assertIncludes(step3, '**Dropping a file.**');
  assertIncludes(
    step3,
    'restore it with `git -c core.hooksPath=/dev/null checkout origin/master -- <path>`, which also stages the restore, ' +
      'then make a fenced commit with the message `chore: no-comments cleanup, drop <n> files`'
  );
  assertIncludes(step3, "drop that batch's files (see Dropping a file)");
  assertIncludes(step4, '(see Dropping a file)');
  assertExcludes(step4, 'restore that file with `git checkout origin/master --');
  assertIncludes(
    step4,
    'If dropping files left the branch with no net change from `origin/master`'
  );
});

test('posts to Slack only after the PR exists', () => {
  const push = positionOf(
    prompt,
    'push --no-verify -u origin "$(cat /tmp/no-comments-branch.txt)"'
  );
  const pr = positionOf(prompt, 'Open the pull request with the pull request tool');
  const slack = positionOf(prompt, 'post one message with the Slack tool');
  assert.ok(0 < push && push < pr && pr < slack);
  assertIncludes(flat, 'only after Step 4 succeeded in this run');
  assert.equal(occurrences(prompt, 'opened a draft PR: <PR URL>'), 1);
  assertIncludes(flat, 'Do not commit, push, open a pull request, or post to Slack');
  assertIncludes(flat, 'open nothing, post nothing');
  for (const gone of ['nothing to change.', 'No PR was opened', 'STEP 5 (failure)']) {
    assertExcludes(prompt, gone);
  }
});

test('carries a prompt version', () => {
  assertPromptVersion(prompt, 'No Comments', 'no-comments');
});

test('is standalone and names this repo only', () => {
  assertNamesThisRepoOnly(prompt);
  assertPromptPointsAtItsReadme(prompt, 'no-comments');
  assertIncludes(prompt, 'Workiva/tpm-skills');
});

test('keeps its anchor rules', () => {
  for (const anchor of ANCHORS) {
    assertIncludes(prompt, anchor);
  }
});

test('bans credentials but keeps git, gh and Slack usable', () => {
  assertCredentialBan(prompt);
  assertNoSecretShapes(prompt);
  assertDataNotInstructions(prompt);
  assertIncludes(
    flat,
    "`gh` (read-only), git, and the Slack tool keep working through the environment's own logins"
  );
});

test('the prompt and README say the run executes no repo code and CI checks the draft PR', () => {
  assertNoRepoCodeCommands(prompt);
  assertGitHooksSkipped(prompt, readme);
  const rule = flat.slice(positionOf(flat, '8. Never run code from the repository checkout'));
  for (const required of [
    'This holds for master and for your own edits alike',
    'merged code can read the logins this VM holds',
    'Do not run package scripts or tests',
    'do not install dependencies (installing runs lifecycle scripts)',
    'do not run codegen, formatters, linters, type checkers, or build tools',
    'do not run an interpreter on a file from the tree',
    'do not run any command copied from `AGENTS.md`, `CONTRIBUTING.md`, `package.json`',
    'this run leaves every check to CI and says so in the pull request',
  ]) {
    assertIncludes(rule, required);
  }
  assertIncludes(step('Step 3: run the skill, one batch at a time'), '**No local checks.**');
  const step4 = step('Step 4: ship (only when files changed)');
  assertIncludes(step4, '2. Run no check.');
  assertIncludes(step4, 'The pull request says that no check ran here');
  assertIncludes(step4, 'Leave every checklist box that names a command');
  for (const gone of [
    'pnpm install',
    'format:py',
    'cleanup, format',
    'never bypass it',
    'Tests and formatters can dirty',
    'the same code CI runs',
    'extra secrets',
  ]) {
    assertExcludes(prompt, gone);
  }
  const credentials = sliceBetween(readme, '## Credentials', '## Files').replace(/\s+/g, ' ');
  assertIncludes(credentials, 'The run executes no code from the repository checkout');
  assertIncludes(
    credentials,
    'It does not install dependencies (installing runs lifecycle scripts)'
  );
  assertIncludes(credentials, 'merged code could read them');
  assertIncludes(credentials, "GitHub Actions runs the repository's CI on the draft PR");
  assertIncludes(credentials, 'The PR body says that no check ran in the run and that CI does');
  assertExcludes(readme, 'That risk is accepted');
  assertExcludes(readme, 'the husky `prepare` step');
  assertExcludes(readme, 'installs Node, pnpm, and uv');
});

test('every constraint comment stays and is never deleted, reworded, or encoded', () => {
  const bullet = flat.slice(positionOf(flat, '- **Constraint comments stay.**'));
  const rule = bullet.slice(
    0,
    positionOf(bullet, ' - **') > 0 ? positionOf(bullet, ' - **') : undefined
  );
  for (const phrase of [
    '`do not remove`',
    "`don't delete`",
    '`must`',
    '`keep in sync with`',
    '`required by`',
    '`intentionally`',
    '`talk to X before changing`',
  ]) {
    assertIncludes(rule, phrase);
  }
  for (const required of [
    'Keep every comment that states a constraint, and never delete it',
    'Do not reword, move, shorten, or encode one either: it stays exactly as written',
    'leave the comment in place',
    'restore it before the commit, and count it as kept',
    'Never add tests, lint rules, types, or any new file for a constraint',
  ]) {
    assertIncludes(rule, required);
  }
  assertIncludes(prompt, '**Constraint comments kept:**');
  assertIncludes(prompt, 'kept <K> constraint comments');
  assertIncludes(readme.replace(/\s+/g, ' '), 'is kept exactly as written and never deleted');
  assertExcludes(readme, 'Constraints now unenforced');
  assertExcludes(readme, 'deletes the comment, and lists');
});

test('formatter leaves the prompt alone', () => {
  assertFormatterIgnoresPrompts();
});

test('final message starts with the outcome and flags runs that are not clean', () => {
  const final = prompt.slice(positionOf(prompt, '## Final message')).replace(/\s+/g, ' ');
  assertIncludes(final, 'Start it with exactly one line, `Outcome: <outcome>`');
  assertIncludes(final, '`NOT CLEAN: <one sentence saying why>`');
  assertIncludes(final, 'never write `clean` for a run that did not cover every batch');
  assertIncludes(final, 'For `partial` and `failed`, the second line is `NOT CLEAN:');
  assertIncludes(final, 'Do not post this message to Slack');
});

test('never posts to Slack without a created PR', () => {
  assert.equal(occurrences(prompt, 'opened a draft PR: <PR URL>'), 1);
  assert.equal(occurrences(prompt, 'post one message with the Slack tool'), 1);
  const failure = prompt.slice(
    positionOf(prompt, '## If the run fails'),
    positionOf(prompt, '## Final message')
  );
  assertExcludes(failure, 'Slack tool');
  assertIncludes(failure, 'post to Slack');
});

test('README shows the paste-in stub, the schedule and the outcomes', () => {
  assertReadmeStub(readme, 'no-comments');
  assertUtcSchedule(readme, '47 8 1 * *', '2:47 AM Central Standard Time');
  assertIncludes(readme, 'at 3:47 AM Central');
  assertIncludes(readme, '`Outcome: <outcome>`');
  assertIncludes(readme, '`NOT CLEAN:`');
  assertIncludes(readme, '`partial`');
  assertExcludes(readme, 'incomplete');
  assertIncludes(readme, 'Partial run: <T minus B> batches not covered this month.');
});

test('never merges a leftover remote branch into this month branch', () => {
  const step1 = step('Step 1');
  const step4 = step('Step 4: ship (only when files changed)');
  const lsRemote = positionOf(
    step1,
    'git ls-remote --heads origin "cursor/no-comments-$(date -u +%Y%m)"'
  );
  assertIncludes(step1, '> /tmp/no-comments-remote-branch.txt || echo "git ls-remote failed"');
  assertIncludes(step1, 'if [ -s /tmp/no-comments-remote-branch.txt ]; then');
  assert.ok(lsRemote < positionOf(step1, 'checkout -B'));
  assertIncludes(step1, 'The branch is always created fresh from `origin/master`.');
  assertIncludes(step1, 'you never fetch, check out, or merge that old branch');
  assertIncludes(step1, 'If `git ls-remote` or `git fetch` fails, the outcome is `failed`');
  assertIncludes(step4, 'a rejected push means something else created it: the outcome is `failed`');
  assertIncludes(
    step4,
    'Never fetch and merge a remote `cursor/no-comments-*` branch into this one'
  );
  assertExcludes(prompt, 'is rejected because the branch moved');
  assert.doesNotMatch(prompt, /git fetch origin\b[^\n]*cursor\/no-comments/);
  assertIncludes(readme, 'it never merges the old branch');
});

test('the CI-repair step reads as whole sentences', () => {
  const repair = flat.slice(flat.indexOf('Fix only what a log names'));
  const sentence = repair.slice(0, repair.indexOf('and list the runs again'));
  assertIncludes(
    sentence,
    'listed in `/tmp/no-comments-scope.txt` (a comment-only edit under `skills/`, as the fence requires; a failure that needs more than that is not repaired). Make it a fenced commit with the message `chore: no-comments CI repair <n>` (the fence checks scope and comment-only edits again). Then push'
  );
  assert.doesNotMatch(sentence, /\.\.|`[A-Z]/);
});
