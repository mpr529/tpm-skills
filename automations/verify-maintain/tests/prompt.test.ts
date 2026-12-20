import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  hasFields,
  isArrayOf,
  isRecordOf,
  isString,
  parseJson,
} from '../../../scripts/test-json.ts';

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, '..');
const repoRoot = join(dir, '..', '..');
const read = (path: string): string => readFileSync(join(repoRoot, path), 'utf8');
const prompt = read('automations/verify-maintain/PROMPT.md');
const readme = read('automations/verify-maintain/README.md');
const pkg = parseJson(
  read('package.json'),
  hasFields<{ scripts: Record<string, string> }>({ scripts: isRecordOf(isString) }),
  'package.json'
);

function section(text: string, heading: string): string {
  const start = text.indexOf(`\n## ${heading}`);
  assert.notEqual(start, -1, `missing section "${heading}"`);
  const rest = text.slice(start + 1);
  const end = rest.indexOf('\n## ', 3);
  return end === -1 ? rest : rest.slice(0, end);
}

test('the first line says where the prompt is read from and which test guards it', () => {
  const first = prompt.split('\n')[0] ?? '';
  assert.match(first, /^<!--.*read from master.*promptVersion.*tests\/prompt\.test\.ts.*-->$/);
});

test('the title carries exactly one promptVersion of the form verify-maintain/<n>', () => {
  assert.equal(prompt.match(/promptVersion/g)?.length, 2);
  const title = prompt.split('\n').find((line) => line.startsWith('# ')) ?? '';
  assert.match(title, /^# Skill test upkeep \(promptVersion: verify-maintain\/[1-9]\d*\)$/);
});

test('every repo path the prompt names exists', () => {
  const named = [...prompt.matchAll(/`([\w.\-/]+\.(?:md|ts|json|sh|yml))`/g)].map(
    (m) => m[1] ?? ''
  );
  const paths = named.filter(
    (name) => name.includes('/') || ['AGENTS.md', '.nvmrc'].includes(name)
  );
  for (const required of [
    'scripts/skill-smoke.ts',
    '.github/pull_request_template.md',
    'AGENTS.md',
    'CONTRIBUTING.md',
  ]) {
    assert.ok(
      prompt.includes(`\`${required}\``) || prompt.includes(required),
      `${required} is not named`
    );
    assert.ok(existsSync(join(repoRoot, required)), `${required} does not exist`);
  }
  for (const path of paths.filter((p) => !p.includes('<') && !p.startsWith('/'))) {
    assert.ok(existsSync(join(repoRoot, path)), `${path} does not exist`);
  }
});

test('the only gh commands are the fixed read-only listings', () => {
  const commands = [...prompt.matchAll(/`(gh [^`]+)`|^(gh [^\n`]+)$/gm)].map(
    (m) => m[1] ?? m[2] ?? ''
  );
  const invocations = [
    ...new Set(commands.filter((c) => /^gh (pr|api|issue|repo|run|workflow)\b/.test(c))),
  ];
  assert.equal(invocations.length, 3, invocations.join(' | '));
  assert.match(
    invocations[0] ?? '',
    /^gh pr list --repo Workiva\/tpm-skills --state open --json headRefName --jq '\.\[\]\.headRefName' > \/tmp\/verify-maintain-open-all\.txt \|\| echo "gh pr list failed"$/
  );
  assert.equal(
    invocations[1],
    'gh run list --branch cursor/verify-maintain-<skill>-<YYYYMMDD> --json databaseId,headSha,status,conclusion --limit 10 || echo "gh run list failed"'
  );
  assert.ok(
    prompt.includes(
      'If the listing prints the words "gh run list failed", or reading a failed run fails, CI could not be read'
    )
  );
  assert.equal(
    invocations[2],
    'gh run view <databaseId> --log-failed || echo "gh run view failed"'
  );
  assert.doesNotMatch(prompt, /gh pr (create|comment|review|merge|edit|close|ready)/);
  assert.doesNotMatch(prompt, /gh (api|run (rerun|cancel|watch|download)|workflow)/);
  assert.ok(
    prompt.includes('where `<databaseId>` is a number copied from that list and nothing else')
  );
});

