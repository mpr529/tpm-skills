import assert from 'node:assert/strict';
import * as childProcess from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';

import { defined } from '../../../scripts/assert-defined.ts';
import {
  hasFields,
  isArrayOf,
  isNumber,
  isRecord,
  isString,
  parseJson,
  readJson,
} from '../../../scripts/test-json.ts';
import type {
  CellLocation,
  Deck,
  Plan,
  RgbColor,
  Slide,
  SlideElement,
  SlidesRequest,
  TextRange,
  TextStyle,
} from '../scripts/slides_api.ts';
import * as generate from '../scripts/slides_requests.ts';
import type { Capability } from '../scripts/slides_requests.ts';

const isSlidesRequests = (value: unknown): value is SlidesRequest[] => isArrayOf(isRecord)(value);
const isPlan = (value: unknown): value is Plan =>
  isRecord(value) &&
  typeof value['slideCount'] === 'number' &&
  isArrayOf(isRecord)(value['slides']);
const isHeadsUp = (value: unknown): value is generate.HeadsUp =>
  isRecord(value) && isString(value['l1_key']) && typeof value['enrolled'] === 'boolean';

const FIXTURES = path.join(import.meta.dirname, 'fixtures');
const SCRIPT = path.join(import.meta.dirname, '../scripts/slides_requests.ts');
const EXTRACT = path.join(import.meta.dirname, '../scripts/extract_jira.ts');
const PRIOR = path.join(import.meta.dirname, '../scripts/prior_review.ts');
const PALETTE = new Set([
  'FCF4E8',
  'EEEEEE',
  'FFF1BF',
  'FFFFFF',
  '333333',
  '0074E8',
  '8C4CBD',
  '66CC66',
  'FBAD17',
  'C0392B',
  '1F7A3D',
]);

type Data = generate.ReviewData;
type Patch = (d: Data) => Data | void;

function mergeReview(args: Parameters<typeof generate.mergeInputs>[0]): Data {
  const data = generate.mergeInputs(args);
  generate.assertReviewData(data, (errors) => assert.fail(errors.join('\n')));
  return data;
}

/** Test data that breaks the schema on purpose. */
const invalid = <T>(value: unknown): T => value as T;

/** A capability with only the fields a test sets; the rest are null. */
const cap = (fields: Partial<generate.Capability> & { key: string }): generate.Capability => ({
  name: '',
  status: 'In Progress',
  rag: null,
  em: null,
  roles: null,
  co: null,
  eap: null,
  ga: null,
  update: null,
  status_update: null,
  ...fields,
});

/** The authored fixture, with the fields the tests rewrite. */
interface AuthoredFile {
  initiative: { subtitle: string; [key: string]: unknown };
  themes: { heads_up?: string[]; [key: string]: unknown }[];
  why: Record<string, { heads_up?: string[]; [key: string]: unknown }>;
  [key: string]: unknown;
}

interface ExtractFile {
  initiative: { key: string; title: string; rag: string | null };
  [key: string]: unknown;
}

const isAuthoredFile = (value: unknown): value is AuthoredFile =>
  isRecord(value) &&
  isRecord(value['initiative']) &&
  isArrayOf(isRecord)(value['themes']) &&
  isRecord(value['why']);

const isExtractFile = (value: unknown): value is ExtractFile =>
  isRecord(value) && isRecord(value['initiative']);

function authored(): AuthoredFile {
  return readJson(path.join(FIXTURES, 'authored.json'), isAuthoredFile, 'authored.json');
}

function extract(): { dir: string; out: string; data: ExtractFile } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'review-'));
  const out = path.join(dir, 'extract.json');
  const run = childProcess.spawnSync(
    process.execPath,
    [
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
  return { dir, out, data: readJson(out, isExtractFile, 'extract.json') };
}

function merged(patch?: Patch): Data {
  const { data } = extract();
  const base = mergeReview({ extract: data, authored: authored() });
  return patch ? patch(base) || base : base;
}

const hexOf = (c: RgbColor) =>
  [c.red, c.green, c.blue]
    .map((v) =>
      Math.round((v || 0) * 255)
        .toString(16)
        .padStart(2, '0')
    )
    .join('')
    .toUpperCase();

const textKey = (req: { objectId: string; cellLocation?: CellLocation }) =>
  req.cellLocation
    ? `${req.objectId}:${req.cellLocation.rowIndex}:${req.cellLocation.columnIndex}`
    : req.objectId;

interface ReadSlide {
  text: string;
  italic: string[];
  colors: Set<string>;
  boxes: { kind: string; bottom: number }[];
}

function readSlide(deck: Deck, slide: Slide): ReadSlide {
  const text = new Map<string, string>();
  const italic: string[] = [];
  const colors = new Set<string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== 'object') return;
    if ('red' in value || 'green' in value || 'blue' in value) colors.add(hexOf(value as RgbColor));
    Object.values(value).forEach(walk);
  };
  slide.requests.forEach((req) => {
    walk(req);
    if (req.insertText) text.set(textKey(req.insertText), req.insertText.text);
  });
  slide.requests.forEach((req) => {
    const u = req.updateTextStyle;
    if (!u || !u.style.italic) return;
    const full = text.get(textKey(u)) || '';
    const r = defined(u.textRange);
    italic.push(r.type === 'ALL' ? full : full.slice(r.startIndex, r.endIndex));
  });
  const inch = (emu: number) => emu / (914400 * deck.ptScale);
  return {
    text: [...text.values()].join('\n'),
    italic,
    colors,
    boxes: slide.elements.map((el) => ({ kind: el.kind, bottom: inch(el.y + el.h) })),
  };
}

function build(data: Data) {
  const { deck, slideTitles } = generate.buildDeck(data);
  return { deck, slideTitles, slides: deck.slides.map((s) => readSlide(deck, s)) };
}

test('the sample data validates', () => {
  assert.deepEqual(generate.validate(merged()), []);
});

