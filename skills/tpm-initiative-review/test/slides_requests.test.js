const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const generate = require('../scripts/slides_requests.js');

const FIXTURE = path.join(__dirname, 'fixtures/shareout_sample.json');
const SCRIPT = path.join(__dirname, '../scripts/slides_requests.js');

function fixture() {
  return JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
}

test('the sample fixture is valid', () => {
  assert.deepEqual(generate.validateData(fixture()), []);
});

test('slidePlan: cover, agenda, then divider + overview + one slide per L2, no asks rollup', () => {
  const plan = generate.slidePlan(fixture());
  assert.deepEqual(
    plan.map((e) => e.type),
    [
      'cover',
      'agenda',
      'divider',
      'overview',
      'capability',
      'capability',
      'capability',
      'divider',
      'overview',
    ]
  );
  assert.deepEqual(
    plan.filter((e) => e.type === 'capability').map((e) => e.capability.key),
    ['TPMO-1101', 'TPMO-1102', 'TPMO-1103']
  );
  assert.deepEqual(
    plan.filter((e) => e.type === 'divider').map((e) => e.accent),
    ['0074E8', '8C4CBD']
  );
});

test('slidePlan keeps the initiatives in the order given', () => {
  const data = fixture();
  data.initiatives.reverse();
  const keys = generate
    .slidePlan(data)
    .filter((e) => e.type === 'overview')
    .map((e) => e.initiative.key);
  assert.deepEqual(keys, ['TPMO-1002', 'TPMO-1001']);
});

test('capability table height counts the header row; no table for 0 L2s', () => {
  assert.equal(generate.tableHeight(3, 0.4), 1.6);
  assert.equal(generate.capabilityTableLayout(0), null);
  for (const n of [1, 3, 8, 12, 16]) {
    const t = generate.capabilityTableLayout(n);
    assert.ok(Math.abs(t.h - (n + 1) * t.rowH) < 0.002, `n=${n}`);
    assert.ok(t.y + t.h <= generate.LAYOUT.footer.y, `n=${n} table reaches the footer`);
    assert.ok(Math.abs(t.colW.reduce((a, b) => a + b, 0) - t.w) < 0.01, `n=${n} colW`);
    assert.ok(t.rowH >= generate.minRowHeight(t.fontSize) - 0.001, `n=${n} row shorter than text`);
    assert.equal(t.overflows, false);
  }
  assert.equal(generate.capabilityTableLayout(30).overflows, true);
});

test('table fonts shrink with the L2 count and never go below the 7 pt floor', () => {
  const sizes = [1, 8, 12, 14, 16, 18, 20].map((n) => generate.capabilityTableLayout(n).fontSize);
  assert.deepEqual(
    sizes,
    [...sizes].sort((a, b) => b - a)
  );
  assert.equal(sizes[0], 11);
  assert.ok(Math.min(...sizes) >= 7);
});

test('healthPill: stored words on the pill; unset and N/A are grey', () => {
  assert.deepEqual(generate.healthPill(null), {
    text: 'Health not set',
    fill: '6E7781',
    color: 'FFFFFF',
  });
  assert.equal(generate.healthPill('').text, 'Health not set');
  assert.equal(generate.healthPill('N/A').text, 'Not started');
  assert.equal(generate.healthPill('n/a').fill, generate.healthPill(null).fill);
  assert.equal(generate.healthPill('Green').fill, '3DAA6B');
  assert.equal(generate.healthPill('Yellow').fill, 'FBAD17');
  assert.equal(generate.healthPill('Red').fill, 'C0392B');
  assert.equal(generate.healthPill('Red').text, 'Red');
  assert.notEqual(generate.healthPill('Blue').text, 'On Track');
});

