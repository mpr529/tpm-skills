#!/usr/bin/env node
/**
 * Two passes per skill: SkillSpector's static parser cannot finish `scripts/` or `tests/`, and
 * SkillEvaluator scores an unfinished scan INCOMPLETE, so security runs on a staged copy without
 * executable code. The skill folder is the scan target in both passes: SkillEvaluator accepts
 * missing-reference caveats only for a standalone skill.
 */
import { spawn } from 'node:child_process';
import {
  accessSync,
  appendFileSync,
  constants,
  cpSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { constants as osConstants, tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, sep } from 'node:path';
import { parseArgs } from 'node:util';

import { isRecord } from './json-file.ts';

const STAGE_EXCLUDED_DIRS = new Set(['scripts', 'tests', 'node_modules']);
const VALIDATE_CONFIG_PATH = join(import.meta.dirname, 'validate_skills.config.json');

/**
 * `<skill>/<path inside the skill>` of each vendored bundle the repo allows (the same list
 * `skill-hygiene.ts` enforces). The staged security scan skips these files only, so any other
 * `vendor/` file is still scanned. The bundle is pinned by digest and is too large for the scan.
 */
function allowedBundles(): ReadonlySet<string> {
  const config: unknown = JSON.parse(readFileSync(VALIDATE_CONFIG_PATH, 'utf8'));
  const allowed = isRecord(config) ? config['third_party_bundles_allowed'] : undefined;
  return new Set(isRecord(allowed) ? Object.keys(allowed) : []);
}
export const POLICY_PATH = join(import.meta.dirname, 'skill_evaluator_policy.yaml');
const MIN_SCORE = 80;
const PASSES: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['checks', ['--skip', 'security']],
  ['security', ['--checks', 'security']],
];
const BASE_ARGS = [
  'validate',
  '--type',
  'skill',
  '--tiers',
  '1',
  '--no-llm',
  '-c',
  '-r',
  'json,markdown,junit',
];
const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;

type Severity = (typeof SEVERITIES)[number];

function isSeverity(value: string): value is Severity {
  return SEVERITIES.some((severity) => severity === value);
}
type Counts = Record<Severity, number>;

/** The report fields the gate reads; anything else in SkillEvaluator's JSON is ignored. */
interface Report {
  results?: unknown;
}

export interface PassResult {
  pass: string;
  ok: boolean;
  exit: number;
  findings: Counts;
  score: unknown;
  log: string;
}

export interface Outcome {
  skill: string;
  passes: PassResult[];
}

type RunPass = (args: {
  name: string;
  extra: readonly string[];
  target: string;
  outDir: string;
  policy: string;
  minScore: number;
}) => Promise<PassResult>;

const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

function isTextFile(path: string): boolean {
  const data = readFileSync(path);
  if (data.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return false;
  }
  return true;
}

export function stageSkill(skill: string, destination: string): string {
  const staged = join(destination, basename(skill));
  const paths = readdirSync(skill, { recursive: true, encoding: 'utf8' }).sort();
  const bundles = allowedBundles();
  for (const relativePath of paths) {
    const path = join(skill, relativePath);
    const parts = relativePath.split(sep);
    const stat = lstatSync(path);
    if (!stat.isFile()) continue;
    if (STAGE_EXCLUDED_DIRS.has(parts[0] ?? '')) continue;
    if (bundles.has(`${basename(skill)}/${parts.join('/')}`)) continue;
    if (!isTextFile(path)) continue;
    const target = join(staged, relativePath);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(path, target, { preserveTimestamps: true });
  }
  return staged;
}

/** Where the gate gathers each pass's JUnit report, one file per skill and pass, for Skynet. */
export const JUNIT_DIR = 'junit';

/** Copies the newest JUnit report in `outDir` to `dest`; a pass that wrote none adds nothing. */
function collectJunit(outDir: string, dest: string): void {
  const prefix = 'skillevaluator-output-';
  const suffix = '.junit.xml';
  if (!statSync(outDir, { throwIfNoEntry: false })?.isDirectory()) return;
  const latest = readdirSync(outDir, { withFileTypes: true })
    .filter(
      (entry) => entry.isFile() && entry.name.startsWith(prefix) && entry.name.endsWith(suffix)
    )
    .map((entry) => entry.name)
    .sort()
    .at(-1);
  if (latest === undefined) return;
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(join(outDir, latest), dest);
}

