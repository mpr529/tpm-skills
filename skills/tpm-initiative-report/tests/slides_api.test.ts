import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { hasFields, isString, readJson } from '../../../scripts/test-json.ts';
import * as api from '../scripts/slides_api.ts';
import type { SlidesRequest } from '../scripts/slides_api.ts';

function deck() {
  return api.createDeck({ authorWidth: 13.333, fontFamily: 'Roboto', idPrefix: 'unit' });
}

/** The body of the first request of kind `key`; fails the test when there is none. */
function first<K extends keyof SlidesRequest>(
  requests: SlidesRequest[],
  key: K
): NonNullable<SlidesRequest[K]> {
  const body = requests.find((r) => r[key])?.[key];
  assert.ok(body, `no ${key} request`);
  return body;
}

/** The bodies of every request of kind `key`, in order. */
function every<K extends keyof SlidesRequest>(
  requests: SlidesRequest[],
  key: K
): NonNullable<SlidesRequest[K]>[] {
  return requests.flatMap((r) => (r[key] ? [r[key]] : []));
}

test('rgbColor divides each byte by 255 without rounding to four places', () => {
  const blue = api.rgbColor('0074E8');
  assert.equal(blue.red, undefined);
  assert.equal(Math.round((blue.green ?? 0) * 255), 116);
  assert.equal(Math.round((blue.blue ?? 0) * 255), 232);
  const amber = api.rgbColor('#FBAD17');
  assert.deepEqual(
    [amber.red, amber.green, amber.blue].map((v) => Math.round((v ?? 0) * 255)),
    [251, 173, 23]
  );
  assert.throws(() => api.rgbColor('blue'), /6-digit hex/);
});

test('shapeTypeFor maps corner radius onto the shapes Slides offers', () => {
  // The Slides MCP rejects FLOWCHART_TERMINATOR, so no shape may use it.
  for (const type of ['rect', 'pill', 'round', 'triangle']) {
    for (const r of [0, 0.05, 0.15, 0.5, 2]) {
      assert.notEqual(api.shapeTypeFor({ type, w: 1, h: 0.3, radius: r }), 'FLOWCHART_TERMINATOR');
    }
  }
  assert.equal(api.shapeTypeFor({ type: 'rect', w: 1, h: 1, radius: 0 }), 'RECTANGLE');
  assert.equal(api.shapeTypeFor({ type: 'pill', w: 1, h: 0.2, radius: 0 }), 'ROUND_RECTANGLE');
  assert.equal(
    api.shapeTypeFor({ type: 'round', w: 3.6, h: 2.3, radius: 0.22 }),
    'ROUND_RECTANGLE'
  );
  assert.equal(
    api.shapeTypeFor({ type: 'round', w: 3.6, h: 0.3, radius: 0.15 }),
    'ROUND_RECTANGLE'
  );
  assert.equal(api.shapeTypeFor({ type: 'round', w: 6, h: 2.3, radius: 0.08 }), 'RECTANGLE');
  assert.equal(api.shapeTypeFor({ type: 'triangle', w: 1, h: 1, radius: 0 }), 'TRIANGLE');
});

test('a slide is created with its own objectId on a blank layout and a solid background', () => {
  const d = deck();
  const slide = d.addSlide({ label: 'One', background: 'FCF4E8' });
  assert.equal(slide.id, 'unit01');
  assert.equal(slide.requests[0]?.createSlide?.objectId, 'unit01');
  assert.equal(slide.requests[1]?.updatePageProperties?.objectId, 'unit01');
});

test('authored inches scale onto the 10 x 5.625 inch Slides page', () => {
  const d = deck();
  const slide = d.addSlide();
  slide.shape({ x: 0, y: 0, w: 13.333, h: 7.5, fill: 'FFFFFF' });
  const props = first(slide.requests, 'createShape').elementProperties;
  assert.ok(props);
  assert.equal(props.size.width.magnitude, api.PAGE_W_EMU);
  assert.ok(Math.abs(props.size.height.magnitude - api.PAGE_H_EMU) < 200);
  assert.equal(props.transform.unit, 'EMU');
});

test('a text box grows by the Slides inset so the authored text area is unchanged', () => {
  const d = deck();
  const slide = d.addSlide();
  slide.text('Hello', { x: 1, y: 1, w: 3, h: 1, fontSize: 12, color: '333333' });
  const props = first(slide.requests, 'createShape').elementProperties;
  assert.ok(props);
  assert.equal(props.transform.translateX, d.emu(1) - api.INSET_X_EMU);
  assert.equal(props.transform.translateY, d.emu(1) - api.INSET_Y_EMU);
  assert.equal(props.size.width.magnitude, d.emu(3) + 2 * api.INSET_X_EMU);
  assert.equal(props.size.height.magnitude, d.emu(1) + 2 * api.INSET_Y_EMU);
});

