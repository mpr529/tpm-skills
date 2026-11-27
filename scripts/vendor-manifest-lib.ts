import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { isRecord } from './json-file.ts';

export interface ManifestEntry {
  file: string;
  packages: string[];
  sha256: string;
}

export interface VendorManifest {
  note?: string;
  bundles?: ManifestEntry[];
}

export interface BuiltFile {
  file: string;
  packages: string[];
  content: string | Uint8Array;
}

export interface VendorManifestConfig {
  manifestNote: string;
  rebuildCommand: string;
}

function hashFileContents(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

function isMissingFile(err: unknown): boolean {
  return err instanceof Error && 'code' in err && err.code === 'ENOENT';
}

function isManifestEntry(value: unknown): value is ManifestEntry {
  return (
    isRecord(value) &&
    typeof value['file'] === 'string' &&
    typeof value['sha256'] === 'string' &&
    Array.isArray(value['packages']) &&
    value['packages'].every((pkg) => typeof pkg === 'string')
  );
}

/** Reads manifest JSON text into a `VendorManifest`; throws when it is not JSON or not that shape. */
function parseVendorManifest(text: string): VendorManifest {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) throw new TypeError('manifest is not a JSON object');
  const manifest: VendorManifest = {};
  const note = parsed['note'];
  if (typeof note === 'string') manifest.note = note;
  const bundles = parsed['bundles'];
  if (bundles !== undefined) {
    if (!Array.isArray(bundles) || !bundles.every(isManifestEntry)) {
      throw new TypeError('manifest bundles must be a list of { file, packages, sha256 }');
    }
    manifest.bundles = bundles;
  }
  return manifest;
}

function listFilesRecursive(dir: string): string[] {
  const files: string[] = [];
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

export function createVendorManifestApi(config: VendorManifestConfig) {
  const rebuildHint = `run ${config.rebuildCommand}`;

  function writeVendorManifest(rootDir: string, entries: ManifestEntry[]): void {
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

  function replaceVendorManifest(rootDir: string, built: BuiltFile[]): void {
    writeVendorManifest(
      rootDir,
      built.map(({ file, packages, content }) => ({
        file,
        packages,
        sha256: hashFileContents(content),
      }))
    );
  }

  function updateVendorManifest(rootDir: string, built: BuiltFile[]): void {
    const path = join(rootDir, 'vendor-manifest.json');
    let existing: VendorManifest = { bundles: [] };
    let text: string | undefined;
    try {
      text = readFileSync(path, 'utf8');
    } catch (err) {
      if (!isMissingFile(err)) throw err;
    }
    if (text !== undefined) {
      try {
        existing = parseVendorManifest(text);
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

  function readVendorManifest(rootDir: string): VendorManifest {
    const path = join(rootDir, 'vendor-manifest.json');
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch (err) {
      if (isMissingFile(err)) {
        throw new Error(`${path} is missing — ${rebuildHint}`, { cause: err });
      }
      throw err;
    }
    try {
      return parseVendorManifest(text);
    } catch (err) {
      throw new Error(`${path} is not valid JSON — rebuild it with ${config.rebuildCommand}`, {
        cause: err,
      });
    }
  }

  function assertVendorManifestMatches(
    rootDir: string,
    options: { vendorRoot?: string } = {}
  ): void {
    const vendorRootRel = options.vendorRoot ?? 'references/vendor';
    const manifest = readVendorManifest(rootDir);
    const bundles = manifest.bundles || [];

    if (bundles.length === 0) {
      throw new Error(`vendor-manifest.json has no bundles — ${rebuildHint}`);
    }

    const listedAbsPaths = new Set<string>();
    for (const entry of bundles) {
      const filePath = join(rootDir, entry.file);
      listedAbsPaths.add(resolve(filePath));

      let content: Buffer;
      try {
        content = readFileSync(filePath);
      } catch (err) {
        if (isMissingFile(err)) {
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
