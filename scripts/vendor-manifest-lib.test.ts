import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { hasFields, isArrayOf, isString, optional, readJson } from './test-json.ts';

import { createVendorManifestApi, type VendorManifest } from './vendor-manifest-lib.ts';

const rebuildCommand = 'pnpm run vendor:example';

function makeApi() {
  return createVendorManifestApi({
    manifestNote: 'test manifest',
    rebuildCommand,
  });
}

function tempSkillRoot(): string {
  return mkdtempSync(join(tmpdir(), 'vendor-manifest-'));
}

test('replaceVendorManifest writes bundles and readVendorManifest round-trips', () => {
  const root = tempSkillRoot();
  const api = makeApi();

  api.replaceVendorManifest(root, [
    {
      file: 'references/vendor/example/a.js',
      packages: ['example@1.0.0'],
      content: 'console.log("a");\n',
    },
  ]);

  const manifest = api.readVendorManifest(root);
  assert.equal(manifest.bundles?.length, 1);
  assert.equal(manifest.bundles?.[0]?.file, 'references/vendor/example/a.js');
  assert.match(manifest.bundles?.[0]?.sha256 ?? '', /^[a-f0-9]{64}$/);

  rmSync(root, { recursive: true, force: true });
});

test('assertVendorManifestMatches passes when manifest and vendor tree match', () => {
  const root = tempSkillRoot();
  const api = makeApi();
  const content = 'bundle bytes\n';
  const vendorFile = 'references/vendor/example/a.js';

  mkdirSync(join(root, 'references/vendor/example'), { recursive: true });
  writeFileSync(join(root, vendorFile), content, 'utf8');
  api.replaceVendorManifest(root, [{ file: vendorFile, packages: ['example@1.0.0'], content }]);

  api.assertVendorManifestMatches(root, { vendorRoot: 'references/vendor' });

  rmSync(root, { recursive: true, force: true });
});

test('assertVendorManifestMatches fails on sha256 mismatch', () => {
  const root = tempSkillRoot();
  const api = makeApi();
  const vendorFile = 'references/vendor/example/a.js';

  mkdirSync(join(root, 'references/vendor/example'), { recursive: true });
  writeFileSync(join(root, vendorFile), 'stale bytes\n', 'utf8');
  api.replaceVendorManifest(root, [
    { file: vendorFile, packages: ['example@1.0.0'], content: 'fresh bytes\n' },
  ]);

  assert.throws(
    () => api.assertVendorManifestMatches(root, { vendorRoot: 'references/vendor' }),
    /sha256 mismatch/
  );

  rmSync(root, { recursive: true, force: true });
});

test('assertVendorManifestMatches fails when a manifest entry is missing on disk', () => {
  const root = tempSkillRoot();
  const api = makeApi();
  const vendorFile = 'references/vendor/example/a.js';

  api.replaceVendorManifest(root, [
    { file: vendorFile, packages: ['example@1.0.0'], content: 'bundle bytes\n' },
  ]);

  assert.throws(
    () => api.assertVendorManifestMatches(root, { vendorRoot: 'references/vendor' }),
    /missing on disk/
  );

  rmSync(root, { recursive: true, force: true });
});

test('assertVendorManifestMatches fails on unexpected files under vendor root', () => {
  const root = tempSkillRoot();
  const api = makeApi();
  const vendorFile = 'references/vendor/example/a.js';

  mkdirSync(join(root, 'references/vendor/example'), { recursive: true });
  writeFileSync(join(root, vendorFile), 'bundle bytes\n', 'utf8');
  writeFileSync(join(root, 'references/vendor/example/extra.js'), 'extra\n', 'utf8');
  api.replaceVendorManifest(root, [
    { file: vendorFile, packages: ['example@1.0.0'], content: 'bundle bytes\n' },
  ]);

  assert.throws(
    () => api.assertVendorManifestMatches(root, { vendorRoot: 'references/vendor' }),
    /not listed in vendor-manifest.json/
  );

  rmSync(root, { recursive: true, force: true });
});

test('readVendorManifest fails on missing manifest with rebuild hint', () => {
  const root = tempSkillRoot();
  const api = makeApi();

  assert.throws(() => api.readVendorManifest(root), /missing — run pnpm run vendor:example/);

  rmSync(root, { recursive: true, force: true });
});

test('readVendorManifest fails on invalid JSON', () => {
  const root = tempSkillRoot();
  const api = makeApi();

  writeFileSync(join(root, 'vendor-manifest.json'), '{not json', 'utf8');

  assert.throws(() => api.readVendorManifest(root), /not valid JSON/);

  rmSync(root, { recursive: true, force: true });
});

test('readVendorManifest fails when bundles are not { file, packages, sha256 } entries', () => {
  const root = tempSkillRoot();
  const api = makeApi();

  writeFileSync(join(root, 'vendor-manifest.json'), '{"bundles": [{"file": 3}]}', 'utf8');

  assert.throws(() => api.readVendorManifest(root), /rebuild it with pnpm run vendor:example/);

  rmSync(root, { recursive: true, force: true });
});

test('replaceVendorManifest drops stale bundle entries from prior manifests', () => {
  const root = tempSkillRoot();
  const api = makeApi();
  const firstFile = 'references/vendor/example/a.js';
  const secondFile = 'references/vendor/example/b.js';

  mkdirSync(join(root, 'references/vendor/example'), { recursive: true });
  writeFileSync(join(root, firstFile), 'a\n', 'utf8');
  writeFileSync(join(root, secondFile), 'b\n', 'utf8');

  api.replaceVendorManifest(root, [
    { file: firstFile, packages: ['example@1.0.0'], content: 'a\n' },
    { file: secondFile, packages: ['example@1.0.0'], content: 'b\n' },
  ]);
  api.replaceVendorManifest(root, [
    { file: firstFile, packages: ['example@1.0.0'], content: 'a\n' },
  ]);

  const manifest = readJson(
    join(root, 'vendor-manifest.json'),
    hasFields<VendorManifest>({
      note: optional(isString),
      bundles: optional(
        isArrayOf(
          hasFields<NonNullable<VendorManifest['bundles']>[number]>({
            file: isString,
            packages: isArrayOf(isString),
            sha256: isString,
          })
        )
      ),
    }),
    'vendor-manifest.json'
  );
  assert.deepEqual(
    manifest.bundles?.map((entry) => entry.file),
    [firstFile]
  );

  rmSync(root, { recursive: true, force: true });
});
