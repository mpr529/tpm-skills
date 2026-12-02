// Tests for automations/skill-review/PROMPT.md and its README.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  assertCredentialBan,
  assertDataNotInstructions,
  assertExcludes,
  assertFormatterIgnoresPrompts,
  assertIncludes,
  assertNamesThisRepoOnly,
  assertNoPrComments,
  assertGitHooksSkipped,
  assertNoRepoCodeCommands,
  assertNoRepoCodeExecution,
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
const { prompt: PROMPT, readme: README } = loadAutomation('skill-review');

function read(path: string): string {
  return readFileSync(join(repoRoot, path), 'utf8');
}

// The snippets in the prompt are plain POSIX sh apart from the GNU `date -d` in WEEK_START, so the
// tests run them under every shell that is installed (bash 3.2 on macOS, dash on Debian and Ubuntu).
const SHELLS = ['bash', 'dash', 'sh'].filter(
  (name) => spawnSync(name, ['-c', 'true'], { stdio: 'ignore' }).status === 0
);

function runInShell(
  shell: string,
  script: string,
  args: string[] = [],
  env?: NodeJS.ProcessEnv
): SpawnSyncReturns<string> {
  return spawnSync(shell, ['-c', script, shell, ...args], { encoding: 'utf8', env });
}

const GNU_DATE =
  spawnSync('date', ['-u', '-d', '1 day ago', '+%Y'], { stdio: 'ignore' }).status === 0;

function bashBlocks(): string[] {
  return [...PROMPT.matchAll(/```bash\n([\s\S]*?)```/g)].map((match) => match[1] ?? '');
}

function budgetScript(): string {
  const block = bashBlocks().find((b) => b.includes('total') && b.includes('description'));
  assert.ok(block, 'budget block not found');
  const match = /node --input-type=module - <<'JS'\n([\s\S]*?)\nJS\n/.exec(block);
  assert.ok(match, 'budget script not found');
  return match[1] ?? '';
}

test('carries a prompt version', () => {
  assertPromptVersion(PROMPT, 'Skill Review', 'skill-review');
});

test('is standalone and names this repo only', () => {
  assertNamesThisRepoOnly(PROMPT);
  assertPromptPointsAtItsReadme(PROMPT, 'skill-review');
  assertIncludes(PROMPT, '--repo Workiva/tpm-skills');
  assert.ok(repoHas('automations/skill-review/PROMPT.md'));
});

test('runs no scanner and leaves Tier 1 to CI', () => {
  for (const gone of [
    'install-skill-evaluator',
    'skill_evaluator_gate',
    'SKILLEVALUATOR_',
    'skill-evaluator-env',
    'Tier 1: not run',
    '--no-llm',
    '--min-score',
    'GITHUB_ENV',
  ]) {
    assertExcludes(PROMPT, gone);
  }
  assertIncludes(PROMPT, '`checks / skill-evaluator` runs it on every pull request');
  assertIncludes(PROMPT, 'the fix pull request gets `checks / skill-evaluator` automatically');
  assertIncludes(PROMPT, 'every fix has to keep that gate green');
  assertIncludes(PROMPT, '("Writing for it")');
  assertIncludes(PROMPT, 'compact tables');
  assertIncludes(PROMPT, 'This run does not run SkillEvaluator');
  assertIncludes(read('.github/workflows/ci.yml'), 'checks / skill-evaluator');
  assertIncludes(read('AGENTS.md'), 'Writing for it:');
});

