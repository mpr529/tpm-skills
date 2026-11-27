const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const generate = require('../scripts/slides_requests.js');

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

test('coverMonthYear names the current month and year', () => {
  const now = new Date();
  const month = now.toLocaleString('en-US', { month: 'long' });
  assert.equal(generate.coverMonthYear(), `${month} ${now.getFullYear()}`);
});

test('coverMonthYear follows the clock, so a hard-coded month fails', (t) => {
  for (const [now, expected] of [
    [new Date(2031, 1, 15), 'February 2031'],
    [new Date(2029, 9, 1), 'October 2029'],
  ]) {
    t.mock.timers.enable({ apis: ['Date'], now });
    assert.equal(generate.coverMonthYear(), expected);
    t.mock.timers.reset();
  }
});

test('longestEpicName and computeSectionEpicFont stay bounded', () => {
  assert.equal(generate.longestEpicName([]), 'Epic');
  assert.equal(generate.longestEpicName([{ name: 'A' }, { name: 'Longer name' }]), 'Longer name');
  const font = generate.computeSectionEpicFont({
    initiatives: [{ epics: [{ name: 'Short' }, { name: 'Also short' }] }],
  });
  assert.ok(font >= 7 && font <= 15, font);
});

test('epic names get one size per section: the largest that fits its longest name', () => {
  const section = (...names) => ({
    initiatives: names.map((list) => ({ epics: list.map((name) => ({ name })) })),
  });
  const short = generate.computeSectionEpicFont(section(['Auth', 'Billing'], ['Search']));
  assert.ok(short > 7, `short names should not floor at 7pt (got ${short})`);
  const long = 'Migrate every reporting pipeline to the new warehouse schema';
  // One long name in one initiative sets the size for the whole section.
  const mixed = generate.computeSectionEpicFont(section(['Auth', 'Billing'], [long]));
  assert.ok(mixed < short, `${mixed} should be below ${short}`);
  assert.equal(mixed, generate.computeSectionEpicFont(section([long])));
});

const curated = generate.readJson(generate.CURATED_PATH, 'curated data');
const live = generate.readJson(join(__dirname, 'fixtures/live_data_sample.json'), 'live data');
const groups = generate.buildGroups(curated, live);

function requestsOf(slide) {
  return slide.requests;
}
const textsOf = (slide) =>
  requestsOf(slide)
    .filter((r) => r.insertText)
    .map((r) => r.insertText.text);
const cellTexts = (slide) =>
  requestsOf(slide)
    .filter((r) => r.insertText && r.insertText.cellLocation)
    .map((r) => r.insertText.text);

test('the deck order is cover, one summary per group, then a section and a detail per initiative', () => {
  const { deck } = generate.buildDeck(groups);
  const count = groups.reduce((n, g) => n + g.initiatives.length, 0);
  assert.equal(deck.slides.length, 1 + groups.length + groups.length + count);
  const labels = deck.slides.map((s) => s.label);
  assert.equal(labels[0], 'Cover');
  assert.ok(labels.slice(1, 1 + groups.length).every((l) => l.startsWith('Summary: ')));
  assert.equal(labels[1 + groups.length], `Section: ${groups[0].name}`);
  assert.equal(labels[2 + groups.length], `Detail: ${groups[0].initiatives[0].name}`);
  assert.deepEqual(deck.lint().errors, []);
});

test('the summary table has a header row, one row per initiative, and pill-colored statuses', () => {
  const { deck } = generate.buildDeck(groups);
  const slide = deck.slides[1];
  const [table] = requestsOf(slide).filter((r) => r.createTable);
  assert.equal(table.createTable.rows, groups[0].initiatives.length + 1);
  assert.equal(table.createTable.columns, 4);
  const cells = cellTexts(slide);
  assert.deepEqual(cells.slice(0, 4), ['Initiative', 'Summary', 'Status', 'Owner']);
  assert.ok(cells.includes(groups[0].initiatives[0].name));
});

test('a detail slide shows the status text, the sorted epics, and the epic count', () => {
  const { deck } = generate.buildDeck(groups);
  const first = groups[0].initiatives[0];
  const slide = deck.slides.find((s) => s.label === `Detail: ${first.name}`);
  const texts = textsOf(slide).join('\n');
  assert.match(texts, new RegExp(`EPICS  \\(${first.epics.length}\\)`));
  assert.match(texts, /OVERVIEW/);
  assert.match(texts, /STATUS UPDATE/);
  const epicCells = cellTexts(slide);
  const order = first.epics
    .map((e) => e.status)
    .sort((a, b) => generate.epicSortOrder(a) - generate.epicSortOrder(b));
  const shownStatuses = epicCells.filter((_, i) => i % 2 === 1);
  assert.deepEqual(shownStatuses, order);
});

