#!/usr/bin/env node
/**
 * CI/local format gate: run Oxfmt, then fail if the tree changed (gha-ts checks.yaml pattern).
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  return result.status ?? 1;
}

const formatStatus = run('pnpm', ['run', 'format']);
if (formatStatus !== 0) {
  process.exit(formatStatus);
}

const diffStatus = run('git', ['diff', '--quiet', '--', '.', ':(exclude)**pnpm-lock.yaml']);
if (diffStatus === 0) {
  console.log('Oxfmt: all tracked file types are formatted.');
  process.exit(0);
}

const banner = '='.repeat(72);
console.error(`\n${banner}`);
console.error('OXFMT CHECK FAILED');
console.error(banner);
console.error('');
console.error('`pnpm run format` would change tracked files. Fix from the repository root:');
console.error('');
console.error('  pnpm run format');
console.error('');
console.error('Then stage, commit, and push the formatted files.');
console.error('');
run('git', ['--no-pager', 'diff', '--', '.', ':(exclude)**pnpm-lock.yaml']);
console.error('');
console.error(banner);
console.error('');
process.exit(1);