test('text margins shrink the text area, in points', () => {
  const d = deck();
  const slide = d.addSlide();
  slide.text('Hi', { x: 1, y: 1, w: 3, h: 2, fontSize: 12, margin: [36, 36, 0, 72] });
  const props = first(slide.requests, 'createShape').elementProperties;
  assert.ok(props);
  assert.equal(props.transform.translateX, d.emu(1.5) - api.INSET_X_EMU);
  assert.equal(props.transform.translateY, d.emu(2) - api.INSET_Y_EMU);
  assert.equal(props.size.width.magnitude, d.emu(2) + 2 * api.INSET_X_EMU);
});

test('text styling sets the font on every run, and run overrides use character ranges', () => {
  const d = deck();
  const slide = d.addSlide();
  slide.text(
    [
      { text: 'Goal: ', options: { bold: true } },
      { text: 'ship it', options: { color: 'C62828' } },
    ],
    { x: 0.5, y: 0.5, w: 4, h: 1, fontSize: 16, color: '232323' }
  );
  const styles = every(slide.requests, 'updateTextStyle');
  assert.equal(styles[0]?.textRange?.type, 'ALL');
  assert.equal(styles[0]?.style.fontFamily, 'Roboto');
  assert.match(styles[0]?.fields ?? '', /fontFamily/);
  assert.deepEqual(styles[1]?.textRange, { type: 'FIXED_RANGE', startIndex: 0, endIndex: 6 });
  assert.equal(styles[1]?.style.bold, true);
  assert.deepEqual(styles[2]?.textRange, { type: 'FIXED_RANGE', startIndex: 6, endIndex: 13 });
  assert.equal(styles[2]?.fields, 'foregroundColor');
});

test('a run with breakLine starts a new paragraph that can carry its own spacing', () => {
  const d = deck();
  const slide = d.addSlide();
  slide.text(
    [
      { text: 'One', options: { breakLine: true } },
      { text: 'Two', options: { paraSpaceBefore: 10 } },
    ],
    { x: 0.5, y: 0.5, w: 4, h: 1, fontSize: 12, color: '333333' }
  );
  assert.equal(first(slide.requests, 'insertText').text, 'One\nTwo');
  const para = every(slide.requests, 'updateParagraphStyle');
  assert.equal(para.length, 1);
  assert.equal(para[0]?.textRange?.startIndex, 4);
  assert.equal(para[0]?.style.spaceAbove?.magnitude, 7.5);
});

test('centered middle-aligned text sets the alignment and the content alignment', () => {
  const d = deck();
  const slide = d.addSlide();
  slide.text('Pill', { x: 1, y: 1, w: 1, h: 0.3, fontSize: 8, align: 'center', valign: 'middle' });
  const shapeProps = first(slide.requests, 'updateShapeProperties');
  assert.equal(shapeProps.shapeProperties.contentAlignment, 'MIDDLE');
  const para = first(slide.requests, 'updateParagraphStyle');
  assert.equal(para.style.alignment, 'CENTER');
  assert.equal(para.textRange?.type, 'ALL');
});

test('a shape with no outline sets outline.propertyState NOT_RENDERED', () => {
  const d = deck();
  const slide = d.addSlide();
  slide.shape({ x: 1, y: 1, w: 1, h: 1, fill: 'FFFFFF', line: { color: 'FFFFFF' } });
  const update = first(slide.requests, 'updateShapeProperties');
  assert.deepEqual(update.shapeProperties.outline, { propertyState: 'NOT_RENDERED' });
  assert.equal(update.fields, 'shapeBackgroundFill.solidFill.color,outline.propertyState');
});

