import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { changedFiles, main, planFor, type ChangeContext } from './ci-changes.ts';

const PR: ChangeContext = { eventName: 'pull_request', baseSha: 'base', headSha: 'head' };
const SKILLS = new Set(['tpm-one', 'tpm-two']);
const exists = (name: string): boolean => SKILLS.has(name);

const none = {
  cloudAgent: false,
  marketplace: false,
  workflowLint: false,
  evaluator: false,
  evaluatorSkills: [] as string[],
};

function plan(...changed: string[]) {
  const result = planFor(PR, changed, exists);
  return {
    cloudAgent: result.cloudAgent,
    marketplace: result.marketplace,
    workflowLint: result.workflowLint,
    evaluator: result.evaluator,
    evaluatorSkills: result.evaluatorSkills,
  };
}

describe('planFor', () => {
  test('a docs-only change runs none of the gated jobs', () => {
    assert.deepEqual(plan('README.md', 'CONTRIBUTING.md', 'automations/x/PROMPT.md'), none);
  });

  test('a change to one skill scans that skill and repacks the marketplace tarball', () => {
    assert.deepEqual(plan('skills/tpm-one/SKILL.md', 'skills/tpm-one/references/a.md'), {
      ...none,
      marketplace: true,
      evaluator: true,
      evaluatorSkills: ['tpm-one'],
    });
  });

  test('several skills are listed once each, sorted', () => {
    assert.deepEqual(
      plan('skills/tpm-two/tests/a.test.ts', 'skills/tpm-one/SKILL.md', 'skills/tpm-two/SKILL.md')
        .evaluatorSkills,
      ['tpm-one', 'tpm-two']
    );
  });

  test('a skill deleted in the PR has nothing left to scan', () => {
    assert.deepEqual(plan('skills/tpm-gone/SKILL.md'), { ...none, marketplace: true });
  });

  test('a file directly under skills/ is no skill', () => {
    assert.deepEqual(plan('skills/README.md'), { ...none, marketplace: true });
  });

  test('a skill folder name the script cannot read runs everything', () => {
    const result = planFor(PR, ['skills/odd name/SKILL.md'], exists);
    assert.equal(result.evaluator, true);
    assert.deepEqual(result.evaluatorSkills, []);
    assert.equal(result.cloudAgent && result.marketplace && result.workflowLint, true);
  });

  for (const path of [
    'scripts/skill_evaluator_policy.yaml',
    'scripts/skill-evaluator-gate.ts',
    'scripts/json-file.ts',
    'scripts/install-skill-evaluator.sh',
    '.nvmrc',
    '.github/workflows/ci.yml',
  ]) {
    test(`${path} scans every skill`, () => {
      const result = plan(path, 'skills/tpm-one/SKILL.md');
      assert.equal(result.evaluator, true);
      assert.deepEqual(result.evaluatorSkills, [], 'an empty list means every skill');
    });
  }

  for (const path of [
    '.cursor/setup.sh',
    '.cursor/environment.json',
    '.nvmrc',
    'package.json',
    'pnpm-lock.yaml',
    '.github/workflows/ci.yml',
  ]) {
    test(`${path} runs the cloud-agent install check`, () => {
      assert.equal(plan(path).cloudAgent, true);
    });
  }

  for (const path of ['README.md', 'skills/tpm-one/SKILL.md', 'scripts/validate-skills.ts']) {
    test(`${path} skips the cloud-agent install check`, () => {
      assert.equal(plan(path).cloudAgent, false);
    });
  }

  for (const path of [
    'skills/tpm-one/SKILL.md',
    'assets/logo.svg',
    'marketplace.yaml',
    'package.json',
    'pnpm-lock.yaml',
    'scripts/check-marketplace-pnpm-config.sh',
    '.github/workflows/ci.yml',
  ]) {
    test(`${path} runs the marketplace sync`, () => {
      assert.equal(plan(path).marketplace, true);
    });
  }

  for (const path of ['README.md', 'scripts/validate-skills.ts', '.cursor/setup.sh']) {
    test(`${path} skips the marketplace sync`, () => {
      assert.equal(plan(path).marketplace, false);
    });
  }

  test('workflow files and the zizmor config run workflow-lint, nothing else does', () => {
    assert.equal(plan('.github/workflows/jira.yml').workflowLint, true);
    assert.equal(plan('.github/zizmor.yml').workflowLint, true);
    assert.equal(plan('.github/scripts/ci-changes.ts').workflowLint, false);
    assert.equal(plan('skills/tpm-one/SKILL.md').workflowLint, false);
  });

  test('a path that only starts like a rule does not match it', () => {
    assert.equal(plan('.cursorrules').cloudAgent, false);
    assert.equal(plan('package.json.bak').marketplace, false);
    assert.equal(plan('skills-notes.md').marketplace, false);
  });

  test('an empty change list runs nothing', () => {
    assert.deepEqual(plan(), none);
  });

  for (const eventName of ['push', 'workflow_dispatch', 'schedule', '']) {
    test(`a ${eventName || 'missing'} event runs every job and scans every skill`, () => {
      assert.deepEqual(planFor({ eventName, baseSha: '', headSha: '' }, [], exists), {
        cloudAgent: true,
        marketplace: true,
        workflowLint: true,
        evaluator: true,
        evaluatorSkills: [],
        reason: `${eventName || 'this event'} is not a pull request`,
      });
    });
  }
});