test("healthPill: Jira's Program Status options get their color and keep their words", () => {
  assert.deepEqual(generate.healthPill('On Track (Green)'), {
    text: 'On Track (Green)',
    fill: '3DAA6B',
    color: 'FFFFFF',
  });
  assert.deepEqual(generate.healthPill('At Risk (Yellow)'), {
    text: 'At Risk (Yellow)',
    fill: 'FBAD17',
    color: '333333',
  });
  assert.equal(generate.healthPill('Critical (Red)').fill, 'C0392B');
  assert.equal(generate.healthPill('N/A (Gray)').text, 'Not started');
  assert.equal(generate.healthPill('Paused (Blue)').fill, '6E7781');
  assert.equal(generate.healthPill('Reddish').fill, '6E7781');
});

test('parseDate reads month-name dates and parseQuarter reads quarters', () => {
  const iso = (v, now) => {
    const d = generate.parseDate(v, now);
    return d && d.toISOString().slice(0, 10);
  };
  assert.equal(iso('Nov 15, 2026'), '2026-11-15');
  assert.equal(iso('November 15 2026'), '2026-11-15');
  assert.equal(iso('Sept. 3rd, 2026'), '2026-09-03');
  assert.equal(iso('nov 15'), null);
  assert.equal(iso('Nov 15', '2026-11-16'), '2026-11-15');
  assert.equal(iso('Nov 15', new Date(Date.UTC(2027, 0, 5))), '2027-11-15');
  assert.equal(iso('Nov 31, 2026'), null);
  assert.equal(iso('Novx 15, 2026'), null);
  assert.equal(iso('November 2026'), null);
  assert.equal(iso('Yes, Nov 15, 2026'), null);
  assert.deepEqual(generate.parseQuarter('2026-Q4'), { year: 2026, quarter: 4 });
  assert.deepEqual(generate.parseQuarter('q1 2027'), { year: 2027, quarter: 1 });
  assert.equal(generate.parseQuarter('2026-Q5'), null);
  assert.equal(generate.parseQuarter('Q4'), null);
  assert.equal(generate.parseQuarter(null), null);
});

test('parseDate reads bracketed and ISO dates and rejects impossible ones', () => {
  assert.equal(generate.parseDate('10/27/2026').toISOString().slice(0, 10), '2026-10-27');
  assert.equal(generate.parseDate('9/2/26').toISOString().slice(0, 10), '2026-09-02');
  assert.equal(generate.parseDate('2027-02-01').toISOString().slice(0, 10), '2027-02-01');
  assert.equal(generate.parseDate('2026-02-30'), null);
  assert.equal(generate.parseDate('Design review 2026-11-20'), null);
  assert.equal(generate.parseDate(null), null);
});

test('capabilitySignals flags stale In Progress updates and passed dates on open L2s', () => {
  const cap = {
    status: 'In Progress',
    statusUpdate: '[10/1/2026] Old news.',
    milestones: { eap: '2026-10-15', ga: '2027-02-01' },
  };
  assert.deepEqual(generate.capabilitySignals(cap, '2026-11-04'), {
    stale: 34,
    unreadable: null,
    passed: ['EAP 2026-10-15'],
  });
  assert.equal(
    generate.capabilitySignals({ ...cap, statusUpdate: '[10/21/2026] x' }, '2026-11-04').stale,
    null
  );
  assert.equal(generate.capabilitySignals({ ...cap, status: 'Open' }, '2026-11-04').stale, null);
  assert.deepEqual(generate.capabilitySignals({ ...cap, status: 'Done' }, '2026-11-04').passed, []);
  assert.deepEqual(generate.capabilitySignals({ status: 'Open' }, '2026-11-04'), {
    stale: null,
    unreadable: null,
    passed: [],
  });
});