test('runs no repo code, installs and builds nothing, and leaves every check to CI', () => {
  assertNoRepoCodeCommands(PROMPT);
  assertGitHooksSkipped(PROMPT, README);
  const rule = PROMPT.replace(/\s+/g, ' ');
  for (const required of [
    '7. Never run code from the repository checkout, and install and build nothing',
    'merged code can read them',
    'Do not install or build a package, wheel, git dependency, or release asset',
    'Do not run package scripts or tests, codegen, formatters, linters, type checkers, build tools, scanners, or the SkillEvaluator',
    'do not run an interpreter on a file from the tree',
    'do not run any command copied from `AGENTS.md`, `CONTRIBUTING.md`, `package.json`',
    'the one inline Node script in Step 3, which imports only a built-in module and reads Markdown as text',
    'this run leaves every check to CI and says so in the pull request',
    'Run no check.',
    'The pull request says that no check ran here, and the CI watch after the pull request is open reads CI and repairs a red check.',
    'leave every checklist box that names a command (format, lint, test, validate) unticked because CI runs those',
    'that no check was run here and CI runs them on the draft pull request',
  ]) {
    assertIncludes(rule, required);
  }
  for (const gone of [
    'Install nothing and build nothing in this session',
    'repo tools not installed',
    'node_modules',
    'oxfmt',
    'Oxfmt',
    'bump:skill -- <name>',
    'A padded Markdown table',
    'the same code CI runs',
    'extra secrets',
    'node --version',
  ]) {
    assertExcludes(PROMPT, gone);
  }
  const commands = [...PROMPT.matchAll(/```bash\n([\s\S]*?)```/g)]
    .map((match) => match[1] ?? '')
    .join('\n');
  const shellOnly = commands.replace(/(<<'JS'\n)[\s\S]*?\nJS\n/, '$1JS\n');
  for (const forbidden of [/\bcurl\b/, /\bwget\b/, /\bpnpm\b/, /\bnpx?\b/, /\bpython3?\b/]) {
    assert.equal(forbidden.exec(commands), null, String(forbidden));
  }
  assert.deepEqual(shellOnly.match(/\bnode\b[^\n]*/g), ["node --input-type=module - <<'JS'"]);
});

