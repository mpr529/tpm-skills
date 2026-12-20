#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface SharedFile {
  /** The one copy to edit, relative to the repo root. */
  source: string;
  /** Every other skill that ships the same file, at the same path inside the skill. */
  copies: readonly string[];
}

/**
 * Files more than one skill ships. A skill never reads another skill's files at run time, so each
 * one keeps its own copy; edit the source and run `pnpm run sync:copies` to write it over the rest.
 */
export const SHARED_FILES: readonly SharedFile[] = [
  ...shared(
    'tpm-initiative-report',
    ['scripts/slides_api.ts', 'tests/slides_api.test.ts'],
    ['tpm-initiative-review-deck', 'tpm-pillar-review-deck', 'tpm-sprint-review-slide']
  ),
  ...shared(
    'tpm-initiative-report',
    ['scripts/verify_slide.ts'],
    ['tpm-initiative-review-deck', 'tpm-sprint-review-slide']
  ),
  ...shared(
    'tpm-initiative-report',
    ['scripts/compact_requests.ts', 'scripts/check_order.ts'],
    ['tpm-initiative-review-deck']
  ),
  ...shared(
    'tpm-heads-up-read',
    ['scripts/sheet_rows.ts', 'tests/sheet_rows.test.ts'],
    ['tpm-heads-up-onboarding', 'tpm-heads-up-write']
  ),
];

function shared(
  sourceSkill: string,
  files: readonly string[],
  copySkills: readonly string[]
): SharedFile[] {
  return files.map((file) => ({
    source: `skills/${sourceSkill}/${file}`,
    copies: copySkills.map((skill) => `skills/${skill}/${file}`),
  }));
}

/** Copies whose bytes differ from their source, as `copy` and the `source` to take instead. */
export function driftedCopies(
  root: string,
  files: readonly SharedFile[] = SHARED_FILES
): { copy: string; source: string }[] {
  return files.flatMap(({ source, copies }) => {
    const body = readFileSync(join(root, source));
    return copies
      .filter((copy) => !readFileSync(join(root, copy)).equals(body))
      .map((copy) => ({ copy, source }));
  });
}

/** Writes each drifted copy from its source and returns the copies it wrote. */
export function syncCopies(root: string, files: readonly SharedFile[] = SHARED_FILES): string[] {
  const drifted = driftedCopies(root, files);
  for (const { copy, source } of drifted) {
    writeFileSync(join(root, copy), readFileSync(join(root, source)));
  }
  return drifted.map(({ copy }) => copy);
}

function main(argv: readonly string[]): number {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const check = argv.includes('--check');
  const unknown = argv.filter((arg) => arg !== '--check' && arg !== '--');
  if (unknown.length) {
    console.error(`sync:copies: unknown argument ${unknown.join(' ')}`);
    console.error('usage: pnpm run sync:copies [-- --check]');
    return 2;
  }
  if (check) {
    const drifted = driftedCopies(root);
    for (const { copy, source } of drifted) {
      console.error(
        `${copy} differs from ${source}: edit the source, then run pnpm run sync:copies`
      );
    }
    return drifted.length ? 1 : 0;
  }
  const written = syncCopies(root);
  for (const copy of written) console.log(`wrote ${copy}`);
  if (written.length) {
    console.log(
      'Bump each skill whose copy changed (pnpm run bump:skill), then run pnpm validate:skills.'
    );
  }
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