test('the branch the prompt creates is one the inline pick script recognizes as an open upkeep branch', () => {
  const shape = 'cursor/verify-maintain-<skill>-<YYYYMMDD>';
  assert.ok(prompt.includes(shape));
  const match =
    /node --input-type=module - --open-branches-file [^\n]* <<'JS'\n([\s\S]*?)\nJS\n/.exec(prompt);
  assert.ok(match, 'inline pick script not found');
  const tmp = mkdtempSync(join(tmpdir(), 'prompt-test-'));
  try {
    for (const name of ['tpm-a', 'tpm-b', 'tpm-c']) {
      mkdirSync(join(tmp, 'skills', name), { recursive: true });
      writeFileSync(join(tmp, 'skills', name, 'SKILL.md'), '---\n---\n');
    }
    const run = (...args: string[]) => {
      const result = spawnSync(
        'node',
        ['--input-type=module', '-', '--date', '2026-11-16', ...args],
        {
          cwd: tmp,
          input: match[1],
          encoding: 'utf8',
        }
      );
      assert.equal(result.status, 0, result.stderr);
      return parseJson(
        result.stdout,
        hasFields<{ skill: string; skipped: string[] }>({
          skill: isString,
          skipped: isArrayOf(isString),
        }),
        'pick output'
      );
    };
    const { skill } = run();
    const file = join(tmp, 'branches.txt');
    writeFileSync(file, `${shape.replace('<skill>', skill).replace('<YYYYMMDD>', '20261116')}\n`);
    const next = run('--open-branches-file', file);
    assert.notEqual(next.skill, skill);
    assert.deepEqual(next.skipped, [skill]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('the steps run in order and the pass follows the maintenance method', () => {
  const headings = [...prompt.matchAll(/^## (.+)$/gm)].map((m) => m[1] ?? '');
  assert.deepEqual(headings, [
    'Hard rules',
    'Step 1: get ready',
    'Step 2: choose the skill',
    'Step 3: run the pass',
    'Step 4: decide the outcome',
    'Step 5: ship (only for `changed`)',
    'Slack (#pmo-app-alerts)',
    'Final message',
    'If the run fails',
  ]);
  const pass = section(prompt, 'Step 3: run the pass');
  const order = [
    '**Read.**',
    '**Trace.**',
    '**Inventory the promises.**',
    '**Map promises to tests.**',
    '**Plan the proof.**',
    '**Triage.**',
    '**Leave the whole-repo checks to CI.**',
  ];
  const positions = order.map((label) => pass.indexOf(label));
  assert.ok(
    positions.every((p) => p >= 0),
    `missing a pass step: ${positions}`
  );
  assert.deepEqual(
    positions,
    [...positions].sort((a, b) => a - b)
  );
});

test('the README documents every file in the folder and the eight setup steps', () => {
  for (const file of ['PROMPT.md', 'tests/pick.test.ts', 'tests/prompt.test.ts']) {
    assert.ok(readme.includes(`\`${file}\``), `README does not list ${file}`);
    assert.ok(existsSync(join(dir, file)), `${file} does not exist`);
  }
  const setup = section(readme, 'Setting up the Cursor automation');
  const steps = [...setup.matchAll(/^(\d+)\. \*\*/gm)].map((m) => Number(m[1]));
  assert.deepEqual(steps, [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('the automation is part of pnpm run test:node', () => {
  assert.ok(pkg.scripts['test:node']?.includes('automations/*/tests/*.test.ts'));
});

test('the fail path resets every path the run may touch, not just the skill', () => {
  const fail = section(prompt, 'If the run fails');
  const match = fail.match(
    /Run exactly `(git -c core\.hooksPath=\/dev\/null reset --hard origin\/master)` and then `(git clean -fd)`/
  );
  assert.ok(match, 'the fail path does not give the reset and clean commands');
  const commands = [match[1], match[2]].map((command) => (command ?? '').split(' ').slice(1));
  assert.doesNotMatch(fail, /git checkout -- skills\/<skill>/);
  assert.ok(fail.includes('(never `-x`)'));
  assert.ok(fail.includes('Do not commit and do not push anything more'));
  assert.ok(fail.includes('leave it as it is, do not close or edit it'));
  assert.ok(fail.includes('`git -c core.hooksPath=/dev/null checkout -B work origin/master`'));

  const git = (cwd: string, ...args: string[]): string => {
    const result = spawnSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
      {
        cwd,
        encoding: 'utf8',
      }
    );
    assert.equal(result.status, 0, `${args.join(' ')}: ${result.stderr}`);
    return result.stdout;
  };
  const tmp = mkdtempSync(join(tmpdir(), 'failpath-test-'));
  try {
    const write = (path: string, text: string): void => {
      mkdirSync(dirname(join(tmp, path)), { recursive: true });
      writeFileSync(join(tmp, path), text);
    };
    const tracked = [
      'skills/a/SKILL.md',
      'skills/a/tests/skill.test.ts',
      'scripts/skill-smoke.ts',
      'scripts/validate-skills.ts',
      '.github/workflows/ci.yml',
      'REVIEW.md',
    ];
    for (const path of tracked) write(path, 'original\n');
    write('.gitignore', 'node_modules/\n');
    git(tmp, 'init', '-q', '-b', 'master');
    git(tmp, 'add', '-A');
    git(tmp, 'commit', '-q', '-m', 'base');
    git(tmp, 'checkout', '-q', '-b', 'work');
    git(tmp, 'checkout', '-q', '-b', 'upstream');
    for (const path of tracked) write(path, 'upstream\n');
    git(tmp, 'commit', '-q', '-am', 'master moved on');
    git(tmp, 'update-ref', 'refs/remotes/origin/master', 'HEAD');
    git(tmp, 'checkout', '-q', 'work');
    write('node_modules/keep.txt', 'installed\n');

    for (const path of tracked) write(path, 'dirty\n');
    write('skills/a/tests/fixtures/new.json', '{}\n');
    write('scripts/new-helper.ts', 'x\n');
    git(tmp, 'add', 'scripts/new-helper.ts');
    git(tmp, 'commit', '-q', '-m', 'half-finished work');
    write('REVIEW.md', 'dirty again\n');

    const blocked = spawnSync('git', ['checkout', '-B', 'work', 'origin/master'], {
      cwd: tmp,
      encoding: 'utf8',
    });
    assert.notEqual(blocked.status, 0, 'a dirty tree should block the next checkout');

    for (const command of commands) git(tmp, ...command);
    assert.equal(git(tmp, 'status', '--porcelain'), '');
    for (const path of tracked) {
      assert.equal(readFileSync(join(tmp, path), 'utf8'), 'upstream\n', `${path} was not reset`);
    }
    assert.ok(!existsSync(join(tmp, 'skills/a/tests/fixtures/new.json')));
    assert.ok(!existsSync(join(tmp, 'scripts/new-helper.ts')));
    assert.ok(existsSync(join(tmp, 'node_modules/keep.txt')), 'node_modules must survive');
    git(tmp, 'checkout', '-B', 'work', 'origin/master');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('the README gives the UTC cron and the Central time it targets', () => {
  const trigger = readme.split('\n').find((line) => line.includes('**Trigger:**'));
  assert.ok(trigger, 'the README has no Trigger line');
  for (const needle of [
    'cron `0 12 * * 1-5` (12:00 UTC)',
    '6:00 AM Central Standard Time',
    'does not follow daylight saving time',
    'at 7:00 AM Central',
  ]) {
    assert.ok(trigger.includes(needle), `the Trigger line lacks: ${needle}`);
  }
  assert.doesNotMatch(trigger, /time ?zone:? `?America\/Chicago/i);
});

test('the scope fence is extended regex and lets a Hard rule 10 validator file through', () => {
  const fence = prompt.match(/`git diff --name-only origin\/master \| (grep -v -E '[^`]+)`/);
  const command = fence?.[1];
  assert.ok(command, 'the first fence is not a grep -v -E');
  const run = (paths: string[]) =>
    spawnSync('sh', ['-c', command.replace('<skill>', 'tpm-x')], {
      input: paths.join('\n') + '\n',
      encoding: 'utf8',
    }).stdout.trim();
  assert.equal(
    run([
      'skills/tpm-x/SKILL.md',
      'scripts/skill-smoke.ts',
      'scripts/validate-skills.ts',
      'scripts/docs-lib.test.ts',
      'REVIEW.md',
    ]),
    ''
  );
  assert.equal(
    run([
      'scripts/skill-evaluator-gate.ts',
      '.github/workflows/ci.yml',
      'scripts/frontmatter.test.ts',
      'skills/tpm-y/SKILL.md',
    ]),
    'scripts/skill-evaluator-gate.ts\n.github/workflows/ci.yml\nscripts/frontmatter.test.ts\nskills/tpm-y/SKILL.md'
  );
});

test('the prompt bans credentials, keeps InfoSec files off limits, and posts to one Slack channel ID', () => {
  for (const banned of [
    '`JIRA_*`',
    '`GOOGLE_*`',
    '`SLACK_*`',
    '`gh auth token`',
    '`git credential`',
    '`~/.netrc`',
    '`~/.npmrc`',
    '`~/.wk/profile`',
    '`aviary.yaml`',
    '`SECURITY.md`',
    '`automations/verify-maintain/`',
  ]) {
    assert.ok(prompt.includes(banned), `the prompt does not name ${banned}`);
  }
  assert.ok(prompt.includes('C0C8F5G6DDJ'));
  assert.ok(readme.includes('`C0C8F5G6DDJ`'));
});
