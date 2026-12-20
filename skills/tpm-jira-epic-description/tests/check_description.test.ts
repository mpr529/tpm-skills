import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { clean, fencedBlocks, section, Skill, tableWith } from '../../../scripts/skill-smoke.ts';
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
  L2_TEMPLATE_HEADINGS,
  outsideTemplate,
  sections,
  squash,
  TEMPLATE_HEADINGS,
} from '../scripts/check_description.ts';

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

  test('progress words match whole words only', () => {
    for (const text of [
      '* The grid is unblocked for every team.',
      '* Session tracking covers every page.',
      '* Version tracking and regression tracking run in CI.',
      '* The login progress bar shows each step.',
      '* A so far-reaching change needs a design review.',
    ]) {
      assert.equal(rule(`${DELIVERY}\n${text}`, 'no-progress-words'), true, text);
    }
    assert.equal(rule(`${DELIVERY}\n* The rollout is 50% complete.`, 'no-progress-words'), false);
    assert.equal(rule(`${DELIVERY}\n* Blocked on the API team.`, 'no-progress-words'), false);
  });

  test('slash dates need a real month and day', () => {
    assert.equal(rule(`${DELIVERY}\n* Support runs 24/7 for the grid.`, 'no-dates'), true);
    assert.equal(rule(`${DELIVERY}\n* Load holds at 13/40 shards.`, 'no-dates'), true);
    for (const date of ['3/1', '12/31', '03/15/2027']) {
      assert.equal(rule(`${DELIVERY}\n* Ship by ${date}.`, 'no-dates'), false, date);
    }
    assert.equal(rule(`${DELIVERY}\n* Ship 12/31/2027.`, 'no-dates'), false);
  });

  test('fractions and ratios are not dates', () => {
    for (const text of [
      '* At least 1/2 of the wrapper components pass the audit.',
      '* The grid renders 12/24 columns on a tablet.',
      '* 3/4 of the suites run in parallel.',
    ]) {
      assert.equal(rule(`${DELIVERY}\n${text}`, 'no-dates'), true, text);
    }
  });

  test('a bucket epic may name its year', () => {
    assert.ok(checkDescription(BUCKET).pass);
  });

  test('markdown headings fail', () => {
    assert.equal(rule(DELIVERY.replace('h2. Scope', '## Scope'), 'wiki-markup'), false);
    assert.equal(rule(DELIVERY.replace('h2. Done when', '# Done when'), 'wiki-markup'), false);
  });

  test('a ## or ### line with no list item one level up is a Markdown heading', () => {
    // Shapes from live FEF epics on 2026-12-11 (FEA-11784, FRESH-4834, FED-4617).
    assert.equal(rule(`${DELIVERY}\n\n## Goal\nShip it.`, 'wiki-markup'), false);
    assert.equal(rule(`${DELIVERY}\n\n### Problem\nIt is slow.`, 'wiki-markup'), false);
    assert.equal(rule(`${DELIVERY}\n\n## Phase 1 — MUI X v9`, 'wiki-markup'), false);
    assert.equal(rule(`${DELIVERY}\n# a\n\n## b`, 'wiki-markup'), false);
    assert.equal(rule(`${DELIVERY}\n# a\n### c`, 'wiki-markup'), false);
  });

  test('a nested numbered list stays wiki markup, at any depth and under any list marker', () => {
    assert.equal(rule(`${DELIVERY}\n# a\n## b\n### c\n## d\n# e`, 'wiki-markup'), true);
    assert.equal(rule(`${DELIVERY}\n* a\n## b`, 'wiki-markup'), true);
    assert.equal(rule(`${DELIVERY}\n # a\n\u00a0## b`, 'wiki-markup'), true);
    assert.equal(rule(`${DELIVERY}\n# Overview of the work`, 'wiki-markup'), true);
  });

  test('Jira numbered lists and code comments are wiki markup, and numbered items count', () => {
    const numbered = DELIVERY.replace(
      /h2\. Done when[\s\S]*$/,
      'h2. Done when\n# Unit tests import components only from the package.\n# Visual tests run on the new engine.\n## Including the dark theme.'
    );
    assert.equal(rule(numbered, 'wiki-markup'), true);
    assert.equal(rule(numbered, 'done-when-bullets'), true);
    const code = `${DELIVERY}\nh2. Setup\n{code}\n# Scope\npnpm install\n{code}`;
    assert.equal(rule(code, 'wiki-markup'), true);
  });

  test('CRLF line endings check the same as LF', () => {
    const crlf = DELIVERY.replaceAll('\n', '\r\n');
    assert.deepEqual(checkDescription(crlf), checkDescription(DELIVERY));
    const scope = checkDescription(crlf).results.find((r) => r.rule === 'scope-length');
    assert.equal(scope?.pass, true);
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

  test('lists old content outside the template that the draft drops', () => {
    const rich = [
      'h2. Scope',
      'Old scope text.',
      'h2. Demos',
      '{panel:title=Status}Green{panel}',
      '|| Env || Owner ||',
      '| prod | [~jamie.ellis] |',
      'See ABC-12 and !diagram.png! and {status:colour=Green|title=On}.',
      'https://wiki.example.com/ABC-99',
    ].join('\n');
    const report = checkDraft(
      `${DELIVERY}\nh2. References\n* https://wiki.example.com/ABC-99`,
      rich
    );
    assert.deepEqual(
      report.willBeRemoved?.sort(),
      [
        '!diagram.png!',
        'ABC-12',
        'See ABC-12 and !diagram.png! and {status:colour=Green|title=On}.\nhttps://wiki.example.com/ABC-99',
        '[~jamie.ellis]',
        'h2. Demos',
        '{panel:title=Status}Green{panel}',
        '{status:colour=Green|title=On}',
        '|| Env || Owner ||\n| prod | [~jamie.ellis] |',
      ].sort()
    );
    assert.ok(report.pass, 'listing what will be removed does not fail the draft');
  });

  test('old content the draft keeps verbatim is not listed', () => {
    const kept = 'h2. Demos\n!diagram.png! for ABC-12';
    const draft = `${DELIVERY}\nh2. Demos\n!diagram.png! for ABC-12`;
    assert.deepEqual(checkDraft(draft, kept).willBeRemoved, []);
    assert.deepEqual(outsideTemplate('h2. Scope\nPlain text only.\nh2. Done when\n* One'), []);
    assert.deepEqual(
      outsideTemplate(
        'Intro before any heading.\n\nh2. Scope\nKept on purpose.\nh3. Notes\nUnder an unknown heading.'
      ),
      ['h3. Notes', 'Intro before any heading.', 'Under an unknown heading.']
    );
  });

  test('CRLF in the old description does not list kept blocks', () => {
    const kept = 'h2. Demos\n{panel:title=Env}\nprod\nstaging\n{panel}\n|| Env ||\n| prod |';
    const draft = `${DELIVERY}\n${kept}`;
    assert.deepEqual(checkDraft(draft, kept.replaceAll('\n', '\r\n')).willBeRemoved, []);
  });

  test('indentation and non-breaking spaces from the Jira editor do not list kept text', () => {
    // FED-3567 on 2026-12-11: lines written as " # item" and "\u00a0 \u00a0 - item".
    const kept = 'h2. Notes\n*Causes:*\n # first\n # second\n\u00a0 \u00a0 - sub';
    const draft = `${DELIVERY}\n${kept}`;
    assert.deepEqual(checkDraft(draft, kept).willBeRemoved, []);
    assert.deepEqual(checkDraft(`${DELIVERY}\n${squash(kept)}`, kept).willBeRemoved, []);
    assert.ok((checkDraft(DELIVERY, kept).willBeRemoved ?? []).length > 0);
  });

  test('an inline macro does not stitch the prose around it into new text', () => {
    const withMacro = 'h2. Notes\nRun {code}pnpm test{code} first.';
    const draft = `${DELIVERY}\n${withMacro}`;
    assert.deepEqual(checkDraft(draft, withMacro).willBeRemoved, []);
  });

  test('identifiers that are not tickets, and keys under template headings, are not listed', () => {
    const notTickets = [
      'h2. Notes',
      'Fixes CVE-2024-1234 and CWE-79; files are UTF-8 and signed with SHA-256 (ISO-8601 dates).',
      'h2. What belongs here',
      'Feature requests go to ABC-900 instead.',
    ].join('\n');
    const removed = checkDraft(DELIVERY, notTickets).willBeRemoved ?? [];
    for (const id of ['CVE-2024', 'CWE-79', 'UTF-8', 'SHA-256', 'ISO-8601', 'ABC-900']) {
      assert.ok(!removed.includes(id), id);
    }
    assert.ok(removed.includes('h2. Notes'));
  });

  test('an old description in the L2 Capability template fails the draft', () => {
    for (const heading of L2_TEMPLATE_HEADINGS) {
      const report = checkDraft(DELIVERY, `h2. ${heading}\nSomething`);
      assert.equal(report.results.find((r) => r.rule === 'not-an-l2')?.pass, false, heading);
      assert.equal(report.pass, false, heading);
    }
    assert.ok(!checkDraft(DELIVERY, 'h2. Demos\nx').results.some((r) => r.rule === 'not-an-l2'));
  });

  test('epics mode marks every TPMO issue, any L2-template description, and non-epics', () => {
    const rows = checkEpics([
      { key: 'TPMO-9', fields: { issuetype: { name: 'Epic' }, description: DELIVERY } },
      {
        key: 'ABC-1',
        fields: { issuetype: { name: 'Epic' }, description: 'h2. Product Brief\nx' },
      },
      { key: 'ABC-2', fields: { issuetype: { name: 'Epic' }, description: DELIVERY } },
      { key: 'TPMO-10', fields: { issuetype: { name: 'Initiative' }, description: DELIVERY } },
      { key: 'ABC-3', fields: { issuetype: { name: 'Story' }, description: DELIVERY } },
    ]);
    assert.deepEqual(
      rows.map((r) => [r.key, r.l2, r.epic]),
      [
        ['TPMO-9', true, true],
        ['ABC-1', true, true],
        ['ABC-2', false, true],
        ['TPMO-10', true, false],
        ['ABC-3', false, false],
      ]
    );
  });

  test('without an old description there is no removal list', () => {
    assert.equal(checkDraft(DELIVERY).willBeRemoved, undefined);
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
    const draft = tempFile('draft.txt', DELIVERY);
    assert.equal(main(['epics', good]), EXIT_OK);
    assert.equal(main(['epics', bad]), EXIT_OK, 'a thin description is a finding, not an error');
    assert.equal(main(['draft', draft]), EXIT_OK);
    assert.equal(main(['draft', tempFile('thin.txt', 'thin')]), EXIT_FAIL);
    assert.equal(main([]), EXIT_INPUT);
    assert.equal(main(['other', good]), EXIT_INPUT);
    assert.equal(main(['epics', tempFile('x.json', '{"nope": 1}')]), EXIT_INPUT);
  });

  test('bad input and extra arguments exit 2', () => {
    const good = tempFile('issues.json', JSON.stringify([{ key: 'ABC-1', fields: {} }]));
    const draft = tempFile('draft.txt', DELIVERY);
    const adf = { type: 'doc', version: 1, content: [] };
    for (const body of [
      'null',
      '[null]',
      '[{"fields": {}}]',
      JSON.stringify([{ key: 'ABC-1', fields: { description: adf } }]),
    ]) {
      assert.equal(main(['epics', tempFile('x.json', body)]), EXIT_INPUT, body);
    }
    assert.equal(main(['epics', good, 'extra']), EXIT_INPUT);
    assert.equal(main(['draft', draft, '--old', draft, 'extra']), EXIT_INPUT);
    assert.equal(main(['draft', draft, '--new', draft]), EXIT_INPUT);
  });
});
