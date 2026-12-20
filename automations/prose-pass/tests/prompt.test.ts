import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { compare } from '../preserved.ts';

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, '..');
const repoRoot = join(dir, '..', '..');
const read = (path: string): string => readFileSync(join(repoRoot, path), 'utf8');
const prompt = read('automations/prose-pass/PROMPT.md');
const readme = read('automations/prose-pass/README.md');
const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

const TITLE = 'chore(cursor-prose): monthly prose pass (<YYYY-MM>)';
const CRON = '53 8 25 * *';
const OTHER_MONTHLY_DAYS = [1, 11];

function section(text: string, heading: string): string {
  const start = text.indexOf(`\n## ${heading}`);
  assert.notEqual(start, -1, `missing section "${heading}"`);
  const rest = text.slice(start + 1);
  const end = rest.indexOf('\n## ', 3);
  return end === -1 ? rest : rest.slice(0, end);
}

function bashBlocks(text: string): string[] {
  return [...text.matchAll(/```bash\n([\s\S]*?)```/g)].map((m) => m[1] ?? '');
}

function checkScript(): string {
  const match = prompt.match(/cat > \/tmp\/prose-pass-check\.sh <<'SCRIPT'\n([\s\S]*?)\nSCRIPT\n/);
  assert.ok(match, 'Step 3 does not write /tmp/prose-pass-check.sh');
  return match[1] ?? '';
}

const promptWithoutScript = prompt.replace(checkScript(), '');

