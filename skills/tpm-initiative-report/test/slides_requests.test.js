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

test('coverMonthYear includes the current year', () => {
  assert.match(generate.coverMonthYear(), new RegExp(String(new Date().getFullYear())));
});

test('longestEpicName and computeSectionEpicFont stay bounded', () => {
  assert.equal(generate.longestEpicName([]), 'Epic');
  assert.equal(generate.longestEpicName([{ name: 'A' }, { name: 'Longer name' }]), 'Longer name');
  const font = generate.computeSectionEpicFont({
    initiatives: [{ epics: [{ name: 'Short' }, { name: 'Also short' }] }],
  });
  assert.ok(font >= 7 && font <= 15, font);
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

test('the script has no PptxGenJS, vendor path, network call, or sibling-skill read', () => {
  const src = readFileSync(join(__dirname, '../scripts/slides_requests.js'), 'utf8');
  assert.doesNotMatch(src, /pptxgen|vendor|fetch\(|tpm-initiative-review|TPMO_ASSETS_DIR/i);
});