test('validate names each problem on a slides_requests: line', () => {
  const bad = merged((d) => {
    d.why['TPMO-9101'] = { tags: ['VIBES'], text: 'x' };
    delete d.why['TPMO-9108'];
    d.themes = [];
    defined(d.next[0]).type = 'Meeting';
    d.initiative.subtitle = 'x'.repeat(241);
    defined(d.lead_drafts)['fyi'] = ['x'.repeat(71)];
    d.moves = Array.from({ length: 6 }, () => ({
      epic: 'E',
      change: 'c',
      when: '1/1',
      direction: 'Date Pushed Out',
    }));
    d.prior = {
      date: '2026-10-20',
      rows: [{ type: 'Decision', focus: 'f', outcome: 'Maybe', happened: 'h' }],
    };
  });
  const errors = generate.validate(bad);
  assert.ok(errors.every((e) => e.startsWith('slides_requests: ')));
  assert.ok(errors.some((e) => e.includes('why.TPMO-9101.tags')));
  assert.ok(errors.some((e) => e.includes('why.TPMO-9108 needs tags and text')));
  assert.ok(errors.some((e) => e.includes('themes needs 1–5')));
  assert.ok(errors.some((e) => e.includes('next[0].type')));
  assert.ok(errors.some((e) => e.includes('initiative.subtitle is 241 characters')));
  assert.ok(errors.some((e) => e.includes('lead_drafts.fyi has a line over 70 characters')));
  assert.ok(errors.some((e) => e.includes('moves needs 0–3')));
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
    noHealth: 0,
    done: 1,
  });
  assert.deepEqual(generate.pillFor(data.initiative, data.capabilities), {
    text: 'On Track',
    tone: 'green',
  });
  assert.deepEqual(generate.pillFor({ rag: null }, data.capabilities), {
    text: 'At Risk (computed)',
    tone: 'yellow',
  });
  const critical = [cap({ key: 'A-1', status: 'In Progress', rag: 'Critical (Red)' })];
  assert.deepEqual(generate.pillFor({ rag: null }, critical), {
    text: 'Critical (computed)',
    tone: 'red',
  });
  assert.equal(
    generate.pillFor({ rag: null }, [cap({ key: 'A-1', status: 'Not Started', rag: null })]),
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

test('without a prior review the deck has 8 slides and says 14 days', () => {
  const { slideTitles, slides } = build(merged());
  assert.equal(slideTitles.length, 8);
  assert.ok(defined(slides[1]).text.includes('Moved in the last 14 days (since 10/20)'));
  assert.ok(!slides.some((x) => x.text.includes('Did last review')));
});

test('with a prior review the deck adds the last-focus slide and says last review', () => {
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
  const { slideTitles, slides } = build(data);
  assert.equal(slideTitles.length, 9);
  assert.equal(slideTitles[6], "Did last review's focus happen?");
  assert.ok(defined(slides[1]).text.includes('Moved since last review (10/20)'));
  assert.ok(defined(slides[6]).text.includes('Not done'));
});

test('every slide names the Jira key and the generation date; a carried row is marked', () => {
  const { slides } = build(merged());
  slides.forEach((x) =>
    assert.ok(x.text.includes('TPMO-9001 Initiative Review · Generated 2026-11-03'))
  );
  assert.ok(defined(slides[6]).text.includes('[Carried over 2x]'));
  assert.ok(!slides.some((x) => /prototype/i.test(x.text)));
});

test('more than six flagged capabilities split across slides and renumber the pages', () => {
  const data = merged((d) => {
    for (let i = 0; i < 6; i++) {
      const key = `TPMO-95${i}`;
      d.capabilities.push(
        cap({
          key,
          name: `Extra ${i}`,
          status: 'In Progress',
          rag: 'At Risk (Yellow)',
          em: 'Alex Rivera',
          eap: null,
          ga: null,
          update: '2026-11-02',
        })
      );
      d.why[key] = { tags: ['CAPACITY'], text: 'Short on people.' };
    }
  });
  const { slideTitles, slides } = build(data);
  assert.equal(slideTitles.filter((t) => t.startsWith('Needs attention')).length, 2);
  assert.ok(defined(slides[2]).text.includes('CAPABILITY HEALTH · 1 OF 3'));
  assert.ok(defined(slides[4]).text.includes('CAPABILITY HEALTH · 3 OF 3'));
});

test('without Heads Up data six flagged capabilities fit one slide and a seventh starts another', () => {
  const attentionSlides = (extra: number) => {
    const data = merged((d) => {
      for (let i = 0; i < extra; i++) {
        const key = `TPMO-96${i}`;
        d.capabilities.push(
          cap({ key, name: `Extra ${i}`, status: 'In Progress', rag: 'At Risk (Yellow)' })
        );
        d.why[key] = { tags: ['CAPACITY'], text: 'Short on people.' };
      }
    });
    const flagged = generate.attentionCapabilities(data.capabilities).length;
    const titles = build(data).slideTitles.filter((t) => t.startsWith('Needs attention'));
    return [flagged, titles.length];
  };
  assert.deepEqual(attentionSlides(3), [6, 1]);
  assert.deepEqual(attentionSlides(4), [7, 2]);
});

test('slide colors stay inside the Workiva palette (no greys)', () => {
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
  const { slides } = build(data);
  const used = new Set(slides.flatMap((x) => [...x.colors]));
  assert.deepEqual(
    [...used].filter((c) => !PALETTE.has(c)),
    []
  );
});

test('Done capabilities get a dark-green pill and the People column lists known roles', () => {
  const { slides } = build(merged());
  const table = slides.slice(2, 4);
  assert.ok(
    table.some((s) => s.colors.has('1F7A3D')),
    'Done pill uses the dark green'
  );
  const text = table.map((s) => s.text).join('\n');
  assert.match(text, /^Done$/m);
  for (const role of ['PM', 'EM', 'Eng', 'UX', 'TPM']) assert.ok(text.includes(`${role}: `));
  assert.ok(
    text.includes('Pat Morgan') && text.includes('Dana Cho') && text.includes('Riley Park'),
    'People shows full First Last names'
  );
});

function buildFiles() {
  const { dir, out } = extract();
  const authoredPath = path.join(dir, 'authored.json');
  fs.writeFileSync(authoredPath, JSON.stringify(authored()));
  return { dir, out, authoredPath, outDir: path.join(dir, 'slides') };
}

test('CLI writes one batch per slide and a plan, prints the slide list, and refuses bad data', () => {
  const { dir, out, authoredPath, outDir } = buildFiles();
  const ok = childProcess.spawnSync(
    process.execPath,
    [SCRIPT, '--extract', out, '--authored', authoredPath, '--out-dir', outDir],
    { encoding: 'utf8' }
  );
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /slide 2: Example Platform Reliability/);
  const plan = readJson(path.join(outDir, 'plan.json'), isPlan, 'plan.json');
  assert.equal(plan.title, 'TPMO-9001 Initiative Review 2026-11-03');
  assert.equal(plan.slideCount, 8);
  plan.slides.forEach((s) => {
    const batch = readJson(path.join(outDir, s.batch), isSlidesRequests, s.batch);
    assert.ok(Array.isArray(batch) && batch.length > 10);
    assert.equal(defined(batch[0]).createSlide?.objectId, s.objectId);
  });

  const bad = authored();
  bad.why = {};
  fs.writeFileSync(authoredPath, JSON.stringify(bad));
  const badDir = path.join(dir, 'bad');
  const fail = childProcess.spawnSync(
    process.execPath,
    [SCRIPT, '--extract', out, '--authored', authoredPath, '--out-dir', badDir],
    { encoding: 'utf8' }
  );
  assert.equal(fail.status, 1);
  assert.match(fail.stderr, /slides_requests: why\.TPMO-9102 needs tags and text/);
  assert.ok(!fs.existsSync(badDir));

  const usage = childProcess.spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  assert.equal(usage.status, 2);
});

test('the built slides pass the layout lint: ids are valid and nothing runs off the page', () => {
  const { deck } = build(
    merged((d) => {
      d.prior = {
        date: '2026-10-20',
        rows: [{ type: 'Decision', focus: 'f', outcome: 'Done', happened: 'h' }],
      };
    })
  );
  assert.deepEqual(deck.lint().errors, []);
});

test('the next-2-weeks rows of a built slide read back through prior_review.ts with their carried counts', () => {
  const { deck } = build(merged());
  const focus = defined(deck.slides[6]);
  const cells = new Map<string, string>();
  let title = '';
  focus.requests.forEach((req) => {
    const ins = req.insertText;
    if (!ins) return;
    if (ins.cellLocation) {
      cells.set(`${ins.cellLocation.rowIndex}:${ins.cellLocation.columnIndex}`, ins.text);
    } else if (/focus be in the next 2 weeks/.test(ins.text)) {
      title = ins.text;
    }
  });
  const rowCount = Math.max(...[...cells.keys()].map((k) => Number(k.split(':')[0]))) + 1;
  const tableRows = Array.from({ length: rowCount }, (_, r) => ({
    tableCells: [0, 1, 2, 3].map((c) => ({
      text: { textElements: [{ textRun: { content: cells.get(`${r}:${c}`) || '\n' } }] },
    })),
  }));
  const slide = {
    pageElements: [
      { shape: { text: { textElements: [{ textRun: { content: title } }] } } },
      { table: { tableRows } },
    ],
  };
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'prior-')), 'presentation.json');
  fs.writeFileSync(file, JSON.stringify({ content: { slides: [slide] } }));
  const read = childProcess.spawnSync(process.execPath, [PRIOR, file], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const rows = parseJson(
    read.stdout,
    hasFields<{ rows: { type: string; focus: string; who: string; carried: number }[] }>({
      rows: isArrayOf(
        hasFields<{ type: string; focus: string; who: string; carried: number }>({
          type: isString,
          focus: isString,
          who: isString,
          carried: isNumber,
        })
      ),
    }),
    'prior_review output'
  ).rows;
  assert.deepEqual(
    rows.map((r) => [r.type, r.carried]),
    [
      ['Decision', 0],
      ['Check-in', 2],
    ]
  );
  assert.equal(
    defined(rows[1]).focus,
    'TPMO-9108 Runbook automation: schedule the security review.'
  );
  assert.equal(defined(rows[1]).who, 'Sam Chen');
});

test('slide 5 has four prompts, no decisions row, with drafts and no overflow past the safe area', () => {
  const { slideTitles, slides } = build(merged());
  const slide5 = defined(slides[5]);
  assert.equal(slideTitles[5], 'Concerns, asks and FYIs');
  for (const label of [
    'Biggest concerns right now',
    'Questions we can’t answer yet',
    'What we need from pillar leads',
    'FYI, no action needed',
  ])
    assert.ok(slide5.text.includes(label), label);
  assert.ok(!slide5.text.includes('Decisions needed from pillar leads'));
  assert.ok(slide5.text.includes('TPMO-9101: confirm the start date; Alex Rivera, by 11/10'));
  const content = slide5.boxes.map((b) => b.bottom).filter((b) => b < 7);
  assert.ok(
    Math.max(...content) <= 6.72,
    `content reaches ${Math.max(...content)} inches; the safe area ends at 6.71`
  );
});

