import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { JUNIT_DIR } from './skill-evaluator-gate.ts';
import { hasFields, isRecordOf, isString, parseJson } from './test-json.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const workflowsDir = join(root, '.github/workflows');
const read = (path: string): string => readFileSync(join(root, path), 'utf8');

interface WorkflowStep {
  name?: string;
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
  parallel?: WorkflowStep[];
  'working-directory'?: string;
  'continue-on-error'?: unknown;
}

interface Concurrency {
  group?: string;
  'cancel-in-progress'?: unknown;
}

interface WorkflowJob {
  name?: string;
  if?: string;
  uses?: string;
  needs?: string | string[];
  outputs?: Record<string, string>;
  with?: Record<string, unknown>;
  secrets?: unknown;
  permissions?: Record<string, string>;
  env?: Record<string, string>;
  concurrency?: Concurrency;
  steps?: WorkflowStep[];
  'timeout-minutes'?: number;
  'continue-on-error'?: unknown;
}

interface WorkflowTriggers {
  pull_request?: { types?: string[]; branches?: string[]; paths?: string[] };
}

/** The workflow fields these tests read; each test asserts the values it relies on. */
interface WorkflowDoc {
  permissions?: unknown;
  on?: WorkflowTriggers;
  concurrency?: Concurrency;
  jobs: Record<string, WorkflowJob>;
}

const workflows: Array<{ name: string; doc: WorkflowDoc }> = readdirSync(workflowsDir)
  .filter((name) => /\.ya?ml$/.test(name))
  .sort()
  .map((name) => ({
    name,
    doc: parse(readFileSync(join(workflowsDir, name), 'utf8')) as WorkflowDoc,
  }));

function workflowDoc(file: string): WorkflowDoc {
  const found = workflows.find((workflow) => workflow.name === file);
  assert.ok(found, `${file} exists`);
  return found.doc;
}

const ci = workflowDoc('ci.yml');

function job(doc: WorkflowDoc, name: string): WorkflowJob {
  const found = doc.jobs[name];
  assert.ok(found, `job ${name} exists`);
  return found;
}

/**
 * A job's steps with each `parallel:` group replaced by the steps inside it, so every step-level
 * rule also covers steps that run concurrently.
 */
function flattenSteps(steps: WorkflowStep[] = []): WorkflowStep[] {
  return steps.flatMap((step) =>
    Array.isArray(step.parallel) ? flattenSteps(step.parallel) : [step]
  );
}

const jobSteps = (doc: WorkflowDoc, name: string): WorkflowStep[] =>
  flattenSteps(job(doc, name).steps);

function* allJobs(): Generator<{ workflow: string; jobName: string; job: WorkflowJob }> {
  for (const { name, doc } of workflows) {
    for (const [jobName, entry] of Object.entries(doc.jobs)) {
      yield { workflow: name, jobName, job: entry };
    }
  }
}

function* allSteps(): Generator<{ where: string; step: WorkflowStep }> {
  for (const { workflow, jobName, job: entry } of allJobs()) {
    for (const step of flattenSteps(entry.steps)) yield { where: `${workflow} ${jobName}`, step };
  }
}

function packageJsonScripts(): Record<string, string> {
  return parseJson(
    read('package.json'),
    hasFields<{ scripts: Record<string, string> }>({ scripts: isRecordOf(isString) }),
    'package.json'
  ).scripts;
}

/** The condition every ci.yml job but bump-gate, validate and the `changes`-gated jobs uses to skip on a version bump. */
const BUMP_SKIP_IF = "${{ !cancelled() && needs.bump-gate.outputs.bump-only != 'true' }}";

/** Skips on a bump push to master but runs on the bump tag, which the release pipeline checks. */
const BUMP_TAG_KEEP_IF =
  "${{ !cancelled() && (needs.bump-gate.outputs.bump-only != 'true' || github.ref_type == 'tag') }}";

/**
 * The condition of a job that `changes` can skip. It stays `!= 'false'`, so an empty output
 * (the job failed) runs the job.
 */
const gatedIf = (output: string, extra = ''): string =>
  `\${{ !cancelled() && needs.bump-gate.outputs.bump-only != 'true' && needs.changes.outputs.${output} != 'false'${extra} }}`;

/**
 * Without a status function in `if`, a job's implicit `success()` also checks the jobs its needs
 * wait on, and `bump-gate` is skipped on every pull request, so the job would never run there.
 * Checking the install job's own result runs the sync only when that job succeeded: a skipped
 * install (`changes` says false, a version bump, a tag) or a failed one skips it.
 */
const MARKETPLACE_SYNC_IF =
  "${{ !cancelled() && needs.marketplace-sync-install.result == 'success' }}";

/** The jobs `changes` can skip, with the output that gates each. */
const CHANGES_GATED = {
  'cloud-agent': 'cloud-agent',
  'marketplace-sync-install': 'marketplace',
  'workflow-lint': 'workflow-lint',
  'skill-evaluator': 'evaluator',
} as const;

const MARKETPLACE_GUARD_COMMAND =
  'bash tpm-skills/scripts/check-marketplace-pnpm-config.sh ai-marketplace';

test('step rules see the steps inside a parallel group', () => {
  const steps = flattenSteps([
    { uses: 'actions/checkout@v7' },
    { parallel: [{ name: 'a', run: 'true' }, { uses: 'actions/upload-artifact@v7' }] },
    { name: 'after', run: 'true' },
  ]);
  assert.deepEqual(
    steps.map((step) => step.uses ?? step.name),
    ['actions/checkout@v7', 'a', 'actions/upload-artifact@v7', 'after']
  );
});

test('jira ticket job runs on synchronize', () => {
  assert.ok(!read('.github/workflows/ci.yml').includes('jira-ticket:'));
  const text = read('.github/workflows/jira.yml');
  assert.ok(text.includes('ticket:'));
  assert.ok(text.includes('name: checks / ticket'));
  for (const event of ['opened', 'reopened', 'ready_for_review', 'synchronize']) {
    assert.ok(text.includes(`- ${event}`), event);
  }
});

test('jira.yml runs the TPMO ticket script on Node, not Python', () => {
  const ticket = job(workflowDoc('jira.yml'), 'ticket');
  const steps = flattenSteps(ticket.steps);
  const setupNode = steps.findIndex((step) => step.uses?.startsWith('Workiva/gha-ts/setup-node@'));
  const run = steps.findIndex((step) => (step.run ?? '').includes('create-jira-pr-ticket'));
  assert.ok(setupNode !== -1 && setupNode < run, 'gha-ts/setup-node runs before the script');
  assert.equal(steps[run]?.run, 'node .github/scripts/create-jira-pr-ticket.ts');
  assert.deepEqual(ticket.permissions, {
    contents: 'read',
    'pull-requests': 'write',
    'id-token': 'write',
  });
  assert.deepEqual(Object.keys(steps[run]?.env ?? {}).sort(), [
    'GITHUB_REPOSITORY',
    'GITHUB_TOKEN',
    'JIRA_API_TOKEN',
    'JIRA_BASE_URL',
    'PR_IS_DRAFT',
    'PR_NUMBER',
  ]);
  assert.doesNotMatch(
    JSON.stringify(ticket),
    /gha-setup-credentials|setup-uv|\buvx?\b|python/,
    'the ticket job sets up no Python tooling'
  );
});