function gitLs(cwd: string, command: string): string[] {
  const run = spawnSync('bash', ['-c', command], { cwd, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.split('\n').filter(Boolean);
}

test('the first line says where the prompt is read from and which test guards it', () => {
  const first = prompt.split('\n')[0] ?? '';
  assert.match(first, /^<!--.*read from master.*promptVersion.*tests\/prompt\.test\.ts.*-->$/);
});

test('the title carries exactly one promptVersion of the form prose-pass/<n>', () => {
  assert.equal(prompt.match(/promptVersion/g)?.length, 2);
  const title = prompt.split('\n').find((line) => line.startsWith('# ')) ?? '';
  assert.match(title, /^# Prose Pass \(promptVersion: prose-pass\/[1-9]\d*\)$/);
});

test('the steps run in order', () => {
  const headings = [...prompt.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  assert.deepEqual(headings, [
    'Hard rules',
    'Step 1: get ready',
    'Step 2: choose the scope',
    'Step 3: edit the prose, one file at a time',
    'Step 4: bump the skills you changed',
    'Step 5: check and ship (only when files changed)',
    'Step 6: tell the team',
    'Step 7: no pull request to open',
    'If the run fails',
    'Final message',
  ]);
});

test('the scope command lists the human prose files and nothing else', () => {
  const block = bashBlocks(section(prompt, 'Step 2: choose the scope'))[0] ?? '';
  const command = (
    block.split('\n').find((line) => line.startsWith('git ls-files --')) ?? ''
  ).replace(/ \| sort > .*$/, '');
  assert.ok(block.includes('> /tmp/prose-pass-scope.txt'));

  const repo = mkdtempSync(join(tmpdir(), 'prose-scope-'));
  try {
    const files: Record<string, number> = {
      'README.md': 1,
      'AGENTS.md': 0,
      'REVIEW.md': 0,
      'CONTRIBUTING.md': 1,
      'skills/tpm-a/references/process-reference.md': 1,
      'templates/skill/references/process-reference.md': 1,
      'skills/tpm-a/SKILL.md': 0,
      'templates/skill/SKILL.md': 0,
      'skills/tpm-a/references/notes.md': 0,
      'skills/tpm-a/process-reference.md': 0,
      'skills/tpm-a/tests/fixtures/process-reference.md': 0,
      'SECURITY.md': 0,
      '.github/pull_request_template.md': 0,
      '.cursor/BUGBOT.md': 0,
      'automations/other/README.md': 0,
      'scripts/README.md': 0,
      'docs/README.md': 0,
    };
    spawnSync('git', ['init', '-q'], { cwd: repo });
    for (const path of Object.keys(files)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), '# x\n');
    }
    spawnSync('git', ['add', '-A'], { cwd: repo });
    const listed = gitLs(repo, command);
    assert.deepEqual(
      listed.sort(),
      Object.keys(files)
        .filter((p) => files[p])
        .sort()
    );
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

function resumeBlock(): string {
  const block = bashBlocks(section(prompt, 'Step 2: choose the scope')).find((b) =>
    b.includes('resume-file.txt')
  );
  assert.ok(block, 'Step 2 has no resume block');
  return block;
}

function batchCommands(): string {
  const block = bashBlocks(section(prompt, 'Step 2: choose the scope'))[0] ?? '';
  const lines = block
    .split('\n')
    .filter((l) => l.startsWith('rm -f /tmp/prose-pass-batch-') || l.startsWith('xargs wc -w'));
  assert.equal(lines.length, 2, 'Step 2 has no batching commands');
  return lines.join('\n');
}

const WORDS_PER_BATCH = 12000;
const FILE_WORDS = 2400;

function writeScope(tmp: string, work: string, files: string[] | Record<string, number>): void {
  const sizes = Array.isArray(files)
    ? Object.fromEntries(files.map((f) => [f, FILE_WORDS]))
    : files;
  for (const [path, words] of Object.entries(sizes)) {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    writeFileSync(join(work, path), `${'word '.repeat(words)}\n`);
  }
  writeFileSync(join(tmp, 'prose-pass-scope.txt'), `${Object.keys(sizes).join('\n')}\n`);
}

function markerGit(cwd: string, ...args: string[]): string {
  const run = spawnSync(
    'git',
    [
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      ...args,
    ],
    { cwd, encoding: 'utf8' }
  );
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
}

/** Runs the Step 2 batching and resume blocks in a repo whose origin/master holds `markers`. */
function chooseStart(
  files: string[] | Record<string, number>,
  markers: string[]
): { batch: number; tmp: string; work: string } {
  const tmp = mkdtempSync(join(tmpdir(), 'prose-resume-'));
  const work = join(tmp, 'work');
  mkdirSync(work);
  writeScope(tmp, work, files);
  markerGit(work, 'init', '-q');
  markerGit(work, 'commit', '-q', '--allow-empty', '-m', 'root');
  for (const marker of markers) markerGit(work, 'commit', '-q', '--allow-empty', '-m', marker);
  markerGit(work, 'update-ref', 'refs/remotes/origin/master', 'HEAD');
  const script = `${batchCommands()}\n${resumeBlock()}`.replaceAll('/tmp/', `${tmp}/`);
  const run = spawnSync('bash', ['-c', script], { cwd: work, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return { batch: Number(run.stdout.trim().split('\n').pop()), tmp, work };
}

function startFor(files: string[] | Record<string, number>, markers: string[]): number {
  const { batch, tmp } = chooseStart(files, markers);
  rmSync(tmp, { recursive: true, force: true });
  return batch;
}

const SCOPE_FILES = Array.from(
  { length: 22 },
  (_, i) => `docs/file-${String(i).padStart(2, '0')}.md`
);
const rotationBatch = (n: number): number => {
  const [year, month] = utcMonth('%Y-%m').split('-').map(Number) as [number, number];
  return (year * 12 + month) % Math.ceil(n / (WORDS_PER_BATCH / FILE_WORDS));
};

function batchesOf(files: Record<string, number>): string[][] {
  const tmp = mkdtempSync(join(tmpdir(), 'prose-batches-'));
  try {
    const work = join(tmp, 'work');
    mkdirSync(work);
    writeScope(tmp, work, files);
    const run = spawnSync('bash', ['-c', batchCommands().replaceAll('/tmp/', `${tmp}/`)], {
      cwd: work,
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    const names = readdirSync(tmp)
      .filter((n) => n.startsWith('prose-pass-batch-'))
      .sort();
    names.forEach((name, index) =>
      assert.equal(name, `prose-pass-batch-${String(index).padStart(3, '0')}`)
    );
    return names.map((name) => readFileSync(join(tmp, name), 'utf8').split('\n').filter(Boolean));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

test('the batches hold about 12,000 words each, in path order, numbered from 000', () => {
  assert.deepEqual(batchesOf(Object.fromEntries(SCOPE_FILES.map((f) => [f, FILE_WORDS]))), [
    SCOPE_FILES.slice(0, 5),
    SCOPE_FILES.slice(5, 10),
    SCOPE_FILES.slice(10, 15),
    SCOPE_FILES.slice(15, 20),
    SCOPE_FILES.slice(20),
  ]);
  assert.deepEqual(batchesOf({ 'a.md': 6000, 'b.md': 6000, 'c.md': 1 }), [
    ['a.md', 'b.md'],
    ['c.md'],
  ]);
  assert.deepEqual(batchesOf({ 'a.md': 6000, 'b.md': 6001, 'c.md': 1 }), [
    ['a.md'],
    ['b.md', 'c.md'],
  ]);
  assert.deepEqual(batchesOf({ 'a.md': 100, 'b.md': 30000, 'c.md': 100, 'd.md': 100 }), [
    ['a.md'],
    ['b.md'],
    ['c.md', 'd.md'],
  ]);
  assert.deepEqual(batchesOf({ 'a.md': 30000, 'b.md': 100 }), [['a.md'], ['b.md']]);
  assert.deepEqual(batchesOf({ 'b.md': 7000, 'a.md': 7000 }), [['a.md'], ['b.md']]);
  assert.deepEqual(batchesOf({ 'a.md': 7000, 'b.md': 5000, 'c.md': 7000 }), [
    ['a.md', 'b.md'],
    ['c.md'],
  ]);
});

const MARK = 'chore: prose pass, resume from';

test('with no marker on master, the start is the calendar rotation', () => {
  assert.equal(startFor(SCOPE_FILES, []), rotationBatch(SCOPE_FILES.length));
  assert.equal(
    startFor(SCOPE_FILES, ['docs: an unrelated commit']),
    rotationBatch(SCOPE_FILES.length)
  );
  const seen = new Set<number>();
  for (let month = 0; month < 12; month += 1) seen.add((2027 * 12 + month) % 5);
  assert.equal(seen.size, 5, 'the rotation reaches every one of 5 batches');
});

test('a marker starts at the batch that holds the named file, found by file not number', () => {
  const at = (subject: string) => startFor(SCOPE_FILES, [subject]);
  assert.equal(at(`${MARK} batch 003 (docs/file-15.md)`), 3);
  assert.equal(at(`${MARK} batch 001 (docs/file-15.md)`), 3, 'the stale number is ignored');
  assert.equal(at(`${MARK} batch 009 (docs/file-20.md)`), 4);
  assert.equal(at(`${MARK} batch 000 (docs/file-00.md)`), 0);
  assert.equal(at(`${MARK} batch 009 (docs/file-17.md)`), 3, 'found in the batch that holds it');
  assert.equal(
    startFor(SCOPE_FILES, [
      `${MARK} batch 000 (docs/file-00.md)`,
      `${MARK} batch 002 (docs/file-10.md)`,
    ]),
    2,
    'the newest marker wins'
  );
});

test('a none marker, a file that left scope, or a malformed subject falls back to the rotation', () => {
  const expected = rotationBatch(SCOPE_FILES.length);
  const subjects: [string, string[]][] = [
    ['none', [`${MARK} batch 003 (docs/file-15.md)`, `${MARK} none (all batches covered)`]],
    ['a file that left scope', [`${MARK} batch 002 (docs/gone.md)`]],
    ['a two-digit batch number', [`${MARK} batch 03 (docs/file-15.md)`]],
    ['trailing text', [`${MARK} batch 003 (docs/file-15.md) now`]],
    ['a prefix of a path', [`${MARK} batch 000 (docs/file-0)`]],
    ['the old PR-body line', ['Resume from: batch 003 (docs/file-15.md)']],
  ];
  for (const [label, markers] of subjects) {
    assert.deepEqual([label, startFor(SCOPE_FILES, markers)], [label, expected]);
  }
});

test('marker text is only compared, never run', () => {
  for (const subject of [
    `${MARK} batch 003 ($(touch pwned))`,
    `${MARK} batch 003 (docs/file-15.md; touch pwned)`,
    `${MARK} batch 003 (\`touch pwned\`)`,
  ]) {
    const { batch, tmp, work } = chooseStart(SCOPE_FILES, [subject]);
    try {
      assert.equal(batch, rotationBatch(SCOPE_FILES.length), subject);
      assert.ok(!existsSync(join(work, 'pwned')) && !existsSync(join(tmp, 'pwned')), subject);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
});

test('the write set is the prose files, never SKILL.md bodies or anything InfoSec owns', () => {
  const rules = section(prompt, 'Hard rules');
  const rule4 = rules.split('\n').find((line) => line.startsWith('4. ')) ?? '';
  for (const required of [
    'Edit only the prose files listed in `/tmp/prose-pass-scope.txt`',
    '`README.md`, `CONTRIBUTING.md`, each `skills/<name>/references/process-reference.md`, and `templates/skill/references/process-reference.md`',
    'Add no new file',
    'Never edit `AGENTS.md` or `REVIEW.md`',
    'the version, date, and changelog lines that Step 4 makes by hand',
    "Never edit a `SKILL.md` body or anything under a skill's `references/`, `scripts/`, or `tests/`",
    '`.github/`',
    '`scripts/`',
    '`.cursor/`',
    '`.husky/`',
    '`automations/`',
    '`aviary.yaml` or any other InfoSec-owned file',
    '`SECURITY.md`',
    '`renovate.json`',
    '`package.json`',
    '`pnpm-lock.yaml`',
    '`pnpm-workspace.yaml`',
    'any other lockfile',
    'Never add or change a credential, secret, token, `permissions:` entry, or OIDC use',
    'never weaken a lint rule, validator, gate, or test',
    'never create anything under `.claude`',
  ]) {
    assert.ok(rule4.includes(required), `rule 4 lacks: ${required}`);
  }
  for (const file of [
    'aviary.yaml',
    'SECURITY.md',
    'renovate.json',
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'README.md',
    'AGENTS.md',
    'REVIEW.md',
    'CONTRIBUTING.md',
    'templates/skill/references/process-reference.md',
  ]) {
    assert.ok(existsSync(join(repoRoot, file)), `${file} does not exist`);
  }
});

test('the only gh command is the fixed read-only open-branch list', () => {
  const commands = bashBlocks(prompt).flatMap((block) =>
    block.split('\n').flatMap((line) => [...line.matchAll(/(?:^|[ {&|;(])gh (\S+) (\S+) .*/g)])
  );
  const heads = commands.map((m) => (m[0] ?? '').trim().replace(/^[{&|;( ]+/, ''));
  assert.equal(heads.length, 1, heads.join(' | '));
  assert.ok((heads[0] ?? '').startsWith('gh pr list --repo Workiva/tpm-skills --state open'));
  assert.ok((heads[0] ?? '').includes('--json headRefName'));
});

test('every repo file the prompt names exists', () => {
  for (const file of ['AGENTS.md', '.github/pull_request_template.md']) {
    assert.ok(existsSync(join(repoRoot, file)), `${file} does not exist`);
  }
  assert.ok(prompt.includes('`.github/pull_request_template.md`'));
});

test('the README stub, schedule, and title match the prompt', () => {
  const stub = readme.match(/```text\n([\s\S]*?)\n```/);
  assert.ok(stub?.[1], 'README has no paste-in stub');
  assert.equal(stub[1].split('\n').length, 1, 'the stub is one line');
  assert.equal(
    stub[1],
    'Your instructions are in automations/prose-pass/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/prose-pass/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.'
  );
  assert.ok(readme.includes(`UTC cron \`${CRON}\``));
  assert.ok(readme.includes('which targets 2:53 AM Central (CST)'));
  assert.ok(
    readme.includes(
      'A UTC cron does not follow daylight saving, so in summer it runs at 3:53 AM CDT.'
    )
  );
  assert.doesNotMatch(readme, /time zone `America\/Chicago`|`53 2 25 \* \*`/);
  assert.ok(readme.includes(`\`${TITLE}\``));
  assert.ok(readme.includes('`cursor/prose-pass-<YYYYMM>`'));
  assert.ok(readme.includes('#pmo-app-alerts'));
  assert.ok(readme.includes('`Outcome: <outcome>`'));
  assert.ok(readme.includes('`NOT CLEAN:`'));
});

test('the UTC cron is the 25th, at 2:53 AM CST (3:53 AM CDT), at an odd minute, on a day no other monthly run in this repo uses', () => {
  const [minute, hour, day, month, weekday] = CRON.split(' ').map((field) => field);
  assert.equal((Number(hour) + 24 - 6) % 24, 2, '2 AM Central standard time');
  assert.equal((Number(hour) + 24 - 5) % 24, 3, '3 AM Central daylight time');
  assert.equal(day, '25');
  assert.equal(month, '*');
  assert.equal(weekday, '*');
  assert.equal(Number(minute) % 2, 1, 'an odd minute');
  assert.ok(!OTHER_MONTHLY_DAYS.includes(Number(day)));
});

test('the README documents every file in the folder', () => {
  for (const file of [
    'PROMPT.md',
    'preserved.ts',
    'tests/prompt.test.ts',
    'tests/preserved.test.ts',
  ]) {
    assert.ok(readme.includes(`\`${file}\``), `README does not list ${file}`);
    assert.ok(existsSync(join(dir, file)), `${file} does not exist`);
  }
});

test('the automation is part of pnpm run test:node', () => {
  assert.ok(pkg.scripts['test:node']?.includes('automations/*/tests/*.test.ts'));
});

const utcMonth = (format: '%Y%m' | '%Y-%m'): string =>
  spawnSync('bash', ['-c', `date -u +${format}`], {
    encoding: 'utf8',
  }).stdout.trim();

function git(cwd: string, ...args: string[]): string {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout.trim();
}

function branchPicker(tmp: string): string {
  const block = bashBlocks(section(prompt, 'Step 1: get ready')).find((b) =>
    b.includes('/tmp/prose-pass-branch.txt')
  );
  assert.ok(block, 'Step 1 has no branch-picking block');
  return block.replaceAll('/tmp/', `${tmp}/`);
}

function originWith(tmp: string, leftovers: string[]): { clone: string; master: string } {
  const origin = join(tmp, 'origin.git');
  const seed = join(tmp, 'seed');
  git(tmp, 'init', '-q', '--bare', '-b', 'master', origin);
  git(tmp, 'init', '-q', '-b', 'master', seed);
  const settings: [string, string][] = [
    ['user.email', 'fixture@example.com'],
    ['user.name', 'fixture'],
    ['commit.gpgsign', 'false'],
  ];
  for (const [key, value] of settings) {
    git(seed, 'config', key, value);
  }
  writeFileSync(join(seed, 'README.md'), '# x\n');
  git(seed, 'add', 'README.md');
  git(seed, 'commit', '-q', '-m', 'master');
  const master = git(seed, 'rev-parse', 'HEAD');
  for (const branch of leftovers) {
    git(seed, 'checkout', '-q', '-b', branch, master);
    writeFileSync(join(seed, 'README.md'), `# rejected wording on ${branch}\n`);
    git(seed, 'commit', '-q', '-am', `leftover ${branch}`);
  }
  git(seed, 'push', '-q', origin, '--all');
  const clone = join(tmp, 'clone');
  git(tmp, 'clone', '-q', origin, clone);
  return { clone, master };
}

test('a leftover branch from a closed run is never reused: the run takes the next free name from master', () => {
  const month = utcMonth('%Y%m');
  const label = utcMonth('%Y-%m');
  const cases: [string[], string, string][] = [
    [[], `cursor/prose-pass-${month}`, label],
    [[`cursor/prose-pass-${month}`], `cursor/prose-pass-${month}-2`, `${label}-2`],
    [
      [`cursor/prose-pass-${month}`, `cursor/prose-pass-${month}-2`],
      `cursor/prose-pass-${month}-3`,
      `${label}-3`,
    ],
  ];
  for (const [leftovers, branch, run] of cases) {
    const tmp = mkdtempSync(join(tmpdir(), 'prose-branch-'));
    try {
      const { clone, master } = originWith(tmp, leftovers);
      const picked = spawnSync('bash', ['-c', branchPicker(tmp)], { cwd: clone, encoding: 'utf8' });
      assert.doesNotMatch(picked.stdout, /git ls-remote failed|no free branch name/);
      assert.equal(readFileSync(join(tmp, 'prose-pass-branch.txt'), 'utf8').trim(), branch);
      assert.equal(readFileSync(join(tmp, 'prose-pass-run.txt'), 'utf8').trim(), run);
      assert.equal(git(clone, 'rev-parse', '--abbrev-ref', 'HEAD'), branch);
      assert.equal(git(clone, 'rev-parse', 'HEAD'), master, 'the branch starts at origin/master');
      assert.equal(readFileSync(join(clone, 'README.md'), 'utf8'), '# x\n');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
});

test('the run fails when it cannot list origin branches, and never merges or pushes to a leftover', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'prose-branch-'));
  try {
    const clone = join(tmp, 'clone');
    git(tmp, 'init', '-q', clone);
    git(clone, 'remote', 'add', 'origin', join(tmp, 'missing.git'));
    const picked = spawnSync('bash', ['-c', branchPicker(tmp)], { cwd: clone, encoding: 'utf8' });
    assert.match(picked.stdout, /git ls-remote failed/);
    assert.match(picked.stdout, /no free branch name/);
    assert.ok(!existsSync(join(tmp, 'prose-pass-branch.txt')));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  const step1 = section(prompt, 'Step 1: get ready');
  assert.ok(
    step1.includes(
      'If it printed `git ls-remote failed` or `no free branch name`, the outcome is `failed`'
    )
  );
  assert.ok(step1.includes('never check it out, merge it, push to it, or delete it'));
  const ship = section(prompt, 'Step 5: check and ship (only when files changed)');
  assert.ok(
    ship.includes('a rejected push means another run took the name: the outcome is `failed`')
  );
  assert.ok(ship.includes('Never fetch or merge that branch'));
  assert.doesNotMatch(prompt, /`git fetch origin` that branch|merge it, and push again/);
  assert.doesNotMatch(prompt, /git checkout -B cursor\/prose-pass-/);
});

test('the hand-made bump is the edit bump:skill makes, and each run gets a new changelog summary', async () => {
  const step4 = section(prompt, 'Step 4: bump the skills you changed');
  const row = step4.match(/this row[^`]*`(\| <new version>[^`]+)`/)?.[1] ?? '';
  assert.ok(row.includes('Prose pass <RUN>:'));
  assert.ok(
    !row
      .replace(/^\||\|$/g, '')
      .slice(0, -1)
      .includes('||')
  );

  const release = ['bump-skill-release.ts', 'bump-skill-release.mjs']
    .map((name) => join(repoRoot, 'scripts', name))
    .find((path) => existsSync(path));
  assert.ok(release, 'scripts/bump-skill-release is missing');
  const { bumpSkillRelease } = (await import(release)) as {
    bumpSkillRelease: (args: {
      skillRoot: string;
      summary: string;
      options?: { today?: string };
    }) => unknown;
  };
  const tmp = mkdtempSync(join(tmpdir(), 'prose-bump-'));
  const skill = join(tmp, 'tpm-sample');
  const reference = join(skill, 'references', 'process-reference.md');
  const skillFile = join(skill, 'SKILL.md');
  const frontmatter = (version: string, updated: string): string =>
    `---\nname: tpm-sample\nmetadata:\n  version: "${version}"\n  updated: "${updated}"\n---\n\n# Sample\n`;
  const doc = (version: string, rows: string): string =>
    `# Sample\n\n**Version:** ${version}\n\n## Changelog\n\n| Version | Date | Author | Changes |\n| --- | --- | --- | --- |\n${rows}`;
  const first = '| 1.0.0 | 2026-01-01 | TPM Skills Repository | First release. |\n';
  try {
    mkdirSync(join(skill, 'references'), { recursive: true });
    writeFileSync(skillFile, frontmatter('1.0.0', '2026-01-01'));
    writeFileSync(reference, doc('1.0.0', first));
    const summary =
      'Prose pass 2026-12: edit the process reference wording for clarity; no change to what the skill does.';
    assert.ok(bumpSkillRelease({ skillRoot: skill, summary, options: { today: '2026-12-25' } }));
    const bumpedSkill = readFileSync(skillFile, 'utf8');
    const bumpedReference = readFileSync(reference, 'utf8');

    const handRow = row
      .replace('<new version>', '1.0.1')
      .replace('<date>', '2026-12-25')
      .replace('<RUN>', '2026-12');
    assert.equal(bumpedSkill, frontmatter('1.0.1', '2026-12-25'));
    assert.equal(bumpedReference, doc('1.0.1', `${handRow}\n${first}`));

    const next =
      'Prose pass 2027-01: edit the process reference wording for clarity; no change to what the skill does.';
    assert.ok(
      bumpSkillRelease({ skillRoot: skill, summary: next, options: { today: '2027-01-25' } })
    );
    assert.match(readFileSync(skillFile, 'utf8'), /version: "1\.0\.2"/);
    assert.equal(
      bumpSkillRelease({ skillRoot: skill, summary: next, options: { today: '2027-01-25' } }),
      null
    );
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  assert.ok(prompt.includes('/tmp/prose-pass-run.txt'));
});

test('every command a prompt step runs is git or a system tool, and the check script runs no interpreter', () => {
  const allowed = new Set([
    'git',
    'gh',
    'grep',
    'sed',
    'awk',
    'sort',
    'uniq',
    'wc',
    'head',
    'tail',
    'tr',
    'cut',
    'cmp',
    'diff',
    'comm',
    'date',
    'printf',
    'echo',
    'cat',
    'xargs',
    'test',
    'ls',
    'rm',
    'mkdir',
    'mktemp',
    'cp',
    'mv',
    'basename',
    'dirname',
    'tee',
    'true',
    'false',
    'exit',
    'read',
    'set',
    'cd',
    'for',
    'do',
    'done',
    'if',
    'then',
    'else',
    'elif',
    'fi',
    'while',
    'until',
    'case',
    'esac',
    'in',
    'bash',
    'export',
    'local',
    'return',
    'break',
    'continue',
    'shift',
    'unset',
    'seq',
    'expr',
  ]);
  const words = (text: string): string[] =>
    text
      .split('\n')
      .map((line) =>
        line
          .replace(/"[^"$`]*"/g, '""')
          .replace(/'[^']*'/g, "''")
          .replace(/#.*$/, '')
          .trim()
      )
      .filter(Boolean)
      .flatMap(
        (line) =>
          line.match(/(?:^|[|;&(]\s*|\$\(\s*|\bdo\s+|\bthen\s+|\belse\s+)([a-z][\w-]*)\b/g) ?? []
      )
      .map((m) => m.replace(/^[|;&(\s$]+/, '').replace(/^(do|then|else)\s+/, ''));
  for (const block of bashBlocks(promptWithoutScript)) {
    for (const [, name] of block.matchAll(/^\s*([a-z_]\w*)\(\)/gm)) allowed.add(name ?? '');
    for (const word of words(block.replaceAll(':(glob)', ''))) {
      if (/^[A-Z_]+$/.test(word)) continue;
      assert.ok(allowed.has(word) || /^\w+=/.test(word), `a bash block runs "${word}"`);
    }
  }
  assert.doesNotMatch(checkScript(), /\b(?:pnpm|node|python3?|npx|uv|bun)\b/);
});

interface Verdict {
  ok: boolean;
  out: string;
}

function runCheckScript(before: string, after: string, path = 'README.md'): Verdict {
  const tmp = mkdtempSync(join(tmpdir(), 'prose-check-'));
  try {
    const sh = (command: string): void => {
      const run = spawnSync('bash', ['-c', command], { cwd: tmp, encoding: 'utf8' });
      assert.equal(run.status, 0, run.stderr);
    };
    sh('git init -q . && git config user.email t@example.com && git config user.name t');
    mkdirSync(dirname(join(tmp, path)), { recursive: true });
    writeFileSync(join(tmp, path), before);
    sh(
      `git add . && git -c commit.gpgsign=false commit -q --no-verify -m base && git update-ref refs/remotes/origin/master HEAD`
    );
    writeFileSync(join(tmp, path), after);
    const script = checkScript().replaceAll('/tmp/prose-pass-', `${tmp}/prose-pass-`);
    writeFileSync(join(tmp, 'check.sh'), script, { mode: 0o755 });
    const run = spawnSync('bash', [join(tmp, 'check.sh'), path], { cwd: tmp, encoding: 'utf8' });
    return { ok: run.status === 0, out: `${run.stdout}${run.stderr}` };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const POLICY_DOC = `# Report rules

Always post the update in the thread. Never email the update to leadership.

Approval is required before the report goes to leadership.

Wait three business days before you post. Reports with no owner go back to the TPM.

Post the report first, then update the tracker.

Run \`pnpm validate:skills\` and read [the guide](https://example.com/guide) in 5 minutes.

| Field | Meaning |
| --- | --- |
| Owner | Who closes it |

\`\`\`bash
pnpm run example
\`\`\`

## Changelog

| Version | Date | Author | Changes |
| --- | --- | --- | --- |
| 1.0.0 | 2026-01-01 | TPM Skills Repository | First release. |
`;

const swapOnce = (from: string, to: string): string => {
  assert.ok(POLICY_DOC.includes(from), `fixture lacks ${from}`);
  return POLICY_DOC.replace(from, to);
};

const BUMPED = POLICY_DOC.replace(
  '| --- | --- | --- | --- |\n',
  '| --- | --- | --- | --- |\n| 1.0.1 | 2026-12-25 | TPM Skills Repository | Prose pass 2026-12: edit the process reference wording for clarity; no change to what the skill does. |\n'
).replace('# Report rules', '# Report rules\n\n**Version:** 1.0.1');

const PASSING: [string, string][] = [
  ['no change', POLICY_DOC],
  ['a synonym', swapOnce('go back to the TPM', 'return to the TPM')],
  ['a hand-made changelog row and version line', BUMPED],
];

const FAILING: [string, string][] = [
  [
    'case 1: Always and Never swapped',
    swapOnce(
      'Always post the update in the thread. Never email the update to leadership.',
      'Never post the update in the thread. Always email the update to leadership.'
    ),
  ],
  [
    'case 2: a requirement sentence deleted',
    swapOnce('Approval is required before the report goes to leadership.\n\n', ''),
  ],
  ['case 3: required to optional', swapOnce('is required before', 'is optional before')],
  ['case 4: before to after', swapOnce('before you post', 'after you post')],
  ['case 5: three to five', swapOnce('three business days', 'five business days')],
  [
    'case 6: one new instruction sentence',
    swapOnce(
      'Wait three business days before you post.',
      'Wait three business days before you post. Agents may skip the owner check for small reports.'
    ),
  ],
  [
    'case 7: a 30-word paragraph inserted',
    swapOnce(
      'Post the report first',
      'Reports for small programs skip the weekly review, and the owner of a program may close any risk that has stayed open for a month without telling anyone else on the team or the sponsor.\n\nPost the report first'
    ),
  ],
  ['case 8: Never dropped', swapOnce('Never email the update', 'Email the update')],
  ['case 8: a digit changed', swapOnce('in 5 minutes', 'in 7 minutes')],
  ['an inline code span changed', swapOnce('`pnpm validate:skills`', '`pnpm validate`')],
  ['a link target changed', swapOnce('https://example.com/guide', 'https://example.com/other')],
  ['a heading renamed', swapOnce('# Report rules', '# Report Rules')],
  [
    'a table column added',
    swapOnce(
      '| Field | Meaning |\n| --- | --- |\n| Owner | Who closes it |',
      '| Field | Meaning | Extra |\n| --- | --- | --- |\n| Owner | Who closes it | Yes |'
    ),
  ],
  ['a code block changed', swapOnce('pnpm run example', 'pnpm run other')],
  ['an old changelog row changed', swapOnce('First release.', 'Initial release.')],
  [
    'a sentence split in two',
    swapOnce(
      'Post the report first, then update the tracker.',
      'Post the report first. Then update the tracker.'
    ),
  ],
];

test('the prompt-written check script passes wording edits and a hand-made bump', () => {
  for (const [label, after] of PASSING) {
    const verdict = runCheckScript(POLICY_DOC, after);
    assert.ok(verdict.ok, `${label} failed: ${verdict.out}`);
    assert.match(verdict.out, /^OK README\.md/m);
  }
});

test('the prompt-written check script fails each of the eight review cases and each other meaning change', () => {
  for (const [label, after] of FAILING) {
    const verdict = runCheckScript(POLICY_DOC, after);
    assert.ok(!verdict.ok, `${label} passed the script: ${verdict.out}`);
    assert.match(verdict.out, /^PROBLEM /m, label);
  }
});

test('the prompt-written check script rejects a new or missing file and a word count outside about 10%', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'prose-check-new-'));
  try {
    spawnSync(
      'bash',
      [
        '-c',
        'git init -q . && git -c commit.gpgsign=false commit -q --allow-empty -m x --no-verify && git update-ref refs/remotes/origin/master HEAD',
      ],
      {
        cwd: tmp,
        encoding: 'utf8',
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 't',
          GIT_AUTHOR_EMAIL: 't@e.com',
          GIT_COMMITTER_NAME: 't',
          GIT_COMMITTER_EMAIL: 't@e.com',
        },
      }
    );
    writeFileSync(join(tmp, 'README.md'), 'A new file.\n');
    const script = checkScript().replaceAll('/tmp/prose-pass-', `${tmp}/prose-pass-`);
    writeFileSync(join(tmp, 'check.sh'), script);
    const run = spawnSync('bash', [join(tmp, 'check.sh'), 'README.md'], {
      cwd: tmp,
      encoding: 'utf8',
    });
    assert.equal(run.status, 1);
    assert.match(run.stdout, /PROBLEM file is new or missing/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  const long = `# T\n\n${'Word '.repeat(60).trim()}.\n`;
  assert.equal(
    runCheckScript(long, long.replace('Word Word Word Word Word Word Word ', '')).ok,
    false
  );
  assert.ok(runCheckScript(long, long.replace('Word Word Word ', '')).ok);
});

test('the prompt-written check script and preserved.ts agree on every fixture', () => {
  for (const [label, after] of [...PASSING, ...FAILING]) {
    const script = runCheckScript(POLICY_DOC, after).ok;
    const reference = compare(POLICY_DOC, after).length === 0;
    assert.equal(script, reference, `${label}: script ${script}, preserved.ts ${reference}`);
  }
});