test('slide 1 says it is a pre-read', () => {
  const { slides } = build(merged());
  assert.ok(defined(slides[1]).text.includes('STATUS IN 60 SECONDS · PRE-READ'));
  assert.ok(defined(slides[1]).text.includes('PRE-READ - before the review'));
});

test('a lead_drafts.decisions key is rejected with a pointer to help', () => {
  const data = merged((d) => {
    d.lead_drafts = { ...d.lead_drafts, decisions: ['x'] };
  });
  assert.ok(generate.validate(data).some((e) => e.includes('lead_drafts.decisions was removed')));
});

test('drafted text is italic, values from Jira are not, and the footer explains it', () => {
  const { slides } = build(merged());
  const italic = (x: ReadSlide, needle: string) => x.italic.some((t) => t.includes(needle));
  assert.ok(italic(defined(slides[1]), 'One GA date moved'), 'slide 1 bullets are italic');
  assert.ok(
    italic(defined(slides[2]), 'Requirements for the retirement plan'),
    'why text is italic'
  );
  assert.ok(
    !defined(slides[2]).italic.includes('Alex Rivera'),
    'a manager name from Jira is not italic'
  );
  assert.ok(
    italic(defined(slides[4]), 'sit with one engineering manager'),
    'theme evidence is italic'
  );
  assert.ok(
    italic(defined(slides[6]), 'TPMO-9101 API latency budget: confirm the start date'),
    'focus rows are italic'
  );
  slides.forEach((x) => assert.ok(x.text.includes('Italic text is drafted from Jira')));
});

test('slide 4 is titled for what it holds: risks that span capabilities', () => {
  const { slideTitles } = build(merged());
  assert.equal(slideTitles[4], 'Risks that span capabilities');
});

test('a column with more than six milestones is refused so it cannot overflow its card', () => {
  const data = merged((d) => {
    defined(d.coming[0]).items = Array.from({ length: 7 }, (_, i) => ({
      when: `12/${i + 1}`,
      text: 't',
      key: 'TPMO-9101',
      tags: [],
    }));
  });
  assert.ok(generate.validate(data).some((e) => e.includes('coming[0].items needs 1–6')));
});

test('the flag mark is a flipped right triangle', () => {
  const { deck } = build(merged());
  const create = defined(deck.slides[1]).requests.find(
    (r) => r.createShape && r.createShape.shapeType === 'RIGHT_TRIANGLE'
  );
  assert.ok(create, 'slide 1 draws the flag as a right triangle');
  assert.ok(defined(defined(create.createShape).elementProperties).transform.scaleY < 0);
  assert.ok(!fs.existsSync(path.join(import.meta.dirname, '../references/vendor')));
});

test('no request carries a null or NaN value, which the Slides API would reject', () => {
  const { deck } = build(
    merged((d) => {
      d.prior = {
        date: '2026-10-20',
        rows: [{ type: 'Decision', focus: 'f', outcome: 'Done', happened: 'h' }],
      };
    })
  );
  deck.slides.forEach((slide) => {
    const body = JSON.stringify(slide.requests);
    assert.ok(!/null|NaN/.test(body), `${slide.id} has a null or NaN value`);
  });
});

test('move directions use the long labels; the old short ones are refused', () => {
  const ok = merged();
  assert.ok(ok.moves.some((m) => m.direction === 'Date Pushed Out'));
  const { slides } = build(ok);
  assert.ok(defined(slides[1]).text.includes('Date Pushed Out'));
  const bad = merged((d) => {
    defined(d.moves[0]).direction = 'Later';
  });
  assert.ok(generate.validate(bad).some((e) => e.includes('direction')));
});

test('slide 1 explains how to use the deck: pre-read, discussion, and what each lead does', () => {
  const { slideTitles, slides } = build(merged());
  assert.equal(slideTitles[0], 'How to use this deck');
  const t = defined(slides[0]).text;
  assert.ok(t.includes('HOW TO USE THIS DECK'));
  assert.ok(t.includes('The review is a conversation.'));
  assert.ok(t.includes('Read before the review'));
  assert.ok(t.includes('Discuss in the review'));
  assert.ok(t.includes('Questions, updates and new action items on any of them are welcome'));
  assert.ok(t.includes('Come with questions or decisions, not a request for a walkthrough.'));
  assert.ok(t.includes('Initiative leads, before the review'));
  assert.ok(t.includes('Pillar leads, before the review'));
  assert.ok(!t.includes("Last review's focus"), 'no prior review, so no such slide to point at');
});

test('the intro names the last-review slide only when the deck has one', () => {
  const data = merged((d) => {
    d.prior = {
      date: '2026-10-20',
      rows: [{ type: 'Decision', focus: 'f', outcome: 'Done', happened: 'h' }],
    };
  });
  assert.ok(defined(build(data).slides[0]).text.includes("Last review's focus"));
});

test('the pre-read sections carry the tag and the discussion sections do not', () => {
  const { slideTitles, slides } = build(merged());
  const tagged = slides.map((x) => x.text.includes('PRE-READ - before the review'));
  slideTitles.forEach((title, i) => {
    const preRead =
      i === 1 ||
      title.startsWith('Needs attention') ||
      title.startsWith('On track') ||
      title === 'Risks that span capabilities';
    assert.equal(tagged[i], preRead, `${title}: pre-read tag`);
  });
});

test("the leads' words slide nudges initiative leads to draft answers ahead", () => {
  const { slides } = build(merged());
  const slide = slides.find((x) => x.text.includes('Biggest concerns right now'));
  assert.ok(slide?.text.includes('a first draft of your answers before the review'));
});

test('a Done capability with a stale Critical health stays off Needs attention and the red count', () => {
  const caps = [
    cap({ key: 'A-1', status: 'Closed', rag: 'Critical (Red)' }),
    cap({ key: 'A-2', status: 'In Progress', rag: 'Critical (Red)' }),
    cap({ key: 'A-3', status: 'In Progress', rag: 'At Risk (Yellow)' }),
  ];
  assert.deepEqual(
    generate.attentionCapabilities(caps).map((c) => c.key),
    ['A-2', 'A-3']
  );
  assert.equal(generate.healthCounts(caps).red, 1);
  assert.equal(generate.healthCounts(caps).done, 1);
});

test('empty moves are refused when the extract lists changes since the baseline', () => {
  const data = merged((d) => {
    d.moves = [];
  });
  data.signals = invalid({ moves: [{ key: 'TPMO-9101', field: 'GA Date', date: '2026-10-30' }] });
  assert.ok(
    generate.validate(data).some((e) => e.includes('moves is empty but the extract lists 1'))
  );
  data.signals = { moves: [] };
  assert.ok(!generate.validate(data).some((e) => e.includes('moves is empty')));
});

test('prior focus rows and next rows accept up to six', () => {
  const data = merged((d) => {
    d.prior = {
      date: '2026-10-26',
      rows: Array.from({ length: 6 }, () => ({
        type: 'Delivery',
        focus: 'f',
        outcome: 'Done',
        happened: 'h',
      })),
    };
  });
  assert.deepEqual(generate.validate(data), []);
});

test('key tokens become Name (KEY) on first mention and the name after that', () => {
  const names = { 'TPMO-1': 'TypeScript shell', 'TPMO-2': 'Files' };
  assert.equal(
    generate.expandKeys('{TPMO-1} and {TPMO-2} wait; {TPMO-1} first.', names),
    'TypeScript shell (TPMO-1) and Files (TPMO-2) wait; TypeScript shell first.'
  );
  assert.equal(generate.expandKeys('{TPMO-9} stays', names), '{TPMO-9} stays');
});

test('keyNames prefers short_names and skips Jira names that are too long', () => {
  const caps = [
    { key: 'A-1', name: 'Short one' },
    { key: 'A-2', name: 'x'.repeat(60) },
  ];
  assert.deepEqual(generate.keyNames(caps, { 'A-2': 'Second' }), {
    'A-1': 'Short one',
    'A-2': 'Second',
  });
  assert.deepEqual(generate.keyNames(caps, {}), { 'A-1': 'Short one' });
});

