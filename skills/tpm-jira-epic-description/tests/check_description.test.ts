import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  checkDescription,
  checkDraft,
  checkEpics,
  EXIT_FAIL,
  EXIT_INPUT,
  EXIT_OK,
  main,
  MAX_DONE_WHEN_BULLETS,
  MAX_SCOPE_CHARS,
  MIN_DESCRIPTION_CHARS,
  MIN_DONE_WHEN_BULLETS,
  PROGRESS_WORDS,
  sections,
  TEMPLATE_HEADINGS,
} from '../scripts/check_description.ts';
import { clean, fencedBlocks, section, Skill, tableWith } from './skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const TEMPLATES = SKILL.read('references/description_templates.md');

const DELIVERY = [
  'h2. Scope',
  'Teams can run the component test suite against the new styling engine without importing the old one, so a migrated app tests the same code it ships.',
  'h2. Done when',
  '* Unit tests import components only from the design system package.',
  '* Visual regression tests run against the new styling engine.',
].join('\n');

const BUCKET = [
  'h2. Purpose',
  'Hold support requests and small fixes for the Reporting team in 2027.',
  'h2. What belongs here',
  'Bugs and support questions raised by other teams that take under a week. Close this epic at the end of 2027.',
].join('\n');

function rule(text: string, name: string): boolean | undefined {
  return checkDescription(text).results.find((r) => r.rule === name)?.pass;
}

function withDoneWhen(bullets: number): string {
  const lines = Array.from(
    { length: bullets },
    (_, i) => `* Outcome number ${i + 1} is testable and observable.`
  );
  return DELIVERY.replace(/h2\. Done when[\s\S]*$/, ['h2. Done when', ...lines].join('\n'));
}

function tempFile(name: string, body: string): string {
  const path = join(mkdtempSync(join(tmpdir(), 'check-description-')), name);
  writeFileSync(path, body);
  return path;
}

