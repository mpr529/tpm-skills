/**
 * Vendor-manifest helpers for skills that commit vendored npm artifacts.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

function hashFileContents(data) {
  return createHash('sha256').update(data).digest('hex');
}

function listFilesRecursive(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      files.push(...listFilesRecursive(path));
      continue;
    }
    files.push(path);
  }
  return files;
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
  function replaceVendorManifest(rootDir, built) {
    writeVendorManifest(
      rootDir,
      built.map(({ file, packages, content }) => ({
        file,
        packages,
        sha256: hashFileContents(content),
      }))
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

  /**
   * @param {string} rootDir
   * @param {{ vendorRoot?: string }} [options]
   */
  function assertVendorManifestMatches(rootDir, options = {}) {
    const vendorRootRel = options.vendorRoot ?? 'references/vendor';
    const manifest = readVendorManifest(rootDir);
    const bundles = manifest.bundles || [];

    if (bundles.length === 0) {
      throw new Error(`vendor-manifest.json has no bundles — ${rebuildHint}`);
    }

    const listedAbsPaths = new Set();
    for (const entry of bundles) {
      const filePath = join(rootDir, entry.file);
      listedAbsPaths.add(resolve(filePath));

      let content;
      try {
        content = readFileSync(filePath);
      } catch (err) {
        if (err.code === 'ENOENT') {
          throw new Error(
            `${entry.file} is listed in vendor-manifest.json but missing on disk — ${rebuildHint}`,
            { cause: err }
          );
        }
        throw err;
      }

      const sha256 = hashFileContents(content);
      if (sha256 !== entry.sha256) {
        throw new Error(
          `${entry.file} sha256 mismatch — rebuild and commit vendor-manifest.json (expected ${entry.sha256}, got ${sha256})`
        );
      }
    }

    const vendorAbs = join(rootDir, vendorRootRel);
    if (!existsSync(vendorAbs)) {
      return;
    }

    for (const absPath of listFilesRecursive(vendorAbs)) {
      if (!listedAbsPaths.has(resolve(absPath))) {
        const rel = relative(rootDir, absPath);
        throw new Error(`${rel} is not listed in vendor-manifest.json — ${rebuildHint}`);
      }
    }
  }

  return {
    writeVendorManifest,
    replaceVendorManifest,
    updateVendorManifest,
    readVendorManifest,
    assertVendorManifestMatches,
  };
}