test('an initiative with no epics gets the header and no table', () => {
  const none = [{ ...groups[0], initiatives: [{ ...groups[0].initiatives[0], epics: [] }] }];
  const { deck } = generate.buildDeck(none);
  const slide = deck.slides.find((s) => s.label.startsWith('Detail: '));
  assert.ok(textsOf(slide).includes('EPICS  (0)'));
  assert.deepEqual(
    requestsOf(slide).filter((r) => r.createTable),
    []
  );
});

test('every text run is Roboto, and images appear only for assets that were given', () => {
  const plain = generate.buildDeck(groups).deck;
  const fonts = new Set();
  for (const s of plain.slides)
    for (const r of s.requests)
      if (r.updateTextStyle && r.updateTextStyle.style.fontFamily)
        fonts.add(r.updateTextStyle.style.fontFamily);
  assert.deepEqual([...fonts], ['Roboto']);
  assert.equal(plain.slides.flatMap((s) => s.requests).filter((r) => r.createImage).length, 0);

  const url = 'https://assets.example/logo.png';
  const withLogo = generate.buildDeck(groups, { 'workiva-logo-steel.png': url }).deck;
  const images = withLogo.slides.flatMap((s) => s.requests).filter((r) => r.createImage);
  assert.ok(images.length > 0);
  assert.ok(images.every((r) => r.createImage.url === url));
});

test('validateAssets accepts https URLs for known images and rejects the rest', () => {
  assert.deepEqual(generate.validateAssets({ 'cover_light_1.png': 'https://a.example/c.png' }), []);
  assert.match(
    generate.validateAssets({ 'nope.png': 'https://a.example/c.png' })[0],
    /known image/
  );
  assert.match(
    generate.validateAssets({ 'cover_light_1.png': 'file:///tmp/c.png' })[0],
    /https URL/
  );
  assert.match(
    generate.validateAssets({ 'cover_light_1.png': 'http://a.example/c.png' })[0],
    /https URL/
  );
  assert.match(generate.validateAssets([])[0], /JSON object/);
});