function readReport(outDir: string): Report {
  const prefix = 'skillevaluator-output-';
  const suffix = '.json';
  const reports = readdirSync(outDir)
    .filter(
      (name) =>
        name.startsWith(prefix) &&
        name.endsWith(suffix) &&
        name.length >= prefix.length + suffix.length
    )
    .sort();
  const latest = reports.at(-1);
  if (latest === undefined) return {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(outDir, latest), 'utf8'));
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function countFindings(report: Report): Counts {
  const counts: Counts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const result of records(report.results)) {
    for (const finding of records(result['findings'])) {
      const severity = String(finding['severity'] ?? '').toLowerCase();
      if (isSeverity(severity)) counts[severity] += 1;
    }
  }
  return counts;
}

export function qualityScore(report: Report): unknown {
  for (const result of records(report.results)) {
    const quality = result['quality'];
    if (isRecord(quality) && 'overall_score' in quality) return quality['overall_score'];
  }
  return null;
}

const LINE_BREAKS = new Set('\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029');

/** Python's `str.splitlines()`, so a failure tail matches the old gate's line for line. */
function splitLines(text: string): string[] {
  const lines: string[] = [];
  let start = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text.charAt(index);
    if (!LINE_BREAKS.has(char)) continue;
    lines.push(text.slice(start, index));
    if (char === '\r' && text.charAt(index + 1) === '\n') index++;
    start = index + 1;
  }
  if (start < text.length) lines.push(text.slice(start));
  return lines;
}

interface Completed {
  returncode: number;
  stdout: string;
  stderr: string;
}

/** Runs `command` like `subprocess.run(capture_output=True, text=True)`, newlines translated. */
function run(command: string, args: string[]): Promise<Completed> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
    child.on('error', reject);
    child.on('close', (code, signal) => {
      const text = (chunks: Buffer[]): string =>
        Buffer.concat(chunks).toString('utf8').replace(/\r\n?/g, '\n');
      resolve({
        returncode: code ?? -(signal ? osConstants.signals[signal] : 1),
        stdout: text(stdout),
        stderr: text(stderr),
      });
    });
  });
}

const runPass: RunPass = async ({ name, extra, target, outDir, policy, minScore }) => {
  mkdirSync(outDir, { recursive: true });
  const completed = await run('skillevaluator', [
    ...BASE_ARGS,
    '--policy',
    policy,
    '--min-score',
    String(minScore),
    ...extra,
    '-o',
    outDir,
    target,
  ]);
  const log = join(outDir, 'console.log');
  writeFileSync(log, completed.stdout + completed.stderr, 'utf8');
  const report = readReport(outDir);
  return {
    pass: name,
    ok: completed.returncode === 0,
    exit: completed.returncode,
    findings: countFindings(report),
    score: qualityScore(report),
    log,
  };
};

export async function checkSkill({
  skill,
  outRoot,
  stageRoot,
  policy = POLICY_PATH,
  minScore = MIN_SCORE,
  runOne = runPass,
}: {
  skill: string;
  outRoot: string;
  stageRoot: string;
  policy?: string;
  minScore?: number;
  runOne?: RunPass;
}): Promise<Outcome> {
  const skillOut = join(outRoot, basename(skill));
  const results: PassResult[] = [];
  for (const [name, extra] of PASSES) {
    const target = name === 'security' ? stageSkill(skill, stageRoot) : skill;
    const outDir = join(skillOut, name);
    results.push(await runOne({ name, extra, target, outDir, policy, minScore }));
    collectJunit(outDir, join(outRoot, JUNIT_DIR, `${basename(skill)}-${name}.xml`));
  }
  return { skill: basename(skill), passes: results };
}

function discoverSkills(skillsDir: string): string[] {
  return readdirSync(skillsDir)
    .sort()
    .map((name) => join(skillsDir, name))
    .filter((path) => statSync(join(path, 'SKILL.md'), { throwIfNoEntry: false })?.isFile());
}

/** The decimal digits of `value` (finite, positive) and the power of ten of the first one. */
function exactDecimal(value: number): { digits: string; exponent: number } {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const biased = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  const mantissa = biased === 0 ? fraction : fraction | (1n << 52n);
  const power = biased === 0 ? -1074 : biased - 1075;
  if (power >= 0) {
    const digits = (mantissa << BigInt(power)).toString();
    return { digits, exponent: digits.length - 1 };
  }
  const digits = (mantissa * 5n ** BigInt(-power)).toString();
  return { digits, exponent: digits.length - 1 + power };
}

