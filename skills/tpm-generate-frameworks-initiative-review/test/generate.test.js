const { test } = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const generate = require('../scripts/generate.js');

const FIXTURES = path.join(__dirname, 'fixtures');
const SCRIPT = path.join(__dirname, '../scripts/generate.js');
const EXTRACT = path.join(__dirname, '../scripts/extract_jira.py');
const PRIOR = path.join(__dirname, '../scripts/prior_review.py');
const PALETTE = new Set([
  'FCF4E8',
  'FFFFFF',
  '333333',
  '0074E8',
  '8C4CBD',
  '66CC66',
  'FBAD17',
  'C0392B',
  '1F7A3D',
]);

function authored() {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES, 'authored.json'), 'utf8'));
}

function extract() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'review-'));
  const out = path.join(dir, 'extract.json');
  const run = childProcess.spawnSync(
    'python3',
    [
      '-I',
      EXTRACT,
      '--initiative-key',
      'TPMO-9001',
      '--generated',
      '2026-11-03',
      '--out',
      out,
      path.join(FIXTURES, 'jira_initiative.json'),
      path.join(FIXTURES, 'jira_epics.json'),
    ],
    { encoding: 'utf8' }
  );
  assert.equal(run.status, 0, run.stderr);
  return { dir, out, data: JSON.parse(fs.readFileSync(out, 'utf8')) };
}

