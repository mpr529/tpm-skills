import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import {
  classifyPush,
  gitAuthEnv,
  gitIn,
  main,
  type Git,
  type PushContext,
} from './ci-bump-only.ts';

const MANIFEST = {
  name: '@workiva/tpm-skills',
  version: '0.2.175',
  devDependencies: { yaml: '2.8.1' },
};

let dir = '';
let originDir = '';
let git: Git;

function writeManifest(manifest: Record<string, unknown>): void {
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
}

function commit(message: string): string {
  git(['add', '-A']);
  git(['commit', '-q', '--no-gpg-sign', '-m', message]);
  return git(['rev-parse', 'HEAD']);
}

/** The commit before the bump, standing in for the merge commit rmconsole bumps on top of. */
let base = '';

function bump(manifest: Record<string, unknown> = { ...MANIFEST, version: '0.2.176' }): string {
  writeManifest(manifest);
  return commit('Bump version to 0.2.176');
}

const masterPush = (before: string): PushContext => ({
  eventName: 'push',
  ref: 'refs/heads/master',
  refType: 'branch',
  before,
});

const tagPush: PushContext = {
  eventName: 'push',
  ref: 'refs/tags/0.2.176',
  refType: 'tag',
  before: '0000000000000000000000000000000000000000',
};

/** Pushes master to the stand-in for GitHub, as a merge to master would. */
function publishMaster(): void {
  git(['push', '-q', 'origin', 'master']);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ci-bump-only-'));
  originDir = mkdtempSync(join(tmpdir(), 'ci-bump-only-origin-'));
  gitIn(originDir)(['init', '-q', '--bare', '-b', 'master']);
  git = gitIn(dir);
  git(['init', '-q', '-b', 'master']);
  git(['remote', 'add', 'origin', originDir]);
  git(['config', 'user.name', 'Test']);
  git(['config', 'user.email', 'test@example.com']);
  writeManifest(MANIFEST);
  writeFileSync(join(dir, 'README.md'), 'readme\n');
  base = commit('Merge pull request #1');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(originDir, { recursive: true, force: true });
});

describe('classifyPush', () => {
  test('a version-only bump pushed to master is a bump', () => {
    bump();
    const verdict = classifyPush(masterPush(base), git);
    assert.equal(verdict.bumpOnly, true, verdict.reason);
    assert.match(verdict.reason, /0\.2\.175 -> 0\.2\.176/);
  });

  test('a tag on a version-only bump that is on master is a bump', () => {
    bump();
    publishMaster();
    const verdict = classifyPush(tagPush, git);
    assert.equal(verdict.bumpOnly, true, verdict.reason);
  });

  test('a tag on a bump that master has since moved past is still a bump', () => {
    bump();
    const tagged = git(['rev-parse', 'HEAD']);
    writeFileSync(join(dir, 'README.md'), 'changed\n');
    commit('Next merge');
    publishMaster();
    git(['checkout', '-q', tagged]);
    const verdict = classifyPush(tagPush, git);
    assert.equal(verdict.bumpOnly, true, verdict.reason);
  });

  test('a tag on a side-branch bump is not a bump, whatever its content', () => {
    publishMaster();
    git(['checkout', '-q', '-b', 'side']);
    writeFileSync(join(dir, 'README.md'), 'unreviewed\n');
    commit('Unreviewed change');
    bump({ ...MANIFEST, version: '9.9.9' });
    const verdict = classifyPush(tagPush, git);
    assert.equal(verdict.bumpOnly, false);
    assert.match(verdict.reason, /not in the last 50 commits of origin\/master/);
  });

  test('a tag whose master cannot be fetched is not a bump', () => {
    bump();
    publishMaster();
    git(['remote', 'set-url', 'origin', join(originDir, 'missing')]);
    const verdict = classifyPush(tagPush, git);
    assert.equal(verdict.bumpOnly, false);
    assert.match(verdict.reason, /could not fetch origin\/master/);
  });

  test('a push to master does not fetch anything', () => {
    bump();
    git(['remote', 'set-url', 'origin', join(originDir, 'missing')]);
    assert.equal(classifyPush(masterPush(base), git).bumpOnly, true);
  });

  test('a version change plus a dependency change is not a bump', () => {
    bump({ ...MANIFEST, version: '0.2.176', devDependencies: { yaml: '2.9.0' } });
    const verdict = classifyPush(masterPush(base), git);
    assert.equal(verdict.bumpOnly, false);
    assert.match(verdict.reason, /more than its version/);
  });

  test('a package.json change that keeps the version is not a bump', () => {
    bump({ ...MANIFEST, devDependencies: { yaml: '2.9.0' } });
    const verdict = classifyPush(masterPush(base), git);
    assert.equal(verdict.bumpOnly, false);
    assert.match(verdict.reason, /not its version/);
  });

  test('a bump that also changes another file is not a bump', () => {
    writeFileSync(join(dir, 'README.md'), 'changed\n');
    bump();
    const verdict = classifyPush(masterPush(base), git);
    assert.equal(verdict.bumpOnly, false);
    assert.match(verdict.reason, /README\.md/);
  });

  test('a push of more than one commit is not a bump, even when the last one is', () => {
    writeFileSync(join(dir, 'README.md'), 'changed\n');
    commit('Real change');
    bump();
    const verdict = classifyPush(masterPush(base), git);
    assert.equal(verdict.bumpOnly, false);
    assert.match(verdict.reason, /more than HEAD/);
  });

  test('a master push with no before SHA is not a bump', () => {
    bump();
    assert.equal(classifyPush(masterPush(''), git).bumpOnly, false);
  });

  test('a merge commit is not a bump', () => {
    git(['checkout', '-q', '-b', 'feature']);
    writeManifest({ ...MANIFEST, version: '0.2.176' });
    commit('Bump on a branch');
    git(['checkout', '-q', 'master']);
    writeFileSync(join(dir, 'README.md'), 'changed\n');
    const mainline = commit('Other change');
    git(['merge', '-q', '--no-ff', '--no-gpg-sign', '-m', 'Merge feature', 'feature']);
    const verdict = classifyPush(masterPush(mainline), git);
    assert.equal(verdict.bumpOnly, false);
    assert.match(verdict.reason, /2 parents/);
  });

  test('a tag on a commit that is not a bump is not a bump', () => {
    writeFileSync(join(dir, 'README.md'), 'changed\n');
    commit('Real change');
    assert.equal(classifyPush(tagPush, git).bumpOnly, false);
  });

  for (const context of [
    { ...masterPush(''), eventName: 'pull_request', ref: 'refs/pull/1/merge' },
    { ...masterPush(''), eventName: 'workflow_dispatch' },
    { ...masterPush(''), ref: 'refs/heads/experiments/x' },
  ]) {
    test(`${context.eventName} on ${context.ref} is not a bump`, () => {
      bump();
      assert.equal(classifyPush({ ...context, before: base }, git).bumpOnly, false);
    });
  }
});

