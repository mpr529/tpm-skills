// verify_slide.ts compares a slide read back from Google Slides with the batch that built it.
// The pages here are made from the example slide's batch in the shape the Google Slides MCP returns
// for `read_slide_page` with the field mask in slides_flow.md: the page under `content`, empty
// objects where a paragraph marker was masked out, every paragraph ending in "\n", and text split
// into several runs where a link or style starts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import type { TestContext } from 'node:test';

import { isArrayOf, isRecord, readJson } from '../../../scripts/test-json.ts';
import type { SlidesRequest } from '../scripts/slides_api.ts';
import * as sr from '../scripts/slides_requests.ts';
import { actualFrom, compare, expectedFrom, findPage } from '../scripts/verify_slide.ts';

const SCRIPT = join(import.meta.dirname, '../scripts/verify_slide.ts');
const EXAMPLE = join(import.meta.dirname, '../assets/example_slide.json');

type Dict = Record<string, unknown>;

// The example slide as the builder writes it, and a second slide made from it with every id
// renamed, standing in for "another slide read by mistake".
function batches(): SlidesRequest[][] {
  const dir = mkdtempSync(join(tmpdir(), 'verify-sprint-'));
  try {
    const data: unknown = JSON.parse(readFileSync(EXAMPLE, 'utf8'));
    sr.buildPlan({ rawData: data, outDir: dir, args: {}, env: {} });
    const batch = readJson(join(dir, 'batch-01.json'), isArrayOf(isRecord), 'batch-01.json');
    const first = batch as unknown as SlidesRequest[];
    const other = JSON.parse(JSON.stringify(first).replaceAll('sprint01', 'sprint02')) as unknown;
    return [first, other as SlidesRequest[]];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Splits text into runs the way Slides does: a new run at each paragraph end and mid-paragraph.
function textBlock(text: string, font = 'Roboto'): Dict {
  const els: Dict[] = [];
  for (const para of `${text}\n`.split(/(?<=\n)/)) {
    els.push({});
    const cut = Math.floor(para.length / 2);
    for (const part of [para.slice(0, cut), para.slice(cut)]) {
      if (part) els.push({ textRun: { content: part, style: { fontFamily: font } } });
    }
  }
  return { textElements: els };
}

function fakePage(requests: SlidesRequest[]): Dict {
  let id = '';
  const elements: Dict[] = [];
  const byId = new Map<string, Dict>();
  for (const r of requests as unknown as Dict[]) {
    const [name, body] = Object.entries(r)[0] as [string, Dict];
    if (name === 'createSlide') id = String(body['objectId']);
    if (name === 'createShape') {
      const el: Dict = { objectId: body['objectId'], shape: {} };
      elements.push(el);
      byId.set(String(body['objectId']), el);
    }
    if (name === 'createImage') elements.push({ objectId: body['objectId'], image: {} });
    if (name === 'createTable') {
      const rows = Array.from({ length: Number(body['rows']) }, () => ({
        tableCells: Array.from({ length: Number(body['columns']) }, () => ({})),
      }));
      const el: Dict = { objectId: body['objectId'], table: { tableRows: rows } };
      elements.push(el);
      byId.set(String(body['objectId']), el);
    }
    if (name === 'insertText') {
      const el = byId.get(String(body['objectId'])) as Dict;
      const cell = body['cellLocation'] as { rowIndex: number; columnIndex: number } | undefined;
      if (cell) {
        const table = el['table'] as { tableRows: { tableCells: Dict[] }[] };
        const target = table.tableRows[cell.rowIndex]?.tableCells[cell.columnIndex] as Dict;
        target['text'] = textBlock(String(body['text']));
      } else (el['shape'] as Dict)['text'] = textBlock(String(body['text']));
    }
  }
  return { content: { objectId: id, pageElements: elements } };
}

function tmp(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'verify-slide-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function run(t: TestContext, batch: unknown, page: unknown) {
  const dir = tmp(t);
  writeFileSync(join(dir, 'batch.json'), JSON.stringify(batch));
  writeFileSync(join(dir, 'page.json'), typeof page === 'string' ? page : JSON.stringify(page));
  return spawnSync(
    process.execPath,
    [SCRIPT, '--batch', join(dir, 'batch.json'), '--page', join(dir, 'page.json')],
    {
      encoding: 'utf8',
    }
  );
}

const problems = (batch: SlidesRequest[], page: Dict): string[] => {
  const want = expectedFrom(batch);
  const found = findPage(page, want.slideId);
  assert.ok(found);
  return compare(want, actualFrom(found));
};

describe('verify_slide on the example slide', () => {
  test('every slide read back as sent passes', (t) => {
    for (const batch of batches()) {
      const out = run(t, batch, fakePage(batch));
      assert.equal(out.status, 0, out.stdout + out.stderr);
      assert.match(
        out.stdout,
        /^verify_slide: sprint0\d ok: \d+ elements, \d+ texts match, fonts Roboto\n$/
      );
    }
  });

  test('the page also passes as MCP text blocks holding the JSON', (t) => {
    const [batch] = batches();
    const page = JSON.stringify([{ type: 'text', text: JSON.stringify(fakePage(batch ?? [])) }]);
    assert.equal(run(t, batch, page).status, 0);
  });
});

describe('verify_slide finds copy mistakes', () => {
  const example = (): SlidesRequest[] => {
    const [batch] = batches();
    assert.ok(batch);
    return batch;
  };

  test('a changed character in a goal card, with where it differs', () => {
    const batch = example();
    const page = fakePage(batch);
    const shape = ((page['content'] as Dict)['pageElements'] as Dict[]).find(
      (e) => (e['shape'] as Dict | undefined)?.['text']
    ) as Dict;
    const run0 = (((shape['shape'] as Dict)['text'] as Dict)['textElements'] as Dict[])[1] as {
      textRun: { content: string };
    };
    run0.textRun.content = `X${run0.textRun.content.slice(1)}`;
    const found = problems(batch, page);
    assert.equal(found.length, 1);
    assert.match(found[0] ?? '', /^text in sprint01-\S+ differs at character 0: /);
  });

  test('a missing element, a duplicated element and a stray element', () => {
    const batch = example();
    const page = fakePage(batch);
    const els = (page['content'] as Dict)['pageElements'] as Dict[];
    const [first] = els.splice(1, 1);
    els.push({ ...els[0] }, { objectId: 'i0', shape: {} });
    const found = problems(batch, page).join('\n');
    assert.match(found, new RegExp(`missing element ${String(first?.['objectId'])}`));
    assert.match(found, /appears 2 times/);
    assert.match(found, /extra element i0 \(not in the batch\)/);
  });

  test('a font the batch never set, such as the Arial default when a style request was lost', () => {
    const batch = example();
    const page = fakePage(batch);
    const els = (page['content'] as Dict)['pageElements'] as Dict[];
    const shape = els.find((e) => (e['shape'] as Dict | undefined)?.['text']) as Dict;
    (shape['shape'] as Dict)['text'] = textBlock('workiva', 'Arial');
    assert.ok(problems(batch, page).some((p) => p === 'fonts not set by the batch: Arial'));
  });

  test('a second insert into the same text lands at its insertionIndex', () => {
    const batch = [
      { createSlide: { objectId: 'p1' } },
      { createShape: { objectId: 'p1-01' } },
      { insertText: { objectId: 'p1-01', text: 'world' } },
      { insertText: { objectId: 'p1-01', text: 'hello ' } },
      { insertText: { objectId: 'p1-01', text: '!', insertionIndex: 11 } },
    ] as unknown as SlidesRequest[];
    assert.equal(expectedFrom(batch).texts.get('p1-01'), 'hello world!');
  });

  test('insertionIndex counts UTF-16 code units, as the Slides API does', () => {
    // The API counts "Unicode code units" and widens a range that splits a surrogate pair, so an
    // emoji such as 🚀 takes two indexes, exactly like a JavaScript string.
    const batch = [
      { createSlide: { objectId: 'p1' } },
      { createShape: { objectId: 'p1-01' } },
      { insertText: { objectId: 'p1-01', text: '🚀 go' } },
      { insertText: { objectId: 'p1-01', text: 'x', insertionIndex: 3 } },
    ] as unknown as SlidesRequest[];
    assert.equal(expectedFrom(batch).texts.get('p1-01'), '🚀 xgo');
  });

  test('another slide read by mistake', () => {
    const [a, b] = batches();
    assert.ok(a && b);
    assert.match(problems(a, fakePage(b))[0] ?? '', /^page is sprint02, batch creates sprint01$/);
  });

  test('exit codes: 3 for a difference, 2 for unusable input', (t) => {
    const batch = example();
    const page = fakePage(batch);
    ((page['content'] as Dict)['pageElements'] as Dict[]).pop();
    const differs = run(t, batch, page);
    assert.equal(differs.status, 3);
    assert.match(differs.stdout, /^verify_slide: sprint01: missing element /);
    assert.equal(run(t, { not: 'a batch' }, page).status, 2);
    assert.equal(run(t, batch, { no: 'page' }).status, 2);
    const none = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
    assert.equal(none.status, 2);
  });
});