test('theme text expands tokens in the merged data and the sample still validates', () => {
  const data = merged();
  assert.match(defined(data.themes[0]).evidence, /\(TPMO-9101\)/);
  assert.deepEqual(generate.validate(data), []);
});

test('a bare key in theme evidence is refused; Name (KEY) and {KEY} are accepted', () => {
  const bare = merged((d) => {
    defined(d.themes[0]).evidence = 'TPMO-9101 is At Risk.';
  });
  assert.ok(generate.validate(bare).some((e) => e.includes('shows TPMO-9101 without a name')));
  const written = merged((d) => {
    defined(d.themes[0]).evidence = 'Capacity (TPMO-9101) is At Risk.';
  });
  assert.deepEqual(generate.validate(written), []);
});

test('a token with no name is refused and points to short_names', () => {
  const data = merged((d) => {
    defined(d.themes[0]).evidence = '{TPMO-9999} is blocked.';
  });
  assert.ok(generate.validate(data).some((e) => e.includes('add short_names.TPMO-9999')));
});

test('theme refs list names with the key number and cap at three lines', () => {
  const names = { 'TPMO-1': 'One', 'TPMO-2': 'Two', 'TPMO-3': 'Three', 'TPMO-4': 'Four' };
  assert.deepEqual(generate.refLines(['TPMO-1', 'TPMO-2'], names), ['One · 1', 'Two · 2']);
  assert.deepEqual(generate.refLines(['TPMO-1', 'TPMO-2', 'TPMO-3', 'TPMO-4'], names), [
    'One · 1',
    'Two · 2',
    '+2 more',
  ]);
  assert.deepEqual(generate.refLines('TPMO-1 · 2', names), ['TPMO-1 · 2']);
});

test('built theme slide shows names in the reference line', () => {
  const { slides } = build(merged());
  const text = slides.map((s) => s.text).join('\n');
  assert.ok(text.includes(' · 9101'), 'reference line carries the name and key number');
});

const BASE = 'https://jira.example.com';

test('Jira keys become their own linked runs, and a paragraph break stays on the last piece', () => {
  const runs = generate.linkRuns({
    runs: [
      { text: 'TPMO-9101 waits on TPMO-9102 and', options: { italic: true, breakLine: true } },
      { text: 'no key here', options: {} },
    ],
    jiraBase: BASE,
  });
  assert.deepEqual(
    runs.map((r) => [
      r.text,
      r.options?.hyperlink && r.options.hyperlink.url,
      r.options?.breakLine,
    ]),
    [
      ['TPMO-9101', `${BASE}/browse/TPMO-9101`, undefined],
      [' waits on ', undefined, undefined],
      ['TPMO-9102', `${BASE}/browse/TPMO-9102`, undefined],
      [' and', undefined, true],
      ['no key here', undefined, undefined],
    ]
  );
  assert.ok(runs.every((r) => r.options?.italic || r.text === 'no key here'));
});

test('without a Jira base URL keys stay plain text', () => {
  const runs = [{ text: 'TPMO-9101 is late', options: {} }];
  assert.equal(generate.linkRuns({ runs, jiraBase: null }), runs);
  const { deck } = build(merged());
  const links = deck.slides
    .flatMap((s) => s.requests)
    .filter((r) => r.updateTextStyle && r.updateTextStyle.style.link);
  assert.equal(links.length, 0);
});

test('the base URL is normalised and bad values are ignored', () => {
  assert.equal(generate.normalizeBase(' https://jira.example.com/ '), 'https://jira.example.com');
  assert.equal(generate.normalizeBase('https://example.com/jira'), 'https://example.com/jira');
  assert.equal(generate.normalizeBase('jira.example.com'), null);
  assert.equal(generate.normalizeBase(undefined), null);
});

test('every Jira key on a built slide links to its issue, in text boxes and table cells', () => {
  const { deck } = build(
    merged((d) => {
      d.jira_base_url = BASE;
    })
  );
  const styled = deck.slides
    .flatMap((s) => s.requests)
    .filter((r) => r.updateTextStyle && r.updateTextStyle.style.link);
  const urls = styled.map((r) => defined(defined(r.updateTextStyle).style.link).url);
  assert.ok(urls.includes(`${BASE}/browse/TPMO-9001`));
  assert.ok(urls.includes(`${BASE}/browse/TPMO-9101`));
  assert.ok(
    styled.some((r) => defined(r.updateTextStyle).cellLocation),
    'table cells carry links'
  );
});

test('the extractor passes the Jira base URL through to the builder', () => {
  const data = generate.mergeInputs({
    extract: { jira_base_url: 'https://jira.example.com/' },
    authored: authored(),
  });
  assert.equal(data['jira_base_url'], BASE);
});

test('a status bullet can hold up to three lines, each on its own line under the label', () => {
  const data = merged((d) => {
    defined(d.status_bullets[0]).text = ['One GA date moved to 1/31/27.', 'Backfills are on hold.'];
  });
  assert.deepEqual(generate.validate(data), []);
  const status = defined(build(data).slides[1]).text;
  assert.match(
    status,
    /Slipped:\n {4}– One GA date moved to 1\/31\/27\.\n {4}– Backfills are on hold\./
  );
  const tooMany = merged((d) => {
    defined(d.status_bullets[1]).text = ['a', 'b', 'c', 'd'];
  });
  assert.ok(
    generate.validate(tooMany).some((e) => /status_bullets\[1\]\.text has 4 lines/.test(e))
  );
});

test('key tokens expand in next-two-weeks rows', () => {
  const base = authored();
  const data = mergeReview({
    extract: extract().data,
    authored: {
      ...base,
      next: [
        { type: 'Decision', when: 'This week', text: 'Pick a date for {TPMO-9103}.', who: '–' },
      ],
    },
  });
  assert.match(defined(data.next[0]).text, /\(TPMO-9103\)/);
  assert.doesNotMatch(defined(data.next[0]).text, /[{}]/);
});

test('key tokens expand inside list-style status bullets and theme mitigations', () => {
  const data = mergeReview({
    extract: extract().data,
    authored: {
      ...authored(),
      status_bullets: [
        { label: 'Slipped', text: ['{TPMO-9103} moved.', '{TPMO-9103} again.'] },
        { label: 'Landing', text: 'Fine.' },
        { label: 'Watch', text: 'Fine.' },
      ],
      themes: [
        {
          refs: ['TPMO-9103'],
          title: 'Capacity',
          evidence: 'Short on people.',
          mitigation: 'Backfill {TPMO-9103} in Q1.',
        },
      ],
    },
  });
  (defined(data.status_bullets[0]).text as string[]).forEach((line) =>
    assert.match(line, /\(TPMO-9103\)/)
  );
  assert.match(defined(data.themes[0]).mitigation ?? '', /\(TPMO-9103\)/);
  assert.deepEqual(generate.validate(data), []);
  const leftover = merged((d) => {
    defined(d.status_bullets[0]).text = ['{TPMO-0000} is blocked.'];
  });
  assert.ok(generate.validate(leftover).some((e) => e.includes('add short_names.TPMO-0000')));
});

test('a bare key in a theme mitigation is refused', () => {
  const data = merged((d) => {
    defined(d.themes[0]).mitigation = 'TPMO-9101 gets a backfill.';
  });
  assert.ok(
    generate.validate(data).some((e) => e.includes('themes[0].mitigation shows TPMO-9101'))
  );
});

test('groups put a label row above each group and follow the group order', () => {
  const data = merged((d) => {
    d.groups = [
      { label: 'Platform work', keys: ['TPMO-9104', 'TPMO-9103'] },
      { label: 'Contributing', keys: ['TPMO-9105'] },
    ];
  });
  assert.deepEqual(generate.validate(data), []);
  const pages = generate.restRows({ caps: data.capabilities, groups: data.groups, size: 7 });
  const flat = pages.flat().map((r) => (r.kind === 'label' ? r.label : r.cap.key));
  assert.deepEqual(flat.slice(0, 5), [
    'Platform work',
    'TPMO-9103',
    'TPMO-9104',
    'Contributing',
    'TPMO-9105',
  ]);
  assert.equal(flat[5], 'Other');
  const text = build(data)
    .slides.map((s) => s.text)
    .join('\n');
  assert.match(text, /Platform work/);
  assert.match(text, /Contributing/);
});

