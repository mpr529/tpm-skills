#!/usr/bin/env node
/**
 * Tells ci.yml which of its optional jobs a pull request can affect, from the files the PR
 * changes against its merge base. The jobs it gates are `cloud-agent`, `marketplace-sync-install`
 * (and `marketplace-sync` behind it), `workflow-lint` and `skill-evaluator`. Everything else in
 * ci.yml runs on every run.
 *
 * Only a `pull_request` run is narrowed. A push, a tag and a manual run get every job, and the
 * SkillEvaluator scan covers every skill. Anything this script cannot work out, including a failed
 * `git diff` or a skill folder name it does not recognise, also comes out as the full run.
 *
 * Writes `cloud-agent`, `marketplace`, `workflow-lint`, `evaluator` (`true` or `false`) and
 * `evaluator-skills` (space-separated skill names, empty for every skill) to `$GITHUB_OUTPUT`.
 */
import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { gitIn, type Git } from './ci-bump-only.ts';

export interface ChangeContext {
  /** `GITHUB_EVENT_NAME`. */
  eventName: string;
  /** `github.event.pull_request.base.sha`. */
  baseSha: string;
  /** `github.event.pull_request.head.sha`. */
  headSha: string;
}

export interface Plan {
  cloudAgent: boolean;
  marketplace: boolean;
  workflowLint: boolean;
  evaluator: boolean;
  /** Skills the scan covers; empty means every skill. */
  evaluatorSkills: string[];
  reason: string;
}

/** A path is covered by a rule when it equals the rule or sits under it (a rule ending in `/`). */
function matches(path: string, rules: readonly string[]): boolean {
  return rules.some((rule) => (rule.endsWith('/') ? path.startsWith(rule) : path === rule));
}

/** What `.cursor/setup.sh` and the job's read-back check install from. */
export const CLOUD_AGENT_PATHS = [
  '.cursor/',
  '.nvmrc',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.pnpmfile.mjs',
  '.github/workflows/ci.yml',
] as const;

/** The packed tarball (`files` in package.json) and the pieces of the job that handle it. */
export const MARKETPLACE_PATHS = [
  'skills/',
  'assets/',
  'marketplace.yaml',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.pnpmfile.mjs',
  'scripts/check-marketplace-pnpm-config.sh',
  '.github/workflows/ci.yml',
] as const;

/** What zizmor reads. */
export const WORKFLOW_LINT_PATHS = ['.github/workflows/', '.github/zizmor.yml'] as const;

/** A change here can alter any skill's verdict, so the scan covers every skill. */
export const EVALUATOR_FULL_SCAN_PATHS = [
  'scripts/skill_evaluator_policy.yaml',
  'scripts/skill-evaluator-gate.ts',
  'scripts/json-file.ts',
  'scripts/install-skill-evaluator.sh',
  '.nvmrc',
  '.github/workflows/ci.yml',
] as const;

const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const everything = (reason: string): Plan => ({
  cloudAgent: true,
  marketplace: true,
  workflowLint: true,
  evaluator: true,
  evaluatorSkills: [],
  reason,
});

/** A skill folder that holds a SKILL.md, which is what the gate scans. */
export type SkillExists = (name: string) => boolean;

export function planFor(
  context: ChangeContext,
  changed: readonly string[],
  skillExists: SkillExists
): Plan {
  if (context.eventName !== 'pull_request') {
    return everything(`${context.eventName || 'this event'} is not a pull request`);
  }

  const fullScan = changed.some((path) => matches(path, EVALUATOR_FULL_SCAN_PATHS));
  const skills = new Set<string>();
  let unrecognised = '';
  for (const path of changed) {
    const [top, name] = path.split('/');
    if (top !== 'skills' || name === undefined || !path.includes('/', 'skills/'.length)) continue;
    if (!SKILL_NAME.test(name)) {
      unrecognised = name;
      break;
    }
    if (skillExists(name)) skills.add(name);
  }
  if (unrecognised) return everything(`cannot read the skill folder name "${unrecognised}"`);

  const evaluatorSkills = fullScan ? [] : [...skills].sort();
  return {
    cloudAgent: changed.some((path) => matches(path, CLOUD_AGENT_PATHS)),
    marketplace: changed.some((path) => matches(path, MARKETPLACE_PATHS)),
    workflowLint: changed.some((path) => matches(path, WORKFLOW_LINT_PATHS)),
    evaluator: fullScan || skills.size > 0,
    evaluatorSkills,
    reason: `${changed.length} changed file(s) against the merge base`,
  };
}

/** The paths a pull request changes against its merge base, renames counted as two paths. */
export function changedFiles(git: Git, baseSha: string, headSha: string): string[] {
  return git(['diff', '--name-only', '--no-renames', '-z', `${baseSha}...${headSha}`])
    .split('\0')
    .filter(Boolean);
}

export function main(
  env: NodeJS.ProcessEnv = process.env,
  git: Git = gitIn(process.cwd()),
  skillExists: SkillExists = (name) => existsSync(join(process.cwd(), 'skills', name, 'SKILL.md'))
): Plan {
  const context: ChangeContext = {
    eventName: env['GITHUB_EVENT_NAME'] ?? '',
    baseSha: env['PR_BASE_SHA'] ?? '',
    headSha: env['PR_HEAD_SHA'] ?? '',
  };
  let plan: Plan;
  try {
    if (context.eventName === 'pull_request' && (!context.baseSha || !context.headSha)) {
      plan = everything('the pull request event has no base or head SHA');
    } else {
      const changed =
        context.eventName === 'pull_request'
          ? changedFiles(git, context.baseSha, context.headSha)
          : [];
      plan = planFor(context, changed, skillExists);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    plan = everything(`could not list the changed files (${message})`);
  }

  const outputs = {
    'cloud-agent': plan.cloudAgent,
    marketplace: plan.marketplace,
    'workflow-lint': plan.workflowLint,
    evaluator: plan.evaluator,
    'evaluator-skills': plan.evaluatorSkills.join(' '),
  };
  for (const [name, value] of Object.entries(outputs)) console.log(`${name}=${value}`);
  console.log(plan.reason);
  if (env['GITHUB_OUTPUT']) {
    appendFileSync(
      env['GITHUB_OUTPUT'],
      Object.entries(outputs)
        .map(([name, value]) => `${name}=${value}\n`)
        .join('')
    );
  }
  return plan;
}

if (import.meta.main) {
  main();
}
