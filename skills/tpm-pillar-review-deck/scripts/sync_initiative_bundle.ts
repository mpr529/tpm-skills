#!/usr/bin/env node
/**
 * Copies the single-file `initiative` CLI from a tpm-utility-apps checkout into this skill.
 *
 *   node scripts/sync_initiative_bundle.ts <path to tpm-utility-apps> [target file]
 *
 * The target defaults to the vendored file; the test passes a temporary one.
 *
 * The skill runs its own copy (`vendor/initiative.mjs`), so a change in tpm-utility-apps never
 * reaches a TPM until a tpm-skills PR replaces the file. After copying, update the version in
 * `references/data_sources.md` ("Vendored CLI version") and bump the skill; a test fails until
 * the two agree.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

function readVersion(path: string): string | undefined {
  try {
    const pkg: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const version = isRecord(pkg) ? pkg['version'] : undefined;
    return typeof version === 'string' && version ? version : undefined;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function main(argv: string[]): number {
  const source = argv[0];
  if (!source) {
    console.error(
      'Usage: node scripts/sync_initiative_bundle.ts <path to tpm-utility-apps> [target file]'
    );
    return 2;
  }
  const from = join(source, 'apps/initiative-cli/bundle/initiative.mjs');
  if (!existsSync(from)) {
    console.error(
      `No bundle at ${from}. Check out the branch that has apps/initiative-cli/bundle.`
    );
    return 2;
  }
  const version = readVersion(join(source, 'apps/initiative-cli/package.json'));
  if (!version) {
    console.error(`No version in ${join(source, 'apps/initiative-cli/package.json')}.`);
    return 2;
  }
  const to =
    argv[1] ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'initiative.mjs');
  copyFileSync(from, to);
  const digest = createHash('sha256').update(readFileSync(to)).digest('hex');
  process.stdout.write(`Copied the bundle: initiative-cli ${version}, sha256 ${digest}\n`);
  process.stdout.write(
    `Record the commit this came from next to the digest: git -C ${source} rev-parse HEAD ` +
      '(vendor only from a clean checkout of master).\n'
  );
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