test('capabilitySignals flags a passed GA date, a 15-day-old update, and not a same-day EAP', () => {
  const cap = { status: 'In Progress', statusUpdate: '[10/20/2026] x', milestones: {} };
  assert.deepEqual(
    generate.capabilitySignals({ status: 'Open', milestones: { ga: '2026-11-03' } }, '2026-11-04')
      .passed,
    ['GA 2026-11-03']
  );
  assert.deepEqual(
    generate.capabilitySignals({ status: 'Open', milestones: { eap: '2026-11-04' } }, '2026-11-04')
      .passed,
    []
  );
  assert.equal(generate.capabilitySignals(cap, '2026-11-04').stale, 15);
});

test('the stale check reads every date style the Status Update card accepts', () => {
  ['[10.27.2026] old', '[2026/10/27] old', '[10-27-2026] old', '[2026-10-27] old'].forEach(
    (statusUpdate) => {
      const cap = { status: 'In Progress', statusUpdate, milestones: {} };
      const signals = generate.capabilitySignals(cap, '2026-12-01');
      assert.equal(signals.stale, 35, statusUpdate);
      assert.equal(signals.unreadable, null, statusUpdate);
    }
  );
  assert.equal(generate.parseDate('10.27.26').toISOString().slice(0, 10), '2026-10-27');
  assert.equal(generate.parseDate('2026/10/27').toISOString().slice(0, 10), '2026-10-27');
  assert.equal(generate.parseDate('10/27.2026'), null);
});

test('an In Progress Status Update date that cannot be read is named in a warning', () => {
  const data = fixture();
  const [inbox] = data.initiatives[0].capabilities;
  inbox.statusUpdate = '[2026.13.45] Old news.';
  inbox.statusUpdateDate = '2026.13.45';
  const cap = { status: 'In Progress', statusUpdate: '[2026.13.45] x', milestones: {} };
  assert.equal(generate.capabilitySignals(cap, '2026-12-01').unreadable, '2026.13.45');
  assert.equal(
    generate.capabilitySignals({ ...cap, status: 'Open' }, '2026-12-01').unreadable,
    null
  );
  assert.ok(
    generate
      .dataWarnings(data)
      .includes(
        'TPMO-1101 is In Progress and its Status Update date [2026.13.45] could not be read, so its age was not checked'
      )
  );
});

test('dataWarnings names stale updates and passed dates for the delivery note', () => {
  const data = fixture();
  data.pulledAt = '2026-12-01';
  assert.deepEqual(generate.dataWarnings(data), [
    'TPMO-1101 is In Progress and its Status Update is 35 days old',
    'TPMO-1101 is In Progress with a passed milestone date: EAP 2026-11-16',
    'TPMO-1102 has no Status Update in the data',
  ]);
});

test('the logo comes from --assets URLs, steel on light slides and white on dividers', () => {
  const urls = {
    'workiva-logo-steel.png': 'https://assets.example/steel.png',
    'workiva-logo-white.png': 'https://assets.example/white.png',
  };
  const { deck, plan } = generate.buildDeck(fixture(), urls);
  const imageUrls = (slide) =>
    slide.requests.filter((r) => r.createImage).map((r) => r.createImage.url);
  deck.slides.forEach((slide, i) => {
    const divider = plan[i].type === 'divider';
    assert.deepEqual(
      imageUrls(slide),
      [divider ? urls['workiva-logo-white.png'] : urls['workiva-logo-steel.png']],
      `slide ${i + 1} (${slide.label})`
    );
  });
  const plain = generate.buildDeck(fixture()).deck;
  plain.slides.forEach((slide) => assert.deepEqual(imageUrls(slide), []));
  assert.ok(
    plain.slides.every((s) => JSON.stringify(s.requests).includes('workiva')),
    'text wordmark without --assets'
  );
});

test('validateAssets accepts only the two logo names with public https URLs', () => {
  assert.deepEqual(
    generate.validateAssets({ 'workiva-logo-steel.png': 'https://assets.example/a.png' }),
    []
  );
  assert.match(
    generate.validateAssets({ 'other.png': 'https://assets.example/a.png' })[0],
    /not a known image/
  );
  assert.match(
    generate.validateAssets({ 'workiva-logo-white.png': 'http://assets.example/a.png' })[0],
    /public https URL/
  );
  assert.match(generate.validateAssets([])[0], /JSON object/);
});

