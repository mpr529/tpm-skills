import assert from 'node:assert/strict';

/** A value a test has already established is there; fails the test, rather than a later line, if not. */
export function defined<T>(value: T | null | undefined): T {
  assert.ok(value !== null && value !== undefined, 'expected a defined value');
  return value;
}