test('a table sets sizes, borders, cell fills, and styled text per cell', () => {
  const d = deck();
  const slide = d.addSlide();
  slide.table({
    x: 1,
    y: 1,
    colW: [2, 1],
    rowH: 0.4,
    fontSize: 10,
    color: '333333',
    fill: 'FFFFFF',
    border: { color: 'D9E1EC', pt: 0.75 },
    rows: [
      [
        { text: 'Key', bold: true, color: 'FFFFFF', fill: '0074E8' },
        { text: 'Status', bold: true, color: 'FFFFFF', fill: '0074E8' },
      ],
      [{ text: 'TPMO-1' }, { text: 'Open', align: 'center' }],
    ],
  });
  const kinds = slide.requests.map((r) => Object.keys(r)[0]);
  assert.equal(kinds.filter((k) => k === 'createTable').length, 1);
  assert.equal(kinds.filter((k) => k === 'updateTableColumnProperties').length, 2);
  assert.equal(kinds.filter((k) => k === 'updateTableRowProperties').length, 1);
  assert.equal(kinds.filter((k) => k === 'updateTableBorderProperties').length, 1);
  const inserts = every(slide.requests, 'insertText');
  assert.deepEqual(
    inserts.map((i) => [i.cellLocation?.rowIndex, i.cellLocation?.columnIndex, i.text]),
    [
      [0, 0, 'Key'],
      [0, 1, 'Status'],
      [1, 0, 'TPMO-1'],
      [1, 1, 'Open'],
    ]
  );
  const styles = every(slide.requests, 'updateTextStyle');
  assert.ok(styles.every((s) => s.cellLocation && !s.textRange));
  assert.equal(styles.length, 4);
});

test('lint reports duplicate ids, off-page elements, and overlapping text', () => {
  const d = deck();
  const slide = d.addSlide();
  slide.text('A', { x: 1, y: 1, w: 3, h: 1, fontSize: 12 });
  slide.text('B', { x: 2, y: 1.5, w: 3, h: 1, fontSize: 12 });
  slide.shape({ x: 12.9, y: 0, w: 2, h: 1, fill: 'FFFFFF' });
  slide.requests.push({ createShape: { objectId: 'unit01-01', shapeType: 'RECTANGLE' } });
  const { errors, warnings } = d.lint();
  assert.ok(errors.some((e) => /duplicate objectId unit01-01/.test(e)));
  assert.ok(errors.some((e) => /runs off the page/.test(e)));
  assert.equal(warnings.length, 1);
});

test('lint lets a shape marked bleed run off the page', () => {
  const d = deck();
  const slide = d.addSlide();
  slide.shape({ x: -0.7, y: 0, w: 5, h: 7.5, fill: '333333', bleed: true });
  assert.deepEqual(d.lint().errors, []);
});

test('every created objectId is 5 to 50 safe characters', () => {
  const d = deck();
  const slide = d.addSlide();
  for (let i = 0; i < 120; i++) slide.shape({ x: 1, y: 1, w: 1, h: 1, fill: 'FFFFFF' });
  assert.deepEqual(d.lint().errors, []);
});

test('writeBatches accepts a relative or dotted out dir and writes only builder-named files', () => {
  const base = mkdtempSync(join(tmpdir(), 'slides-api-'));
  const cwd = process.cwd();
  try {
    process.chdir(base);
    const d = deck();
    d.addSlide({ label: 'Only' });
    d.writeBatches(join('work', '..', 'out', 'slides'), { title: 'Deck' });
    assert.deepEqual(readdirSync(join(base, 'out', 'slides')).sort(), [
      'batch-01.json',
      'plan.json',
    ]);
    assert.ok(!existsSync(join(base, 'work')));
  } finally {
    process.chdir(cwd);
    rmSync(base, { recursive: true, force: true });
  }
});

test('writeBatches rejects an empty, non-string, or NUL-containing out dir before writing', () => {
  const d = deck();
  d.addSlide({ label: 'Only' });
  const bad: unknown[] = ['', '   ', undefined, 42, 'out\0dir'];
  for (const outDir of bad) {
    assert.throws(
      () => d.writeBatches(outDir as string, { title: 'Deck' }),
      /--out-dir must be a non-empty/
    );
  }
});

test('writeBatches writes compact bare arrays and a plan', () => {
  const d = deck();
  d.addSlide({ label: 'First' }).shape({ x: 1, y: 1, w: 1, h: 1, fill: 'FFFFFF' });
  d.addSlide({ label: 'Second' }).setNotes('notes');
  const dir = mkdtempSync(join(tmpdir(), 'slides-api-'));
  try {
    const plan = d.writeBatches(dir, { title: 'Deck' });
    assert.equal(plan.slideCount, 2);
    assert.deepEqual(
      plan.slides.map((s) => s.batch),
      ['batch-01.json', 'batch-02.json']
    );
    assert.equal(plan.slides[1]?.notes, 'notes');
    const body = readFileSync(join(dir, 'batch-01.json'), 'utf8');
    assert.ok(!body.includes('\n'));
    assert.ok(Array.isArray(JSON.parse(body)));
    const written = readJson(
      join(dir, 'plan.json'),
      hasFields<{ title: string }>({ title: isString }),
      'plan.json'
    );
    assert.equal(written.title, 'Deck');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