test('empty risks and blockers get the placeholder lines; asks is only the placeholder', () => {
  const [, cap] = fixture().initiatives[0].capabilities;
  const cards = generate.capabilityCards(cap);
  assert.deepEqual(
    cards.map((c) => c.title),
    ['Quick status', 'Risks and concerns', 'Blockers', 'Asks of leadership']
  );
  const text = (c) => c.lines.map((l) => l.text);
  assert.deepEqual(text(cards[1]), [
    'None recorded in Jira.',
    '[Add anything the team wants leadership to hear]',
  ]);
  assert.deepEqual(text(cards[2]), ['None recorded.', '[Add a blocker here if one comes up]']);
  assert.deepEqual(text(cards[3]), ['[Add a decision or support needed from leadership]']);
  assert.ok(text(cards[0]).includes('No Status Update in Jira.'));
});

test('filled cards keep Jira text, the bracketed date, and set milestones only', () => {
  const [cap, , third] = fixture().initiatives[0].capabilities;
  const [quick, risks, blockers, asks] = generate.capabilityCards(cap);
  const quickText = quick.lines.map((l) => l.text).join('\n');
  assert.match(quickText, /^Jira status: In Progress/);
  assert.match(quickText, /\[10\/27\/2026\] Beta cohort/);
  assert.match(quickText, /Bulk reassign shipped/);
  assert.match(quickText, /EAP 2026-11-16 · GA 2027-02-01/);
  assert.doesNotMatch(quickText, /TBD|Next milestone/);
  assert.match(risks.lines[0].text, /Search latency/);
  assert.equal(blockers.lines[0].text, 'None recorded.');
  assert.equal(asks.lines.length, 1);
  const thirdQuick = generate.capabilityCards(third)[0].lines.map((l) => l.text);
  assert.ok(thirdQuick.some((t) => t.startsWith('Design review moved')));
  assert.ok(!thirdQuick.some((t) => t.startsWith('[')));
});

test('SHARED kicker names the other parents; unshared kicker does not', () => {
  const init = fixture().initiatives[0];
  assert.equal(
    generate.capabilityKicker(init, init.capabilities[1]),
    'L2 CAPABILITY · TPMO-1001 · TPMO-1102 · SHARED with TPMO-1003'
  );
  assert.equal(
    generate.capabilityKicker(init, init.capabilities[0]),
    'L2 CAPABILITY · TPMO-1001 · TPMO-1101'
  );
  assert.equal(generate.initiativeKicker(init), 'L1 INITIATIVE · TPMO-1001');
});

test('owner falls back from assignee to TPM lead', () => {
  const [a, b] = fixture().initiatives;
  assert.equal(generate.ownerOf(a), 'Avery Example');
  assert.equal(generate.ownerOf(b), 'Jordan Sample');
  assert.equal(generate.ownerOf({ assignee: null, tpmLead: null }), 'Unassigned');
});

test('footer lists leads, UX only when present, and set dates only', () => {
  const [a, b] = fixture().initiatives[0].capabilities;
  assert.equal(
    generate.capabilityFooter(a),
    'Eng lead: Casey Example  ·  Product lead: Morgan Example  ·  UX lead: Taylor Example  ·  EAP 2026-11-16  ·  GA 2027-02-01'
  );
  assert.equal(generate.capabilityFooter(b), 'Eng lead: not set  ·  Product lead: Morgan Example');
});

