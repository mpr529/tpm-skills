/**
 * Copies the single-file `initiative` CLI from a tpm-utility-apps checkout into this skill.
 *
 *   node scripts/sync_initiative_bundle.ts <path to tpm-utility-apps>
 *
 * The skill runs its own copy (`vendor/initiative.mjs`), so a change in tpm-utility-apps never
 * reaches a TPM until a tpm-skills PR replaces the file. After copying, update the version in
 * `references/data_sources.md` ("Vendored CLI version") and bump the skill; a test fails until
 * the two agree.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = process.argv[2];
if (!source) {
  console.error('Usage: node scripts/sync_initiative_bundle.ts <path to tpm-utility-apps>');
  process.exit(2);
}
const from = join(source, 'apps/initiative-cli/bundle/initiative.mjs');
if (!existsSync(from)) {
  console.error(`No bundle at ${from}. Check out the branch that has apps/initiative-cli/bundle.`);
  process.exit(2);
}
const to = join(dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'initiative.mjs');
copyFileSync(from, to);
const version = spawnSync(process.execPath, [to, '--version'], { encoding: 'utf8' });
const digest = createHash('sha256').update(readFileSync(to)).digest('hex');
process.stdout.write(`Copied the bundle: ${version.stdout.trim()}, sha256 ${digest}\n`);
