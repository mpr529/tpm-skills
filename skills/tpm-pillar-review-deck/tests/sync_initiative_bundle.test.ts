/**
 * Tests for scripts/sync_initiative_bundle.ts: it copies a bundle from a tpm-utility-apps
 * checkout and says which digest to pin.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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

  test('copies the bundle to the target file and prints its digest', () => {
    const bundle = readFileSync(VENDORED);
    const checkout = mkdtempSync(join(tmpdir(), 'sync-'));
    mkdirSync(join(checkout, 'apps/initiative-cli/bundle'), { recursive: true });
    writeFileSync(join(checkout, 'apps/initiative-cli/bundle/initiative.mjs'), bundle);
    writeFileSync(join(checkout, 'apps/initiative-cli/package.json'), '{"version":"1.0.0"}');
    const target = join(checkout, 'copy.mjs');
    const run = spawnSync(process.execPath, [SCRIPT, checkout, target], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const digest = createHash('sha256').update(bundle).digest('hex');
    assert.match(
      run.stdout,
      new RegExp(`Copied the bundle: initiative-cli 1\\.0\\.0, sha256 ${digest}`)
    );
    assert.deepEqual(readFileSync(target), bundle);
  });

  test('leaves the target alone when the checkout has no package.json', () => {
    const checkout = mkdtempSync(join(tmpdir(), 'sync-'));
    mkdirSync(join(checkout, 'apps/initiative-cli/bundle'), { recursive: true });
    writeFileSync(join(checkout, 'apps/initiative-cli/bundle/initiative.mjs'), 'x');
    const target = join(checkout, 'copy.mjs');
    writeFileSync(target, 'keep');
    const run = spawnSync(process.execPath, [SCRIPT, checkout, target], { encoding: 'utf8' });
    assert.equal(run.status, 2);
    assert.match(run.stderr, /No version in .*package\.json/);
    assert.equal(readFileSync(target, 'utf8'), 'keep');
  });
});