test('a page that starts inside a group repeats its label as continued', () => {
  const caps = merged().capabilities;
  const groups = [{ label: 'Everything', keys: caps.map((c) => c.key) }];
  const pages = generate.restRows({ caps, groups, size: 3 });
  assert.ok(pages.length > 1);
  assert.deepEqual(pages[1]?.[0], { kind: 'label', label: 'Everything (continued)' });
});

test('groups refuse unknown and repeated keys', () => {
  const data = merged((d) => {
    d.groups = [
      { label: 'A', keys: ['TPMO-9103', 'TPMO-0000'] },
      { label: 'B', keys: ['TPMO-9103'] },
    ];
  });
  const errors = generate.validate(data);
  assert.ok(errors.some((e) => /TPMO-0000, which is not a capability/.test(e)));
  assert.ok(errors.some((e) => /TPMO-9103, which is already in another group/.test(e)));
});

function groupedData(patch?: Patch) {
  return merged((d) => {
    d.review_groups = [
      {
        label: 'Platform work',
        description: 'Our teams own it.',
        keys: ['TPMO-9104', 'TPMO-9103'],
      },
      { label: 'Contributing', description: '', keys: ['TPMO-9105'] },
    ];
    d.status_bullets = [{ label: 'Slipped', text: 'Nothing slipped since the last review.' }];
    d.group_status = {
      'Platform work': {
        landing: ['Tokens in core 12/4', 'Toolbar to EAP'],
        watch: 'TPMO-9103, 9104 sizing',
      },
      Contributing: { landing: '–', watch: 'Owner not named' },
    };
    if (patch) patch(d);
  });
}

test('L1 review groups give each group its own slides and a group table on the status slide', () => {
  const data = groupedData();
  assert.deepEqual(generate.validate(data), []);
  const pages = generate.groupPages({
    caps: data.capabilities,
    reviewGroups: defined(data.review_groups),
    size: 5,
  });
  assert.equal(defined(pages[0]).label, 'Platform work');
  assert.equal(defined(pages[0]).description, 'Our teams own it.');
  pages.forEach((p) => p.rows.forEach((c) => assert.ok(!('label' in c))));
  const health = generate.groupHealth(data.capabilities, defined(data.review_groups));
  assert.equal(defined(health[0]).label, 'Platform work');
  assert.equal(
    health.reduce((n, g) => n + g.total, 0),
    data.capabilities.length
  );
  const out = build(data);
  const status = out.slides.find((s) => /Slipped: /.test(s.text) && /Landing/.test(s.text));
  assert.ok(status, 'status slide shows the group table');
  assert.match(defined(status).text, /Platform work/);
  assert.match(defined(status).text, /Tokens in core 12\/4/);
  assert.match(defined(status).text, /Not started/);
  assert.doesNotMatch(defined(status).text, /In 60 seconds/);
  const texts = out.slides.map((s) => s.text);
  assert.ok(texts.some((t) => /Platform work/.test(t) && /Our teams own it\./.test(t)));
  assert.ok(!texts.some((t) => /On track, not started, on hold and done/.test(t)));
});

test('the Moved table clears the group table by the heights Slides draws', () => {
  const data = groupedData();
  const { deck } = generate.buildDeck(data);
  const status = deck.slides.find((sl) =>
    sl.requests.some((r) => r.insertText && /^Landing$/.test(r.insertText.text))
  );
  const inch = (emu: number) => emu / (914400 * deck.ptScale);
  const tables = defined(status).elements.filter((el) => el.kind === 'table');
  assert.equal(tables.length, 2);
  const [group, moved] = tables as [SlideElement, SlideElement];
  const rows = 1 + generate.groupHealth(data.capabilities, defined(data.review_groups)).length;
  assert.ok(inch(group.h) >= 0.4 + (rows - 1) * 0.44 - 0.01, 'rows sized for two lines');
  assert.ok(inch(moved.y) - inch(group.y + group.h) >= 0.45, 'heading fits between the tables');
  assert.ok(inch(moved.y + moved.h) <= 6.9, 'Moved table stays above the footer');
});

test('a heading that wraps gets a taller row, and the Moved table still clears it', () => {
  const data = groupedData((d) => {
    defined(defined(d.review_groups)[0]).label = 'A heading long enough to wrap in cells';
    defined(d.group_status)[defined(defined(d.review_groups)[0]).label] = defined(
      defined(d.group_status)['Platform work']
    );
    delete defined(d.group_status)['Platform work'];
  });
  assert.deepEqual(generate.validate(data), []);
  const { deck } = generate.buildDeck(data);
  const status = deck.slides.find((sl) =>
    sl.requests.some((r) => r.insertText && /^Landing$/.test(r.insertText.text))
  );
  const inch = (emu: number) => emu / (914400 * deck.ptScale);
  const [group, moved] = defined(status).elements.filter((el) => el.kind === 'table') as [
    SlideElement,
    SlideElement,
  ];
  const rows = generate.groupHealth(data.capabilities, defined(data.review_groups)).length;
  assert.ok(
    inch(group.h) >= 0.4 + 0.58 + (rows - 1) * 0.44 - 0.01,
    'the long heading row is three lines'
  );
  assert.ok(inch(moved.y) - inch(group.y + group.h) >= 0.45);
  assert.ok(inch(moved.y + moved.h) <= 6.9);
});

// Five groups, one capability each, as on a real L1 whose status slide overflowed: Slides drew
// the group rows at 0.58 in and the Moved rows at 0.44 in, so only one move fits below them.
function fiveGroups(moves: number) {
  return groupedData((d) => {
    const all = d.capabilities.map((c) => c.key);
    const keys = all.slice(0, 5);
    d.review_groups = keys.map((k, i) => ({
      label: `Group ${i + 1}`,
      description: '',
      keys: i === 4 ? all.slice(4) : [k],
    }));
    d.group_status = Object.fromEntries(
      keys.map((_, i) => [`Group ${i + 1}`, { landing: '–', watch: 'Two lines' }])
    );
    d.moves = (d.moves.length ? d.moves : []).slice(0, 1);
    const first = defined(d.moves[0]);
    while (d.moves.length < moves)
      d.moves.push({ ...first, epic: `${first.epic} ${d.moves.length}` });
  });
}

test('the status slide plans its tables at the heights Slides draws', () => {
  const data = fiveGroups(1);
  assert.deepEqual(generate.validate(data), []);
  const { deck } = generate.buildDeck(data);
  const status = deck.slides.find((sl) =>
    sl.requests.some((r) => r.insertText && /^Landing$/.test(r.insertText.text))
  );
  const inch = (emu: number) => emu / (914400 * deck.ptScale);
  const [group, moved] = defined(status).elements.filter((el) => el.kind === 'table') as [
    SlideElement,
    SlideElement,
  ];
  assert.ok(Math.abs(inch(group.h) - (0.53 + 5 * 0.58)) < 0.01, 'header 0.53 in, rows 0.58 in');
  assert.ok(Math.abs(inch(moved.h) - (0.42 + 0.44)) < 0.01, 'Moved header 0.42 in, rows 0.44 in');
  assert.ok(inch(moved.y) - inch(group.y + group.h) >= 0.45, 'heading fits between the tables');
  assert.ok(inch(moved.y + moved.h) <= 6.86, 'Moved table stays above the footer');
});

test('moves are limited to what fits under the group table', () => {
  assert.equal(generate.movesThatFit(['A', 'B']), 3);
  assert.equal(generate.movesThatFit(['A', 'B', 'C', 'D', 'E']), 1);
  assert.ok(generate.movesThatFit(['A', 'B', 'C', 'D', 'E', 'F']) < 1);
  const six = groupedData((d) => {
    const all = d.capabilities.map((c) => c.key);
    d.review_groups = all.slice(0, 6).map((k, i) => ({
      label: `Group ${i + 1}`,
      description: '',
      keys: i === 5 ? all.slice(5) : [k],
    }));
    d.group_status = Object.fromEntries(
      d.review_groups.map((g) => [g.label, { landing: '–', watch: '–' }])
    );
    d.moves = [];
  });
  assert.ok(
    generate
      .validate(six)
      .some((e) =>
        /6 group rows fill the status slide and leave no room for the Moved table/.test(e)
      ),
    'no moves still draws one Moved row, so six groups are refused'
  );
  const errors = generate.validate(fiveGroups(2));
  assert.ok(
    errors.some((e) =>
      /moves has 2 entries, but under 5 group rows the status slide has room for 1/.test(e)
    ),
    errors.join('\n')
  );
});