describe('gitAuthEnv', () => {
  test('without a token it only turns prompts off', () => {
    assert.deepEqual(gitAuthEnv(undefined), { GIT_TERMINAL_PROMPT: '0' });
    assert.deepEqual(gitAuthEnv(''), { GIT_TERMINAL_PROMPT: '0' });
  });

  test('a token becomes a basic auth header for github.com in the environment', () => {
    const env = gitAuthEnv('abc');
    const basic = Buffer.from('x-access-token:abc').toString('base64');
    assert.equal(env['GIT_CONFIG_COUNT'], '1');
    assert.equal(env['GIT_CONFIG_KEY_0'], 'http.https://github.com/.extraheader');
    assert.equal(env['GIT_CONFIG_VALUE_0'], `AUTHORIZATION: basic ${basic}`);
  });
});

describe('main', () => {
  test('writes bump-only=true to GITHUB_OUTPUT for a bump', () => {
    bump();
    const output = join(dir, 'github-output');
    const verdict = main(
      {
        GITHUB_EVENT_NAME: 'push',
        GITHUB_REF: 'refs/heads/master',
        GITHUB_REF_TYPE: 'branch',
        PUSH_BEFORE: base,
        GITHUB_OUTPUT: output,
      },
      git
    );
    assert.equal(verdict.bumpOnly, true);
    assert.equal(readFileSync(output, 'utf8'), 'bump-only=true\n');
  });

  test('fails open: a git error writes bump-only=false', () => {
    const output = join(dir, 'github-output');
    const broken: Git = () => {
      throw new Error('fatal: bad revision');
    };
    const verdict = main(
      {
        GITHUB_EVENT_NAME: 'push',
        GITHUB_REF: 'refs/tags/0.2.176',
        GITHUB_REF_TYPE: 'tag',
        GITHUB_OUTPUT: output,
      },
      broken
    );
    assert.equal(verdict.bumpOnly, false);
    assert.match(verdict.reason, /bad revision/);
    assert.equal(readFileSync(output, 'utf8'), 'bump-only=false\n');
  });

  test('fails open: a package.json that is not an object writes bump-only=false', () => {
    writeFileSync(join(dir, 'package.json'), '[]\n');
    commit('Break the manifest');
    const verdict = main({ GITHUB_EVENT_NAME: 'push', GITHUB_REF_TYPE: 'tag' }, git);
    assert.equal(verdict.bumpOnly, false);
    assert.match(verdict.reason, /not a JSON object/);
  });
});
