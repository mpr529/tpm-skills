import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';

import * as generate from '../scripts/slides_requests.ts';
import type { Curated, LiveData } from '../scripts/slides_requests.ts';
import type { Slide } from '../scripts/slides_api.ts';
import { hasFields, isArrayOf, isNumber, isString, isUnknown, readJson } from './test-json.ts';

const SKILL = join(import.meta.dirname, '..');
const SCRIPT = join(SKILL, 'scripts/slides_requests.ts');
const GOLDEN = join(SKILL, 'test/fixtures/golden');

test('clean strips Jira wiki markup', () => {
  assert.equal(generate.clean('h1. Title [link|http://x] *bold*'), 'Title link bold');
  assert.equal(generate.clean(''), '');
});

test('trimWords keeps short text and only word-breaks after 20 chars', () => {
  assert.equal(generate.trimWords('short', 20), 'short');
  assert.equal(generate.trimWords('alpha beta', 8), 'alpha be');
  assert.equal(
    generate.trimWords('123456789012345678901 extra leftover', 32),
    '123456789012345678901 extra'
  );
});

test('pillColor and epicSortOrder group statuses', () => {
  assert.equal(generate.pillColor('Done'), '3DAA6B');
  assert.equal(generate.pillColor('In Progress'), 'E8961A');
  assert.equal(generate.pillColor('Open'), generate.pillColor('Backlog'));
  assert.equal(generate.epicSortOrder('Closed'), 0);
  assert.equal(generate.epicSortOrder('In Progress'), 1);
  assert.equal(generate.epicSortOrder('New'), 2);
});

test('textOn returns white on dark brand colors', () => {
  assert.equal(generate.textOn('0074E8'), 'FFFFFF');
  assert.equal(generate.textOn('FCF4E8'), '333333');
});

test('coverMonthYear includes the current year', () => {
  assert.ok(generate.coverMonthYear().includes(String(new Date().getFullYear())));
});

test('the cover date and deck title follow the clock', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 2, 15, 12) });
  assert.equal(generate.coverMonthYear(), 'March 2026');
  assert.equal(generate.deckTitle(), 'TPMO Initiative Report (March 2026)');
});

test('longestEpicName and computeSectionEpicFont stay bounded', () => {
  assert.equal(generate.longestEpicName([]), 'Epic');
  assert.equal(generate.longestEpicName([{ name: 'A' }, { name: 'Longer name' }]), 'Longer name');
  const font = generate.computeSectionEpicFont({
    initiatives: [{ epics: [{ name: 'Short' }, { name: 'Also short' }] }],
  });
  assert.ok(font >= 7 && font <= 15, String(font));
});

const curated = generate.readJson(generate.CURATED_PATH, 'curated data') as Curated;
const live = generate.readJson(
  join(SKILL, 'test/fixtures/live_data_sample.json'),
  'live data'
) as LiveData;
const groups = generate.buildGroups(curated, live);
const firstGroup = groups[0];
assert.ok(firstGroup);
const firstInitiative = firstGroup.initiatives[0];
assert.ok(firstInitiative);

const requestsOf = (slide: Slide) => slide.requests;
const textsOf = (slide: Slide): string[] =>
  requestsOf(slide).flatMap((r) => (r.insertText ? [r.insertText.text] : []));
const cellTexts = (slide: Slide): string[] =>
  requestsOf(slide).flatMap((r) => (r.insertText?.cellLocation ? [r.insertText.text] : []));

function detailSlide(slides: Slide[], name: string): Slide {
  const slide = slides.find((s) => s.label === `Detail: ${name}`);
  assert.ok(slide, `no detail slide for ${name}`);
  return slide;
}