test('group_status is checked against the review groups', () => {
  const missing = groupedData((d) => {
    delete defined(d.group_status)['Contributing'];
    defined(d.group_status)['Nope'] = { landing: 'x', watch: 'y' };
    defined(defined(d.group_status)['Platform work']).watch = ['a', 'b', 'c'];
  });
  const errors = generate.validate(missing);
  assert.ok(errors.some((e) => /group_status needs an entry for Contributing/.test(e)));
  assert.ok(errors.some((e) => /group_status has Nope, which is not a review group/.test(e)));
  assert.ok(errors.some((e) => /watch has 3 lines; the limit is 2/.test(e)));
  const long = groupedData((d) => {
    defined(defined(d.group_status)['Contributing']).landing = 'x'.repeat(46);
    d.status_bullets.push({ label: 'Watch', text: 'w' });
  });
  const errs = generate.validate(long);
  assert.ok(errs.some((e) => /is 46 characters; the limit is 45/.test(e)));
  assert.ok(errs.some((e) => /exactly one Slipped entry/.test(e)));
  const ungrouped = merged((d) => {
    d.group_status = { A: { landing: 'x', watch: 'y' } };
  });
  assert.ok(
    generate.validate(ungrouped).some((e) => /only used when the L1 defines review groups/.test(e))
  );
});

test('capability tables stripe every other row gray and keep health fills', () => {
  const slides = build(merged()).slides.filter((s) => /CAPABILITY HEALTH/.test(s.text));
  assert.ok(slides.some((s) => s.colors.has('EEEEEE')));
  const status = build(groupedData()).slides.find((s) => /Landing/.test(s.text));
  assert.ok(defined(status).colors.has('EEEEEE'));
});

test('the everything-else slides hold up to five rows a page, spread evenly, as the deck contract says', () => {
  const base = merged();
  const template = base.capabilities[0];
  assert.ok(template);
  const capsOf = (count: number): Capability[] =>
    Array.from({ length: count }, (_, i) => ({
      ...template,
      key: `TPMO-${5001 + i}`,
      name: `Capability ${i + 1}`,
      status: 'In Progress',
      rag: null,
      status_update: null,
      roles: [],
    }));
  const perPage = (caps: Capability[], groups: { label: string; keys: string[] }[] | null) => {
    const { slideTitles, slides } = build({ ...base, capabilities: caps, groups });
    const pages = slides.filter((_, i) =>
      slideTitles[i]?.startsWith('On track, not started, on hold and done')
    );
    for (const c of caps) {
      const shown = pages.filter((page) => page.text.includes(c.key)).length;
      assert.equal(shown, 1, `${c.key} is on ${shown} pages`);
    }
    return pages.map((page) => caps.filter((c) => page.text.includes(c.key)).length);
  };
  assert.deepEqual(perPage(capsOf(10), null), [5, 5]);
  assert.deepEqual(perPage(capsOf(11), null), [4, 4, 3]);
  const eleven = capsOf(11);
  const groups = [
    { label: 'Alpha', keys: eleven.slice(0, 6).map((c) => c.key) },
    { label: 'Beta', keys: eleven.slice(6).map((c) => c.key) },
  ];
  assert.deepEqual(perPage(eleven, groups), [3, 3, 4, 1]);
  const contract = fs.readFileSync(
    path.join(import.meta.dirname, '../references/deck_contract.md'),
    'utf8'
  );
  assert.match(
    contract,
    /Up to five rows per slide, spread evenly across the slides; a group label row counts toward the five\./
  );
});

test('a key followed by bare numbers links each number', () => {
  const runs = generate.linkRuns({
    runs: [{ text: 'See TPMO-1322, 1323 and 1419, then TPMO-1807/1808 by 2027.', options: {} }],
    jiraBase: 'https://jira.example.com',
    known: new Set(['TPMO-1322', 'TPMO-1323', 'TPMO-1419', 'TPMO-1807', 'TPMO-1808']),
  });
  const links = runs
    .filter((r) => r.options?.hyperlink)
    .map((r) => [r.text, defined(defined(r.options).hyperlink).url]);
  assert.deepEqual(links, [
    ['TPMO-1322', 'https://jira.example.com/browse/TPMO-1322'],
    ['1323', 'https://jira.example.com/browse/TPMO-1323'],
    ['1419', 'https://jira.example.com/browse/TPMO-1419'],
    ['TPMO-1807', 'https://jira.example.com/browse/TPMO-1807'],
    ['1808', 'https://jira.example.com/browse/TPMO-1808'],
  ]);
  assert.equal(
    runs.map((r) => r.text).join(''),
    'See TPMO-1322, 1323 and 1419, then TPMO-1807/1808 by 2027.'
  );
});

test('a bare number after a key links only when it is a ticket the deck knows', () => {
  const known = new Set([
    'TPMO-1500',
    'TPMO-848',
    'TPMO-853',
    'TPMO-2123',
    'TPMO-2124',
    'TPMO-1323',
  ]);
  const linked = (text: string) =>
    generate
      .linkRuns({ runs: [{ text, options: {} }], jiraBase: 'https://jira.example.com', known })
      .filter((r) => r.options?.hyperlink)
      .map((r) => r.text);
  assert.deepEqual(linked('TPMO-1500, 2026 planning starts'), ['TPMO-1500']);
  assert.deepEqual(linked('TPMO-1500 and 120 days late'), ['TPMO-1500']);
  assert.deepEqual(linked('TPMO-12/2026 target'), ['TPMO-12']);
  assert.deepEqual(linked('TPMO-848, 853 updates'), ['TPMO-848', '853']);
  assert.deepEqual(linked('TPMO-2123, 2124 created'), ['TPMO-2123', '2124']);
  assert.deepEqual(linked('TPMO-848, 1323 and 2026'), ['TPMO-848', '1323']);
  assert.deepEqual(linked('Full keys always link: TPMO-2026'), ['TPMO-2026']);
});

test('the deck links list numbers only for its own tickets', () => {
  const data = merged((d) => {
    d.jira_base_url = BASE;
    defined(d.next[0]).text = 'TPMO-9101, 9103 and 2027 planning.';
  });
  const urls = JSON.stringify(build(data).deck.slides.map((sl) => sl.requests));
  assert.ok(urls.includes('browse/TPMO-9103'));
  assert.ok(!urls.includes('browse/TPMO-2027'));
});

test('in-progress L2s with no health get their own column in the group table', () => {
  const data = groupedData((d) => {
    const c = defined(d.capabilities.find((x) => x.key === 'TPMO-9104'));
    c.status = 'In Progress';
    c.rag = null;
  });
  const status = build(data).slides.find(
    (sl) => /Landing/.test(sl.text) && /Slipped: /.test(sl.text)
  );
  assert.match(defined(status).text, /No health/);
  const plain = build(groupedData()).slides.find(
    (sl) => /Landing/.test(sl.text) && /Slipped: /.test(sl.text)
  );
  assert.doesNotMatch(defined(plain).text, /No health/);
});

test('the grouped Slipped line is checked like the other status bullets', () => {
  const tooMany = groupedData((d) => {
    defined(d.status_bullets[0]).text = ['a', 'b', 'c', 'd'];
  });
  assert.ok(generate.validate(tooMany).some((e) => /has 4 lines; the limit is 3/.test(e)));
  const tooLong = groupedData((d) => {
    defined(d.status_bullets[0]).text = ['x'.repeat(70), 'y'.repeat(70)];
  });
  assert.ok(generate.validate(tooLong).some((e) => /the Slipped line holds 130/.test(e)));
  const blank = groupedData((d) => {
    defined(d.status_bullets[0]).text = [''];
  });
  assert.ok(generate.validate(blank).some((e) => /status_bullets\[0\] needs text/.test(e)));
});

test('a review group heading or description over the limit is refused', () => {
  const data = groupedData((d) => {
    defined(defined(d.review_groups)[0]).label = 'H'.repeat(41);
    defined(defined(d.review_groups)[1]).description = 'D'.repeat(121);
  });
  const errors = generate.validate(data);
  assert.ok(errors.some((e) => /review group 1 heading must be 1 to 40/.test(e)));
  assert.ok(errors.some((e) => /review group 2 description is over 120/.test(e)));
});

test('theme reference lines link to their tickets', () => {
  const data = merged((d) => {
    d.jira_base_url = BASE;
  });
  const risks = build(data).deck.slides.find((s) =>
    JSON.stringify(s.requests).includes('What Jira shows')
  );
  const urls: string[] = JSON.stringify(defined(risks).requests).match(/browse\/TPMO-\d+/g) || [];
  (defined(data.themes[0]).refs as string[])
    .slice(0, 2)
    .forEach((k) => assert.ok(urls.includes(`browse/${k}`), k));
});

