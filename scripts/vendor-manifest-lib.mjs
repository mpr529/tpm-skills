/**
 * Vendor-manifest helpers for skills that commit vendored npm artifacts.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function hashFileContents(text) {
  return createHash('sha256').update(text).digest('hex');
}

export function createVendorManifestApi(config) {
  const rebuildHint = `run ${config.rebuildCommand}`;

  /** @param {string} rootDir @param {Array<{ file: string, packages: string[], sha256: string }>} entries */
  function writeVendorManifest(rootDir, entries) {
    const manifest = {
      note: config.manifestNote,
      bundles: entries.sort((a, b) => a.file.localeCompare(b.file)),
    };
    writeFileSync(
      join(rootDir, 'vendor-manifest.json'),
      JSON.stringify(manifest, null, 2) + '\n',
      'utf8'
    );
  }

  /** @param {string} rootDir @param {Array<{ file: string, packages: string[], content: string }>} built */
  function updateVendorManifest(rootDir, built) {
    const path = join(rootDir, 'vendor-manifest.json');
    let existing = { bundles: [] };
    let text;
    try {
      text = readFileSync(path, 'utf8');
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
    if (text !== undefined) {
      try {
        existing = JSON.parse(text);
      } catch (err) {
        throw new Error(`${path} is not valid JSON — rebuild it with ${config.rebuildCommand}`, {
          cause: err,
        });
      }
    }
    const byFile = new Map((existing.bundles || []).map((entry) => [entry.file, entry]));
    for (const { file, packages, content } of built) {
      byFile.set(file, { file, packages, sha256: hashFileContents(content) });
    }
    writeVendorManifest(rootDir, [...byFile.values()]);
  }

  function readVendorManifest(rootDir) {
    const path = join(rootDir, 'vendor-manifest.json');
    let text;
    try {
      text = readFileSync(path, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') {
        throw new Error(`${path} is missing — ${rebuildHint}`, { cause: err });
      }
      throw err;
    }
    try {
      return JSON.parse(text);
    } catch (err) {
      throw new Error(`${path} is not valid JSON — rebuild it with ${config.rebuildCommand}`, {
        cause: err,
      });
    }
  }

  /** @param {string} rootDir @param {string[]} files */
  function assertVendorManifestMatches(rootDir, files) {
    const manifest = readVendorManifest(rootDir);
    const expected = new Map((manifest.bundles || []).map((entry) => [entry.file, entry.sha256]));
    for (const file of files) {
      const content = readFileSync(join(rootDir, file), 'utf8');
      const sha256 = hashFileContents(content);
      if (!expected.has(file)) {
        throw new Error(`${file} is missing from vendor-manifest.json — ${rebuildHint}`);
      }
      if (expected.get(file) !== sha256) {
        throw new Error(
          `${file} sha256 mismatch — rebuild and commit vendor-manifest.json (expected ${expected.get(file)}, got ${sha256})`
        );
      }
    }
  }

  return {
    writeVendorManifest,
    updateVendorManifest,
    readVendorManifest,
    assertVendorManifestMatches,
  };
}
