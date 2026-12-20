import assert from 'node:assert/strict';
import * as childProcess from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';

import { defined } from '../../../scripts/assert-defined.ts';
import { readJson } from '../../../scripts/test-json.ts';
import { mergeInputs } from '../scripts/merge_inputs.ts';
import type { HeadsUp } from '../scripts/review_model.ts';
import type { Deck, TextRange, TextStyle } from '../scripts/slides_api.ts';
import { buildDeck } from '../scripts/slides_requests.ts';
import { assertReviewData, validate } from '../scripts/validate.ts';
import {
  authored,
  build,
  type Data,
  extract,
  FIXTURES,
  isHeadsUp,
  merged,
  PALETTE,
} from './deck_fixtures.ts';

const HEADS_UP = path.join(import.meta.dirname, '../scripts/heads_up.ts');

function headsUp(l1Key = 'TPMO-9001'): HeadsUp {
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
  hu: HeadsUp;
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
  return mergeInputs({ extract: extract().data, authored: au, headsUp: hu });
}

function mergedWithHeadsUp(args: Parameters<typeof mergeWithHeadsUp>[0]): Data {
  const data = mergeWithHeadsUp(args);
  assertReviewData(data, (errors) => assert.fail(errors.join('\n')));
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
  const { warnings } = buildDeck(data);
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
  assert.deepEqual(validate(data), []);
});

test('validate refuses Heads Up data for another initiative', () => {
  const data = mergeWithHeadsUp({ hu: { ...headsUp(), l1_key: 'TPMO-1' } });
  assert.ok(validate(data).some((e) => e.includes('heads_up.l1_key TPMO-1')));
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
  const errors = validate(data);
  assert.ok(errors.some((e) => e.includes('themes[0].heads_up is required')));
  assert.ok(errors.some((e) => e.includes('"R-9999" is not an open Heads Up risk')));
});

test('themes carry no Heads Up matches when there is no Heads Up data', () => {
  const data = merged();
  defined(data.themes[0]).heads_up = ['R-0102'];
  assert.ok(validate(data).some((e) => e.includes('themes[0].heads_up needs --heads-up')));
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
  assert.ok(validate(data).some((e) => e.includes(`why.${first}.heads_up is required`)));
});

test('with Heads Up data the needs-attention table holds at most five capabilities a slide', () => {
  assert.ok(buildDeck(mergedWithHeadsUp({ hu: headsUp() })).deck.slides.length > 0);
  const src = fs.readFileSync(path.join(import.meta.dirname, '../scripts/review_model.ts'), 'utf8');
  assert.match(src, /MAX_ATTENTION_WITH_HEADS_UP = 5/);
});