function merged(patch) {
  const { data } = extract();
  const base = generate.mergeInputs(data, authored());
  return patch ? patch(base) || base : base;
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

async function build(data) {
  const PptxGenJS = require(path.join(__dirname, '../references/vendor/pptxgenjs/pptxgen.cjs.js'));
  const { pptx, slideTitles } = generate.buildDeck(data, PptxGenJS);
  const buf = Buffer.from(await pptx.write({ outputType: 'nodebuffer' }));
  const zip = readZip(buf);
  const slides = [...zip.keys()]
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
  return { slideTitles, xml: slides.map((n) => zip.get(n)()) };
}

test('the sample data validates', () => {
  assert.deepEqual(generate.validate(merged()), []);
});

test('validate names each problem on a generate: line', () => {
  const bad = merged((d) => {
    d.why['TPMO-9101'] = { tags: ['VIBES'], text: 'x' };
    delete d.why['TPMO-9108'];
    d.themes = [];
    d.next[0].type = 'Meeting';
    d.initiative.subtitle = 'x'.repeat(161);
    d.lead_drafts.fyi = ['x'.repeat(71)];
    d.moves = Array.from({ length: 6 }, () => ({
      epic: 'E',
      change: 'c',
      when: '1/1',
      direction: 'Later',
    }));
    d.prior = {
      date: '2026-10-20',
      rows: [{ type: 'Decision', focus: 'f', outcome: 'Maybe', happened: 'h' }],
    };
  });
  const errors = generate.validate(bad);
  assert.ok(errors.every((e) => e.startsWith('generate: ')));
  assert.ok(errors.some((e) => e.includes('why.TPMO-9101.tags')));
  assert.ok(errors.some((e) => e.includes('why.TPMO-9108 needs tags and text')));
  assert.ok(errors.some((e) => e.includes('themes needs 1–5')));
  assert.ok(errors.some((e) => e.includes('next[0].type')));
  assert.ok(errors.some((e) => e.includes('initiative.subtitle is 161 characters')));
  assert.ok(errors.some((e) => e.includes('lead_drafts.fyi has a line over 70 characters')));
  assert.ok(errors.some((e) => e.includes('moves needs 0–5')));
  assert.ok(errors.some((e) => e.includes('prior.rows[0].outcome')));
});

test('a Critical or At Risk capability without a why is refused; On Track needs none', () => {
  const data = merged();
  const flagged = generate.attentionCapabilities(data.capabilities).map((c) => c.key);
  assert.deepEqual(flagged, ['TPMO-9102', 'TPMO-9101', 'TPMO-9108']);
  assert.equal(Object.keys(data.why).length, 3);
});

test('attention rows list Critical first; the rest run in progress, open, then done', () => {
  const { capabilities } = merged();
  assert.deepEqual(
    generate.attentionCapabilities(capabilities).map((c) => c.key),
    ['TPMO-9102', 'TPMO-9101', 'TPMO-9108']
  );
  assert.deepEqual(
    generate.restCapabilities(capabilities).map((c) => c.key),
    ['TPMO-9103', 'TPMO-9104', 'TPMO-9105', 'TPMO-9106', 'TPMO-9107']
  );
});

test('health counts and the pill', () => {
  const data = merged();
  assert.deepEqual(generate.healthCounts(data.capabilities), {
    green: 3,
    yellow: 2,
    red: 1,
    notStarted: 1,
    done: 1,
  });
  assert.deepEqual(generate.pillFor(data.initiative, data.capabilities), {
    text: 'On Track',
    tone: 'green',
  });
  // Computed from in-progress capabilities only: the Critical one here is On Hold.
  assert.deepEqual(generate.pillFor({ rag: null }, data.capabilities), {
    text: 'At Risk (computed)',
    tone: 'yellow',
  });
  const critical = [{ key: 'A-1', status: 'In Progress', rag: 'Critical (Red)' }];
  assert.deepEqual(generate.pillFor({ rag: null }, critical), {
    text: 'Critical (computed)',
    tone: 'red',
  });
  assert.equal(
    generate.pillFor({ rag: null }, [{ key: 'A-1', status: 'Not Started', rag: null }]),
    null
  );
});

test('chunk keeps one page for an empty list and splits long ones', () => {
  assert.deepEqual(generate.chunk([], 6), [[]]);
  assert.deepEqual(
    generate.chunk([1, 2, 3, 4, 5, 6, 7], 6).map((p) => p.length),
    [4, 3]
  );
  const nineteen = Array.from({ length: 19 }, (_, i) => i);
  assert.deepEqual(
    generate.chunk(nineteen, 17).map((p) => p.length),
    [10, 9]
  );
  assert.deepEqual(
    generate.chunk([1, 2, 3, 4, 5, 6], 6).map((p) => p.length),
    [6]
  );
});

test('names are shortened, carried rows are marked, and files are named with key and date', () => {
  assert.equal(generate.capabilityName({ key: 'A-1', name: 'x'.repeat(60) }, {}).length, 46);
  assert.equal(generate.capabilityName({ key: 'A-1', name: 'Long' }, { 'A-1': 'Short' }), 'Short');
  assert.equal(generate.carriedSuffix(0), '');
  assert.equal(generate.carriedSuffix(1), '  [Carried over]');
  assert.equal(generate.carriedSuffix(2), '  [Carried over 2x]');
  assert.equal(
    generate.fileBaseName({ key: 'TPMO-44' }, '2026-11-03'),
    'TPMO-44 Initiative Review 2026-11-03'
  );
});

test('without a prior review the deck has 7 slides and says 14 days', async () => {
  const { slideTitles, xml } = await build(merged());
  assert.equal(slideTitles.length, 7);
  assert.ok(xml[0].includes('Moved in the last 14 days (since 10/20)'));
  assert.ok(!xml.some((x) => x.includes('Did last review')));
});

test('with a prior review the deck adds the last-focus slide and says last review', async () => {
  const data = merged((d) => {
    d.prior = {
      date: '2026-10-20',
      rows: [
        {
          type: 'Decision',
          focus: 'TPMO-9101 confirm start',
          outcome: 'Not done',
          happened: 'No change since the last review',
        },
      ],
    };
  });
  const { slideTitles, xml } = await build(data);
  assert.equal(slideTitles.length, 8);
  assert.equal(slideTitles[5], "Did last review's focus happen?");
  assert.ok(xml[0].includes('Moved since last review (10/20)'));
  assert.ok(xml[5].includes('Not done'));
});

test('every slide names the Jira key and the generation date; a carried row is marked', async () => {
  const { xml } = await build(merged());
  xml.forEach((x) => assert.ok(x.includes('TPMO-9001 Initiative Review · Generated 2026-11-03')));
  assert.ok(xml[5].includes('[Carried over 2x]'));
  assert.ok(!xml.some((x) => /prototype/i.test(x)));
});

test('more than six flagged capabilities split across slides and renumber the pages', async () => {
  const data = merged((d) => {
    for (let i = 0; i < 6; i++) {
      const key = `TPMO-95${i}`;
      d.capabilities.push({
        key,
        name: `Extra ${i}`,
        status: 'In Progress',
        rag: 'At Risk (Yellow)',
        em: 'Alex Rivera',
        eap: null,
        ga: null,
        update: '2026-11-02',
      });
      d.why[key] = { tags: ['CAPACITY'], text: 'Short on people.' };
    }
  });
  const { slideTitles, xml } = await build(data);
  assert.equal(slideTitles.filter((t) => t.startsWith('Needs attention')).length, 2);
  assert.ok(xml[1].includes('CAPABILITY HEALTH · 1 OF 3'));
  assert.ok(xml[3].includes('CAPABILITY HEALTH · 3 OF 3'));
});

test('slide colors stay inside the Workiva palette (no greys)', async () => {
  const data = merged((d) => {
    d.prior = {
      date: '2026-10-20',
      rows: ['Done', 'Partial', 'Not done', 'Dropped', '[Confirm]'].map((outcome) => ({
        type: 'Decision',
        focus: 'f',
        outcome,
        happened: 'h',
      })),
    };
  });
  const { xml } = await build(data);
  const used = new Set(
    xml.flatMap((x) =>
      [...x.matchAll(/srgbClr val="([0-9A-Fa-f]{6})"/g)].map((m) => m[1].toUpperCase())
    )
  );
  const stray = [...used].filter((c) => !PALETTE.has(c));
  assert.deepEqual(stray, []);
});

test('Done capabilities get a dark-green pill and the People column lists known roles', async () => {
  const { xml } = await build(merged());
  const table = xml.slice(1, 3).join('');
  assert.ok(table.includes('1F7A3D'), 'Done pill uses the dark green');
  assert.match(table, />Done</);
  const people = xml.slice(1, 3).join('');
  for (const role of ['PM', 'EM', 'Eng', 'UX', 'TPM']) assert.ok(people.includes(`>${role} <`));
  assert.ok(people.includes('Pat M.') && people.includes('Dana C.') && people.includes('Jo L.'));
});

test('CLI writes the deck, prints the slide list, and refuses bad data without writing', () => {
  const { dir, out } = extract();
  const deck = path.join(dir, 'deck.pptx');
  const authoredPath = path.join(dir, 'authored.json');
  fs.writeFileSync(authoredPath, JSON.stringify(authored()));
  const ok = childProcess.spawnSync(
    'node',
    [SCRIPT, '--extract', out, '--authored', authoredPath, '--out', deck],
    { encoding: 'utf8' }
  );
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(fs.statSync(deck).size > 10000);
  assert.match(ok.stdout, /slide 1: Example Platform Reliability/);

  const bad = authored();
  bad.why = {};
  fs.writeFileSync(authoredPath, JSON.stringify(bad));
  const badDeck = path.join(dir, 'bad.pptx');
  const fail = childProcess.spawnSync(
    'node',
    [SCRIPT, '--extract', out, '--authored', authoredPath, '--out', badDeck],
    { encoding: 'utf8' }
  );
  assert.equal(fail.status, 1);
  assert.match(fail.stderr, /generate: why\.TPMO-9102 needs tags and text/);
  assert.ok(!fs.existsSync(badDeck));

  const usage = childProcess.spawnSync('node', [SCRIPT], { encoding: 'utf8' });
  assert.equal(usage.status, 2);
});

test('the next-2-weeks rows of a built deck read back through prior_review.py with their carried counts', () => {
  const { dir, out } = extract();
  const deck = path.join(dir, 'deck.pptx');
  const authoredPath = path.join(dir, 'authored.json');
  fs.writeFileSync(authoredPath, JSON.stringify(authored()));
  const built = childProcess.spawnSync(
    'node',
    [SCRIPT, '--extract', out, '--authored', authoredPath, '--out', deck],
    { encoding: 'utf8' }
  );
  assert.equal(built.status, 0, built.stderr);
  const read = childProcess.spawnSync('python3', ['-I', PRIOR, deck], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const rows = JSON.parse(read.stdout).rows;
  assert.deepEqual(
    rows.map((r) => [r.type, r.carried]),
    [
      ['Decision', 0],
      ['Check-in', 2],
    ]
  );
  assert.equal(rows[1].focus, 'TPMO-9108 Runbook automation: schedule the security review.');
  assert.equal(rows[1].who, 'Sam Chen');
});

test('table cell margins are fractions of an inch so Google Slides keeps text inside its cells', async () => {
  const data = merged((d) => {
    d.prior = {
      date: '2026-10-20',
      rows: [{ type: 'Decision', focus: 'f', outcome: 'Done', happened: 'h' }],
    };
  });
  const { xml } = await build(data);
  const margins = xml.flatMap((x) =>
    [...x.matchAll(/<a:tcPr[^>]*?\bmar[LR]="(\d+)"/g)].map((m) => Number(m[1]))
  );
  assert.ok(margins.length > 50, 'expected table cells in the deck');
  const largest = Math.max(...margins);
  assert.ok(
    largest <= 182880,
    `a table cell margin is ${largest / 914400} inches; the limit is 0.2`
  );
});

test('slide 5 has four prompts, no decisions row, with drafts and no overflow past the safe area', async () => {
  const { slideTitles, xml } = await build(merged());
  const slide5 = xml[4];
  assert.equal(slideTitles[4], 'Concerns, asks and FYIs');
  for (const label of [
    'Biggest concerns right now',
    'Questions we can\u2019t answer yet',
    'What we need from pillar leads',
    'FYI, no action needed',
  ])
    assert.ok(slide5.includes(label), label);
  assert.ok(!slide5.includes('Decisions needed from pillar leads'));
  assert.ok(slide5.includes('TPMO-9101: confirm the start date; Alex Rivera, by 11/10'));
  const bottoms = [
    ...slide5.matchAll(/<a:off x="\d+" y="(\d+)"\/><a:ext cx="\d+" cy="(\d+)"\/>/g),
  ].map((m) => (Number(m[1]) + Number(m[2])) / 914400);
  const shapes = bottoms.filter((b) => b < 7);
  assert.ok(
    Math.max(...shapes) <= 6.72,
    `content reaches ${Math.max(...shapes)} inches; the safe area ends at 6.71`
  );
});

test('slide 1 says it is a pre-read', async () => {
  const { xml } = await build(merged());
  assert.ok(xml[0].includes('STATUS IN 60 SECONDS · PRE-READ'));
  assert.ok(xml[0].includes('PRE-READ - before the review'));
});

test('a lead_drafts.decisions key is rejected with a pointer to help', () => {
  const data = merged((d) => {
    d.lead_drafts = { ...d.lead_drafts, decisions: ['x'] };
  });
  assert.ok(generate.validate(data).some((e) => e.includes('lead_drafts.decisions was removed')));
});

test('drafted text is italic, values from Jira are not, and the footer explains it', async () => {
  const { xml } = await build(merged());
  const italicRuns = (x) =>
    [...x.matchAll(/<a:rPr[^>]*\bi="1"[^>]*>.*?<a:t>([^<]*)<\/a:t>/gs)].map((m) => m[1]);
  assert.ok(
    italicRuns(xml[0]).some((t) => t.includes('One GA date moved')),
    'slide 1 bullets are italic'
  );
  assert.ok(
    italicRuns(xml[1]).some((t) => t.includes('Requirements for the retirement plan')),
    'why text is italic'
  );
  assert.ok(!italicRuns(xml[1]).includes('Alex Rivera'), 'a manager name from Jira is not italic');
  assert.ok(
    italicRuns(xml[3]).some((t) => t.includes('One engineering manager owns')),
    'theme evidence is italic'
  );
  assert.ok(
    italicRuns(xml[5]).some((t) =>
      t.includes('TPMO-9101 API latency budget: confirm the start date')
    ),
    'focus rows are italic'
  );
  xml.forEach((x) => assert.ok(x.includes('Italic text is drafted from Jira')));
});

test('slide 4 is titled for what it holds: risks that span capabilities', async () => {
  const { slideTitles } = await build(merged());
  assert.equal(slideTitles[3], 'Risks that span capabilities');
});

test('a column with more than six milestones is refused so it cannot overflow its card', () => {
  const data = merged((d) => {
    d.coming[0].items = Array.from({ length: 7 }, (_, i) => ({
      when: `12/${i + 1}`,
      text: 't',
      key: 'TPMO-9101',
      tags: [],
    }));
  });
  assert.ok(generate.validate(data).some((e) => e.includes('coming[0].items needs 1–6')));
});