test('writeBatches writes plan.json and a batch per slide with the deck title', () => {
  const dir = fs.mkdtempSync(join(os.tmpdir(), 'report-'));
  try {
    const plan = generate.writeBatches(groups, join(dir, 'slides'));
    assert.equal(plan.title, generate.deckTitle());
    assert.match(plan.title, /^TPMO Initiative Report \(/);
    for (const s of plan.slides) {
      const requests = JSON.parse(fs.readFileSync(join(dir, 'slides', s.batch), 'utf8'));
      assert.equal(requests.length, s.requests);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the cover slide is dated for the current month and year', () => {
  const { deck } = generate.buildDeck(groups);
  const cover = deck.slides.find((s) => s.label === 'Cover');
  assert.ok(textsOf(cover).includes(generate.coverMonthYear()));
});

const DRIVE_PAGE_SCALE = 0.75;
function fontSizeOf(slide, text) {
  const insert = slide.requests.find((r) => r.insertText && r.insertText.text === text);
  assert.ok(insert, `${slide.label} has no text box holding ${JSON.stringify(text.slice(0, 40))}`);
  const { objectId } = insert.insertText;
  const style = slide.requests.find(
    (r) =>
      r.updateTextStyle &&
      r.updateTextStyle.objectId === objectId &&
      r.updateTextStyle.textRange &&
      r.updateTextStyle.textRange.type === 'ALL'
  );
  assert.ok(style, `${slide.label} sets no whole-box text style on ${objectId}`);
  return style.updateTextStyle.style.fontSize.magnitude;
}

test('overview and status update text are 10 pt, scaled to the 10-inch Drive page', () => {
  const { deck } = generate.buildDeck(groups);
  const withUpdate = groups
    .flatMap((g) => g.initiatives)
    .find((i) => generate.clean(i.statusUpdate));
  assert.ok(withUpdate, 'the sample data has no initiative with a Status Update');
  const slide = deck.slides.find((s) => s.label === `Detail: ${withUpdate.name}`);
  assert.ok(slide, `no detail slide for ${withUpdate.name}`);
  assert.equal(fontSizeOf(slide, generate.clean(withUpdate.overview)), 10 * DRIVE_PAGE_SCALE);
  assert.equal(fontSizeOf(slide, generate.clean(withUpdate.statusUpdate)), 10 * DRIVE_PAGE_SCALE);
});

const SLIDE_WIDTH_EMU = 9144000;
const HALF_INCH_EMU = 457200;
const hexOf = ({ rgbColor: c }) =>
  ['red', 'green', 'blue']
    .map((k) =>
      Math.round((c[k] || 0) * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')
    .toUpperCase();

test('every detail slide in a section uses that section\'s epic size', () => {
  const section = JSON.parse(JSON.stringify(groups[0]));
  section.initiatives = section.initiatives.slice(0, 2);
  section.initiatives.forEach((init) => {
    init.epics = [
      { name: 'Auth', status: 'Open' },
      { name: 'Billing', status: 'Done' },
    ];
  });
  const expected = generate.computeSectionEpicFont(section) * DRIVE_PAGE_SCALE;
  const { deck } = generate.buildDeck([section]);
  const details = deck.slides.filter((s) => s.label.startsWith('Detail: '));
  assert.equal(details.length, 2);
  for (const slide of details) {
    const cellSizes = slide.requests
      .filter((r) => r.updateTextStyle && r.updateTextStyle.cellLocation)
      .map((r) => r.updateTextStyle.style.fontSize && r.updateTextStyle.style.fontSize.magnitude);
    assert.ok(cellSizes.includes(expected), `${slide.label}: ${cellSizes} lacks ${expected}`);
  }
});

test('summary and detail slides use the cream background and a full-width blue top bar', () => {
  const { deck } = generate.buildDeck(groups);
  const pages = deck.slides.filter((s) => /^(Summary|Detail): /.test(s.label));
  assert.equal(pages.length, groups.length + groups.reduce((n, g) => n + g.initiatives.length, 0));
  for (const slide of pages) {
    const background = slide.requests.find((r) => r.updatePageProperties);
    assert.ok(background, `${slide.label} sets no page background`);
    const bgColor =
      background.updatePageProperties.pageProperties.pageBackgroundFill.solidFill.color;
    assert.equal(hexOf(bgColor), 'FCF4E8', slide.label);

    // The top bar: a shape at the top edge that spans the 10-inch page and is under half an inch tall.
    const bars = slide.requests.filter(
      (r) =>
        r.createShape &&
        r.createShape.elementProperties.transform.translateY === 0 &&
        r.createShape.elementProperties.size.width.magnitude === SLIDE_WIDTH_EMU &&
        r.createShape.elementProperties.size.height.magnitude < HALF_INCH_EMU
    );
    assert.equal(bars.length, 1, `${slide.label} should have exactly one full-width top bar`);
    const [bar] = bars;
    const fill = slide.requests.find(
      (r) =>
        r.updateShapeProperties && r.updateShapeProperties.objectId === bar.createShape.objectId
    );
    assert.ok(fill, `${slide.label} never fills its top bar`);
    assert.equal(
      hexOf(fill.updateShapeProperties.shapeProperties.shapeBackgroundFill.solidFill.color),
      '0074E8',
      slide.label
    );
  }
});

test('overflowing tables are named in the warnings', () => {
  const longEpics = JSON.parse(JSON.stringify(groups));
  const first = longEpics[0].initiatives[0];
  first.epics = Array.from({ length: 40 }, (_, i) => ({ name: `Epic ${i + 1}`, status: 'Open' }));
  assert.ok(
    generate
      .buildDeck(longEpics)
      .warnings.includes(`the epics table for ${first.name} (40 epics) runs past the bottom margin`)
  );

  const longSummary = [
    { ...groups[0], initiatives: Array.from({ length: 12 }, () => groups[0].initiatives[0]) },
  ];
  assert.ok(
    generate
      .buildDeck(longSummary)
      .warnings.some((w) => /^the summary table for .+ runs past the bottom margin$/.test(w))
  );
});

test('an initiative with no Status Update gets the fallback text on its detail slide', () => {
  for (const blank of [null, '']) {
    const copy = JSON.parse(JSON.stringify(groups));
    const init = copy[0].initiatives[0];
    init.statusUpdate = blank;
    const { deck } = generate.buildDeck(copy);
    const slide = deck.slides.find((s) => s.label === `Detail: ${init.name}`);
    assert.ok(textsOf(slide).includes('No Status Update in Jira.'), String(blank));
  }
});

test('the script has no PptxGenJS, vendor path, network call, or sibling-skill read', () => {
  const src = readFileSync(join(__dirname, '../scripts/slides_requests.js'), 'utf8');
  assert.doesNotMatch(src, /pptxgen|vendor|fetch\(|tpm-initiative-review|TPMO_ASSETS_DIR/i);
});