test('layout keeps the pill clear of the title and the footer clear of the logo', () => {
  const L = generate.LAYOUT;
  assert.equal(generate.rectsOverlap(L.title, L.pill), false);
  assert.equal(generate.rectsOverlap(L.footer, L.logo), false);
  assert.ok(L.logo.y + L.logo.h <= 7.5, 'logo stays on the page');
  assert.equal(generate.rectsOverlap(L.subline, L.body), false);
  const cards = generate.cardRects();
  for (let i = 0; i < cards.length; i++) {
    assert.ok(cards[i].y + cards[i].h <= L.footer.y, `card ${i} reaches the footer`);
    for (let j = i + 1; j < cards.length; j++)
      assert.equal(generate.rectsOverlap(cards[i], cards[j]), false, `cards ${i},${j}`);
  }
});

test('fitText shrinks, then trims whole words with an ellipsis', () => {
  const short = generate.fitText('Short text', 5, 1, 9, 14);
  assert.deepEqual(short, { text: 'Short text', fontSize: 14, trimmed: false });
  const long = generate.fitText('word '.repeat(2000).trim(), 5, 1, 9, 14);
  assert.equal(long.fontSize, 9);
  assert.equal(long.trimmed, true);
  assert.match(long.text, / …$/);
});

test('fitLines cuts only the longest line so status and dates stay', () => {
  const lines = [
    { text: 'Jira status: In Progress', placeholder: false },
    { text: 'update '.repeat(3000).trim(), placeholder: false },
    { text: 'EAP 2026-11-16 · GA 2027-02-01', placeholder: false },
  ];
  const fitted = generate.fitLines(lines, 5, 2, 9, 14);
  assert.equal(fitted.trimmed, true);
  assert.equal(fitted.lines[0].text, lines[0].text);
  assert.equal(fitted.lines[2].text, lines[2].text);
  assert.match(fitted.lines[1].text, /^update update .* …$/);
});

test('validateData reports one line per problem', () => {
  assert.deepEqual(generate.validateData([]), ['data must be a JSON object']);
  assert.deepEqual(generate.validateData({ pulledAt: '2026-10-29', initiatives: [] }), [
    'initiatives must be a non-empty array, in the order the user named them',
  ]);
  const data = fixture();
  data.pulledAt = '10/29/2026';
  data.initiatives[1].key = 'TPMO-1001';
  delete data.initiatives[1].capabilities;
  const caps = data.initiatives[0].capabilities;
  caps[0].statusUpdateDate = '10/28/2026';
  caps[1].sharedWith = ['TPMO-1001'];
  caps[2].name = '';
  caps[2].rag = 3;
  const errors = generate.validateData(data);
  assert.deepEqual(errors, [
    'pulledAt must be the date the data was pulled, as YYYY-MM-DD',
    'initiatives[0] (TPMO-1001).capabilities[0] (TPMO-1101).statusUpdateDate must be "10/27/2026", the bracketed date at the start of statusUpdate',
    'initiatives[0] (TPMO-1001).capabilities[1] (TPMO-1102).sharedWith[0] lists its own initiative TPMO-1001',
    'initiatives[0] (TPMO-1001).capabilities[2] (TPMO-1103).name must be a non-empty string',
    'initiatives[0] (TPMO-1001).capabilities[2] (TPMO-1103).rag must be a string or null',
    'initiatives[1] (TPMO-1001).key is a duplicate',
    'initiatives[1] (TPMO-1001).capabilities must be an array (use [] when no L2s are linked)',
  ]);
});

test('validateData catches a null statusUpdateDate when the text has a bracketed date', () => {
  const data = fixture();
  data.initiatives[0].capabilities[0].statusUpdateDate = null;
  assert.deepEqual(generate.validateData(data), [
    'initiatives[0] (TPMO-1001).capabilities[0] (TPMO-1101).statusUpdateDate is null but statusUpdate starts with the date [10/27/2026]',
  ]);
});

