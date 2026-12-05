import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * Typed JSON reads for tests. The text is parsed as `unknown`, checked by a guard the test supplies,
 * and a mismatch fails the test with the name of the thing that was read, not a later TypeError.
 * Skills carry an identical copy in `tests/test-json.ts`; `scripts/test-json.test.ts` keeps them equal.
 */

export type Guard<T> = (value: unknown) => value is T;

export const isRecord: Guard<Record<string, unknown>> = (value): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isString: Guard<string> = (value): value is string => typeof value === 'string';

export const isNumber: Guard<number> = (value): value is number => typeof value === 'number';

export const isBoolean: Guard<boolean> = (value): value is boolean => typeof value === 'boolean';

export const isUnknown: Guard<unknown> = (_value): _value is unknown => true;

export function isArrayOf<T>(item: Guard<T>): Guard<T[]> {
  return (value): value is T[] => Array.isArray(value) && value.every((entry) => item(entry));
}

export function isRecordOf<T>(item: Guard<T>): Guard<Record<string, T>> {
  return (value): value is Record<string, T> =>
    isRecord(value) && Object.values(value).every((entry) => item(entry));
}

export function optional<T>(guard: Guard<T>): Guard<T | undefined> {
  return (value): value is T | undefined => value === undefined || guard(value);
}

type Fields<T> = { [K in keyof T]: Guard<T[K]> };

/** An object whose listed fields each pass their guard. Every required field must be listed; optional ones may be left out and go unchecked. */
export function hasFields<T extends object>(fields: Fields<T>): Guard<T> {
  const checks: [string, Guard<unknown>][] = Object.entries(fields);
  return (value): value is T =>
    isRecord(value) && checks.every(([key, guard]) => guard(value[key]));
}

export function parseJson<T>(text: string, guard: Guard<T>, what: string): T {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    assert.fail(
      `${what}: not valid JSON (${error instanceof Error ? error.message : String(error)})`
    );
  }
  assert.ok(guard(parsed), `${what}: JSON does not have the expected shape`);
  return parsed;
}

export function readJson<T>(file: string, guard: Guard<T>, what: string = file): T {
  return parseJson(readFileSync(file, 'utf8'), guard, what);
}
