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
  isString,
  parseJson,
  readJson,
} from '../../../scripts/test-json.ts';
import { deckContext, type DeckContext } from '../scripts/deck_context.ts';
import {
  attentionCapabilities,
  chunk,
  healthCounts,
  pillFor,
  ragClass,
  restCapabilities,
} from '../scripts/review_model.ts';
import { linkRuns } from '../scripts/slide_adapter.ts';
import {
  acrossSlide,
  attentionSlides,
  restSlides,
  shortNameWarnings,
} from '../scripts/slides_health.ts';
import { howToUseSlide, overviewSlide } from '../scripts/slides_intro.ts';
import { buildDeck } from '../scripts/slides_requests.ts';
import { asksSlide, headsUpSlide } from '../scripts/slides_risks.ts';
import {
  comingUpSlide,
  lastFocusSlide,
  leadsWordsSlide,
  nextTwoWeeksSlide,
} from '../scripts/slides_voice.ts';
import { validate } from '../scripts/validate.ts';
import {
  authored,
  BASE,
  build,
  buildFiles,
  cap,
  extract,
  invalid,
  isPlan,
  isSlidesRequests,
  merged,
  mergeReview,
  PALETTE,
  PRIOR,
  type ReadSlide,
  SCRIPT,
} from './deck_fixtures.ts';

test('buildDeck is the slide builders run in deck order on one context', () => {
  const data = merged();
  const ctx = deckContext(data);
  const added = (builder: (c: DeckContext) => void) => {
    const before = ctx.slideTitles.length;
    builder(ctx);
    return ctx.slideTitles.slice(before);
  };
  const always = [howToUseSlide, overviewSlide, attentionSlides, restSlides, acrossSlide];
  const closing = [nextTwoWeeksSlide, comingUpSlide];
  for (const builder of always) assert.ok(added(builder).length > 0, builder.name);
  for (const builder of [headsUpSlide, asksSlide]) added(builder);
  assert.ok(added(leadsWordsSlide).length > 0);
  added(lastFocusSlide);
  for (const builder of closing) assert.ok(added(builder).length > 0, builder.name);
  assert.deepEqual(added(shortNameWarnings), []);
  const built = buildDeck(data);
  assert.deepEqual(ctx.slideTitles, built.slideTitles);
  assert.deepEqual(ctx.warnings, built.warnings);
});

test('the sample data validates', () => {
  assert.deepEqual(validate(merged()), []);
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
  const errors = validate(bad);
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
  const flagged = attentionCapabilities(data.capabilities).map((c) => c.key);
  assert.deepEqual(flagged, ['TPMO-9102', 'TPMO-9101', 'TPMO-9108']);
  assert.equal(Object.keys(data.why).length, 3);
});

test('attention rows list Critical first; the rest run in progress, open, then done', () => {
  const { capabilities } = merged();
  assert.deepEqual(
    attentionCapabilities(capabilities).map((c) => c.key),
    ['TPMO-9102', 'TPMO-9101', 'TPMO-9108']
  );
  assert.deepEqual(
    restCapabilities(capabilities).map((c) => c.key),
    ['TPMO-9103', 'TPMO-9104', 'TPMO-9105', 'TPMO-9106', 'TPMO-9107']
  );
});

test('health counts and the pill', () => {
  const data = merged();
  assert.deepEqual(healthCounts(data.capabilities), {
    green: 3,
    yellow: 2,
    red: 1,
    notStarted: 1,
    noHealth: 0,
    done: 1,
  });
  assert.deepEqual(pillFor(data.initiative, data.capabilities), {
    text: 'On Track',
    tone: 'green',
  });
  assert.deepEqual(pillFor({ rag: null }, data.capabilities), {
    text: 'At Risk (computed)',
    tone: 'yellow',
  });
  const critical = [cap({ key: 'A-1', status: 'In Progress', rag: 'Critical (Red)' })];
  assert.deepEqual(pillFor({ rag: null }, critical), {
    text: 'Critical (computed)',
    tone: 'red',
  });
  assert.equal(
    pillFor({ rag: null }, [cap({ key: 'A-1', status: 'Not Started', rag: null })]),
    null
  );
});

