const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const generate = require('../scripts/generate.js');

const FIXTURE = path.join(__dirname, 'fixtures/shareout_sample.json');
const SCRIPT = path.join(__dirname, '../scripts/generate.js');
const EMU = 914400;

function fixture() {
  return JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
}

// Minimal zip reader (central directory) so the test needs only Node built-ins.
function readZip(buf) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  assert.ok(eocd >= 0, 'zip end-of-central-directory record not found');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(off + 10);
    const size = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const local = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    entries.set(name, () => (method === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8'));
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

test('generate.js requires the vendored pptxgenjs CJS, not the npm package or another skill', () => {
  const src = fs.readFileSync(SCRIPT, 'utf8');
  assert.match(src, /require\('\.\.\/references\/vendor\/pptxgenjs\/pptxgen\.cjs\.js'\)/);
  assert.doesNotMatch(src, /require\(['"]pptxgenjs['"]\)/);
  assert.doesNotMatch(src, /tpm-initiative-report/);
});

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
  for (const n of [1, 3, 8, 12, 18]) {
    const t = generate.capabilityTableLayout(n);
    assert.ok(Math.abs(t.h - (n + 1) * t.rowH) < 0.002, `n=${n}`);
    assert.ok(t.y + t.h <= generate.LAYOUT.footer.y, `n=${n} table reaches the footer`);
    assert.ok(Math.abs(t.colW.reduce((a, b) => a + b, 0) - t.w) < 0.01, `n=${n} colW`);
    assert.equal(t.overflows, false);
  }
  assert.equal(generate.capabilityTableLayout(30).overflows, true);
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

test('owner falls back from assignee to PMO lead', () => {
  const [a, b] = fixture().initiatives;
  assert.equal(generate.ownerOf(a), 'Avery Example');
  assert.equal(generate.ownerOf(b), 'Jordan Sample');
  assert.equal(generate.ownerOf({ assignee: null, pmoLead: null }), 'Unassigned');
});

test('footer lists leads, UX only when present, and set dates only', () => {
  const [a, b] = fixture().initiatives[0].capabilities;
  assert.equal(
    generate.capabilityFooter(a),
    'Eng lead: Casey Example  ·  Product lead: Morgan Example  ·  UX lead: Taylor Example  ·  EAP 2026-11-16  ·  GA 2027-02-01'
  );
  assert.equal(generate.capabilityFooter(b), 'Eng lead: not set  ·  Product lead: Morgan Example');
});

test('layout keeps the pill clear of the title and the footer clear of the wordmark', () => {
  const L = generate.LAYOUT;
  assert.equal(generate.rectsOverlap(L.title, L.pill), false);
  assert.equal(generate.rectsOverlap(L.footer, L.wordmark), false);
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

test('parseArgs needs --data and a .pptx --out', () => {
  assert.equal(generate.parseArgs(['--data', 'a.json', '--out', 'b.pptx']).errors.length, 0);
  assert.equal(generate.parseArgs([]).errors.length, 2);
  assert.match(generate.parseArgs(['--data', 'a.json', '--out', 'b.pdf']).errors[0], /\.pptx/);
});

test('writeDeck writes a PPTX with the planned slides and a header-inclusive table frame', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shareout-'));
  try {
    const out = path.join(dir, 'nested', 'Stakeholder_Shareout_TPMO-1001_TPMO-1002.pptx');
    const data = fixture();
    const result = await generate.writeDeck(data, out);
    assert.equal(result.plan.length, 9);
    assert.deepEqual(result.warnings, ['TPMO-1102 has no Status Update in the data']);
    const zip = readZip(fs.readFileSync(out));
    const slides = [...zip.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    assert.equal(slides.length, 9);

    const overview = zip.get('ppt/slides/slide4.xml')();
    const layout = generate.capabilityTableLayout(3);
    const frame = overview.match(/<p:graphicFrame>[\s\S]*?<a:ext cx="\d+" cy="(\d+)"\/>/);
    assert.ok(frame, 'overview has a table');
    assert.equal(Number(frame[1]), Math.round(4 * layout.rowH * EMU));
    assert.equal((overview.match(/<a:tr /g) || []).length, 4);
    assert.match(overview, /Yellow/);
    assert.match(overview, /Health not set/);
    assert.match(overview, /TPMO-1102 Reusable Evidence Library · SHARED/);

    const emptyOverview = zip.get('ppt/slides/slide9.xml')();
    assert.doesNotMatch(emptyOverview, /<a:tbl>/);
    assert.match(emptyOverview, /Not started/);
    assert.match(emptyOverview, /No L2 capabilities are linked/);

    const shared = zip.get('ppt/slides/slide6.xml')();
    assert.match(shared, /SHARED with TPMO-1003/);
    assert.match(shared, /\[Add a decision or support needed from leadership\]/);

    const all = slides.map((s) => zip.get(s)()).join('\n');
    assert.match(all, /latin typeface="Roboto"/);
    assert.doesNotMatch(all, /On Track/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('writeDeck refuses invalid data and writes nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shareout-'));
  try {
    const out = path.join(dir, 'bad.pptx');
    await assert.rejects(generate.writeDeck({ initiatives: [] }, out), (err) => {
      assert.ok(err.errors.length >= 1);
      return true;
    });
    assert.equal(fs.existsSync(out), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
