import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  hasFields,
  isArrayOf,
  isNumber,
  isRecord,
  isRecordOf,
  isString,
  optional,
  parseJson,
  readJson,
} from './test-json.ts';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const SHARED_HELPERS = ['test-json.ts', 'assert-defined.ts'];

/** Every `skills/<name>/tests/<helper>` that exists, so a copy added later is held to the original. */
function copiesOf(helper: string): string[] {
  return readdirSync(join(ROOT, 'skills'))
    .filter((skill) => existsSync(join(ROOT, 'skills', skill, 'tests', helper)))
    .sort();
}

const isNamed = hasFields<{ name: string; count: number; note?: string }>({
  name: isString,
  count: isNumber,
  note: optional(isString),
});

describe('test-json', () => {
  test('parseJson returns a value that passes its guard', () => {
    assert.deepEqual(parseJson('{"name":"a","count":2}', isNamed, 'sample'), {
      name: 'a',
      count: 2,
    });
  });

  test('parseJson names what it read when the text is not JSON', () => {
    assert.throws(() => parseJson('{nope', isNamed, 'sample.json'), /sample\.json: not valid JSON/);
  });

  test('parseJson names what it read when the shape is wrong', () => {
    assert.throws(
      () => parseJson('{"name":"a","count":"2"}', isNamed, 'sample.json'),
      /sample\.json: JSON does not have the expected shape/
    );
    assert.throws(() => parseJson('[]', isNamed, 'sample.json'), /expected shape/);
  });

  test('readJson reads a file and defaults the name to its path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'test-json-'));
    try {
      const file = join(dir, 'a.json');
      writeFileSync(file, '["x","y"]');
      assert.deepEqual(readJson(file, isArrayOf(isString)), ['x', 'y']);
      assert.throws(
        () => readJson(file, isRecord),
        (error: unknown) => error instanceof Error && error.message.includes(file)
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('combinators reject the wrong kind of value', () => {
    assert.equal(isRecord([]), false);
    assert.equal(isRecord(null), false);
    assert.equal(isArrayOf(isNumber)([1, '2']), false);
    assert.equal(isRecordOf(isNumber)({ a: 1, b: 'x' }), false);
    assert.equal(isRecordOf(isNumber)({ a: 1, b: 2 }), true);
    assert.equal(optional(isString)(undefined), true);
    assert.equal(optional(isString)(3), false);
  });
});

describe('skill copies of the shared test helpers (ShippedCopyTests)', () => {
  for (const helper of SHARED_HELPERS) {
    const source = readFileSync(join(ROOT, 'scripts', helper), 'utf8');
    const copies = copiesOf(helper);
    test(`${helper} has at least one skill copy`, () => {
      assert.ok(copies.length > 0, `no skill ships tests/${helper}`);
    });
    for (const skill of copies) {
      test(`${skill}/tests/${helper} is identical to scripts/${helper}`, () => {
        assert.equal(readFileSync(join(ROOT, 'skills', skill, 'tests', helper), 'utf8'), source);
      });
    }
  }
});