/** Python's `format(value, 'g')`: six significant digits, ties to even, trailing zeros dropped. */
function formatG(value: number): string {
  if (Number.isNaN(value)) return 'nan';
  const sign = value < 0 || Object.is(value, -0) ? '-' : '';
  if (!Number.isFinite(value)) return `${sign}inf`;
  if (value === 0) return `${sign}0`;
  const precision = 6;
  const exact = exactDecimal(Math.abs(value));
  let { exponent } = exact;
  let head = BigInt(exact.digits.slice(0, precision).padEnd(precision, '0'));
  const rest = exact.digits.slice(precision);
  const firstDropped = rest[0] ?? '0';
  const tie = firstDropped === '5' && /^0*$/.test(rest.slice(1));
  if (firstDropped > '5' || (firstDropped === '5' && (!tie || head % 2n === 1n))) head += 1n;
  if (head === 10n ** BigInt(precision)) {
    head /= 10n;
    exponent += 1;
  }
  const digits = head.toString().replace(/0+$/, '') || '0';
  if (exponent < -4 || exponent >= precision) {
    const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    const power = String(Math.abs(exponent)).padStart(2, '0');
    return `${sign}${mantissa}e${exponent < 0 ? '-' : '+'}${power}`;
  }
  if (exponent < 0) return `${sign}0.${'0'.repeat(-exponent - 1)}${digits}`;
  const whole = digits.slice(0, exponent + 1).padEnd(exponent + 1, '0');
  const decimals = digits.slice(exponent + 1);
  return `${sign}${whole}${decimals ? `.${decimals}` : ''}`;
}

function scoreCell(score: unknown): string {
  if (score === null || score === undefined) return 'n/a';
  if (typeof score === 'number' || typeof score === 'boolean') return formatG(Number(score));
  return String(score);
}

export function renderSummary(outcomes: Outcome[]): string {
  const failed = outcomes.filter((outcome) => !outcome.passes.every((result) => result.ok));
  const lines = ['## checks / skill-evaluator', ''];
  lines.push(
    `${outcomes.length - failed.length} of ${outcomes.length} skills pass SkillEvaluator Tier 1 ` +
      '(no LLM).'
  );
  lines.push(
    '',
    '| Skill | Score | Checks | Security | High or critical | Medium | Low |',
    '| --- | --- | --- | --- | --- | --- | --- |'
  );
  for (const outcome of outcomes) {
    const byPass = new Map(outcome.passes.map((result) => [result.pass, result]));
    const totals: Counts = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const result of outcome.passes) {
      for (const severity of SEVERITIES) totals[severity] += result.findings[severity];
    }
    const cells = ['checks', 'security'].map((name) => {
      const result = byPass.get(name);
      if (!result) throw new Error(`${outcome.skill} has no ${name} pass`);
      return result.ok ? 'pass' : `FAIL (exit ${result.exit})`;
    });
    lines.push(
      `| \`${outcome.skill}\` | ${scoreCell(byPass.get('checks')?.score)} | ${cells[0]} | ${cells[1]} | ` +
        `${totals.critical + totals.high} | ${totals.medium} | ${totals.low} |`
    );
  }
  lines.push(
    '',
    'A skill fails below the minimum quality score or on any high or critical finding, ' +
      'including the rules `scripts/skill_evaluator_policy.yaml` promotes to high. ' +
      'Other medium and low findings are advisory and do not fail the job. ' +
      'The `security` pass scans a staged copy without `scripts/`, `tests/` and ' +
      'binary files; code is covered by the `checks` pass (Gitleaks, PII, Semgrep).',
    ''
  );
  return lines.join('\n');
}

/** `shutil.which(command) is not None` on POSIX. */
function onPath(command: string): boolean {
  const path = process.env['PATH'] ?? '/bin:/usr/bin';
  if (path === '') return false;
  return path.split(delimiter).some((dir) => {
    const candidate = join(dir, command);
    try {
      accessSync(candidate, constants.X_OK);
      return !statSync(candidate).isDirectory();
    } catch {
      return false;
    }
  });
}

