#!/usr/bin/env node
/**
 * Tells ci.yml whether a push is an rmconsole release bump: one commit whose only change is
 * `version` in package.json. Each merge to master is followed by such a commit and by a tag on
 * it, and the merge commit's own push run has already checked the same tree. ci.yml skips its
 * checks on the bump push and keeps only the release build on the bump tag.
 *
 * The verdict rests on the commit's content, never its author or message. A tag must also sit
 * on `master`: the script fetches the last 50 commits of `master` and requires HEAD among them,
 * because a side-branch commit with a bump on top would otherwise pass. Anything this script
 * cannot prove is a bump, including an error or a failed fetch, comes out `false`, so full CI
 * runs.
 *
 * Writes `bump-only=true` or `bump-only=false` to `$GITHUB_OUTPUT`.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

/** The parts of the push event the verdict depends on. */
export interface PushContext {
  /** `GITHUB_EVENT_NAME`. */
  eventName: string;
  /** `GITHUB_REF`, for example `refs/heads/master` or `refs/tags/0.2.176`. */
  ref: string;
  /** `GITHUB_REF_TYPE`: `branch` or `tag`. */
  refType: string;
  /** `github.event.before`: the branch tip before the push. Not used for tags. */
  before: string;
}

export interface Verdict {
  bumpOnly: boolean;
  reason: string;
}

/** Runs git with the given arguments and returns its trimmed stdout. */
export type Git = (args: string[]) => string;

const GIT_TIMEOUT_MS = 60_000;

export function gitIn(cwd: string, extraEnv: NodeJS.ProcessEnv = {}): Git {
  return (args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...extraEnv },
      timeout: GIT_TIMEOUT_MS,
    }).trim();
}

/**
 * Git settings that let a fetch authenticate although checkout ran with `persist-credentials:
 * false`. They travel in the environment, not in the arguments, so a failed command's message
 * never carries the token.
 */
export function gitAuthEnv(token: string | undefined): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { GIT_TERMINAL_PROMPT: '0' };
  if (!token) return env;
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  return {
    ...env,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
  };
}

const MASTER_HISTORY_DEPTH = '50';

/** Null when HEAD is among the last commits of `origin/master`, else why it is not provable. */
function masterProblem(git: Git): string | null {
  try {
    git([
      'fetch',
      '--quiet',
      `--depth=${MASTER_HISTORY_DEPTH}`,
      'origin',
      '+refs/heads/master:refs/remotes/origin/master',
    ]);
  } catch {
    return 'could not fetch origin/master to check that the tag is on it';
  }
  try {
    git(['merge-base', '--is-ancestor', 'HEAD', 'origin/master']);
  } catch {
    return `the tagged commit is not in the last ${MASTER_HISTORY_DEPTH} commits of origin/master`;
  }
  return null;
}

const notBump = (reason: string): Verdict => ({ bumpOnly: false, reason });

interface SplitManifest {
  version: unknown;
  rest: Record<string, unknown>;
}

function splitVersion(text: string, where: string): SplitManifest {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${where} package.json is not a JSON object`);
  }
  const { version, ...rest } = parsed as Record<string, unknown>;
  return { version, rest };
}

export function classifyPush(context: PushContext, git: Git): Verdict {
  const onMaster = context.ref === 'refs/heads/master';
  const onTag = context.refType === 'tag';
  if (context.eventName !== 'push' || !(onMaster || onTag)) {
    return notBump(`${context.eventName} on ${context.ref} is not a push to master or a tag`);
  }

  const parents = git(['rev-list', '--parents', '-n', '1', 'HEAD']).split(' ').slice(1);
  const [parent] = parents;
  if (parents.length !== 1 || !parent) {
    return notBump(`HEAD has ${parents.length} parents, not 1`);
  }
  if (onMaster && context.before !== parent) {
    return notBump(
      `the push holds more than HEAD (before ${context.before || 'unset'}, HEAD^ ${parent})`
    );
  }

  const changed = git(['diff', '--name-only', 'HEAD^', 'HEAD']).split('\n').filter(Boolean);
  if (changed.length !== 1 || changed[0] !== 'package.json') {
    return notBump(`HEAD changes ${changed.join(', ') || 'no files'}, not only package.json`);
  }

  const old = splitVersion(git(['show', 'HEAD^:package.json']), 'HEAD^');
  const now = splitVersion(git(['show', 'HEAD:package.json']), 'HEAD');
  if (isDeepStrictEqual(old.version, now.version)) {
    return notBump('package.json changes, but not its version');
  }
  if (!isDeepStrictEqual(old.rest, now.rest)) {
    return notBump('package.json changes more than its version');
  }
  if (onTag) {
    const problem = masterProblem(git);
    if (problem) return notBump(problem);
  }
  return {
    bumpOnly: true,
    reason: `HEAD changes only package.json version (${String(old.version)} -> ${String(now.version)})`,
  };
}

export function main(
  env: NodeJS.ProcessEnv = process.env,
  git: Git = gitIn(process.cwd(), gitAuthEnv(env['GIT_AUTH_TOKEN']))
): Verdict {
  let verdict: Verdict;
  try {
    verdict = classifyPush(
      {
        eventName: env['GITHUB_EVENT_NAME'] ?? '',
        ref: env['GITHUB_REF'] ?? '',
        refType: env['GITHUB_REF_TYPE'] ?? '',
        before: env['PUSH_BEFORE'] ?? '',
      },
      git
    );
    if (verdict.bumpOnly) console.log(`Commit: ${git(['log', '-1', '--format=%h %an: %s'])}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    verdict = notBump(`could not check the push (${message})`);
  }
  console.log(`bump-only=${verdict.bumpOnly}: ${verdict.reason}`);
  if (!verdict.bumpOnly) console.log('Running full CI.');
  if (env['GITHUB_OUTPUT']) appendFileSync(env['GITHUB_OUTPUT'], `bump-only=${verdict.bumpOnly}\n`);
  return verdict;
}

if (import.meta.main) {
  main();
}