test('a long L1 review group continues on another slide', () => {
  const caps = merged().capabilities;
  const groups = [{ label: 'Everything', description: '', keys: caps.map((c) => c.key) }];
  const pages = generate.groupPages({ caps, reviewGroups: groups, size: 2 });
  assert.ok(pages.length > 1);
  assert.equal(defined(pages[0]).continued, false);
  assert.equal(defined(pages[1]).continued, true);
  assert.ok(pages.every((p) => p.label === 'Everything'));
});

test('authored groups are refused when the L1 defines review groups', () => {
  const data = groupedData((d) => {
    d.groups = [{ label: 'B', keys: ['TPMO-9104'] }];
  });
  assert.ok(generate.validate(data).some((e) => /Review Deck Groups section on the L1/.test(e)));
});

test('without L1 review groups the deck is built as before', () => {
  const data = merged();
  assert.equal(data.review_groups, null);
  const text = build(data)
    .slides.map((s) => s.text)
    .join('\n');
  assert.match(text, /L2 health · /);
  assert.match(text, /In 60 seconds/);
});

test('a theme can carry a mitigation, a question, or both, and needs at least one', () => {
  const data = merged((d) => {
    defined(d.themes[0]).mitigation = 'An engineer embeds with the team; backfill decision in Q1.';
    delete defined(d.themes[0]).question;
  });
  assert.deepEqual(generate.validate(data), []);
  const risks = defined(build(data).slides.find((s) => /What Jira shows/.test(s.text))).text;
  assert.match(risks, /Mitigation \/ question to raise · draft/);
  assert.match(risks, /Mitigation: An engineer embeds/);
  const neither = merged((d) => {
    delete defined(d.themes[0]).question;
  });
  assert.ok(
    generate
      .validate(neither)
      .some((e) => /themes\[0\] needs a mitigation, a question, or both/.test(e))
  );
});

test('open items for the leads are yellow single shapes with a TO DO tag', () => {
  const { deck } = build(merged());
  const reqs = deck.slides.flatMap((s) => s.requests);
  const yellow = reqs.filter(
    (r) =>
      r.updateShapeProperties &&
      r.updateShapeProperties.shapeProperties.shapeBackgroundFill &&
      'solidFill' in r.updateShapeProperties.shapeProperties.shapeBackgroundFill &&
      hexOf(
        r.updateShapeProperties.shapeProperties.shapeBackgroundFill.solidFill.color.rgbColor
      ) === 'FFF1BF'
  );
  assert.ok(yellow.length >= 9, `placeholders and draft boxes are yellow, got ${yellow.length}`);
  const ids = new Set(yellow.map((r) => defined(r.updateShapeProperties).objectId));
  const withTag = reqs.filter(
    (r) => r.insertText && ids.has(r.insertText.objectId) && r.insertText.text.startsWith('TO DO')
  );
  assert.equal(withTag.length, ids.size, 'every yellow shape starts with the TO DO tag');
  const cells = reqs.filter(
    (r) =>
      r.updateTableCellProperties &&
      r.updateTableCellProperties.tableCellProperties.tableCellBackgroundFill &&
      hexOf(
        r.updateTableCellProperties.tableCellProperties.tableCellBackgroundFill.solidFill.color
          .rgbColor
      ) === 'FFF1BF'
  );
  assert.ok(cells.length >= 1, 'the next-2-weeks focus cells are yellow');
});

test('the intro slide carries a Before you send box and the CLI writes speaker notes', () => {
  const { slides } = build(merged());
  assert.match(defined(slides[0]).text, /TO DO {2}Before you send/);
  const { out, authoredPath, outDir } = buildFiles();
  const run = childProcess.spawnSync(
    process.execPath,
    [SCRIPT, '--extract', out, '--authored', authoredPath, '--out-dir', outDir],
    { encoding: 'utf8' }
  );
  assert.equal(run.status, 0, run.stderr);
  const notes = readJson(
    path.join(outDir, 'speaker-notes.json'),
    hasFields<{ slide: string; text: string }>({ slide: isString, text: isString }),
    'speaker-notes.json'
  );
  assert.equal(notes.slide, 'review01');
  assert.match(notes.text, /Finalize the TPMO-9001 deck/);
});

test('standards that look like keys are not linked', () => {
  const runs = generate.linkRuns({
    runs: [{ text: 'IFRS-17 and TPMO-5', options: {} }],
    jiraBase: BASE,
  });
  assert.deepEqual(
    runs.map((r) => r.text),
    ['IFRS-17 and ', 'TPMO-5']
  );
});

test('an In Progress capability with no health is counted, so the counts add up', () => {
  const caps = [
    cap({ key: 'TPMO-1', status: 'In Progress', rag: null }),
    cap({ key: 'TPMO-2', status: 'In Progress', rag: 'On Track' }),
  ];
  const n = generate.healthCounts(caps);
  assert.equal(n.noHealth, 1);
  assert.equal(n.green + n.yellow + n.red + n.notStarted + n.done + n.noHealth, caps.length);
});

test('mergeInputs keeps the status update text, so a missing status note is refused', () => {
  const data = merged();
  const onTrack = data.capabilities.find(
    (c) => generate.ragClass(c.rag) === 'green' && c.status !== 'Done' && c.status_update
  );
  assert.ok(onTrack, 'the fixture has an On Track capability with a status update');
  data.status_notes = {};
  assert.ok(
    generate
      .validate(data)
      .some((e) => e.includes(`status_notes.${defined(onTrack).key} is required`))
  );
});

test('the initiative key, title and health come from Jira, not the authored file', () => {
  const { data } = extract();
  const au = authored();
  au.initiative = { ...au.initiative, key: 'TPMO-1', title: 'Wrong', rag: 'Red' };
  const out = mergeReview({ extract: data, authored: au });
  assert.equal(out.initiative.key, data.initiative.key);
  assert.equal(out.initiative.title, data.initiative.title);
  assert.equal(out.initiative.rag, data.initiative.rag);
  assert.equal(out.initiative.subtitle, au.initiative.subtitle);
});

test('the usage line names the TypeScript script and its node command', () => {
  const usage = childProcess.spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' });
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /^Usage: node scripts\/slides_requests\.ts --extract /);
  assert.doesNotMatch(usage.stderr, /\.js\b|\.py\b/);
});

test('the empty moves row does not deny status changes', () => {
  const src = fs.readFileSync(SCRIPT, 'utf8');
  assert.match(src, /No date changes or moves into At Risk or Critical/);
  assert.doesNotMatch(src, /No GA or EAP date or status changes/);
});

test('slide copy names no single AI host', () => {
  const src = fs.readFileSync(SCRIPT, 'utf8');
  assert.doesNotMatch(src, /open Claude Code|ask Claude to finalize|Fill every yellow/);
});

const HEADS_UP = path.join(import.meta.dirname, '../scripts/heads_up.ts');

function headsUp(l1Key = 'TPMO-9001'): generate.HeadsUp {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'review-hu-'));
  const out = path.join(dir, 'heads_up.json');
  const run = childProcess.spawnSync(
    process.execPath,
    [
      HEADS_UP,
      '--l1-key',
      l1Key,
      '--app-url',
      'https://app.example.com/exec',
      '--ledgers',
      path.join(FIXTURES, 'heads_up_ledgers.json'),
      '--risks',
      path.join(FIXTURES, 'heads_up_risks.json'),
      '--today',
      '2026-11-18',
      '--out',
      out,
    ],
    { encoding: 'utf8' }
  );
  assert.equal(run.status, 0, run.stderr);
  return readJson(out, isHeadsUp, 'heads_up.json');
}

function mergeWithHeadsUp({
  hu,
  themeMatches = [['R-0102'], []],
  whyMatches = [[], ['R-0102']],
}: {
  hu: generate.HeadsUp;
  themeMatches?: string[][];
  whyMatches?: string[][];
}) {
  const au = authored();
  au.themes.forEach((t, i) => {
    t.heads_up = themeMatches[i] || [];
  });
  Object.keys(au.why).forEach((k, i) => {
    defined(au.why[k]).heads_up = whyMatches[i] || [];
  });
  return generate.mergeInputs({ extract: extract().data, authored: au, headsUp: hu });
}