test('the ticket script imports only node: built-ins', () => {
  const source = read('.github/scripts/create-jira-pr-ticket.ts');
  const specifiers = [...source.matchAll(/^import\s.*?from '([^']+)'/gms)].map((m) => m[1]);
  assert.ok(specifiers.length > 0);
  assert.ok(
    specifiers.every((spec) => spec?.startsWith('node:')),
    specifiers.join(', ')
  );
});

test('standalone workflows removed', () => {
  const exists = (path: string): boolean => existsSync(join(root, path));
  assert.ok(!exists('.github/workflows/install-smoke.yml'));
  assert.ok(exists('.github/workflows/jira.yml'));
  assert.ok(!exists('.github/workflows/create-jira-pr-ticket.yml'));
  assert.ok(!exists('.github/workflows/validate.yaml'));
  assert.ok(!exists('.github/workflows/package.yaml'));
  assert.ok(!exists('scripts/install.sh'));
  assert.ok(!exists('scripts/sync.sh'));
  assert.ok(
    !exists('scripts/terminal_helper') ||
      !statSync(join(root, 'scripts/terminal_helper')).isDirectory()
  );
});

test('ci.yml has no ci-extras job: the Slides smoke runs in test:node', () => {
  assert.equal(ci.jobs['ci-extras'], undefined);
  assert.ok(existsSync(join(root, 'scripts/slides-smoke.test.ts')));
  assert.ok(
    !JSON.stringify(ci).includes('slides_requests'),
    'no workflow step runs a skill script'
  );
});

test('ci validate job runs release gate with PR env', () => {
  const steps = jobSteps(ci, 'validate');
  const checkout = steps.find((step) => step.uses?.startsWith('actions/checkout@'));
  assert.equal(checkout?.with?.['fetch-depth'], 0);
  const gate = steps.find((step) => step.run === 'pnpm validate:skills');
  assert.ok(gate?.env, 'the validate:skills step sets env');
  assert.ok('PR_BASE_SHA' in gate.env);
  assert.ok('PR_HEAD_SHA' in gate.env);
});

test('ci packages and stores only after validation', () => {
  const order = jobSteps(ci, 'validate').map((step) => step.run || step.uses || '');
  const gate = order.indexOf('pnpm validate:skills');
  const pack = order.indexOf('pnpm pack');
  const store = order.findIndex((ref) => ref.includes('gha-store-artifacts'));
  assert.ok(gate !== -1 && pack !== -1 && store !== -1, order.join(' | '));
  assert.ok(gate < pack, 'validate:skills runs before pnpm pack');
  assert.ok(pack < store, 'pnpm pack runs before gha-store-artifacts');
});

test('ci smoke-tests a skill script from the packed tarball before storing it', () => {
  const order = jobSteps(ci, 'validate').map((step) => step.run || step.uses || '');
  const pack = order.indexOf('pnpm pack');
  const smoke = order.indexOf('node scripts/smoke-installed-package.ts workiva-tpm-skills-*.tgz');
  const store = order.findIndex((ref) => ref.includes('gha-store-artifacts'));
  assert.ok(pack !== -1 && smoke !== -1 && store !== -1, order.join(' | '));
  assert.ok(pack < smoke, 'the smoke runs on the tarball pnpm pack built');
  assert.ok(smoke < store, 'a tarball that fails the smoke is never stored');
});

const SKILL_EVALUATOR_GATE_RUN =
  'node scripts/skill-evaluator-gate.ts --out skill-evaluator-reports ${ONLY_SKILLS:+--only "$ONLY_SKILLS"}';

test('skill-evaluator job blocks and holds no credentials', () => {
  const evaluator = job(ci, 'skill-evaluator');
  assert.equal(evaluator.name, 'checks / skill-evaluator');
  assert.deepEqual(evaluator.permissions, { contents: 'read' });
  assert.equal(evaluator['continue-on-error'], undefined);
  assert.equal(evaluator.secrets, undefined);
  const steps = jobSteps(ci, 'skill-evaluator');
  for (const step of steps) {
    assert.equal(step['continue-on-error'], undefined);
    assert.ok(!(step.uses ?? '').includes('gha-setup-credentials'));
    assert.ok(!JSON.stringify(step).includes('secrets.'));
  }
  const runs = steps.map((step) => step.run ?? '');
  const install = runs.indexOf('bash scripts/install-skill-evaluator.sh');
  const gate = runs.indexOf(SKILL_EVALUATOR_GATE_RUN);
  assert.ok(install !== -1 && gate !== -1, runs.join(' | '));
  assert.ok(install < gate, 'the installer runs before the gate');
  const setupNode = steps.findIndex((step) => step.uses?.startsWith('actions/setup-node@'));
  assert.ok(setupNode !== -1 && setupNode < install, 'setup-node runs before the installer');
  assert.deepEqual(steps[setupNode]?.with, {
    'node-version-file': 'package.json',
    'package-manager-cache': false,
  });
  for (const run of runs) {
    assert.doesNotMatch(run, /\b(pnpm|npm) (install|ci)\b/, 'the job installs no dependencies');
  }
  const upload = steps.find((step) => step.uses?.startsWith('actions/upload-artifact@'));
  assert.equal(upload?.with?.['path'], 'skill-evaluator-reports');
  assert.ok(upload.if?.includes('cancelled()'));
});