test('the deck order is cover, one summary per group, then a section and a detail per initiative', () => {
  const { deck } = generate.buildDeck(groups);
  const count = groups.reduce((n, g) => n + g.initiatives.length, 0);
  assert.equal(deck.slides.length, 1 + groups.length + groups.length + count);
  const labels = deck.slides.map((s) => s.label);
  assert.equal(labels[0], 'Cover');
  assert.ok(labels.slice(1, 1 + groups.length).every((l) => l.startsWith('Summary: ')));
  assert.equal(labels[1 + groups.length], `Section: ${firstGroup.name}`);
  assert.equal(labels[2 + groups.length], `Detail: ${firstInitiative.name}`);
  assert.deepEqual(deck.lint().errors, []);
});

test('the summary table has a header row, one row per initiative, and pill-colored statuses', () => {
  const { deck } = generate.buildDeck(groups);
  const slide = deck.slides[1];
  assert.ok(slide);
  const [table] = requestsOf(slide).filter((r) => r.createTable);
  assert.equal(table?.createTable?.rows, firstGroup.initiatives.length + 1);
  assert.equal(table?.createTable?.columns, 4);
  const cells = cellTexts(slide);
  assert.deepEqual(cells.slice(0, 4), ['Initiative', 'Summary', 'Status', 'Owner']);
  assert.ok(cells.includes(firstInitiative.name));
});

test('a detail slide shows the status text, the sorted epics, and the epic count', () => {
  const { deck } = generate.buildDeck(groups);
  const slide = detailSlide(deck.slides, firstInitiative.name);
  const texts = textsOf(slide);
  assert.ok(texts.includes(`EPICS  (${firstInitiative.epics.length})`), texts.join('\n'));
  assert.ok(texts.includes('OVERVIEW'));
  assert.ok(texts.includes('STATUS UPDATE'));
  const epicCells = cellTexts(slide);
  const order = firstInitiative.epics
    .map((e) => e.status)
    .sort((a, b) => generate.epicSortOrder(a) - generate.epicSortOrder(b));
  const shownStatuses = epicCells.filter((_, i) => i % 2 === 1);
  assert.deepEqual(shownStatuses, order);
});

test('an initiative with no epics gets the header and no table', () => {
  const none = [{ ...firstGroup, initiatives: [{ ...firstInitiative, epics: [] }] }];
  const { deck } = generate.buildDeck(none);
  const slide = deck.slides.find((s) => s.label.startsWith('Detail: '));
  assert.ok(slide);
  assert.ok(textsOf(slide).includes('EPICS  (0)'));
  assert.deepEqual(
    requestsOf(slide).filter((r) => r.createTable),
    []
  );
});

test('an initiative with no owner shows Unassigned in the summary table and the detail header', () => {
  const unowned = [{ ...firstGroup, initiatives: [{ ...firstInitiative, owner: '' }] }];
  const { deck } = generate.buildDeck(unowned);
  const [, summary] = deck.slides;
  assert.ok(summary);
  assert.equal(cellTexts(summary)[7], 'Unassigned');
  const detail = detailSlide(deck.slides, firstInitiative.name);
  assert.ok(textsOf(detail).includes(`Owner: Unassigned   |   ${firstInitiative.key}`));
});

test('every text run is Roboto, and images appear only for assets that were given', () => {
  const plain = generate.buildDeck(groups).deck;
  const fonts = new Set<string>();
  for (const s of plain.slides)
    for (const r of s.requests) {
      const font = r.updateTextStyle?.style.fontFamily;
      if (font) fonts.add(font);
    }
  assert.deepEqual([...fonts], ['Roboto']);
  assert.equal(plain.slides.flatMap((s) => s.requests).filter((r) => r.createImage).length, 0);

  const url = 'https://assets.example/logo.png';
  const withLogo = generate.buildDeck(groups, { 'workiva-logo-steel.png': url }).deck;
  const images = withLogo.slides.flatMap((s) => s.requests).filter((r) => r.createImage);
  assert.ok(images.length > 0);
  assert.ok(images.every((r) => r.createImage?.url === url));
});