describe('changedFiles', () => {
  test('asks git for the merge-base diff and splits its NUL-separated paths', () => {
    const calls: string[][] = [];
    const files = changedFiles(
      (args) => {
        calls.push(args);
        return 'a.md\0skills/x/SKILL.md\0dir with space/b.ts\0';
      },
      'base',
      'head'
    );
    assert.deepEqual(files, ['a.md', 'skills/x/SKILL.md', 'dir with space/b.ts']);
    assert.deepEqual(calls, [['diff', '--name-only', '--no-renames', '-z', 'base...head']]);
  });
});

describe('main', () => {
  function run(env: NodeJS.ProcessEnv, git: (args: string[]) => string) {
    const dir = mkdtempSync(join(tmpdir(), 'ci-changes-'));
    const out = join(dir, 'output');
    const log = console.log;
    console.log = () => {};
    try {
      const result = main({ ...env, GITHUB_OUTPUT: out }, git, exists);
      return { result, written: readFileSync(out, 'utf8') };
    } finally {
      console.log = log;
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const prEnv = { GITHUB_EVENT_NAME: 'pull_request', PR_BASE_SHA: 'b', PR_HEAD_SHA: 'h' };

  test('writes the five outputs a pull request run reads', () => {
    const { written } = run(prEnv, () => 'skills/tpm-one/SKILL.md\0');
    assert.equal(
      written,
      [
        'cloud-agent=false',
        'marketplace=true',
        'workflow-lint=false',
        'evaluator=true',
        'evaluator-skills=tpm-one',
        '',
      ].join('\n')
    );
  });

  test('a failed git diff runs everything', () => {
    const { result, written } = run(prEnv, () => {
      throw new Error('bad revision');
    });
    assert.match(result.reason, /could not list the changed files \(bad revision\)/);
    assert.match(
      written,
      /^cloud-agent=true\nmarketplace=true\nworkflow-lint=true\nevaluator=true\nevaluator-skills=\n$/
    );
  });

  test('a pull request event with no SHAs runs everything without calling git', () => {
    const { result } = run({ GITHUB_EVENT_NAME: 'pull_request' }, () => {
      throw new Error('git must not run');
    });
    assert.equal(result.evaluator && result.cloudAgent && result.marketplace, true);
  });

  test('a push runs everything without calling git', () => {
    const { result } = run({ GITHUB_EVENT_NAME: 'push' }, () => {
      throw new Error('git must not run');
    });
    assert.deepEqual(result.evaluatorSkills, []);
    assert.equal(result.workflowLint, true);
  });
});