describe('doc and script agree', () => {
  test('the completeness table names the script headings', () => {
    const rows = tableWith(
      section({ text: TEMPLATES, title: 'Completeness rule' }),
      'Template',
      'Required headings'
    );
    const fromDoc = Object.fromEntries(
      rows.map((r) => [
        clean(r['Template'] ?? ''),
        [...(r['Required headings'] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]),
      ])
    );
    assert.deepEqual(fromDoc, { A: [...TEMPLATE_HEADINGS.A], B: [...TEMPLATE_HEADINGS.B] });
  });

  test('the minimum length matches', () => {
    const completeness = section({ text: TEMPLATES, title: 'Completeness rule' });
    assert.match(completeness, new RegExp(`at least ${MIN_DESCRIPTION_CHARS} characters`));
  });

  test('the limits table matches', () => {
    const rows = tableWith(section({ text: TEMPLATES, title: 'Limits' }), 'Section', 'Limit');
    const limit = (name: string) =>
      clean(rows.find((r) => clean(r['Section'] ?? '') === name)?.['Limit'] ?? '');
    assert.equal(limit('Scope'), `At most ${MAX_SCOPE_CHARS} characters`);
    assert.equal(
      limit('Done when'),
      `${MIN_DONE_WHEN_BULLETS} to ${MAX_DONE_WHEN_BULLETS} bullets`
    );
  });

  test('the progress word list matches', () => {
    const line = section({ text: TEMPLATES, title: 'Wording rules' })
      .split('\n')
      .find((l) => l.includes('**Progress words:**'));
    assert.ok(line);
    assert.deepEqual(
      [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]),
      PROGRESS_WORDS
    );
  });

  test('every date example in the doc is caught', () => {
    const line = section({ text: TEMPLATES, title: 'Wording rules' })
      .split('\n')
      .find((l) => l.includes('**Dates:**'));
    assert.ok(line);
    for (const [, example] of line.matchAll(/`([^`]+)`/g)) {
      const text = DELIVERY.replace('so a migrated app', `by ${example}, so a migrated app`);
      assert.equal(rule(text, 'no-dates'), false, example);
    }
  });

  test('the worked examples pass every rule', () => {
    const examples = fencedBlocks(section({ text: TEMPLATES, title: 'Worked examples' }));
    assert.equal(examples.length, 2);
    for (const example of examples) assert.ok(checkDescription(example).pass, example);
  });
});

describe('completeness', () => {
  test('template A and B pass', () => {
    assert.equal(checkDescription(DELIVERY).template, 'A');
    assert.equal(checkDescription(BUCKET).template, 'B');
    assert.ok(checkDescription(DELIVERY).pass);
    assert.ok(checkDescription(BUCKET).pass);
  });

  test('missing a heading fails', () => {
    assert.equal(rule(DELIVERY.replace('h2. Done when', 'h2. Outcomes'), 'completeness'), false);
    assert.equal(rule('', 'completeness'), false);
  });

  test('too short fails', () => {
    assert.equal(rule('h2. Scope\nShort.\nh2. Done when\n* A.\n* B.', 'completeness'), false);
  });

  test('sections end at the next h2 or h3 line', () => {
    const found = sections('h2. Scope\nOne.\nh3. Detail\nTwo.\nh2. Done when\n* Three.');
    assert.equal(found.get('Scope'), 'One.');
    assert.equal(found.get('Detail'), 'Two.');
  });
});

describe('limits and wording', () => {
  test('scope over the limit fails', () => {
    const long = DELIVERY.replace(
      'so a migrated app',
      `${'x'.repeat(MAX_SCOPE_CHARS)} so a migrated app`
    );
    assert.equal(rule(long, 'scope-length'), false);
  });

  test('done-when bullet count is bounded', () => {
    assert.equal(rule(withDoneWhen(MIN_DONE_WHEN_BULLETS - 1), 'done-when-bullets'), false);
    assert.equal(rule(withDoneWhen(MIN_DONE_WHEN_BULLETS), 'done-when-bullets'), true);
    assert.equal(rule(withDoneWhen(MAX_DONE_WHEN_BULLETS), 'done-when-bullets'), true);
    assert.equal(rule(withDoneWhen(MAX_DONE_WHEN_BULLETS + 1), 'done-when-bullets'), false);
  });

  test('every progress word fails', () => {
    for (const word of PROGRESS_WORDS) {
      assert.equal(
        rule(`${DELIVERY}\n* Migration ${word} for the grid.`, 'no-progress-words'),
        false,
        word
      );
    }
  });

  test('a bucket epic may name its year', () => {
    assert.ok(checkDescription(BUCKET).pass);
  });

  test('markdown headings fail', () => {
    assert.equal(rule(DELIVERY.replace('h2. Scope', '## Scope'), 'wiki-markup'), false);
  });
});

describe('draft against the old description', () => {
  const old = 'See https://wiki.example.com/adr-12 and https://docs.example.com/plan.';

  test('every old URL under References passes', () => {
    const draft = `${DELIVERY}\nh2. References\n* https://wiki.example.com/adr-12\n* https://docs.example.com/plan`;
    assert.ok(checkDraft(draft, old).pass);
  });

  test('a dropped URL fails and is named', () => {
    const draft = `${DELIVERY}\nh2. References\n* https://wiki.example.com/adr-12`;
    const links = checkDraft(draft, old).results.find((r) => r.rule === 'links-carried-forward');
    assert.equal(links?.pass, false);
    assert.match(links?.reason ?? '', /docs\.example\.com\/plan/);
  });

  test('a URL outside References does not count', () => {
    const draft = `${DELIVERY} https://wiki.example.com/adr-12 https://docs.example.com/plan`;
    assert.equal(checkDraft(draft, old).pass, false);
  });

  test('no old URLs adds no links rule', () => {
    assert.ok(
      !checkDraft(DELIVERY, 'no links').results.some((r) => r.rule === 'links-carried-forward')
    );
  });
});

describe('cli', () => {
  test('epics mode marks usable descriptions', () => {
    const rows = checkEpics([
      { key: 'ABC-1', fields: { summary: 'Good', description: DELIVERY } },
      { key: 'ABC-2', fields: { summary: 'Empty', description: null } },
    ]);
    assert.deepEqual(
      rows.map((r) => [r.key, r.usable]),
      [
        ['ABC-1', true],
        ['ABC-2', false],
      ]
    );
  });

  test('exit codes', () => {
    const good = tempFile(
      'issues.json',
      JSON.stringify({ issues: [{ key: 'ABC-1', fields: { description: DELIVERY } }] })
    );
    const bad = tempFile(
      'bad.json',
      JSON.stringify([{ key: 'ABC-2', fields: { description: 'thin' } }])
    );
    assert.equal(main(['epics', good]), EXIT_OK);
    assert.equal(main(['epics', bad]), EXIT_FAIL);
    assert.equal(main(['draft', tempFile('draft.txt', DELIVERY)]), EXIT_OK);
    assert.equal(main([]), EXIT_INPUT);
    assert.equal(main(['other', good]), EXIT_INPUT);
    assert.equal(main(['epics', tempFile('x.json', '{"nope": 1}')]), EXIT_INPUT);
  });
});