function mergedWithHeadsUp(args: Parameters<typeof mergeWithHeadsUp>[0]): Data {
  const data = mergeWithHeadsUp(args);
  generate.assertReviewData(data, (errors) => assert.fail(errors.join('\n')));
  return data;
}

const linksIn = (deck: Deck) => {
  const urls: string[] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    const link = (v as { link?: { url?: string } }).link;
    if (link && link.url) urls.push(link.url);
    Object.values(v).forEach(walk);
  };
  deck.slides.forEach((s) => walk(s.requests));
  return urls;
};

test('without Heads Up data the deck is unchanged and says the risk tool is not connected', () => {
  const plain = build(merged());
  assert.ok(!plain.slideTitles.includes('Risks in Heads Up'));
  assert.match(plain.slides.map((s) => s.text).join('\n'), /Risk tool: not connected\./);
});

test('an enrolled initiative gets a Heads Up slide after the cross-capability slide', () => {
  const withHu = build(mergedWithHeadsUp({ hu: headsUp() }));
  const base = build(merged());
  assert.equal(withHu.slideTitles.length, base.slideTitles.length + 1);
  const at = withHu.slideTitles.indexOf('Risks in Heads Up');
  assert.equal(withHu.slideTitles[at - 1], 'Risks that span capabilities');
  const text = defined(withHu.slides[at]).text;
  assert.match(text, /R-0102/);
  assert.match(text, /RAISED TO L1/);
  assert.match(text, /11 open · 1 raised to L1 · 1 materialized · 3 High priority/);
  assert.match(text, /2 more on this view\. Open in Heads Up {2}· {2}Jira: TPMO-9001/);
  assert.match(
    withHu.slides.map((s) => s.text).join('\n'),
    /on the next slide|are on the next slide/
  );
  const urls = linksIn(withHu.deck);
  assert.ok(urls.includes('https://app.example.com/exec?risk=R-0102'));
  assert.ok(urls.includes('https://app.example.com/exec?l1=TPMO-9001'));
});

test('capabilities with Heads Up risks show a linked count line', () => {
  const { slides, deck } = build(mergedWithHeadsUp({ hu: headsUp() }));
  const all = slides.map((s) => s.text).join('\n');
  assert.match(all, /Heads Up: 4 open · 1 High · 1 raised/);
  assert.match(all, /Heads Up: 1 open · 1 High/);
  assert.ok(linksIn(deck).includes('https://app.example.com/exec?l2=TPMO-9101'));
});

test('the Heads Up slide stays on the page and in the palette', () => {
  const { slides, deck } = build(mergedWithHeadsUp({ hu: headsUp() }));
  assert.deepEqual(deck.lint().errors, []);
  slides.forEach((s) => s.colors.forEach((c) => assert.ok(PALETTE.has(c), `off-palette ${c}`)));
});

test('an initiative not in Heads Up gets no slide and the cross-capability slide says so', () => {
  const data = mergedWithHeadsUp({ hu: { ...headsUp('TPMO-1'), l1_key: 'TPMO-9001' } });
  const { slideTitles, slides } = build(data);
  assert.ok(!slideTitles.includes('Risks in Heads Up'));
  assert.match(slides.map((s) => s.text).join('\n'), /not enrolled in Heads Up/);
  const { warnings } = generate.buildDeck(data);
  assert.ok(warnings.some((w) => w.includes('not enrolled in Heads Up')));
});

test('validate accepts authored heads_up arrays when the initiative is not enrolled', () => {
  const data = mergedWithHeadsUp({
    hu: {
      ...headsUp(),
      enrolled: false,
      l1_view: [],
      by_l2: {},
      open_risks: [],
    },
  });
  defined(data.themes[0]).heads_up = [];
  assert.deepEqual(generate.validate(data), []);
});

test('validate refuses Heads Up data for another initiative', () => {
  const data = mergeWithHeadsUp({ hu: { ...headsUp(), l1_key: 'TPMO-1' } });
  assert.ok(generate.validate(data).some((e) => e.includes('heads_up.l1_key TPMO-1')));
});

test('an enrolled initiative with no raised or own risks still gets a slide that says so', () => {
  const hu = headsUp();
  hu.l1_view = [];
  hu.l1_more = 0;
  const { slideTitles, slides } = build(mergedWithHeadsUp({ hu }));
  const at = slideTitles.indexOf('Risks in Heads Up');
  assert.ok(at > 0);
  assert.match(defined(slides[at]).text, /No open risk is raised to L1/);
});

test('the Heads Up link and the Jira key are separate links with plain text between them', () => {
  const data = mergedWithHeadsUp({ hu: headsUp() });
  data.jira_base_url = 'https://jira.example.com';
  const { deck, slides } = build(data);
  const at = slides.findIndex((s) => /Open in Heads Up/.test(s.text));
  assert.ok(at >= 0);
  const urls: [TextRange, string][] = [];
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    const { textRange, style } = v as { textRange?: TextRange; style?: TextStyle };
    if (textRange && style && style.link) urls.push([textRange, style.link.url]);
    Object.values(v).forEach(walk);
  };
  walk(defined(deck.slides[at]).requests);
  const hu = urls.filter(([, u]) => u === 'https://app.example.com/exec?l1=TPMO-9001');
  const jira = urls.filter(([, u]) => u.endsWith('/browse/TPMO-9001'));
  assert.equal(hu.length, 1);
  assert.ok(jira.length >= 1);
  const text = defined(slides[at]).text;
  const huRange = defined(hu[0])[0];
  assert.equal(text.includes('Open in Heads Up'), true);
  assert.ok((huRange.endIndex ?? 0) - (huRange.startIndex ?? 0) === 'Open in Heads Up'.length);
});

test('a theme matching a Heads Up risk says so; one with no match is a yellow gap', () => {
  const { slides, deck } = build(mergedWithHeadsUp({ hu: headsUp() }));
  const at = slides.findIndex((s) => /Themes are read across/.test(s.text));
  const text = defined(slides[at]).text;
  assert.match(text, /In Heads Up: R-0102/);
  assert.match(text, /TO DO {2}\[Not in Heads Up yet: log it there, or delete this theme\]/);
  assert.match(text, /Yellow rows are not in Heads Up yet\./);
  assert.ok(linksIn(deck).includes('https://app.example.com/exec?risk=R-0102'));
});

test('themes with Heads Up data must say which ledger risks they match', () => {
  const data = mergedWithHeadsUp({ hu: headsUp() });
  delete defined(data.themes[0]).heads_up;
  defined(data.themes[1]).heads_up = ['R-9999'];
  const errors = generate.validate(data);
  assert.ok(errors.some((e) => e.includes('themes[0].heads_up is required')));
  assert.ok(errors.some((e) => e.includes('"R-9999" is not an open Heads Up risk')));
});

test('themes carry no Heads Up matches when there is no Heads Up data', () => {
  const data = merged();
  defined(data.themes[0]).heads_up = ['R-0102'];
  assert.ok(generate.validate(data).some((e) => e.includes('themes[0].heads_up needs --heads-up')));
});

test('a Critical or At Risk reason shows its Heads Up risk, or is a yellow gap cell', () => {
  const { slides, deck } = build(mergedWithHeadsUp({ hu: headsUp() }));
  const text = slides.map((s) => s.text).join('\n');
  assert.match(text, /In Heads Up: R-0102/);
  assert.match(text, /\[Not in Heads Up yet: log it there, or delete this reason\]/);
  const yellow = deck.slides.flatMap((s) =>
    s.requests.filter(
      (r) =>
        r.updateTableCellProperties &&
        JSON.stringify(r.updateTableCellProperties).includes('0.945098039')
    )
  );
  assert.ok(yellow.length >= 1);
});

test('every Critical or At Risk reason must say which ledger risks it matches', () => {
  const data = mergedWithHeadsUp({ hu: headsUp() });
  const [first] = Object.keys(data.why);
  delete defined(data.why[defined(first)]).heads_up;
  assert.ok(generate.validate(data).some((e) => e.includes(`why.${first}.heads_up is required`)));
});

test('with Heads Up data the needs-attention table holds at most five capabilities a slide', () => {
  assert.ok(generate.buildDeck(mergedWithHeadsUp({ hu: headsUp() })).deck.slides.length > 0);
  const src = fs.readFileSync(SCRIPT, 'utf8');
  assert.match(src, /MAX_ATTENTION_WITH_HEADS_UP = 5/);
});