test('parseArgs needs --data and --out-dir and rejects anything else', () => {
  assert.equal(generate.parseArgs(['--data', 'a.json', '--out-dir', 'out']).errors.length, 0);
  assert.equal(generate.parseArgs([]).errors.length, 1);
  assert.match(generate.parseArgs(['--data', 'a.json']).errors[0], /--out-dir is required/);
  assert.match(generate.parseArgs(['--data', 'a.json', '--out', 'b.pptx']).errors[0], /unknown/);
});

function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shareout-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const inserted = (requests) => requests.filter((r) => r.insertText).map((r) => r.insertText.text);

test('buildDeck makes one slide per plan entry, each lint-clean, in plan order', () => {
  const { deck, plan } = generate.buildDeck(fixture());
  assert.equal(deck.slides.length, 9);
  assert.equal(deck.slides.length, plan.length);
  assert.deepEqual(deck.lint().errors, []);
  assert.deepEqual(
    deck.slides.map((s) => s.label),
    plan.map((e) => generate.slideLabel(e))
  );
});

test('writeBatches writes plan.json and one compact batch per slide', (t) => {
  const out = path.join(tmpDir(t), 'nested', 'slides');
  const { plan, warnings } = generate.writeBatches(fixture(), out);
  assert.equal(plan.slideCount, 9);
  assert.equal(plan.title, 'Stakeholder share-out: TPMO-1001, TPMO-1002 (2026-10-29)');
  assert.ok(warnings.includes('TPMO-1102 has no Status Update in the data'));
  const onDisk = JSON.parse(fs.readFileSync(path.join(out, 'plan.json'), 'utf8'));
  assert.deepEqual(
    onDisk.slides.map((s) => s.batch),
    Array.from({ length: 9 }, (_, i) => `batch-0${i + 1}.json`)
  );
  for (const s of onDisk.slides) {
    const text = fs.readFileSync(path.join(out, s.batch), 'utf8');
    assert.ok(!text.includes('\n'), `${s.batch} is not compact`);
    const requests = JSON.parse(text);
    assert.ok(Array.isArray(requests));
    assert.equal(requests.length, s.requests);
    assert.deepEqual(Object.keys(requests[0]), ['createSlide']);
  }
});

test('the content slides carry the contract text, the health words, and the SHARED marker', (t) => {
  const { deck } = generate.buildDeck(fixture());
  const texts = deck.slides.map((s) => inserted(s.requests).join('\n'));
  assert.match(texts[0], /STAKEHOLDER SHARE-OUT/);
  assert.match(texts[0], /Data pulled from Jira on October 29, 2026/);
  assert.match(texts[3], /TPMO-1102 Reusable Evidence Library · SHARED/);
  assert.match(texts[3], /Yellow/);
  assert.match(texts[3], /Health not set/);
  assert.match(texts[5], /SHARED with TPMO-1003/);
  assert.match(texts[5], /\[Add a decision or support needed from leadership\]/);
  assert.match(texts[8], /Not started/);
  assert.match(texts[8], /No L2 capabilities are linked/);
  assert.doesNotMatch(texts.join('\n'), /On Track/);
  void t;
});

test('overview table has a header row plus one row per L2; an empty initiative has none', () => {
  const { deck } = generate.buildDeck(fixture());
  const tables = (slide) => slide.requests.filter((r) => r.createTable).map((r) => r.createTable);
  const [created] = tables(deck.slides[3]);
  assert.equal(created.rows, 4);
  assert.equal(created.columns, 4);
  assert.deepEqual(tables(deck.slides[8]), []);
  const rowHeights = deck.slides[3].requests
    .filter((r) => r.updateTableRowProperties)
    .map((r) => r.updateTableRowProperties);
  const layout = generate.capabilityTableLayout(3);
  assert.equal(rowHeights[0].tableRowProperties.minRowHeight.unit, 'EMU');
  assert.ok(rowHeights[0].tableRowProperties.minRowHeight.magnitude > 0);
  assert.ok(layout.rowH > 0);
});

