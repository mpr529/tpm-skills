#!/usr/bin/env node
/**
 * Installs the packed tarball into a scratch project and checks how its `.ts` skill scripts run
 * from the installed layout. Node refuses to strip types under `node_modules`, so a script run in
 * place must fail with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`; a copy of the package
 * outside `node_modules`, which is how Cursor and the marketplace consume it, must run.
 *
 * Usage: node scripts/smoke-installed-package.ts <tarball.tgz>
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const NODE_MODULES_ERROR = 'ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING';
export const DEFAULT_SCRIPT = 'skills/tpm-sprint-review-slide/scripts/slides_requests.ts';
export const DEFAULT_USAGE = 'Usage: node scripts/slides_requests.ts';

const REPO_ROOT = join(import.meta.dirname, '..');

export interface SmokeOptions {
  tarball: string;
  packageName: string;
  script: string;
  usage: string;
}

interface Run {
  status: number | null;
  stderr: string;
}

function run({ command, args, cwd }: { command: string; args: string[]; cwd: string }): Run {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
  return { status: result.status, stderr: result.stderr };
}

function firstLine(text: string): string {
  return text.trim().replace(/\n[\s\S]*/, '');
}

/** Problems found with the installed package, empty when every check passes. */
export function smokeInstalledPackage(options: SmokeOptions): string[] {
  const { tarball, packageName, script, usage } = options;
  const errors: string[] = [];
  const scratch = mkdtempSync(join(tmpdir(), 'installed-package-'));
  try {
    writeFileSync(join(scratch, 'package.json'), '{"name":"scratch","private":true}\n');
    const install = run({
      command: 'npm',
      args: ['install', '--ignore-scripts', '--no-audit', '--no-fund', tarball],
      cwd: scratch,
    });
    if (install.status !== 0) {
      return [`npm install ${tarball} failed: ${firstLine(install.stderr)}`];
    }
    const installed = join(scratch, 'node_modules', ...packageName.split('/'));

    const inPlace = run({
      command: process.execPath,
      args: [join(installed, script)],
      cwd: scratch,
    });
    if (!inPlace.stderr.includes(NODE_MODULES_ERROR)) {
      errors.push(
        `running ${script} from node_modules did not fail with ${NODE_MODULES_ERROR}; ` +
          'Node may now strip types there, so the docs and this check can change. ' +
          `Exit ${inPlace.status}: ${firstLine(inPlace.stderr)}`
      );
    }

    const copy = join(scratch, 'copy');
    cpSync(installed, copy, { recursive: true });
    const copied = run({ command: process.execPath, args: [join(copy, script)], cwd: scratch });
    if (!copied.stderr.includes(usage)) {
      errors.push(
        `running ${script} from a copy outside node_modules did not print "${usage}". ` +
          `Exit ${copied.status}: ${firstLine(copied.stderr)}`
      );
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return errors;
}

export function main(argv: string[]): number {
  const [tarball, ...extra] = argv;
  if (!tarball || extra.length > 0) {
    console.error('usage: node scripts/smoke-installed-package.ts <tarball.tgz>');
    return 2;
  }
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
    name: string;
  };
  const errors = smokeInstalledPackage({
    tarball: resolve(tarball),
    packageName: pkg.name,
    script: DEFAULT_SCRIPT,
    usage: DEFAULT_USAGE,
  });
  for (const error of errors) console.error(`ERROR: ${error}`);
  if (errors.length === 0) {
    console.log(`${tarball}: ${DEFAULT_SCRIPT} runs from a copy outside node_modules.`);
  }
  return errors.length === 0 ? 0 : 1;
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}