test('validateAssets accepts https URLs for known images and rejects the rest', () => {
  assert.deepEqual(generate.validateAssets({ 'cover_light_1.png': 'https://a.example/c.png' }), []);
  assert.match(
    generate.validateAssets({ 'nope.png': 'https://a.example/c.png' })[0] ?? '',
    /known image/
  );
  assert.match(
    generate.validateAssets({ 'cover_light_1.png': 'file:///tmp/c.png' })[0] ?? '',
    /https URL/
  );
  assert.match(
    generate.validateAssets({ 'cover_light_1.png': 'http://a.example/c.png' })[0] ?? '',
    /https URL/
  );
  assert.match(generate.validateAssets([])[0] ?? '', /JSON object/);
});

function tmpDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'report-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('writeBatches writes plan.json and a batch per slide with the deck title', (t) => {
  const dir = tmpDir(t);
  const plan = generate.writeBatches({ groups, outDir: join(dir, 'slides') });
  assert.equal(plan.title, generate.deckTitle());
  assert.match(plan.title ?? '', /^TPMO Initiative Report \(/);
  for (const s of plan.slides) {
    const requests = readJson(join(dir, 'slides', s.batch), isArrayOf(isUnknown), s.batch);
    assert.equal(requests.length, s.requests);
  }
});

test('the script has no PptxGenJS, vendor path, network call, or sibling-skill read', () => {
  const src = readFileSync(SCRIPT, 'utf8');
  assert.doesNotMatch(src, /pptxgen|vendor|fetch\(|tpm-initiative-review|TPMO_ASSETS_DIR/i);
});

test('the usage text names the TypeScript script', () => {
  const res = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.ok(res.stderr.includes('Usage: node scripts/slides_requests.ts --data'), res.stderr);
});

interface GoldenRun {
  name: string;
  args: string[];
  status: number;
  stdout: string;
  stderr: string;
}

// The deck shows the current month, which also changes the batch sizes the CLI prints, so the
// golden runs pin the child's clock to 15 March 2026.
const PIN_CLOCK =
  'data:text/javascript,' +
  encodeURIComponent(
    'const RealDate = Date; const NOW = Date.UTC(2026, 2, 15, 12);' +
      'globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [NOW])); } static now() { return NOW; } };'
  );

// Recorded from the JavaScript builder before the TypeScript port (only the usage line now names
// the .ts script); the port must match it byte for byte, including what it prints.
test('CLI output matches the golden files recorded before the TypeScript port', (t) => {
  const runs = readJson(
    join(GOLDEN, 'cli.json'),
    isArrayOf(
      hasFields<GoldenRun>({
        name: isString,
        args: isArrayOf(isString),
        status: isNumber,
        stdout: isString,
        stderr: isString,
      })
    ),
    'cli.json'
  );
  assert.ok(runs.length >= 9);
  for (const run of runs) {
    const dir = tmpDir(t);
    const out = join(dir, 'out');
    const file = join(dir, 'file');
    writeFileSync(file, 'a file, not a directory');
    const args = run.args.map((arg) => arg.replace('<out>', out).replace('<file>', file));
    const { NODE_OPTIONS: _options, ...env } = process.env;
    const proc = spawnSync(process.execPath, ['--import', PIN_CLOCK, SCRIPT, ...args], {
      cwd: SKILL,
      encoding: 'utf8',
      env,
    });
    const norm = (s: string) => s.replaceAll(out, '<out>').replaceAll(file, '<file>');
    assert.equal(proc.status, run.status, `${run.name}: ${proc.stderr}`);
    assert.equal(norm(proc.stdout), run.stdout, run.name);
    assert.equal(norm(proc.stderr), run.stderr, run.name);
    if (run.status !== 0) {
      assert.ok(!existsSync(out), `${run.name} wrote output`);
      continue;
    }
    const expected = readdirSync(join(GOLDEN, run.name)).sort();
    if (run.name === 'sample') assert.deepEqual(readdirSync(out).sort(), expected);
    for (const name of expected) {
      assert.equal(
        readFileSync(join(out, name), 'utf8'),
        readFileSync(join(GOLDEN, run.name, name), 'utf8'),
        `${run.name}/${name}`
      );
    }
  }
});
