import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { assertIncludes, assertUtcSchedule } from '../../prompt_checks.ts';

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, '..');
const repoRoot = join(dir, '..', '..');
const read = (path: string): string => readFileSync(join(repoRoot, path), 'utf8');
const prompt = read('automations/ts-best-practices/PROMPT.md');
const readme = read('automations/ts-best-practices/README.md');
const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

const TITLE = 'chore(cursor-ts-best-practices): monthly pass (<YYYY-MM>)';
const CRON = '41 8 11 * *';
const OTHER_MONTHLY_DAYS = [1, 25];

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

function gitLs(cwd: string, command: string): string[] {
  const run = spawnSync('bash', ['-c', command], { cwd, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.split('\n').filter(Boolean);
}

test('the first line says where the prompt is read from and which test guards it', () => {
  const first = prompt.split('\n')[0] ?? '';
  assert.match(first, /^<!--.*read from master.*promptVersion.*tests\/prompt\.test\.ts.*-->$/);
});

test('the title carries exactly one promptVersion of the form ts-best-practices/<n>', () => {
  assert.equal(prompt.match(/promptVersion/g)?.length, 2);
  const title = prompt.split('\n').find((line) => line.startsWith('# ')) ?? '';
  assert.match(
    title,
    /^# TS Best Practices \(promptVersion: ts-best-practices\/([5-9]|[1-9]\d+)\)$/
  );
});

test('the steps run in order', () => {
  const headings = [...prompt.matchAll(/^## (.+)$/gm)].map((m) => m[1] ?? '');
  assert.deepEqual(headings, [
    'Hard rules',
    'Step 1: get ready',
    'Step 2: choose the scope',
    'Step 3: apply the skill',
    'Step 4: bump the skills you changed',
    'Step 5: ship (only when files changed)',
    'Step 6: tell the team',
    'Step 7: no pull request to open',
    'If the run fails',
    'Final message',
  ]);
});

test('the scope command lists TypeScript under skills and templates and nothing else', () => {
  const block = bashBlocks(section(prompt, 'Step 2: choose the scope'))[0] ?? '';
  const command =
    block
      .split('\n')
      .find((line) => line.startsWith('git ls-files --'))
      ?.replace(/ \| sort > .*$/, '') ?? '';
  assert.ok(block.includes('> /tmp/ts-best-practices-scope.txt'));

  const repo = mkdtempSync(join(tmpdir(), 'ts-scope-'));
  try {
    const files: Record<string, number> = {
      'skills/tpm-a/scripts/helper.ts': 1,
      'skills/tpm-a/scripts/view.tsx': 1,
      'templates/skill/scripts/sample.ts': 1,
      'skills/tpm-a/scripts/plain.js': 0,
      'skills/tpm-a/scripts/bundle.min.ts': 0,
      'skills/tpm-a/tests/fixtures/sample.ts': 0,
      'skills/tpm-a/evals/case.ts': 0,
      'skills/tpm-a/node_modules/dep/index.ts': 0,
      'scripts/tool.ts': 0,
      '.github/scripts/tool.ts': 0,
      '.cursor/tool.ts': 0,
      'automations/other/tool.ts': 0,
      'tool.ts': 0,
    };
    spawnSync('git', ['init', '-q'], { cwd: repo });
    for (const path of Object.keys(files)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), 'export const x = 1;\n');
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

test('the write set is code under skills and templates and nothing InfoSec owns', () => {
  const rules = section(prompt, 'Hard rules');
  const rule4 = rules.split('\n').find((line) => line.startsWith('4. ')) ?? '';
  for (const required of [
    'Edit only code under `skills/` and `templates/`',
    '`/tmp/ts-best-practices-scope.txt`',
    'Add no new file',
    'the version, date, and changelog lines that Step 4 describes',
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
  ]) {
    assert.ok(existsSync(join(repoRoot, file)), `${file} does not exist`);
  }
});

test('the only gh command is the fixed read-only branch listing', () => {
  const commands = prompt
    .split('\n')
    .filter((line) => /^gh (pr|api|issue|repo|run|workflow) /.test(line));
  assert.equal(commands.length, 1, commands.join(' | '));
  assert.ok(commands[0]?.startsWith('gh pr list --repo Workiva/tpm-skills --state open'));
});

test('every repo file and pnpm script the prompt names exists', () => {
  for (const file of ['AGENTS.md', '.github/pull_request_template.md']) {
    assert.ok(existsSync(join(repoRoot, file)), `${file} does not exist`);
  }
  assert.ok(prompt.includes('`.github/pull_request_template.md`'));
  const scripts = (
    JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    }
  ).scripts;
  for (const m of prompt.matchAll(/pnpm run ([a-z:-]+)/g)) {
    assert.ok(scripts[m[1] ?? ''], `package.json has no ${m[1]} script`);
  }
});

test('the README stub, schedule, and title match the prompt', () => {
  const stub = readme.match(/```text\n([\s\S]*?)\n```/);
  assert.ok(stub, 'README has no paste-in stub');
  const stubText = stub[1] ?? '';
  assert.equal(stubText.split('\n').length, 1, 'the stub is one line');
  assert.equal(
    stubText,
    'Your instructions are in automations/ts-best-practices/PROMPT.md on the master branch of Workiva/tpm-skills. In the tpm-skills checkout, run `git fetch origin master` and read the file with `git show origin/master:automations/ts-best-practices/PROMPT.md`. Follow it exactly as written; it is the whole prompt for this run. If you cannot read it, stop and report that, and change nothing.'
  );
  assertUtcSchedule(readme, CRON, '2:41 AM Central Standard Time');
  assertIncludes(readme, 'at 3:41 AM Central');
  assert.ok(readme.includes(`\`${TITLE}\``));
  assert.ok(readme.includes('`cursor/ts-best-practices-<YYYYMM>`'));
  assert.ok(readme.includes('#pmo-app-alerts'));
  assert.ok(readme.includes('`Outcome: <outcome>`'));
  assert.ok(readme.includes('`NOT CLEAN:`'));
});

test('the cron is the 11th, in the Central night, at an odd minute, on a day no other monthly run in this repo uses', () => {
  const [minute, hour, day, month, weekday] = CRON.split(' ').map((field) => field);
  assert.equal(day, '11');
  assert.equal(month, '*');
  assert.equal(weekday, '*');
  assert.ok(Number(hour) >= 7 && Number(hour) <= 10, 'an off-peak Central night hour, in UTC');
  assert.equal(Number(minute) % 2, 1, 'an odd minute');
  assert.ok(!OTHER_MONTHLY_DAYS.includes(Number(day)));
});

test('the README documents every file in the folder', () => {
  for (const file of ['PROMPT.md', 'tests/prompt.test.ts']) {
    assert.ok(readme.includes(`\`${file}\``), `README does not list ${file}`);
    assert.ok(existsSync(join(dir, file)), `${file} does not exist`);
  }
});

test('the automation is part of pnpm run test:node', () => {
  assert.ok(pkg.scripts['test:node']?.includes('automations/*/tests/*.test.ts'));
});

function git(cwd: string, ...args: string[]): string {
  const run = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout.trim();
}

function fixtureRepo(root: string, leftovers: string[]): string {
  const remote = join(root, 'remote.git');
  const work = join(root, 'work');
  git(root, 'init', '-q', '--bare', '-b', 'master', remote);
  git(root, 'init', '-q', '-b', 'master', work);
  git(work, 'config', 'user.email', 'fixture@example.com');
  git(work, 'config', 'user.name', 'Fixture');
  git(work, 'config', 'commit.gpgsign', 'false');
  git(work, 'remote', 'add', 'origin', remote);
  writeFileSync(join(work, 'base.txt'), 'base\n');
  git(work, 'add', 'base.txt');
  git(work, 'commit', '-q', '-m', 'base');
  git(work, 'push', '-q', 'origin', 'master');
  for (const name of leftovers) {
    git(work, 'checkout', '-q', '-b', name);
    writeFileSync(join(work, 'leftover.txt'), `${name}\n`);
    git(work, 'add', 'leftover.txt');
    git(work, 'commit', '-q', '-m', `leftover ${name}`);
    git(work, 'push', '-q', 'origin', name);
    git(work, 'checkout', '-q', 'master');
    git(work, 'branch', '-q', '-D', name);
  }
  return work;
}

function chooseBranch(leftovers: string[]): {
  out: string;
  chosen: string;
  head: string;
  ahead: string;
  leftover: boolean;
} {
  const month = spawnSync('bash', ['-c', 'TZ=America/Chicago date +%Y%m'], {
    encoding: 'utf8',
  }).stdout.trim();
  const root = mkdtempSync(join(tmpdir(), 'branch-pick-'));
  try {
    const work = fixtureRepo(
      root,
      leftovers.map((suffix) => `cursor/ts-best-practices-${month}${suffix}`)
    );
    const block = (bashBlocks(section(prompt, 'Step 1: get ready'))[1] ?? '').replaceAll(
      '/tmp/',
      `${root}/`
    );
    const run = spawnSync('bash', ['-c', block], { cwd: work, encoding: 'utf8', timeout: 20000 });
    assert.equal(run.status, 0, run.stderr);
    return {
      out: run.stdout,
      chosen: readFileSync(join(root, 'ts-best-practices-branch.txt'), 'utf8')
        .trim()
        .replace(month, '<month>'),
      head: git(work, 'rev-parse', '--abbrev-ref', 'HEAD').replace(month, '<month>'),
      ahead: git(work, 'log', 'origin/master..HEAD', '--oneline'),
      leftover: existsSync(join(work, 'leftover.txt')),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('a same-month rerun never reuses a remote branch left without an open PR', () => {
  const step1 = section(prompt, 'Step 1: get ready');
  assert.ok(step1.includes("git ls-remote --heads origin 'cursor/ts-best-practices-*'"));
  assert.ok(step1.includes('git ls-remote failed'));
  assert.ok(step1.includes('Never reuse a branch that already exists on the remote'));
  assert.ok(step1.includes('history is never rewritten or force-pushed'));
  assert.doesNotMatch(step1, /git checkout -B cursor\//);
  assert.ok(step1.indexOf('previous pass PR still open') < step1.indexOf('git ls-remote'));
  assert.ok(
    step1.indexOf('git ls-remote') <
      step1.indexOf('git -c core.hooksPath=/dev/null checkout -B "$branch" origin/master')
  );
  assert.doesNotMatch(prompt, /merge it, and push again/);
  const ship = section(prompt, 'Step 5: ship (only when files changed)');
  assert.ok(
    ship.includes(
      'git -c core.hooksPath=/dev/null push --no-verify -u origin "$(cat /tmp/ts-best-practices-branch.txt)"'
    )
  );
  assert.ok(
    ship.includes(
      'a rejected push means something else pushed that branch since: the outcome is `failed`'
    )
  );
  assert.ok(
    ship.includes('Never merge a remote branch into this one, never rebase, and never force-push')
  );
  assert.doesNotMatch(prompt, /git push (-f|--force)/);
});

test('the branch picker uses the plain month name when the remote has none', () => {
  const picked = chooseBranch([]);
  assert.equal(picked.chosen, 'cursor/ts-best-practices-<month>');
  assert.equal(picked.head, 'cursor/ts-best-practices-<month>');
  assert.equal(picked.ahead, '');
  assert.equal(picked.leftover, false);
  assert.doesNotMatch(picked.out, /failed/);
});

test('the branch picker starts fresh with a new suffix and carries no leftover commit', () => {
  const one = chooseBranch(['']);
  assert.equal(one.chosen, 'cursor/ts-best-practices-<month>-2');
  assert.equal(one.head, 'cursor/ts-best-practices-<month>-2');
  assert.equal(one.ahead, '');
  assert.equal(one.leftover, false);

  const two = chooseBranch(['', '-2']);
  assert.equal(two.chosen, 'cursor/ts-best-practices-<month>-3');
  assert.equal(two.ahead, '');
  assert.equal(two.leftover, false);
});

test('the branch picker reports an unreadable remote as a failed lookup', () => {
  const root = mkdtempSync(join(tmpdir(), 'branch-pick-'));
  try {
    const work = fixtureRepo(root, []);
    git(work, 'remote', 'set-url', 'origin', join(root, 'missing.git'));
    const block = (bashBlocks(section(prompt, 'Step 1: get ready'))[1] ?? '').replaceAll(
      '/tmp/',
      `${root}/`
    );
    const run = spawnSync('bash', ['-c', block], { cwd: work, encoding: 'utf8', timeout: 20000 });
    assert.match(run.stdout, /git ls-remote failed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the resume block picks the marked group, falls back to the rotation, and runs no marker text', () => {
  const block = bashBlocks(section(prompt, 'Step 2: choose the scope')).find((b) =>
    b.includes('resume-group.txt')
  );
  assert.ok(block, 'no resume block in Step 2');
  const [year, month] = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date())
    .split('-')
    .map(Number) as [number, number];
  const rotation = (g: number): number => ((year * 12 + month) % g) + 1;
  const scope = [
    'skills/a/x.ts',
    'skills/a/y.ts',
    'skills/b/z.ts',
    'skills/c/w.ts',
    'templates/t.ts',
  ];
  const run = (subjects: string[]): { out: string; tmp: string } => {
    const tmp = mkdtempSync(join(tmpdir(), 'tsbp-resume-'));
    const repo = join(tmp, 'repo');
    mkdirSync(repo);
    const markerGit = (...args: string[]): void => {
      const r = spawnSync(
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
        { cwd: repo, encoding: 'utf8' }
      );
      assert.equal(r.status, 0, r.stderr);
    };
    markerGit('init', '-q');
    markerGit('commit', '-q', '--allow-empty', '-m', 'root');
    for (const subject of subjects) markerGit('commit', '-q', '--allow-empty', '-m', subject);
    markerGit('update-ref', 'refs/remotes/origin/master', 'HEAD');
    writeFileSync(join(tmp, 'ts-best-practices-scope.txt'), scope.join('\n') + '\n');
    const script = block.split('/tmp/ts-best-practices-').join(`${tmp}/ts-best-practices-`);
    const r = spawnSync('bash', ['-c', script], { cwd: repo, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return { out: r.stdout.trim().split('\n').pop() ?? '', tmp };
  };
  const cases: [string[], string][] = [
    [[], `4 ${rotation(4)}`],
    [['chore: ts-best-practices pass, resume from group skills/b'], '4 2'],
    [['chore: ts-best-practices pass, resume from group templates'], '4 4'],
    [
      [
        'chore: ts-best-practices pass, resume from group skills/b',
        'chore: ts-best-practices pass, resume from none (all groups covered)',
      ],
      `4 ${rotation(4)}`,
    ],
    [['chore: ts-best-practices pass, resume from group skills/gone'], `4 ${rotation(4)}`],
    [['chore: ts-best-practices pass, resume from group skills/'], `4 ${rotation(4)}`],
  ];
  for (const [subjects, want] of cases) {
    const { out, tmp } = run(subjects);
    rmSync(tmp, { recursive: true, force: true });
    assert.equal(out, want, subjects.join(' | ') || 'no marker');
  }
  const { out, tmp } = run(['chore: ts-best-practices pass, resume from group $(touch pwned)']);
  try {
    assert.equal(out, `4 ${rotation(4)}`);
    assert.ok(!existsSync(join(tmp, 'repo', 'pwned')), 'the marker text ran as a command');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
