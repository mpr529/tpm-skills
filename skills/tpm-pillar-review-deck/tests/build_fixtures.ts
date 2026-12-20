import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import {
  hasFields,
  isArrayOf,
  isNumber,
  isRecord,
  isString,
  readJson,
} from '../../../scripts/test-json.ts';
import type { AskPlan } from '../scripts/deck_plans.ts';
import type {
  Ask,
  Board,
  Capability,
  DeckRequest,
  Effort,
  Group,
  KeyTopic,
  NotCommitted,
  Review,
  ThemeTextStyle,
} from '../scripts/review_schema.ts';
import { validate } from '../scripts/validate.ts';

export const SKILL = join(import.meta.dirname, '..');
export const EXAMPLE = join(SKILL, 'assets', 'example_review.json');
export const SCRIPT = join(SKILL, 'scripts', 'build_requests.ts');
export const GOLDEN = join(SKILL, 'tests', 'fixtures', 'golden');

/** The example review, which fills every optional block but the asks. */
type Example = Review & {
  key_topics: KeyTopic[];
  board: Board;
  solutions: Effort[];
  groups: Group[];
};
export type WithAsks = Example & { asks: { items: Ask[]; not_committed: NotCommitted[] } };

const isExample = (value: unknown): value is Example =>
  isRecord(value) &&
  Array.isArray(value['initiatives']) &&
  Array.isArray(value['key_topics']) &&
  isRecord(value['board']) &&
  Array.isArray(value['solutions']) &&
  Array.isArray(value['groups']);

export function example(): Example {
  return readJson(EXAMPLE, isExample, 'example review.json');
}

/** Item `i` of a list the test knows is long enough. */
export function at<T>(list: readonly T[] | null | undefined, i: number): T {
  const item = list?.[i];
  assert.ok(item !== undefined, `no item ${i}`);
  return item;
}

export function must<T>(value: T | null | undefined, what = 'value'): T {
  assert.ok(value !== undefined && value !== null, `missing ${what}`);
  return value;
}

export function tmpDir(t: TestContext, prefix = 'pillar-review-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Collects what `main` prints, for the length of the test. */
export function captureConsole(t: TestContext): string[] {
  const out: string[] = [];
  const push = (m: unknown) => {
    out.push(String(m));
  };
  t.mock.method(process.stdout, 'write', (m: unknown) => {
    out.push(String(m).replace(/\n$/, ''));
    return true;
  });
  t.mock.method(console, 'error', push);
  return out;
}

interface PlanJson {
  mode?: string;
  requiredRevisionId?: string;
  changes: { ref: string }[];
  batches: { file: string; label: string; requests: number }[];
  asks: AskPlan | null;
  preRead: { sendBy: string };
}

const isPlanJson = (value: unknown): value is PlanJson =>
  isRecord(value) &&
  isArrayOf(
    hasFields<{ file: string; label: string; requests: number }>({
      file: isString,
      label: isString,
      requests: isNumber,
    })
  )(value['batches']);

export function readPlan(dir: string): PlanJson {
  return readJson(join(dir, 'plan.json'), isPlanJson, 'plan.json');
}

type Kind = keyof DeckRequest;

/** The bodies of every request of one kind, in order. */
export function bodies<K extends Kind>(
  reqs: readonly DeckRequest[],
  kind: K
): NonNullable<DeckRequest[K]>[] {
  return reqs.flatMap((r) => {
    const body = r[kind];
    return body ? [body] : [];
  });
}

export function requests(
  deck: { batches: readonly { label: string; requests: DeckRequest[] }[] },
  label: string
) {
  return must(
    deck.batches.find((b) => b.label === label),
    label
  ).requests;
}

export function allRequests(deck: {
  batches: readonly { requests: DeckRequest[] }[];
}): DeckRequest[] {
  return deck.batches.flatMap((b) => b.requests);
}

export function insertedText({
  reqs,
  objectId,
  row,
}: {
  reqs: readonly DeckRequest[];
  objectId: string;
  row?: number;
}): string[] {
  return bodies(reqs, 'insertText')
    .filter((r) => r.objectId === objectId)
    .filter((r) => row === undefined || r.cellLocation?.rowIndex === row)
    .map((r) => r.text);
}

/** The text style a table batch sets on one cell. */
export function styleAt({
  reqs,
  row,
  col,
}: {
  reqs: readonly DeckRequest[];
  row: number;
  col: number;
}) {
  return must(
    bodies(reqs, 'updateTextStyle').find(
      (r) => r.cellLocation?.rowIndex === row && r.cellLocation.columnIndex === col
    ),
    `style on ${row},${col}`
  );
}

export function themeColor(style: ThemeTextStyle): string | undefined {
  return style.foregroundColor?.opaqueColor.themeColor;
}

export function columnWidths(reqs: readonly DeckRequest[]): number[] {
  return bodies(reqs, 'updateTableColumnProperties').map(
    (r) => r.tableColumnProperties.columnWidth.magnitude
  );
}

export function errorsFor(data: unknown): string {
  return validate(data).join('\n');
}

export function manyCaps(n: number, { firstName }: { firstName?: string } = {}): Capability[] {
  return Array.from({ length: n }, (_, i) => ({
    key: `TPMO-${2000 + i}`,
    name: firstName !== undefined && i === 0 ? firstName : `Capability ${i}`,
    status: 'Planned',
    health: 'on_track',
  }));
}

export function appendixListLineCounts(
  reqs: readonly DeckRequest[],
  objectIdPrefix: string
): number[] {
  return ['fc', 'ac', 'sc'].map(
    (suffix) =>
      at(insertedText({ reqs, objectId: `${objectIdPrefix}_${suffix}` }), 0).split('\n').length
  );
}
