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
  const pkg = JSON.parse(
    readFileSync(join(source, 'apps/initiative-cli/package.json'), 'utf8')
  ) as { version: string };
  const to =
    argv[1] ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'initiative.mjs');
  copyFileSync(from, to);
  const digest = createHash('sha256').update(readFileSync(to)).digest('hex');
  process.stdout.write(`Copied the bundle: initiative-cli ${pkg.version}, sha256 ${digest}\n`);
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
