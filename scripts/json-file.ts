import { readFileSync } from 'node:fs';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The parsed JSON of a file, still `unknown`: callers narrow it where they read it. */
export function readJsonFile(path: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  return parsed;
}

/** The value at `keys` under `root`, or `undefined` when any step is missing or not an object. */
export function valueAt(root: unknown, ...keys: string[]): unknown {
  const [key, ...rest] = keys;
  if (key === undefined) return root;
  if (!isRecord(root)) return undefined;
  const entry = Object.entries(root).find(([name]) => name === key);
  return entry === undefined ? undefined : valueAt(entry[1], ...rest);
}

/** The string at `keys` under `root`, or `undefined` when it is absent or not a string. */
export function stringAt(root: unknown, ...keys: string[]): string | undefined {
  const value = valueAt(root, ...keys);
  return typeof value === 'string' ? value : undefined;
}

/** The `version` string of a `package.json`. Throws when the file does not declare one. */
export function readPackageVersion(packageJsonPath: string): string {
  const version = stringAt(readJsonFile(packageJsonPath), 'version');
  if (version === undefined) throw new Error(`${packageJsonPath} has no string "version"`);
  return version;
}
