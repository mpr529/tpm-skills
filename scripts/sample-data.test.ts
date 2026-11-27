/**
 * Skills, templates, and tests use invented people, not real employee addresses.
 *
 * Code that checks the Workiva domain still needs `@workiva.com`, so the rule targets a dotted
 * `first.last` local part on a corporate domain; role addresses such as `owner@` stay allowed.
 * Names without an email are checked in review (REVIEW.md).
 */
import assert from 'node:assert/strict';
import { globSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import test from 'node:test';

import { repoRoot as root } from './docs-lib.ts';

const SAMPLE_DATA_GLOBS = [
  'skills/**/*',
  'templates/**/*',
  'scripts/**/*.test.ts',
  'scripts/test_*.py',
  '.github/scripts/test_*.py',
];
const SAMPLE_DATA_SUFFIXES = new Set([
  '.md',
  '.py',
  '.js',
  '.mjs',
  '.ts',
  '.json',
  '.yaml',
  '.yml',
  '.html',
  '.txt',
]);
const CORPORATE_DOMAIN = /^(workiva|webfilings)\.com$/i;
const FICTIONAL_LOCAL_PARTS = new Set(['jane.doe', 'john.doe', 'first.last', 'someone.else']);
const SAMPLE_DATA_IGNORE = 'sample-data-ignore:';
const EMAIL = /([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

/** Person-shaped corporate addresses on one line, unless the line opts out. */
function personAddresses(line: string): string[] {
  if (line.includes(SAMPLE_DATA_IGNORE)) return [];
  return [...line.matchAll(EMAIL)]
    .filter(([, local = '', domain = '']) => {
      return (
        CORPORATE_DOMAIN.test(domain) &&
        local.includes('.') &&
        !FICTIONAL_LOCAL_PARTS.has(local.toLowerCase())
      );
    })
    .map(([address]) => address);
}

function sampleDataFiles(): string[] {
  const files = new Set(
    SAMPLE_DATA_GLOBS.flatMap((pattern) =>
      globSync(pattern, {
        cwd: root,
        exclude: (path) => /(^|\/)node_modules$/.test(String(path)),
      })
    )
  );
  return [...files]
    .filter((file) => !file.split('/').includes('vendor'))
    .filter((file) => SAMPLE_DATA_SUFFIXES.has(extname(file)))
    .filter((file) => statSync(join(root, file)).isFile())
    .sort();
}

test('person addresses', () => {
  const corp = ['work', 'iva.com'].join('');
  assert.deepEqual(personAddresses(`pat.lee@${corp}`), [`pat.lee@${corp}`]);
  assert.deepEqual(personAddresses(`owner@${corp}`), []);
  assert.deepEqual(personAddresses(`jane.doe@${corp}`), []);
  assert.deepEqual(personAddresses('pat.lee@example.com'), []);
  assert.deepEqual(personAddresses(`pat.lee@${corp}  # ${SAMPLE_DATA_IGNORE} reason`), []);
});

test('no real employee addresses', () => {
  const files = sampleDataFiles();
  assert.ok(files.includes('scripts/sample-data.test.ts'), 'the scan covers scripts/*.test.ts');
  const problems = files.flatMap((file) =>
    readFileSync(join(root, file), 'utf8')
      .split('\n')
      .flatMap((line, index) =>
        personAddresses(line).map((address) => `${file}:${index + 1}: ${address}`)
      )
  );
  assert.deepEqual(
    problems,
    [],
    'use an invented name on example.com, a role address such as owner@, ' +
      `or add "${SAMPLE_DATA_IGNORE} <reason>" to the line`
  );
});