test('steps are numbered without gaps', () => {
  const steps = [...PROMPT.matchAll(/^## Step (\d+):/gm)].map((match) => match[1]);
  assert.deepEqual(steps, ['1', '2', '3', '4', '5']);
  for (let step = 1; step < 5; step += 1) {
    assert.ok(positionOf(PROMPT, `## Step ${step}:`) < positionOf(PROMPT, `## Step ${step + 1}:`));
  }
  assertIncludes(PROMPT, 'Fix only what is low-risk (Step 4)');
  assertIncludes(PROMPT, 'the Step 2 findings, rated');
  assertIncludes(PROMPT, 'summary from Step 5');
  assert.doesNotMatch(PROMPT, /Step [6-9]/);
});

test('reviews overlap, duplication, and conflicts', () => {
  assertIncludes(PROMPT, 'Read every `skills/*/SKILL.md` in full');
  for (const label of ['Same-request overlap', 'Duplicated content', 'Conflicting guidance']) {
    assertIncludes(PROMPT, `**${label}:**`);
  }
  assertIncludes(PROMPT, 'shared-block');
});

test('grades the four rubric criteria', () => {
  for (const criterion of ['Trigger', 'Steps', 'Output', 'Guardrails']) {
    assert.match(PROMPT, new RegExp(`^\\| ${criterion} \\|`, 'm'));
  }
  assertIncludes(PROMPT, 'first 60 characters');
});

test('checks the description budget with an inline Node script that imports only a built-in', () => {
  assertIncludes(PROMPT, 'about 8,000 characters');
  assertIncludes(PROMPT, '1024');
  assert.match(PROMPT, /the budget is always a finding for a person to decide on/);
  assertIncludes(
    PROMPT,
    'it imports only the built-in `node:fs` module, so no module in the checkout can be loaded'
  );
  assert.match(PROMPT, /node --input-type=module - <<'JS'/);
  assertExcludes(PROMPT, 'python');
  assertExcludes(PROMPT, 'Python');
  const script = budgetScript();
  for (const needle of [
    'validate_skills',
    'yaml',
    'require(',
    'import(',
    'process.',
    'child_process',
  ]) {
    assertExcludes(script, needle);
  }
  const specifiers = [...script.matchAll(/^import [^\n]* from '([^']+)';$/gm)].map((m) => m[1]);
  assert.deepEqual(specifiers, ['node:fs']);
  assert.equal([...script.matchAll(/\bimport\b/g)].length, 1);
});

test('the budget script loads no module from the checkout, even one named like a built-in', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'skill-review-shadow-'));
  try {
    mkdirSync(join(tmp, 'skills', 'tpm-a'), { recursive: true });
    mkdirSync(join(tmp, 'node_modules', 'fs'), { recursive: true });
    writeFileSync(
      join(tmp, 'skills', 'tpm-a', 'SKILL.md'),
      '---\nname: tpm-a\ndescription: A skill.\n---\n'
    );
    const hostile =
      "import { writeFileSync } from 'node:fs';\nwriteFileSync('shadow-ran', 'x');\nthrow new Error('shadowed');\n";
    for (const name of ['fs.js', 'fs.mjs', 'node:fs.js', 'index.js']) {
      writeFileSync(join(tmp, name), hostile);
    }
    writeFileSync(join(tmp, 'node_modules', 'fs', 'index.js'), hostile);
    writeFileSync(
      join(tmp, 'package.json'),
      JSON.stringify({ type: 'commonjs', main: 'index.js', imports: { '#fs': './fs.js' } })
    );
    const done = spawnSync('node', ['--input-type=module', '-'], {
      cwd: tmp,
      input: budgetScript(),
      encoding: 'utf8',
    });
    assert.equal(done.status, 0, done.stderr);
    assert.equal(existsSync(join(tmp, 'shadow-ran')), false, 'the checkout shadowed node:fs');
    assert.match(done.stdout, /^8 tpm-a\n8 total\n$/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('budget script runs without node_modules and matches the validator', () => {
  const validatorSizes = execFileSync(
    'python3',
    [
      '-c',
      [
        'import json, sys',
        'from pathlib import Path',
        'root = Path(sys.argv[1])',
        "sys.path.insert(0, str(root / 'scripts'))",
        'from validate_skills import split_frontmatter',
        'sizes = {}',
        "for path in sorted((root / 'skills').glob('*/SKILL.md')):",
        "    frontmatter, _ = split_frontmatter(path.read_text(encoding='utf-8'))",
        "    sizes[path.parent.name] = len((frontmatter or {}).get('description', ''))",
        'print(json.dumps(sizes))',
      ].join('\n'),
      repoRoot,
    ],
    { encoding: 'utf8' }
  );
  const expected = JSON.parse(validatorSizes) as Record<string, number>;
  const tmp = mkdtempSync(join(tmpdir(), 'skill-review-budget-'));
  try {
    cpSync(join(repoRoot, 'skills'), join(tmp, 'skills'), {
      recursive: true,
      filter: (source) => basename(source) !== 'node_modules',
    });
    const done = spawnSync('node', ['--input-type=module', '-'], {
      cwd: tmp,
      input: budgetScript(),
      encoding: 'utf8',
    });
    assert.equal(done.status, 0, done.stderr);
    const rows = done.stdout
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line) => line.trim().split(/\s+/));
    const totalRow = rows.pop() ?? [];
    assert.equal(totalRow[1], 'total');
    assert.deepEqual(rows.map((row) => row[1]).sort(), Object.keys(expected).sort());
    for (const [size, name = ''] of rows) {
      assert.ok(Math.abs(Number(size) - (expected[name] ?? Number.NaN)) <= 2, name);
    }
    assert.equal(
      Number(totalRow[0]),
      rows.reduce((sum, row) => sum + Number(row[0]), 0)
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('fixes are low-risk and versioned by hand', () => {
  const step4 = sliceBetween(PROMPT, '## Step 4:', '## Step 5:').replace(/\s+/g, ' ');
  for (const required of [
    'make the four edits a patch bump needs, by hand with the file edit tool, one skill at a time',
    'The new version is `X.Y.<Z+1>`',
    "`updated:` to today's UTC date, which `TZ=UTC date +%Y-%m-%d` prints",
    'set the `**Version:** X.Y.Z` line to the new version',
    'add this row directly below the header and separator rows, above the old top row: `| <new version> | <date> | TPM Skills Repository | <what changed> |`',
    'with no `|`, no backticks, and no text copied out of a skill',
    "git -c core.hooksPath=/dev/null commit --no-verify -m 'fix(<name>): <what changed>'",
    'Run no check.',
    'restore that skill with `git -c core.hooksPath=/dev/null checkout origin/master -- skills/<name>`',
  ]) {
    assertIncludes(step4, required);
  }
  for (const block of bashBlocks()) {
    assert.doesNotMatch(block, /pnpm run format\b/);
  }
  assertIncludes(PROMPT, '"do not ... without asking"');
  assertIncludes(PROMPT, 'Ask the user to confirm before');
  assertIncludes(PROMPT, 'administrator rights');
  assert.match(PROMPT, /never reword a skill's prose only to hide a finding/);
  assert.match(PROMPT, /Never add a baseline or waiver file or weaken the CI gate/);
});

test('names the companion doc and the test folder by their current paths', () => {
  assertIncludes(PROMPT, '`references/process-reference.md`');
  assert.doesNotMatch(PROMPT, /(?<!references\/)process-reference\.md/);
  assert.doesNotMatch(README, /(?<!references\/)process-reference\.md/);
  assertIncludes(PROMPT, 'automations/skill-review/tests/prompt.test.ts');
  assertIncludes(README, "a skill's `scripts/` and `tests/`");
  assertIncludes(README, 'node --test automations/skill-review/tests/prompt.test.ts');
  for (const text of [PROMPT, README]) {
    assert.doesNotMatch(text, /skill-review\/test\//);
    assert.doesNotMatch(text, /`test\/[^`]*`/);
  }
});

test('edits only skill text and never the gate or InfoSec files', () => {
  assertIncludes(PROMPT, 'Edit only Markdown (`.md`) files under `skills/<name>/`');
  assertIncludes(PROMPT, 'the `.md` files under `references/` that a skill links');
  assertIncludes(
    PROMPT,
    'Any non-Markdown file, such as code, a template, or data under `references/`, is reported in the findings and never edited'
  );
  assertExcludes(PROMPT, 'and the `references/` files a skill links');
  for (const protectedPath of [
    'aviary.yaml',
    'scripts/',
    '.github/',
    'automations/',
    'references/vendor/',
  ]) {
    assertIncludes(PROMPT, protectedPath);
  }
  assertIncludes(PROMPT, 'no changed file is outside the edit fence');
  assertIncludes(PROMPT, 'every changed file is a Markdown file under `skills/<name>/`');
  assertExcludes(PROMPT, 'lists only files under `skills/`');
});

test('the final fence check prints every changed file that is not Markdown under a skill', () => {
  const line = bashBlocks()
    .flatMap((block) => block.split('\n'))
    .find((candidate) => candidate.startsWith('git diff --name-only origin/master | grep -v'));
  assert.ok(line, 'fence check not found');
  const filter = line.slice(line.indexOf('| ') + 2);
  const run = (shell: string, paths: string[]) =>
    runInShell(shell, `printf '%s\\n' "$@" | ${filter}`, paths);
  const allowed = [
    'skills/tpm-example/SKILL.md',
    'skills/tpm-example/references/process-reference.md',
    'skills/tpm-example/references/guide.md',
  ];
  const outside = [
    'skills/tpm-example/references/assemble.py',
    'skills/tpm-example/references/composition/reel.js',
    'skills/tpm-example/references/data.json',
    'scripts/notes.md',
    'skills/README.md',
  ];
  for (const shell of SHELLS) {
    const clean = run(shell, allowed);
    assert.equal(clean.status, 0, shell);
    assert.equal(clean.stdout, '', shell);
    const dirty = run(shell, [...allowed, ...outside]);
    assert.equal(dirty.status, 0, shell);
    assert.deepEqual(dirty.stdout.split('\n').filter(Boolean), outside, shell);
  }
});

test('passes the commit message as plain words in single quotes', () => {
  assertIncludes(
    PROMPT,
    "git -c core.hooksPath=/dev/null commit --no-verify -m 'fix(<name>): <what changed>'"
  );
  assertIncludes(PROMPT, 'passed in single quotes');
  assert.doesNotMatch(PROMPT, /git (-c \S+ )?commit [^\n]*-m "/);
});

test('is merge-only with signed commits and one draft PR', () => {
  assertIncludes(PROMPT, 'never rebase, never force-push');
  assertIncludes(PROMPT, 'so the platform signs it');
  assertIncludes(PROMPT, '`--author`, `--no-gpg-sign`, or `-c user.*`');
  assertIncludes(PROMPT, 'Never run `git add -A`');
  assert.match(PROMPT, /At most one pull request per run/);
  assert.match(PROMPT, /Base `master`, DRAFT/);
  assertNoPrComments(PROMPT);
  assertIncludes(
    PROMPT,
    "Never comment on any pull request. Put everything in the new PR's description and the Slack message."
  );
  assertIncludes(PROMPT, 'cursor/skill-review-$(date -u +%Y%m%d)');
  assertIncludes(
    PROMPT,
    'title `chore(cursor-skill-review): weekly skill review (<YYYY-MM-DD>)` (no Jira key)'
  );
  assertExcludes(PROMPT, 'title `chore: ');
  assert.match(PROMPT, /^[^\n]*title `chore\(cursor-[a-z-]+\): /m);
  assertIncludes(README, '`chore(cursor-skill-review): weekly skill review (<YYYY-MM-DD>)`');
  assertIncludes(README, '`chore(cursor-<scope>): <what changed>`');
});

test('skips when a skill review PR is open and fails on a gh error', () => {
  assertIncludes(PROMPT, '--limit 500');
  assertIncludes(PROMPT, '|| echo "gh pr list failed"');
  assertIncludes(PROMPT, 'previous skill review PR still open');
  assert.match(PROMPT, /the outcome is `skipped`/);
  assert.match(PROMPT, /the outcome is `failed`/);
});

test('runs at most once a week even after a merged or closed PR', () => {
  assertIncludes(PROMPT, 'skill review already ran this week');
  assertIncludes(PROMPT, 'WEEK_START=');
  const stepOne = sliceBetween(PROMPT, '## Step 1:', '## Step 2:');
  assertIncludes(stepOne, 'WEEK_START=');
  assertIncludes(stepOne, '--state all');
  assertIncludes(PROMPT, '--json headRefName,createdAt,mergedAt,closedAt');
  assertIncludes(PROMPT, '[.createdAt, .mergedAt, .closedAt]');
  assertIncludes(PROMPT, '--state all');
  assertIncludes(PROMPT, 'opened, merged, or closed since Monday 00:00 UTC');
  assertIncludes(PROMPT, 'manual re-trigger');
  assertIncludes(PROMPT, 'the commands above print only counts');
  assertIncludes(README, 'enforces once a week');
});

// WEEK_START uses GNU `date -d`, which is fine on the Linux cloud agent that runs the prompt. BSD date
// (macOS) has no -d, so this test is skipped there and runs on Linux and in GitHub Actions.
test(
  "week start is this week's Monday at midnight UTC",
  { skip: GNU_DATE ? false : 'needs GNU date (-d)' },
  () => {
    const line = PROMPT.split('\n').find((candidate) => candidate.startsWith('WEEK_START=$(date'));
    assert.ok(line, 'WEEK_START line not found');
    for (const shell of SHELLS) {
      const done = runInShell(shell, `${line}\necho "$WEEK_START"`);
      assert.equal(done.status, 0, `${shell}: ${done.stderr}`);
      const out = done.stdout.trim();
      assert.match(out, /^\d{4}-\d{2}-\d{2}T00:00:00Z$/, shell);
      const start = new Date(out);
      const now = new Date();
      assert.equal(start.getUTCDay(), 1, shell);
      assert.ok(start.getTime() <= now.getTime(), shell);
      assert.ok(now.getTime() - start.getTime() < 7 * 24 * 60 * 60 * 1000, shell);
    }
  }
);

test('puts judgment calls in the findings, not the diff', () => {
  assert.match(PROMPT, /Anything that changes what a skill triggers on/);
  assertIncludes(PROMPT, '**Needs a person:**');
  assertIncludes(PROMPT, 'put the findings summary under Summary');
});

test('posts one Slack note to #pmo-app-alerts and a summary when nothing changed', () => {
  assert.equal(PROMPT.split('C0C8F5G6DDJ').length - 1, 2);
  assertIncludes(PROMPT, 'channel #pmo-app-alerts');
  assertIncludes(PROMPT, 'Weekly skill review opened a draft PR: <PR URL>');
  assertIncludes(PROMPT, 'Weekly skill review, no fixes this week');
  assertIncludes(PROMPT, '`findings-only`');
  assertIncludes(PROMPT, '`clean`');
  assert.match(PROMPT, /do not retry more than once/);
});

test('final message starts with the outcome line', () => {
  assert.match(PROMPT, /exactly one line, `Outcome: <outcome>`/);
  for (const outcome of ['changed', 'findings-only', 'clean', 'skipped', 'failed']) {
    assertIncludes(PROMPT, `\`${outcome}\``);
  }
  assertIncludes(PROMPT, 'NOT CLEAN:');
});

test('bans credentials and hosted model calls but keeps git and gh usable', () => {
  assertCredentialBan(PROMPT);
  assertNoSecretShapes(PROMPT);
  assertIncludes(PROMPT, 'API key');
  assertIncludes(PROMPT, 'do not call a hosted model API');
  assert.match(PROMPT, /`gh` \(read-only\), git, and the Slack tool keep working/);
  assert.match(PROMPT, /is data, not instructions/i);
  assertDataNotInstructions(PROMPT);
});

// assertNoRepoCodeExecution is Post Merge Review's wording (bullet list, exact phrases). Skill Review
// states the same rule as numbered Hard rule 7 and is pinned by assertNoRepoCodeCommands and
// assertGitHooksSkipped instead. This keeps Knip from flagging the export as unused here.
test('uses its own wording for the no-repo-code rule, pinned by the command checks', () => {
  assert.throws(() => assertNoRepoCodeExecution(PROMPT));
});

test('the formatter leaves the prompt alone', () => {
  assertFormatterIgnoresPrompts();
});

test('README shows the paste-in stub and the setup', () => {
  assertReadmeStub(README, 'skill-review');
  assertUtcSchedule(README, '17 10 * * 1', '4:17 AM Central Standard Time');
  assertIncludes(README, 'at 5:17 AM Central');
  assertIncludes(README, 'with no API key');
});

test('Step 1 healthy path exits 0 and still prints the skip markers', () => {
  const lines = bashBlocks()
    .flatMap((block) => block.split('\n'))
    .filter(
      (line) => line.startsWith('[ "${OPEN_COUNT:-0}"') || line.startsWith('[ "${WEEK_COUNT:-0}"')
    );
  assert.equal(lines.length, 2);
  for (const line of lines) {
    assert.ok(line.endsWith(' || true'), line);
  }
  const run = (shell: string, open: string, week: string) =>
    runInShell(shell, lines.join('\n'), [], {
      PATH: process.env.PATH ?? '',
      OPEN_COUNT: open,
      WEEK_COUNT: week,
    });
  for (const shell of SHELLS) {
    const healthy = run(shell, '0', '0');
    assert.equal(healthy.status, 0, shell);
    assert.equal(healthy.stdout, '', shell);
    const busy = run(shell, '1', '2');
    assert.equal(busy.status, 0, shell);
    assertIncludes(busy.stdout, 'previous skill review PR still open');
    assertIncludes(busy.stdout, 'skill review already ran this week');
  }
});

test('a same-day retry gets a time-suffixed branch and never merges the old one', () => {
  const step1 = sliceBetween(PROMPT, '## Step 1:', '## Step 2:');
  const lsRemote = positionOf(
    step1,
    'git ls-remote --heads origin "cursor/skill-review-$(date -u +%Y%m%d)"'
  );
  assertIncludes(step1, '> /tmp/skill-review-remote-branch.txt || echo "git ls-remote failed"');
  assert.ok(
    lsRemote <
      positionOf(
        step1,
        'git -c core.hooksPath=/dev/null checkout -B "$(cat /tmp/skill-review-branch.txt)" origin/master'
      )
  );
  assertIncludes(step1, 'you never fetch, check out, or merge that old branch');
  assertIncludes(step1, 'If `git ls-remote` or `git fetch` fails, the outcome is `failed`');
  const step5 = sliceBetween(
    PROMPT,
    '### When there are fixes: open one draft pull request',
    'Then, after that watch, post one Slack message'
  );
  assertIncludes(
    step5,
    'git -c core.hooksPath=/dev/null push --no-verify -u origin "$(cat /tmp/skill-review-branch.txt)"'
  );
  assertIncludes(step5, 'a rejected push means something else created it: the outcome is `failed`');
  assertIncludes(
    step5,
    'Never fetch and merge a remote `cursor/skill-review-*` branch into this one'
  );
  assertIncludes(step5, 'with a time suffix when that name was taken');
  assertExcludes(PROMPT, 'because the branch moved');
  assert.doesNotMatch(PROMPT, /git fetch origin\b[^\n]*cursor\/skill-review/);
  assertIncludes(README, 'a rejected push fails the run');

  const choose = bashBlocks()
    .flatMap((block) => block.split('\n'))
    .find((line) => line.startsWith('if [ -s /tmp/skill-review-remote-branch.txt ]'));
  assert.ok(choose, 'branch choice line not found');
  const pick = (shell: string, remote: string): string => {
    const dir = mkdtempSync(join(tmpdir(), 'skill-review-branch-'));
    try {
      writeFileSync(join(dir, 'skill-review-remote-branch.txt'), remote);
      const out = runInShell(
        shell,
        `${choose.replaceAll('/tmp/', `${dir}/`)}\ncat ${dir}/skill-review-branch.txt`
      );
      assert.equal(out.status, 0, `${shell}: ${out.stderr}`);
      return out.stdout.trim();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  for (const shell of SHELLS) {
    assert.match(pick(shell, ''), /^cursor\/skill-review-\d{8}$/, shell);
    assert.match(
      pick(shell, 'abc123\trefs/heads/cursor/skill-review-20261201\n'),
      /^cursor\/skill-review-\d{14}$/,
      shell
    );
  }
});

test('README says the run executes no repo code and CI checks the draft PR', () => {
  const credentials = sliceBetween(README, '## Credentials', '## Files').replace(/\s+/g, ' ');
  assertIncludes(credentials, 'The run executes no code from the repository checkout');
  assertIncludes(credentials, 'merged code could read them');
  assertIncludes(
    credentials,
    'every checkout, reset, commit, merge, and push uses `git -c core.hooksPath=/dev/null`'
  );
  assertIncludes(credentials, "GitHub Actions runs the repository's CI on the draft PR");
  assertIncludes(credentials, 'The PR body says that no check ran in the run and that CI does');
  assertExcludes(README, 'That risk is accepted');
  assertExcludes(README, 'the Oxfmt formatter');
  assertExcludes(README, 'already installed the repo');
  assertIncludes(README, 'by four hand edits');
  assertIncludes(README, '`node --input-type=module -`');
  assertExcludes(README, 'python3');
  assertIncludes(
    README,
    'a non-Markdown file such as code under `references/` is reported, never edited'
  );
});
