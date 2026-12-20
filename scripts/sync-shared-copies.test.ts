import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import { driftedCopies, type SharedFile, syncCopies } from './sync-shared-copies.ts';

const SCRIPT = join(import.meta.dirname, 'sync-shared-copies.ts');
const FILES: SharedFile[] = [
  { source: 'skills/a/scripts/x.ts', copies: ['skills/b/scripts/x.ts', 'skills/c/scripts/x.ts'] },
];

describe('sync-shared-copies', () => {
  let root: string;

  function put(rel: string, body: string): void {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'sync-copies-'));
    put('skills/a/scripts/x.ts', 'new\n');
    put('skills/b/scripts/x.ts', 'new\n');
    put('skills/c/scripts/x.ts', 'old\n');
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  test('reports each copy that differs from its source', () => {
    assert.deepEqual(driftedCopies(root, FILES), [
      { copy: 'skills/c/scripts/x.ts', source: 'skills/a/scripts/x.ts' },
    ]);
  });

  test('writes the source over drifted copies and leaves the source alone', () => {
    assert.deepEqual(syncCopies(root, FILES), ['skills/c/scripts/x.ts']);
    assert.equal(readFileSync(join(root, 'skills/c/scripts/x.ts'), 'utf8'), 'new\n');
    assert.equal(readFileSync(join(root, 'skills/a/scripts/x.ts'), 'utf8'), 'new\n');
    assert.deepEqual(driftedCopies(root, FILES), []);
  });

  test('--check passes on the repo and rejects unknown arguments', () => {
    const ok = spawnSync(process.execPath, [SCRIPT, '--check'], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stderr);
    const bad = spawnSync(process.execPath, [SCRIPT, '--force'], { encoding: 'utf8' });
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /unknown argument --force/);
  });
});
