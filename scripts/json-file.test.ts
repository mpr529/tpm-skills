import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { isRecord, readJsonFile, readPackageVersion, stringAt, valueAt } from './json-file.ts';

describe('json-file', () => {
  let tmp = '';
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'json-file-'));
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  test('isRecord accepts plain objects only', () => {
    assert.equal(isRecord({}), true);
    assert.equal(isRecord([]), false);
    assert.equal(isRecord(null), false);
    assert.equal(isRecord('x'), false);
  });

  test('valueAt walks own keys and stops at a non-object', () => {
    const root = { a: { b: { c: 1 } }, s: 'text' };
    assert.equal(valueAt(root, 'a', 'b', 'c'), 1);
    assert.equal(valueAt(root, 'a', 'x', 'c'), undefined);
    assert.equal(valueAt(root, 's', 'length'), undefined);
    assert.equal(valueAt(root, 'toString'), undefined);
    assert.equal(valueAt(null, 'a'), undefined);
  });

  test('stringAt returns strings only', () => {
    assert.equal(stringAt({ a: { b: '1.2.3' } }, 'a', 'b'), '1.2.3');
    assert.equal(stringAt({ a: 1 }, 'a'), undefined);
  });

  test('readJsonFile parses and readPackageVersion reads the version', () => {
    const path = join(tmp, 'package.json');
    writeFileSync(path, '{"version": "4.5.6"}');
    assert.deepEqual(readJsonFile(path), { version: '4.5.6' });
    assert.equal(readPackageVersion(path), '4.5.6');
  });

  test('readPackageVersion throws when the version is missing or not a string', () => {
    const path = join(tmp, 'package.json');
    writeFileSync(path, '{"version": 3}');
    assert.throws(() => readPackageVersion(path), /no string "version"/);
  });
});