test('every text run is set in Roboto', () => {
  const { deck } = generate.buildDeck(fixture());
  const families = new Set();
  for (const slide of deck.slides)
    for (const r of slide.requests)
      if (r.updateTextStyle && r.updateTextStyle.style.fontFamily)
        families.add(r.updateTextStyle.style.fontFamily);
  assert.deepEqual([...families], ['Roboto']);
});

test('writeBatches refuses invalid data and writes nothing', (t) => {
  const out = path.join(tmpDir(t), 'bad');
  assert.throws(
    () => generate.writeBatches({ initiatives: [] }, out),
    (err) => err.errors.length >= 1
  );
  assert.equal(fs.existsSync(out), false);
});

test('CLI writes batches, and invalid data exits non-zero without writing', (t) => {
  const dir = tmpDir(t);
  const ok = spawnSync(
    process.execPath,
    [SCRIPT, '--data', FIXTURE, '--out-dir', path.join(dir, 'ok')],
    { encoding: 'utf8' }
  );
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /wrote 9 batch files/);
  assert.ok(fs.existsSync(path.join(dir, 'ok', 'batch-09.json')));
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, '{"initiatives": []}');
  const fail = spawnSync(
    process.execPath,
    [SCRIPT, '--data', bad, '--out-dir', path.join(dir, 'x')],
    {
      encoding: 'utf8',
    }
  );
  assert.equal(fail.status, 1);
  assert.match(fail.stderr, /slides_requests:/);
  assert.equal(fs.existsSync(path.join(dir, 'x')), false);
});

test('CLI --assets: a non-https URL exits 1 and writes nothing; https URLs reach the batches', (t) => {
  const dir = tmpDir(t);
  const run = (assetsFile, name) =>
    spawnSync(
      process.execPath,
      [SCRIPT, '--data', FIXTURE, '--out-dir', path.join(dir, name), '--assets', assetsFile],
      { encoding: 'utf8' }
    );
  const badAssets = path.join(dir, 'bad-assets.json');
  fs.writeFileSync(badAssets, '{"workiva-logo-steel.png":"http://x.example/a.png"}');
  const bad = run(badAssets, 'y');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /public https URL/);
  assert.equal(fs.existsSync(path.join(dir, 'y')), false);

  const goodAssets = path.join(dir, 'good-assets.json');
  fs.writeFileSync(
    goodAssets,
    JSON.stringify({
      'workiva-logo-steel.png': 'https://assets.example/steel.png',
      'workiva-logo-white.png': 'https://assets.example/white.png',
    })
  );
  const good = run(goodAssets, 'ok');
  assert.equal(good.status, 0, good.stderr);
  const batch = fs.readFileSync(path.join(dir, 'ok', 'batch-03.json'), 'utf8');
  assert.match(batch, /https:\/\/assets\.example\/(steel|white)\.png/);
});

test('a bad --assets path or file is reported as the assets file, not the data file', (t) => {
  const dir = tmpDir(t);
  const run = (assetsFile) =>
    spawnSync(
      process.execPath,
      [SCRIPT, '--data', FIXTURE, '--out-dir', path.join(dir, 'z'), '--assets', assetsFile],
      { encoding: 'utf8' }
    );
  const missing = run(path.join(dir, 'nope.json'));
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /cannot read assets file .*nope\.json/);
  assert.doesNotMatch(missing.stderr, /data file/);
  const notJson = path.join(dir, 'assets.txt');
  fs.writeFileSync(notJson, 'not json');
  const broken = run(notJson);
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /assets file .*assets\.txt is not valid JSON/);
  assert.equal(fs.existsSync(path.join(dir, 'z')), false);
});

test('the script has no PptxGenJS, vendor path, network call, or sibling-skill read', () => {
  const src = fs.readFileSync(SCRIPT, 'utf8');
  assert.doesNotMatch(src, /pptxgen|vendor|https?:\/\/|fetch\(|tpm-initiative-report/i);
});