test('skill-evaluator installer pins every tool by version and hash', () => {
  const text = read('scripts/install-skill-evaluator.sh');
  assert.match(
    text,
    /^SKILLEVALUATOR_VERSION="v\d+\.\d+\.\d+"\nSKILLEVALUATOR_COMMIT="[0-9a-f]{40}"$/m
  );
  assert.match(
    text,
    /^SKILLSPECTOR_VERSION="v\d+\.\d+\.\d+"\nSKILLSPECTOR_SHA256="[0-9a-f]{64}"$/m
  );
  assert.match(
    text,
    /^GITLEAKS_VERSION="v\d+\.\d+\.\d+"\nGITLEAKS_CHECKSUMS_SHA256="[0-9a-f]{64}"$/m
  );
  assert.match(text, /^SEMGREP_VERSION="\d+\.\d+\.\d+"$/m);
  assert.ok(text.includes('releases/download/${SKILLSPECTOR_VERSION}/${wheel}"'));
  assert.ok(text.includes('verify "$SKILLSPECTOR_SHA256" "$tools/$wheel"'));
  assert.ok(text.includes('pip_install skillspector-venv "$tools/$wheel"'));
  assert.ok(text.includes('"semgrep==${SEMGREP_VERSION}"'));
  assert.ok(text.includes('SkillEvaluator.git@${SKILLEVALUATOR_COMMIT}"'));
  assert.ok(text.includes('--exclude-newer "$pypi_cutoff"'));
  assert.match(text, /^PYPI_MIN_AGE_DAYS=7$/m);
  assert.doesNotMatch(text, /PYPI_CUTOFF=|PYPI_MIN_AGE=/);
  assert.equal(countMatches(text, /^verify\(\) \{$/gm), 1);
  // The checksums file is checked against its pin before the archive hash is read from it.
  const checksums = text.indexOf('verify "$GITLEAKS_CHECKSUMS_SHA256" "$tools/$checksums"');
  const archive = text.indexOf('verify "$gitleaks_sha" "$tools/$archive"');
  assert.ok(
    checksums >= 0 && checksums < text.indexOf('gitleaks_sha="$(awk'),
    'checksums pin first'
  );
  assert.ok(archive > checksums);
  assert.equal(countMatches(text, /^verify "\$/gm), 3);
  assert.equal(countMatches(text, /^"\$\{CURL\[@\]\}" -o /gm), 5);
  assert.ok(text.includes('ln -sf "$tools/semgrep-venv/bin/semgrep" "$tools/bin/semgrep"'));
  assert.ok(!text.includes('ARTIFACTORY'));
  assert.ok(!text.includes('npmrc'));
});

test('skill-evaluator installer fails when the commit installs another release', () => {
  const text = read('scripts/install-skill-evaluator.sh');
  assert.ok(
    text.includes(`installed="$("$tools/bin/skillevaluator" --version | awk '{ print $NF }')"`)
  );
  assert.ok(text.includes('[[ "$installed" == "${SKILLEVALUATOR_VERSION#v}" ]] || {'));
});

test('skill-evaluator installer runs doctor strictly', () => {
  const text = read('scripts/install-skill-evaluator.sh');
  const doctor = text.split('\n').filter((line) => line.includes('skillevaluator doctor'));
  assert.deepEqual(doctor, [
    '  PATH="$tools/bin:$PATH" skillevaluator doctor --tier 1',
    '  PATH="$tools/bin:$PATH" skillevaluator doctor --tier 1 --checks security',
  ]);
  assert.doesNotMatch(text, /doctor[^\n]*\|\|/);
});

test('skill-evaluator job requires Semgrep and pins uv', () => {
  assert.deepEqual(job(ci, 'skill-evaluator').env, { SKILLEVALUATOR_REQUIRE_SEMGREP: '1' });
  const versions = new Set<unknown>();
  for (const { where, step } of allSteps()) {
    if (!step.uses?.startsWith('astral-sh/setup-uv@')) continue;
    assert.match(String(step.with?.['version']), /^\d+\.\d+\.\d+$/, where);
    versions.add(step.with?.['version']);
  }
  assert.equal(versions.size, 1, 'every setup-uv step installs the same uv');
});

/**
 * Runs the installer's inline Node planner on PyPI release JSON written to a scratch folder.
 * Without a SkillSpector release, the planner gets a path that does not exist, as when curl fails.
 */
function runPypiPlan({
  arch,
  glibc,
  semgrep,
  skillspector,
}: {
  arch: string;
  glibc: string;
  semgrep: object;
  skillspector?: object;
}) {
  const text = read('scripts/install-skill-evaluator.sh');
  const script = text.match(/<<'JS'\n([\s\S]*?)\nJS\n/)?.[1];
  assert.ok(script, 'no inline Node planner');
  const dir = mkdtempSync(join(tmpdir(), 'installer-plan-'));
  try {
    const semgrepPath = join(dir, 'pypi-semgrep.json');
    const skillspectorPath = join(dir, 'pypi-skillspector.json');
    writeFileSync(semgrepPath, JSON.stringify(semgrep));
    if (skillspector) writeFileSync(skillspectorPath, JSON.stringify(skillspector));
    return spawnSync(process.execPath, ['-', '7', arch, glibc, semgrepPath, skillspectorPath], {
      input: script,
      encoding: 'utf8',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function pypiRelease(name: string, version: string, files: Array<[string, string]>) {
  return {
    info: { name, version },
    urls: files.map(([filename, upload]) => ({ filename, upload_time_iso_8601: upload })),
  };
}

const SPECTOR = pypiRelease('skillspector', '2.0.0', [
  ['skillspector-2.0.0-py3-none-any.whl', '2026-01-02T03:04:05.678901Z'],
]);
const SEMGREP = pypiRelease('semgrep', '1.0.0', [
  ['semgrep-1.0.0-py3-none-manylinux_2_34_x86_64.whl', '2026-01-05T10:00:00.250000Z'],
  ['semgrep-1.0.0-py3-none-manylinux_2_35_x86_64.whl', '2026-01-05T09:00:00Z'],
  ['semgrep-1.0.0-py3-none-musllinux_1_2_aarch64.whl', '2026-01-04T00:00:00Z'],
]);

test('installer resolves PyPI as of the newest pinned upload, rounded up to the second', () => {
  const plan = runPypiPlan({
    arch: 'x86_64',
    glibc: '2.39',
    semgrep: SEMGREP,
    skillspector: SPECTOR,
  });
  assert.equal(plan.status, 0, plan.stderr);
  assert.equal(plan.stdout, '2026-01-05T10:00:01Z\t\n');
  assert.equal(
    runPypiPlan({ arch: '', glibc: '', semgrep: SEMGREP }).stdout,
    '2026-01-05T10:00:01Z\t\n'
  );
});

test('installer skips Semgrep on a glibc older than its oldest manylinux wheel', () => {
  assert.equal(
    runPypiPlan({ arch: 'x86_64', glibc: '2.34', semgrep: SEMGREP, skillspector: SPECTOR }).stdout,
    '2026-01-05T10:00:01Z\t\n'
  );
  assert.equal(
    runPypiPlan({ arch: 'x86_64', glibc: '2.31', semgrep: SEMGREP, skillspector: SPECTOR }).stdout,
    '2026-01-05T10:00:01Z\tSemgrep 1.0.0 needs glibc 2.34 or newer, and this machine has 2.31\n'
  );
  assert.equal(
    runPypiPlan({ arch: 'aarch64', glibc: '2.39', semgrep: SEMGREP, skillspector: SPECTOR }).stdout,
    '2026-01-05T10:00:01Z\tSemgrep 1.0.0 has no manylinux aarch64 wheel\n'
  );
  assert.equal(
    runPypiPlan({ arch: 'aarch64', glibc: '', semgrep: SEMGREP, skillspector: SPECTOR }).stdout,
    '2026-01-05T10:00:01Z\t\n'
  );
});

test('installer refuses a pinned PyPI release inside the 7 day hold', () => {
  const fresh = new Date(Date.now() - 6 * 86_400_000).toISOString();
  const plan = runPypiPlan({
    arch: '',
    glibc: '',
    semgrep: pypiRelease('semgrep', '9.9.9', [['semgrep-9.9.9.tar.gz', fresh]]),
    skillspector: SPECTOR,
  });
  assert.equal(plan.status, 1);
  assert.equal(plan.stdout, '');
  assert.match(
    plan.stderr,
    /::error::semgrep 9\.9\.9 was uploaded \d{4}-\d{2}-\d{2}, under 7 days ago/
  );
});

test('installer takes the cutoff from SkillSpector on PyPI only when it is there, and never holds it', () => {
  const missing = runPypiPlan({ arch: 'x86_64', glibc: '2.39', semgrep: SEMGREP });
  assert.equal(missing.status, 0, missing.stderr);
  assert.equal(missing.stdout, '2026-01-05T10:00:01Z\t\n');
  const late = pypiRelease('skillspector', '2.0.0', [
    ['skillspector-2.0.0-py3-none-any.whl', '2026-02-01T00:00:00Z'],
  ]);
  assert.equal(
    runPypiPlan({ arch: '', glibc: '', semgrep: SEMGREP, skillspector: late }).stdout,
    '2026-02-01T00:00:01Z\t\n'
  );
  const fresh = new Date(Date.now() - 86_400_000);
  const recent = pypiRelease('skillspector', '2.0.1', [
    ['skillspector-2.0.1-py3-none-any.whl', fresh.toISOString()],
  ]);
  const plan = runPypiPlan({ arch: '', glibc: '', semgrep: SEMGREP, skillspector: recent });
  assert.equal(plan.status, 0, plan.stderr);
  assert.equal(plan.stdout.slice(0, 10), fresh.toISOString().slice(0, 10));
  const noFiles = runPypiPlan({
    arch: '',
    glibc: '',
    semgrep: SEMGREP,
    skillspector: pypiRelease('skillspector', '2.0.0', []),
  });
  assert.equal(noFiles.stdout, '2026-01-05T10:00:01Z\t\n');
});

test('installer keeps going when SkillSpector has no PyPI entry', () => {
  const text = read('scripts/install-skill-evaluator.sh');
  assert.ok(text.includes('rm -f "$tools/pypi-skillspector.json"'));
  assert.match(
    text,
    /^"\$\{CURL\[@\]\}" -o "\$tools\/pypi-skillspector\.json" \\\n {2}"https:\/\/pypi\.org\/pypi\/skillspector\/\$\{SKILLSPECTOR_VERSION#v\}\/json" \|\|\n {2}echo /m
  );
  assert.match(text, /^"\$\{CURL\[@\]\}" -o "\$tools\/pypi-semgrep\.json" "[^"\n]+"$/m);
});

test('installer reads SKILLEVALUATOR_REQUIRE_SEMGREP the way SkillEvaluator does', () => {
  const text = read('scripts/install-skill-evaluator.sh');
  const snippet = text.match(/^require_semgrep=false\n[\s\S]*?^esac\n/m)?.[0];
  assert.ok(snippet, 'no require_semgrep block');
  const read_ = (value: string | undefined) =>
    spawnSync('bash', ['-c', `${snippet}\necho "$require_semgrep"`], {
      env:
        value === undefined
          ? { PATH: process.env['PATH'] ?? '' }
          : { PATH: process.env['PATH'] ?? '', SKILLEVALUATOR_REQUIRE_SEMGREP: value },
      encoding: 'utf8',
    }).stdout.trim();
  for (const value of ['1', 'true', 'YES', ' True ']) assert.equal(read_(value), 'true', value);
  for (const value of [undefined, '', '0', 'false', 'no', 'on'])
    assert.equal(read_(value), 'false', String(value));
  assert.ok(text.includes('elif [[ "$require_semgrep" == true ]]; then'));
});

function countMatches(text: string, pattern: RegExp): number {
  return [...text.matchAll(pattern)].length;
}

test('skill-evaluator installer retries every network step', () => {
  const text = read('scripts/install-skill-evaluator.sh');
  const curl = text.match(/^CURL=\((.*)\)$/m)?.[1];
  assert.ok(curl, 'no CURL array');
  const flags = curl.split(/\s+/);
  for (const flag of ['-fsSL', '--retry-all-errors', '--connect-timeout', '--max-time']) {
    assert.ok(flags.includes(flag), flag);
  }
  assert.doesNotMatch(text, /^\s*(retry\s+)?curl\s/m, 'download without the CURL array');
  assert.equal(countMatches(text, /^"\$\{CURL\[@\]\}" -o /gm), 5);
  assert.equal(
    countMatches(text, /^\s*(uv|uv_public) pip install/gm),
    0,
    'uv pip install without retry'
  );
  assert.equal(countMatches(text, /^\s*uv (pip|venv|python) /gm), 0, 'bare uv call');
  // Every install goes through pip_install, which retries.
  assert.equal(countMatches(text, /^ {2}retry uv_public pip install /gm), 1);
  assert.equal(countMatches(text, /^\s*pip_install [a-z]+-venv /gm), 3);
  assert.equal(
    countMatches(text, /^ {2}uv_public venv --clear /gm),
    1,
    'a rerun replaces each venv'
  );
  const python = text.indexOf('retry uv_public python install "$TOOL_PYTHON"');
  assert.ok(python >= 0, 'no retried uv python install');
  assert.ok(
    python < text.indexOf('uv_public venv '),
    'uv python install runs before the first venv'
  );
});

function which(name: string): string | undefined {
  const found = spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' });
  return found.status === 0 ? found.stdout.trim() : undefined;
}

test('skill-evaluator installer verify compares hashes with either tool', () => {
  const text = read('scripts/install-skill-evaluator.sh');
  const start = text.indexOf('if command -v sha256sum');
  const end = text.indexOf('\n}\n', text.indexOf('verify() {')) + 3;
  assert.ok(start >= 0 && end > start, 'no hash tool selection and verify() in the installer');
  const snippet = text.slice(start, end);
  const bash = which('bash');
  const awk = which('awk');
  assert.ok(bash && awk, 'bash and awk are required');
  const digest = 'ab'.repeat(32);
  const real = '239f59ed55e737c77147cf55ad0c1b030b6d7ee748a7426952f9b852d5a935e5';
  const dir = mkdtempSync(join(tmpdir(), 'installer-verify-'));
  try {
    const target = join(dir, 'file.bin');
    writeFileSync(target, 'payload');
    const tools = join(dir, 'tools');
    mkdirSync(tools);
    symlinkSync(awk, join(tools, 'awk'));
    writeFileSync(join(tools, 'shasum'), `#!/bin/sh\nprintf '%s  %s\\n' ${digest} "$3"\n`);
    chmodSync(join(tools, 'shasum'), 0o755);

    const verify = (pathDirs: string, expected: string) =>
      spawnSync(
        bash,
        ['--noprofile', '--norc', '-c', `${snippet}\nverify "$1" "$2"`, 'bash', expected, target],
        {
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { PATH: pathDirs },
          encoding: 'utf8',
        }
      );

    const own = verify(tools, digest);
    assert.equal(
      own.status,
      0,
      `shasum fallback accepts its own hash: ${own.stderr} ${own.error?.message ?? ''}`
    );
    const bad = verify(tools, real);
    assert.equal(bad.status, 1);
    assert.ok(bad.stderr.includes(`expected ${real}, got ${digest}`), bad.stderr);
    const sha256sum = which('sha256sum');
    if (sha256sum) {
      symlinkSync(sha256sum, join(tools, 'sha256sum'));
      assert.equal(verify(tools, real).status, 0, 'sha256sum accepts the real hash');
      assert.equal(verify(tools, digest).status, 1);
    }
    const none = join(dir, 'none');
    mkdirSync(none);
    assert.equal(verify(none, real).status, 1, 'neither tool present');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Runs `script` under bash after the installer's own retry() definition, with no sleep. */
function runInstallerRetry(script: string, env: Record<string, string>) {
  const text = read('scripts/install-skill-evaluator.sh');
  const retry = text.match(/^retry\(\) \{\n[\s\S]*?^\}\n/m)?.[0];
  assert.ok(retry, 'no retry() function');
  const dir = mkdtempSync(join(tmpdir(), 'installer-retry-'));
  try {
    const body = `set -euo pipefail\n${retry}\nCOUNT=${dir}/count\n${script}\n`;
    return spawnSync('bash', ['-c', body], {
      env: { ...process.env, RETRY_DELAY_SECONDS: '0', ...env },
      encoding: 'utf8',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('installer retry succeeds once a flaky step passes', () => {
  const proc = runInstallerRetry(
    [
      'flaky() { echo x >>"$COUNT"; [[ $(wc -l <"$COUNT") -ge 3 ]]; }',
      'retry flaky https://example.com/asset',
      'echo "calls=$(wc -l <"$COUNT" | tr -d " ")"',
    ].join('\n'),
    {}
  );
  assert.equal(proc.status, 0, proc.stderr);
  assert.ok(proc.stdout.includes('calls=3'));
  assert.ok(proc.stderr.includes('attempt 1 of 3 failed (exit 1)'));
  assert.ok(proc.stderr.includes('attempt 2 of 3 failed'));
  assert.ok(proc.stderr.includes('https://example.com/asset'));
});

test('installer retry stops after the last attempt with its status', () => {
  const proc = runInstallerRetry(
    [
      'broken() { echo x >>"$COUNT"; return 7; }',
      'retry broken pkg-name || status=$?',
      'echo "status=${status:-0} calls=$(wc -l <"$COUNT" | tr -d " ")"',
    ].join('\n'),
    { RETRY_ATTEMPTS: '2' }
  );
  assert.equal(proc.status, 0, proc.stderr);
  assert.ok(proc.stdout.includes('status=7 calls=2'));
  assert.ok(proc.stderr.includes('attempt 1 of 2 failed (exit 7)'));
  assert.ok(proc.stderr.includes('failed after 2 attempts (exit 7): pkg-name'));
  assert.ok(!proc.stderr.includes('attempt 2 of 2 failed'));
});

test('ci grants id-token per job only', () => {
  for (const name of [
    'validate',
    'skill-tests',
    'checks',
    'workflow-lint',
    'skill-evaluator-report',
  ]) {
    assert.equal(job(ci, name).permissions?.['id-token'], 'write', name);
  }
});

/** Steps that fetch registry or Artifactory credentials, or upload, over OIDC. */
const OIDC_ACTIONS = [
  'Workiva/gha-ts/setup-node@',
  'Workiva/gha-setup-credentials/',
  'Workiva/gha-store-artifacts@',
  'Workiva/gha-upload-test-reports@',
];

test('jobs that use OIDC or call a reusable workflow request id-token: write', () => {
  for (const { workflow, jobName, job: entry } of allJobs()) {
    const usesOidc =
      Boolean(entry.uses) ||
      flattenSteps(entry.steps).some((step) =>
        OIDC_ACTIONS.some((ref) => step.uses?.startsWith(ref))
      );
    if (!usesOidc) continue;
    assert.equal(entry.permissions?.['id-token'], 'write', `${workflow} ${jobName}`);
  }
});

test('every workflow reads contents only at the top level', () => {
  for (const { name, doc } of workflows) {
    assert.deepEqual(doc.permissions, { contents: 'read' }, name);
  }
});

test('every job that runs steps sets a timeout', () => {
  for (const { workflow, jobName, job: entry } of allJobs()) {
    if (!entry.steps) continue;
    assert.ok(Number.isInteger(entry['timeout-minutes']), `${workflow} ${jobName}`);
  }
});

/** True when `pnpm run <name>` appears and is not just the prefix of a longer script name. */
function runsScript(text: string, name: string): boolean {
  return text
    .split(`pnpm run ${name}`)
    .slice(1)
    .some((rest) => /^(\s|$)/.test(rest));
}

test('ci runs the package.json test scripts', () => {
  const text = read('.github/workflows/ci.yml');
  const scripts = packageJsonScripts();
  assert.ok(!('test:python' in scripts), 'no scripts/test_*.py suite is left to run');
  assert.ok(!('test:generate' in scripts), 'test:skills runs every skill suite');
  for (const name of ['test:node', 'test:skills']) {
    assert.ok(name in scripts, `package.json has ${name}`);
    assert.ok(runsScript(text, name), `ci.yml runs pnpm run ${name}`);
  }
  assert.equal(scripts['test'], 'pnpm run test:node && pnpm run test:skills');
  assert.equal(
    scripts['test:skills'],
    'RUN_SKILL_NODE_TESTS_REQUIRE_SUITES=1 bash scripts/run_skill_node_tests.sh'
  );
  const junit =
    '${TEST_REPORTS_DIR:+--test-reporter=spec --test-reporter-destination=stdout --test-reporter=junit --test-reporter-destination=$TEST_REPORTS_DIR/node.xml}';
  assert.ok(
    scripts['test:node']?.startsWith(`REQUIRE_PNPM=1 node --test ${junit} `),
    scripts['test:node']
  );
  assert.ok(!text.includes('.test.mjs'));
  assert.ok(!text.includes("-p 'test_"));
});

test('the gha-ts additional checks run no test suite and none runs check:vendor', () => {
  assert.ok(!read('.github/workflows/ci.yml').includes('check:vendor'));
  const extra = String(job(ci, 'checks').with?.['additional-checks']);
  assert.deepEqual(
    extra
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
    ['test ! -f package-lock.json']
  );
});

/** The lines of a step's script, trimmed. */
const scriptLines = (step: WorkflowStep | undefined): string[] =>
  (step?.run ?? '')
    .trim()
    .split('\n')
    .map((line) => line.trim());

test('each test suite runs once, in its own job, and uploads JUnit to Skynet', () => {
  const runs = [...allSteps()].filter(
    ({ step }) =>
      runsScript(step.run ?? '', 'test:node') || runsScript(step.run ?? '', 'test:skills')
  );
  assert.deepEqual(
    runs.map(({ where, step }) => [where, scriptLines(step).at(-1)]),
    [
      ['ci.yml validate', 'pnpm run test:node'],
      ['ci.yml skill-tests', 'pnpm run test:skills'],
    ],
    'the repo suite and the skill suites run in parallel jobs, a failure in one never hides the other'
  );
  const suites = [
    { name: 'validate', report: 'node.xml', script: 'test:node', upload: undefined },
    { name: 'skill-tests', report: 'skills.xml', script: 'test:skills', upload: 'skill-tests' },
  ];
  for (const { name, report, script, upload } of suites) {
    const steps = jobSteps(ci, name);
    const tests = steps.findIndex((step) => runsScript(step.run ?? '', script));
    assert.equal(steps[tests]?.env?.['TEST_REPORTS_DIR'], 'test-reports', name);
    assert.deepEqual(scriptLines(steps[tests]), [
      'mkdir -p "$TEST_REPORTS_DIR"',
      `pnpm run ${script}`,
    ]);
    const setupNode = steps.findIndex((step) =>
      step.uses?.startsWith('Workiva/gha-ts/setup-node@')
    );
    assert.ok(setupNode !== -1 && setupNode < tests, `${name}: the suite runs after the install`);

    const uploadIndex = steps.findIndex((step) =>
      step.uses?.startsWith('Workiva/gha-upload-test-reports@')
    );
    assert.equal(uploadIndex, steps.length - 1, `${name}: the upload is the last step`);
    assert.equal(
      steps[uploadIndex]?.if,
      '${{ !cancelled() }}',
      'a failed run uploads its reports too'
    );
    const group = steps.findIndex(
      (step) => step.run === `node scripts/junit-group-by-file.ts test-reports/${report}`
    );
    assert.ok(
      group > tests && group < uploadIndex,
      `${name}: Skynet drops cases outside a <testsuite>, so the report is grouped before the upload`
    );
    assert.equal(steps[group]?.if, '${{ !cancelled() }}', 'a failed run is grouped too');
    assert.deepEqual(
      steps[uploadIndex]?.with,
      upload ? { name: upload, 'test-reports': 'test-reports' } : { 'test-reports': 'test-reports' }
    );
  }
  assert.ok(read('.gitignore').split('\n').includes('test-reports/'));
});

test('the skill suites skip on a bump tag: the merge commit already tested that tree', () => {
  assert.equal(job(ci, 'skill-tests').name, 'checks / skill-tests');
  assert.equal(job(ci, 'skill-tests').needs, 'bump-gate');
  assert.equal(job(ci, 'skill-tests').if, BUMP_SKIP_IF);
  assert.equal(
    job(ci, 'validate').if,
    BUMP_TAG_KEEP_IF,
    'the build and result the release reads stay'
  );
});

test('changes job reads the diff without credentials and feeds every gated job', () => {
  const changes = job(ci, 'changes');
  assert.equal(changes.name, 'checks / changes');
  assert.equal(changes.needs, 'bump-gate');
  assert.equal(changes.if, BUMP_SKIP_IF);
  assert.deepEqual(changes.permissions, { contents: 'read' });
  const steps = jobSteps(ci, 'changes');
  const checkout = steps.find((step) => step.uses?.startsWith('actions/checkout@'));
  assert.equal(checkout?.with?.['fetch-depth'], 0, 'the merge base needs the history');
  const plan = steps.find((step) => step.id === 'plan');
  assert.equal(plan?.run, 'node .github/scripts/ci-changes.ts');
  assert.deepEqual(Object.keys(plan.env ?? {}).sort(), ['PR_BASE_SHA', 'PR_HEAD_SHA']);
  for (const step of steps) {
    assert.doesNotMatch(step.run ?? '', /\b(pnpm|npm) (install|ci)\b/, 'the job installs nothing');
  }
  const outputs = Object.keys(changes.outputs ?? {}).sort();
  assert.deepEqual(outputs, [
    'cloud-agent',
    'evaluator',
    'evaluator-skills',
    'marketplace',
    'workflow-lint',
  ]);
  for (const output of outputs) {
    assert.equal(changes.outputs?.[output], `\${{ steps.plan.outputs.${output} }}`);
  }
  for (const [name, output] of Object.entries(CHANGES_GATED)) {
    assert.ok(outputs.includes(output), `${name} reads an output changes writes`);
  }
});

test('no job runs Ruff or a Python test', () => {
  const python =
    /\bruff\b|lint-python|lint:py|test:python|test:github|unittest|pytest|python3? |\.py\b/i;
  for (const { where, step } of allSteps()) {
    assert.doesNotMatch(`${step.name ?? ''}\n${step.run ?? ''}`, python, where);
  }
  const extra = job(ci, 'checks').with?.['additional-checks'];
  assert.equal(typeof extra, 'string');
  assert.doesNotMatch(String(extra), python);
  const scripts = packageJsonScripts();
  for (const name of ['lint:py', 'format:py', 'test:python', 'test:github']) {
    assert.ok(!(name in scripts), `package.json has no ${name}`);
  }
  assert.ok(!scripts['ci:verify']?.includes('lint:py'));
});

test('workflow-lint sets up uv only to run zizmor', () => {
  const steps = jobSteps(ci, 'workflow-lint');
  const runs = steps.flatMap((step) => (step.run ? [step.run] : []));
  assert.ok(runs.length > 0);
  for (const run of runs) assert.ok(run.startsWith('uvx zizmor@'), run);
  assert.deepEqual(
    steps.flatMap((step) => (step.uses ? [step.uses.split('@')[0]] : [])),
    ['actions/checkout', 'Workiva/gha-setup-credentials/python', 'astral-sh/setup-uv']
  );
});

test('checkout steps do not persist credentials', () => {
  for (const { where, step } of allSteps()) {
    if (!step.uses?.startsWith('actions/checkout@')) continue;
    assert.equal(step.with?.['persist-credentials'], false, where);
  }
});

test('no run step fetches from origin (checkouts keep no credentials)', () => {
  for (const { where, step } of allSteps()) {
    assert.doesNotMatch(step.run ?? '', /\bgit fetch\b/, where);
  }
});

test('actions use tags or branches, not commit SHAs', () => {
  const shaRef = /@[0-9a-f]{40}\b/;
  for (const { workflow, jobName, job: entry } of allJobs()) {
    const refs = [entry.uses, ...flattenSteps(entry.steps).map((step) => step.uses)].filter(
      (ref): ref is string => Boolean(ref)
    );
    for (const ref of refs) assert.doesNotMatch(ref, shaRef, `${workflow} ${jobName}: ${ref}`);
  }
});

test('no job hands a reusable workflow every secret (secrets: inherit)', () => {
  for (const { workflow, jobName, job: entry } of allJobs()) {
    assert.notEqual(entry.secrets, 'inherit', `${workflow} ${jobName}`);
  }
});

test('ci lints workflows with zizmor', () => {
  const runs = jobSteps(ci, 'workflow-lint').map((step) => step.run ?? '');
  assert.ok(runs.some((run) => run.startsWith('uvx zizmor@') && run.includes('.github/workflows')));
  assert.ok(existsSync(join(root, '.github/zizmor.yml')));
});

test('install-check job removed', () => {
  const text = read('.github/workflows/ci.yml');
  assert.ok(!text.includes('install-check:'));
  assert.ok(!text.includes('sync.sh'));
  assert.ok(!text.includes('scripts/install.sh'));
});

test('cloud-agent job runs the real install script on every PR that can change it', () => {
  const agent = job(ci, 'cloud-agent');
  assert.equal(agent.name, 'checks / cloud-agent');
  // bump-gate is skipped on PRs and the condition runs the job when it is.
  assert.deepEqual(agent.needs, ['bump-gate', 'changes']);
  assert.equal(agent.if, gatedIf('cloud-agent'));
  assert.ok(ci.on?.pull_request, 'ci.yml runs on pull_request');
  assert.equal(ci.on.pull_request.paths, undefined, 'a workflow-level paths filter can hang Rosie');
  assert.deepEqual(agent.permissions, { contents: 'read' });
  assert.equal(agent.env?.['CLOUD_AGENT_CI'], '1', 'the CI shim skips only the hostname check');
  const environment = parseJson(
    read('.cursor/environment.json'),
    hasFields<{ install: string }>({ install: isString }),
    '.cursor/environment.json'
  );
  assert.equal(environment.install, 'bash .cursor/setup.sh');
  const steps = jobSteps(ci, 'cloud-agent');
  const install = steps.find((step) => step.run?.split('\n').includes(environment.install));
  assert.ok(install, 'runs the install command environment.json names');
  assert.equal(install.env?.['GH_TOKEN'], '${{ github.token }}');
  assert.equal(install.env?.['WK_LOGIN_ATTEMPTS'], '2');
  const runs = steps.map((step) => step.run ?? '').join('\n');
  assert.ok(!runs.includes('/hostname'), 'no hostname shim; CLOUD_AGENT_CI replaces it');
  assert.ok(!runs.includes('wk login'));
  assert.ok(!runs.includes('corepack'));
  assert.doesNotMatch(runs, /\buvx?\b|UV_/, 'the Cloud Agent install has no uv');
  assert.ok(runs.includes('/pnpm-${want_pnpm}/pnpm$'), 'checks the Artifactory pnpm');
  assert.ok(runs.includes('"$HOME/.wk/config/npm.toml"'), 'checks the ~/.npmrc link');
  assert.ok(!runs.includes('.netrc'), 'no uv login is checked: the install has no uv');
  for (const step of steps) {
    const uses = step.uses ?? '';
    assert.ok(!uses.includes('cache'), uses);
    assert.ok(!uses.startsWith('Workiva/gha-ts/setup-node@'), uses);
    assert.ok(
      !uses.startsWith('Workiva/gha-setup-credentials/'),
      'registry credentials come from the real wk login, as on the VM'
    );
  }
});

/** Every command the install job may run beside the credentials, one line at a time. */
const MARKETPLACE_INSTALL_ALLOWED = [
  /^set -euo pipefail$/,
  /^git clone --depth 1 --branch master git@github\.com:Workiva\/ai-marketplace\.git ai-marketplace$/,
  /^bash tpm-skills\/scripts\/check-marketplace-pnpm-config\.sh ai-marketplace$/,
  /^pnpm install --frozen-lockfile --config\.ignore-scripts=true$/,
  /^pack="\$RUNNER_TEMP\/pack"$/,
  /^mkdir -p "\$pack"$/,
  /^\(cd tpm-skills && pnpm --config\.ignore-scripts=true pack --pack-destination "\$pack"\)$/,
  /^dest=ai-marketplace\/node_modules\/@workiva\/tpm-skills$/,
  /^rm -rf "\$dest"$/,
  /^mkdir -p "\$dest"$/,
  /^tar -xzf "\$pack"\/workiva-tpm-skills-\*\.tgz -C "\$dest" --strip-components=1$/,
  /^node -p "'Installed @workiva\/tpm-skills ' \+ require\('\.\/\$dest\/package\.json'\)\.version"$/,
  /^tar -czf "\$RUNNER_TEMP\/ai-marketplace\.tgz" --exclude=\.git ai-marketplace$/,
];

test('marketplace-sync-install job holds the credentials and runs no scripts', () => {
  const install = job(ci, 'marketplace-sync-install');
  assert.equal(install.name, 'checks / marketplace-sync-install');
  assert.deepEqual(install.needs, ['bump-gate', 'changes']);
  assert.equal(install.if, gatedIf('marketplace', " && github.ref_type != 'tag'"));
  assert.deepEqual(install.permissions, { contents: 'read', 'id-token': 'write' });
  const steps = jobSteps(ci, 'marketplace-sync-install');
  const uses = steps.map((step) => step.uses ?? '');
  for (const credentialSetup of [
    'Workiva/gha-setup-credentials/git@',
    'Workiva/gha-setup-credentials/javascript@',
  ]) {
    assert.ok(
      uses.some((ref) => ref.startsWith(credentialSetup)),
      credentialSetup
    );
  }
  assert.ok(uses.some((ref) => ref.startsWith('actions/upload-artifact@')));
  const runs = steps.map((step) => step.run ?? '');
  assert.ok(
    runs.some((run) => run.includes('git clone') && run.includes('Workiva/ai-marketplace.git')),
    'the install job clones ai-marketplace over SSH'
  );
  const lines = runs.flatMap((run) => run.split('\n').map((line) => line.trim())).filter(Boolean);
  const installLines = lines.filter((line) => line.startsWith('pnpm install'));
  assert.equal(installLines.length, 1);
  const [installLine = ''] = installLines;
  // `--config.ignore-pnpmfile=true` drops @workiva/pnpm-plugin-config's hooks, so the frozen
  // install fails on the release-age policy and the lockfile's pnpmfileChecksum.
  assert.ok(!installLine.includes('ignore-pnpmfile'));
  assert.ok(installLine.includes('--config.ignore-scripts=true'));
  assert.ok(installLine.includes('--frozen-lockfile'));
  for (const line of lines) {
    assert.ok(
      MARKETPLACE_INSTALL_ALLOWED.some((pattern) => pattern.test(line)),
      `an install-job command outside the allowlist runs beside the credentials: ${line}`
    );
  }
});

test('marketplace-sync-install job guards their pnpm config before installing', () => {
  const steps = jobSteps(ci, 'marketplace-sync-install');
  const runs = steps.map((step) => step.run ?? '');
  const guards = runs.flatMap((run, index) =>
    run.includes(MARKETPLACE_GUARD_COMMAND) ? [index] : []
  );
  assert.equal(guards.length, 1, 'one guard step runs the pnpm config check');
  const [guardIndex = -1] = guards;
  const clone = runs.findIndex((run) => run.includes('git clone'));
  const install = runs.findIndex((run) => run.startsWith('pnpm install'));
  const pnpmSetup = steps.findIndex((step) => step.uses?.startsWith('pnpm/action-setup@'));
  assert.ok(clone !== -1 && install !== -1 && pnpmSetup !== -1);
  assert.ok(clone < guardIndex, 'the clone runs before the guard');
  assert.ok(guardIndex < pnpmSetup, 'the guard runs before pnpm/action-setup');
  assert.ok(guardIndex < install, 'the guard runs before pnpm install');
  const credentials = steps.flatMap((step, index) =>
    step.uses?.startsWith('Workiva/gha-setup-credentials/javascript@') ? [index] : []
  );
  assert.equal(credentials.length, 1, 'the Artifactory login step is present');
  assert.ok(guardIndex < (credentials[0] ?? -1), 'the guard runs before the Artifactory login');
  const beforeGuard = ['actions/checkout@', 'Workiva/gha-setup-credentials/git@'];
  steps.forEach((step, index) => {
    const isSetup =
      beforeGuard.some((ref) => step.uses?.startsWith(ref)) ||
      (step.run ?? '').includes('git clone');
    if (index === guardIndex || isSetup) return;
    assert.ok(
      index > guardIndex,
      `only checkout, SSH key and clone precede the guard: ${step.name ?? step.uses ?? step.run}`
    );
  });
  const guard = steps[guardIndex];
  assert.equal(guard?.run?.trim(), MARKETPLACE_GUARD_COMMAND);
  for (const key of ['if', 'continue-on-error', 'env', 'working-directory'] as const) {
    assert.equal(guard[key], undefined, `the guard step must not set ${key}`);
  }
});

test('marketplace-sync job runs their scripts with no credentials', () => {
  const sync = job(ci, 'marketplace-sync');
  assert.equal(sync.name, 'checks / marketplace-sync');
  assert.equal(sync.needs, 'marketplace-sync-install');
  assert.equal(sync.if, MARKETPLACE_SYNC_IF);
  assert.deepEqual(sync.permissions, {});
  assert.equal(sync.env, undefined);
  assert.equal(sync.secrets, undefined);

  const steps = jobSteps(ci, 'marketplace-sync');
  const used = steps.flatMap((step) => (step.uses ? [step.uses] : []));
  const downloads = used.filter((ref) => ref.startsWith('actions/download-artifact@'));
  assert.equal(downloads.length, 1);
  assert.equal(
    steps.find((step) => step.uses === downloads[0])?.with?.['name'],
    'ai-marketplace-prepared'
  );
  assert.deepEqual(
    used.filter((ref) => !ref.startsWith('actions/setup-node@')),
    downloads
  );
  for (const step of steps) {
    if (step.uses?.startsWith('actions/setup-node@')) {
      const inputs = Object.keys(step.with ?? {});
      for (const key of ['registry-url', 'token', 'always-auth']) {
        assert.ok(!inputs.includes(key), `setup-node must not set ${key}`);
      }
    }
    assert.equal(step.env, undefined);
  }

  const runSteps = steps.filter((step) => step.run !== undefined);
  assert.deepEqual(
    runSteps.map((step) => step.run?.trim()),
    [
      'tar -xzf "$RUNNER_TEMP/ai-marketplace.tgz"',
      'node scripts/sync-skill-plugins.ts',
      'node scripts/validate-marketplace.ts',
    ]
  );
  for (const step of runSteps.slice(1)) {
    assert.equal(step['working-directory'], 'ai-marketplace');
  }

  const text = JSON.stringify(sync).toLowerCase();
  for (const credential of [
    'gha-setup-credentials',
    'id-token',
    'ssh',
    'git@',
    'artifactory',
    'jfrog',
    'npmrc',
    'npm_token',
    'node_auth_token',
    'gh_token',
    'github_token',
    'github.token',
    'secrets.',
    'persist-credentials',
    'checkout@',
    'git clone',
    'pnpm install',
  ]) {
    assert.ok(!text.includes(credential), credential);
  }
});

/**
 * GitHub's `*` stops at `/`, so `branches: ['*']` skips a pull request into `cursor/...` or
 * `feat/...`. A stacked pull request's `opened` event is matched against that literal base before
 * GitHub registers the stack.
 */
test('pull_request branch filters match base branches that contain a slash', () => {
  for (const { name, doc } of workflows) {
    const branches = doc.on?.pull_request?.branches;
    if (branches === undefined) continue;
    assert.deepEqual(branches, ['**'], name);
  }
  assert.ok(ci.on?.pull_request?.branches, 'ci.yml filters pull_request by branch');
  assert.ok(
    workflowDoc('jira.yml').on?.pull_request?.branches,
    'jira.yml filters pull_request by branch'
  );
});

test('ci.yml cancels superseded PR runs but never master runs', () => {
  assert.equal(
    ci.concurrency?.['cancel-in-progress'],
    "${{ github.event_name == 'pull_request' }}"
  );
  for (const { name, doc } of workflows) {
    const blocks = [
      { where: name, concurrency: doc.concurrency },
      ...Object.entries(doc.jobs).map(([jobName, entry]) => ({
        where: `${name} ${jobName}`,
        concurrency: entry.concurrency,
      })),
    ];
    for (const { where, concurrency } of blocks) {
      const cancel = concurrency?.['cancel-in-progress'];
      if (cancel === undefined || cancel === false) continue;
      assert.equal(cancel, "${{ github.event_name == 'pull_request' }}", where);
    }
  }
});

test('bump-gate runs only on pushes to master and tags, with read-only contents', () => {
  const gate = job(ci, 'bump-gate');
  assert.equal(gate.name, 'checks / bump-gate');
  assert.equal(
    gate.if,
    "github.event_name == 'push' && (github.ref == 'refs/heads/master' || github.ref_type == 'tag')"
  );
  assert.equal(gate.needs, undefined);
  assert.deepEqual(gate.permissions, { contents: 'read' });
  assert.equal(gate.outputs?.['bump-only'], '${{ steps.classify.outputs.bump-only }}');
  const steps = jobSteps(ci, 'bump-gate');
  const checkout = steps.find((step) => step.uses?.startsWith('actions/checkout@'));
  assert.equal(checkout?.with?.['fetch-depth'], 2, 'the gate diffs HEAD against HEAD^');
  const classify = steps.find((step) => step.id === 'classify');
  assert.equal(classify?.run, 'node .github/scripts/ci-bump-only.ts');
  assert.equal(classify.env?.['PUSH_BEFORE'], '${{ github.event.before }}');
  assert.equal(
    classify.env?.['GIT_AUTH_TOKEN'],
    "${{ github.ref_type == 'tag' && github.token || '' }}",
    'only a tag run gets the job token, to fetch master'
  );
  for (const step of steps) {
    assert.doesNotMatch(step.run ?? '', /\b(pnpm|npm) (install|ci)\b/, 'the gate installs nothing');
  }
});

test('every other ci.yml job waits on bump-gate and runs when it is skipped or fails', () => {
  for (const [name, entry] of Object.entries(ci.jobs)) {
    if (name === 'bump-gate') continue;
    if (name === 'marketplace-sync') {
      // Follows marketplace-sync-install through `needs` and its result, not bump-gate's.
      assert.equal(entry.needs, 'marketplace-sync-install');
      assert.equal(entry.if, MARKETPLACE_SYNC_IF);
      continue;
    }
    if (name === 'skill-evaluator-report') {
      // Follows skill-evaluator through `needs`, and skips when it skips.
      assert.equal(entry.needs, 'skill-evaluator');
      continue;
    }
    const gatedOutput = CHANGES_GATED[name as keyof typeof CHANGES_GATED];
    if (gatedOutput) {
      assert.deepEqual(entry.needs, ['bump-gate', 'changes'], name);
    } else {
      assert.equal(entry.needs, 'bump-gate', name);
    }
    // `!cancelled()` makes the job run when bump-gate is skipped (PRs) or fails.
    assert.match(entry.if ?? '', /^\$\{\{ !cancelled\(\) && /, name);
    if (name === 'validate' || name === 'marketplace-sync-install') continue;
    assert.equal(entry.if, gatedOutput ? gatedIf(gatedOutput) : BUMP_SKIP_IF, name);
  }
});

test('validate keeps running on a bump tag, which is the build the release publishes', () => {
  assert.equal(job(ci, 'validate').if, BUMP_TAG_KEEP_IF);
});

test('validate uploads the Skynet result the release checks on the bump tag', () => {
  const uploaders = Object.entries(ci.jobs)
    .filter(([, entry]) =>
      flattenSteps(entry.steps).some((step) =>
        step.uses?.startsWith('Workiva/gha-upload-test-reports@')
      )
    )
    .map(([name, entry]) => [name, entry.if]);
  assert.deepEqual(uploaders, [
    ['validate', BUMP_TAG_KEEP_IF],
    ['skill-tests', BUMP_SKIP_IF],
    ['skill-evaluator-report', "${{ !cancelled() && needs.skill-evaluator.result != 'skipped' }}"],
  ]);
});

test('skill-evaluator-report uploads the scan JUnit to Skynet and runs no repo code', () => {
  const report = job(ci, 'skill-evaluator-report');
  assert.equal(report.name, 'checks / skill-evaluator-report');
  assert.equal(report.needs, 'skill-evaluator', 'the upload waits until the scanners have exited');
  assert.deepEqual(report.permissions, { contents: 'read', 'id-token': 'write' });
  const steps = jobSteps(ci, 'skill-evaluator-report');
  assert.deepEqual(
    steps.map((step) => step.uses?.split('@')[0]),
    ['actions/download-artifact', 'Workiva/gha-upload-test-reports'],
    'no checkout and no run step: only the two actions'
  );
  const stored = jobSteps(ci, 'skill-evaluator').find((step) =>
    step.uses?.startsWith('actions/upload-artifact@')
  );
  assert.equal(steps[0]?.with?.['name'], stored?.with?.['name']);
  assert.equal(steps[0]?.with?.['path'], 'skill-evaluator-reports');
  assert.deepEqual(steps[1]?.with, {
    name: 'skill-evaluator',
    'test-reports': `skill-evaluator-reports/${JUNIT_DIR}`,
    'test-artifacts': 'skill-evaluator-reports',
  });
  const gate = jobSteps(ci, 'skill-evaluator').find((step) =>
    (step.run ?? '').includes('skill-evaluator-gate.ts')
  );
  assert.equal(gate?.run, SKILL_EVALUATOR_GATE_RUN);
  assert.deepEqual(
    gate.env,
    { ONLY_SKILLS: '${{ needs.changes.outputs.evaluator-skills }}' },
    'the skill list reaches the shell through env, never through the script text'
  );
});