/** Runs `fn` over `items` with at most `limit` in flight, keeping the input order. */
async function mapBounded<T, R>({
  items,
  limit,
  fn,
}: {
  items: readonly T[];
  limit: number;
  fn: (item: T) => Promise<R>;
}): Promise<R[]> {
  const results: R[] = [];
  const queue = items.entries();
  const worker = async (): Promise<void> => {
    for (const [index, item] of queue) {
      results[index] = await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const USAGE =
  'usage: skill-evaluator-gate.ts [-h] [--skills-dir SKILLS_DIR] [--out OUT] [--workers WORKERS]\n' +
  '                               [--policy POLICY] [--min-score MIN_SCORE] [--only SKILLS]';

const HELP = `${USAGE}

Run SkillEvaluator Tier 1 (no LLM) on every skill, or only on --only, and fail on any non-pass.

options:
  -h, --help            show this help message and exit
  --skills-dir SKILLS_DIR
  --out OUT
  --workers WORKERS
  --policy POLICY
  --min-score MIN_SCORE
  --only SKILLS         scan only these skill folders (names separated by spaces or commas);
                        an unknown name is an error`;

class UsageError extends Error {}

function toInt(flag: string, value: string): number {
  if (!/^\s*[+-]?\d+\s*$/.test(value)) {
    throw new UsageError(`argument ${flag}: invalid int value: '${value}'`);
  }
  return Number.parseInt(value, 10);
}

async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  let args;
  try {
    const { values } = parseArgs({
      args: argv,
      options: {
        help: { type: 'boolean', short: 'h' },
        'skills-dir': { type: 'string', default: 'skills' },
        out: { type: 'string', default: 'skill-evaluator-reports' },
        workers: { type: 'string', default: '4' },
        policy: { type: 'string', default: POLICY_PATH },
        'min-score': { type: 'string', default: String(MIN_SCORE) },
        only: { type: 'string' },
      },
      strict: true,
      allowPositionals: false,
    });
    if (values.help) {
      process.stdout.write(HELP + '\n');
      return 0;
    }
    args = {
      skillsDir: values['skills-dir'],
      out: values.out,
      workers: toInt('--workers', values.workers),
      policy: values.policy,
      minScore: toInt('--min-score', values['min-score']),
      only: values.only === undefined ? undefined : values.only.split(/[\s,]+/).filter(Boolean),
    };
  } catch (error) {
    console.error(
      `${USAGE}\nskill-evaluator-gate.ts: error: ${error instanceof Error ? error.message : String(error)}`
    );
    return 2;
  }

  if (!onPath('skillevaluator')) {
    console.error('skillevaluator is not on PATH; run scripts/install-skill-evaluator.sh');
    return 2;
  }
  let skills = discoverSkills(args.skillsDir);
  if (args.only !== undefined) {
    const known = new Set(skills.map((skill) => basename(skill)));
    const unknown = args.only.filter((name) => !known.has(name));
    if (unknown.length > 0 || args.only.length === 0) {
      console.error(
        `${USAGE}\nskill-evaluator-gate.ts: error: argument --only: ` +
          (unknown.length > 0
            ? `no skill named ${unknown.join(', ')} under ${args.skillsDir}`
            : 'no skill names given')
      );
      return 2;
    }
    skills = skills.filter((skill) => args.only?.includes(basename(skill)));
  }
  if (skills.length === 0) {
    console.error(`no skills found under ${args.skillsDir}`);
    return 2;
  }

  mkdirSync(args.out, { recursive: true });
  const stageDir = mkdtempSync(join(tmpdir(), 'skill-evaluator-stage-'));
  let outcomes: Outcome[];
  try {
    outcomes = await mapBounded({
      items: skills,
      limit: Math.max(1, args.workers),
      fn: (skill) =>
        checkSkill({
          skill,
          outRoot: args.out,
          stageRoot: stageDir,
          policy: args.policy,
          minScore: args.minScore,
        }),
    });
  } finally {
    rmSync(stageDir, { recursive: true, force: true });
  }

  const summary = renderSummary(outcomes);
  writeFileSync(join(args.out, 'summary.md'), summary, 'utf8');
  process.stdout.write(summary + '\n');
  const stepSummary = process.env['GITHUB_STEP_SUMMARY'];
  if (stepSummary) appendFileSync(stepSummary, `${summary}\n`, 'utf8');

  let failed = false;
  for (const outcome of outcomes) {
    for (const result of outcome.passes) {
      if (result.ok) continue;
      failed = true;
      process.stdout.write(
        `::error title=skill-evaluator::${outcome.skill} ${result.pass} pass failed\n`
      );
      const tail = splitLines(readFileSync(result.log, 'utf8')).slice(-60);
      process.stdout.write(`--- ${outcome.skill} / ${result.pass} (exit ${result.exit}) ---\n`);
      process.stdout.write(tail.join('\n') + '\n');
    }
  }
  return failed ? 1 : 0;
}

if (import.meta.main) {
  process.exitCode = await main();
}
