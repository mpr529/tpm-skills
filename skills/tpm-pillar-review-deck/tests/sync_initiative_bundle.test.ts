/**
 * Tests for scripts/sync_initiative_bundle.ts: it copies a bundle from a tpm-utility-apps
 * checkout and says which digest to pin.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

const SCRIPT = new URL('../scripts/sync_initiative_bundle.ts', import.meta.url).pathname;
const VENDORED = new URL('../vendor/initiative.mjs', import.meta.url).pathname;

describe('sync_initiative_bundle', () => {
  test('refuses to run without a checkout, and without a bundle in it', () => {
    const none = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
    assert.equal(none.status, 2);
    assert.match(none.stderr, /Usage: node scripts\/sync_initiative_bundle\.ts/);
    const empty = spawnSync(process.execPath, [SCRIPT, mkdtempSync(join(tmpdir(), 'sync-'))], {
      encoding: 'utf8',
    });
    assert.equal(empty.status, 2);
    assert.match(empty.stderr, /No bundle at/);
  });

  test('copies the bundle over the vendored file and prints its digest', () => {
    const before = readFileSync(VENDORED);
    const mode = statSync(VENDORED).mode;
    try {
      const checkout = mkdtempSync(join(tmpdir(), 'sync-'));
      mkdirSync(join(checkout, 'apps/initiative-cli/bundle'), { recursive: true });
      // The bundle already vendored stands in for a newer one: copying it is a no-op on disk.
      writeFileSync(join(checkout, 'apps/initiative-cli/bundle/initiative.mjs'), before);
      writeFileSync(join(checkout, 'apps/initiative-cli/package.json'), '{"version":"1.0.0"}');
      const run = spawnSync(process.execPath, [SCRIPT, checkout], { encoding: 'utf8' });
      assert.equal(run.status, 0, run.stderr);
      const digest = createHash('sha256').update(before).digest('hex');
      assert.match(
        run.stdout,
        new RegExp(`Copied the bundle: initiative-cli \\d+\\.\\d+\\.\\d+, sha256 ${digest}`)
      );
      assert.deepEqual(readFileSync(VENDORED), before);
    } finally {
      writeFileSync(VENDORED, before);
      chmodSync(VENDORED, mode);
    }
  });
});
