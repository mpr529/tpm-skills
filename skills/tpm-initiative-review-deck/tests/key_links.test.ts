import assert from 'node:assert/strict';
import { test } from 'node:test';

import { defined } from '../../../scripts/assert-defined.ts';
import { mergeInputs, normalizeBase } from '../scripts/merge_inputs.ts';
import { expandKeys, keyNames, refLines } from '../scripts/review_model.ts';
import { linkRuns } from '../scripts/slide_adapter.ts';
import { validate } from '../scripts/validate.ts';
import { authored, BASE, build, extract, merged, mergeReview } from './deck_fixtures.ts';

test('key tokens become Name (KEY) on first mention and the name after that', () => {
  const names = { 'TPMO-1': 'TypeScript shell', 'TPMO-2': 'Files' };
  assert.equal(
    expandKeys('{TPMO-1} and {TPMO-2} wait; {TPMO-1} first.', names),
    'TypeScript shell (TPMO-1) and Files (TPMO-2) wait; TypeScript shell first.'
  );
  assert.equal(expandKeys('{TPMO-9} stays', names), '{TPMO-9} stays');
});

test('keyNames prefers short_names and skips Jira names that are too long', () => {
  const caps = [
    { key: 'A-1', name: 'Short one' },
    { key: 'A-2', name: 'x'.repeat(60) },
  ];
  assert.deepEqual(keyNames(caps, { 'A-2': 'Second' }), {
    'A-1': 'Short one',
    'A-2': 'Second',
  });
  assert.deepEqual(keyNames(caps, {}), { 'A-1': 'Short one' });
});

test('theme text expands tokens in the merged data and the sample still validates', () => {
  const data = merged();
  assert.match(defined(data.themes[0]).evidence, /\(TPMO-9101\)/);
  assert.deepEqual(validate(data), []);
});

test('a bare key in theme evidence is refused; Name (KEY) and {KEY} are accepted', () => {
  const bare = merged((d) => {
    defined(d.themes[0]).evidence = 'TPMO-9101 is At Risk.';
  });
  assert.ok(validate(bare).some((e) => e.includes('shows TPMO-9101 without a name')));
  const written = merged((d) => {
    defined(d.themes[0]).evidence = 'Capacity (TPMO-9101) is At Risk.';
  });
  assert.deepEqual(validate(written), []);
});

test('a token with no name is refused and points to short_names', () => {
  const data = merged((d) => {
    defined(d.themes[0]).evidence = '{TPMO-9999} is blocked.';
  });
  assert.ok(validate(data).some((e) => e.includes('add short_names.TPMO-9999')));
});

test('theme refs list names with the key number and cap at three lines', () => {
  const names = { 'TPMO-1': 'One', 'TPMO-2': 'Two', 'TPMO-3': 'Three', 'TPMO-4': 'Four' };
  assert.deepEqual(refLines(['TPMO-1', 'TPMO-2'], names), ['One · 1', 'Two · 2']);
  assert.deepEqual(refLines(['TPMO-1', 'TPMO-2', 'TPMO-3', 'TPMO-4'], names), [
    'One · 1',
    'Two · 2',
    '+2 more',
  ]);
  assert.deepEqual(refLines('TPMO-1 · 2', names), ['TPMO-1 · 2']);
});

test('built theme slide shows names in the reference line', () => {
  const { slides } = build(merged());
  const text = slides.map((s) => s.text).join('\n');
  assert.ok(text.includes(' · 9101'), 'reference line carries the name and key number');
});

test('Jira keys become their own linked runs, and a paragraph break stays on the last piece', () => {
  const runs = linkRuns({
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
  assert.equal(linkRuns({ runs, jiraBase: null }), runs);
  const { deck } = build(merged());
  const links = deck.slides
    .flatMap((s) => s.requests)
    .filter((r) => r.updateTextStyle && r.updateTextStyle.style.link);
  assert.equal(links.length, 0);
});

test('the base URL is normalised and bad values are ignored', () => {
  assert.equal(normalizeBase(' https://jira.example.com/ '), 'https://jira.example.com');
  assert.equal(normalizeBase('https://example.com/jira'), 'https://example.com/jira');
  assert.equal(normalizeBase('jira.example.com'), null);
  assert.equal(normalizeBase(undefined), null);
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
  const data = mergeInputs({
    extract: { jira_base_url: 'https://jira.example.com/' },
    authored: authored(),
  });
  assert.equal(data['jira_base_url'], BASE);
});

test('a status bullet can hold up to three lines, each on its own line under the label', () => {
  const data = merged((d) => {
    defined(d.status_bullets[0]).text = ['One GA date moved to 1/31/27.', 'Backfills are on hold.'];
  });
  assert.deepEqual(validate(data), []);
  const status = defined(build(data).slides[1]).text;
  assert.match(
    status,
    /Slipped:\n {4}– One GA date moved to 1\/31\/27\.\n {4}– Backfills are on hold\./
  );
  const tooMany = merged((d) => {
    defined(d.status_bullets[1]).text = ['a', 'b', 'c', 'd'];
  });
  assert.ok(validate(tooMany).some((e) => /status_bullets\[1\]\.text has 4 lines/.test(e)));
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
  assert.deepEqual(validate(data), []);
  const leftover = merged((d) => {
    defined(d.status_bullets[0]).text = ['{TPMO-0000} is blocked.'];
  });
  assert.ok(validate(leftover).some((e) => e.includes('add short_names.TPMO-0000')));
});

test('a bare key in a theme mitigation is refused', () => {
  const data = merged((d) => {
    defined(d.themes[0]).mitigation = 'TPMO-9101 gets a backfill.';
  });
  assert.ok(validate(data).some((e) => e.includes('themes[0].mitigation shows TPMO-9101')));
});