test('chunk keeps one page for an empty list and splits long ones', () => {
  assert.deepEqual(chunk([], 6), [[]]);
  assert.deepEqual(
    chunk([1, 2, 3, 4, 5, 6, 7], 6).map((p) => p.length),
    [4, 3]
  );
  const nineteen = Array.from({ length: 19 }, (_, i) => i);
  assert.deepEqual(
    chunk(nineteen, 17).map((p) => p.length),
    [10, 9]
  );
  assert.deepEqual(
    chunk([1, 2, 3, 4, 5, 6], 6).map((p) => p.length),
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
  const attentionPageSizes = (extra: number) => {
    const data = merged((d) => {
      for (let i = 0; i < extra; i++) {
        const key = `TPMO-96${i}`;
        d.capabilities.push(
          cap({ key, name: `Extra ${i}`, status: 'In Progress', rag: 'At Risk (Yellow)' })
        );
        d.why[key] = { tags: ['CAPACITY'], text: 'Short on people.' };
      }
    });
    const flagged = attentionCapabilities(data.capabilities).length;
    const titles = build(data).slideTitles.filter((t) => t.startsWith('Needs attention'));
    return [flagged, titles.length];
  };
  assert.deepEqual(attentionPageSizes(3), [6, 1]);
  assert.deepEqual(attentionPageSizes(4), [7, 2]);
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
  assert.ok(validate(data).some((e) => e.includes('lead_drafts.decisions was removed')));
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
  assert.ok(validate(data).some((e) => e.includes('coming[0].items needs 1–6')));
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
  assert.ok(validate(bad).some((e) => e.includes('direction')));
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
    attentionCapabilities(caps).map((c) => c.key),
    ['A-2', 'A-3']
  );
  assert.equal(healthCounts(caps).red, 1);
  assert.equal(healthCounts(caps).done, 1);
});

test('empty moves are refused when the extract lists changes since the baseline', () => {
  const data = merged((d) => {
    d.moves = [];
  });
  data.signals = invalid({ moves: [{ key: 'TPMO-9101', field: 'GA Date', date: '2026-10-30' }] });
  assert.ok(validate(data).some((e) => e.includes('moves is empty but the extract lists 1')));
  data.signals = { moves: [] };
  assert.ok(!validate(data).some((e) => e.includes('moves is empty')));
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
  assert.deepEqual(validate(data), []);
});

test('standards that look like keys are not linked', () => {
  const runs = linkRuns({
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
  const n = healthCounts(caps);
  assert.equal(n.noHealth, 1);
  assert.equal(n.green + n.yellow + n.red + n.notStarted + n.done + n.noHealth, caps.length);
});

test('mergeInputs keeps the status update text, so a missing status note is refused', () => {
  const data = merged();
  const onTrack = data.capabilities.find(
    (c) => ragClass(c.rag) === 'green' && c.status !== 'Done' && c.status_update
  );
  assert.ok(onTrack, 'the fixture has an On Track capability with a status update');
  data.status_notes = {};
  assert.ok(
    validate(data).some((e) => e.includes(`status_notes.${defined(onTrack).key} is required`))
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

const SLIDE_SOURCES = ['slides_intro', 'slides_health', 'slides_risks', 'slides_voice']
  .map((m) => fs.readFileSync(path.join(import.meta.dirname, `../scripts/${m}.ts`), 'utf8'))
  .join('\n');

test('the empty moves row does not deny status changes', () => {
  const src = SLIDE_SOURCES;
  assert.match(src, /No date changes or moves into At Risk or Critical/);
  assert.doesNotMatch(src, /No GA or EAP date or status changes/);
});

test('slide copy names no single AI host', () => {
  const src = SLIDE_SOURCES;
  assert.doesNotMatch(src, /open Claude Code|ask Claude to finalize|Fill every yellow/);
});
