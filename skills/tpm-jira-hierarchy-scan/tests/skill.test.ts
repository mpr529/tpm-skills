/**
 * Tests for the tpm-jira-hierarchy-scan skill. `registerPackageSmoke` checks the package; the
 * blocks below check the check table, the Gap Finder rules, the flag table format, the read-only
 * rule and the write gate, so a doc edit that breaks one fails here.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  clean,
  numberedItems,
  registerPackageSmoke,
  section,
  Skill,
  tableHeader,
  tableWith,
} from './skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const BODY = SKILL.read();
const CHECKS = SKILL.read('references/scan_checks.md');
const PLAYBOOK = SKILL.read('references/audit_playbook.md');
const PROCESS = SKILL.read('references/process-reference.md');
const DISCIPLINE = SKILL.read('references/jira_write_discipline.md');

const FLAG_COLUMNS = [
  '#',
  'Check',
  'Ticket',
  "What's wrong",
  'Suggested action',
  'Owner',
  'Status',
];
const SKIP_INACTIVE = /skip Inactive(?: epics)? in checks (\d) and (\d)/i;

function checkRows(): Record<string, string>[] {
  return tableWith(section({ text: CHECKS, title: 'Checks' }), '#', 'Check', 'Suggested action');
}

function checkTitle(n: number): string {
  const row = checkRows().find((r) => clean(r['#'] ?? '') === String(n));
  assert.ok(row, `no check ${n}`);
  return clean(row['Check'] ?? '');
}

function gapFinderExclusions(): string[] {
  const block = section({ text: CHECKS, title: 'Gap Finder rules' });
  const line = block.split('\n').find((l) => l.startsWith('`'));
  assert.ok(line, 'no exclusion list line');
  return [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
}

registerPackageSmoke(SKILL);

describe('check table', () => {
  test('checks are numbered 1 to 8 and each has a detail section', () => {
    const rows = checkRows();
    assert.deepEqual(
      rows.map((r) => Number(clean(r['#'] ?? ''))),
      [1, 2, 3, 4, 5, 6, 7, 8]
    );
    for (const row of rows) {
      const n = clean(row['#'] ?? '');
      const title = clean(row['Check'] ?? '');
      assert.ok(CHECKS.includes(`### ${n}. ${title}`), `no detail section for check ${n}`);
    }
  });

  test('the stale check hands off to the park skill', () => {
    const stale = checkRows().find((r) => clean(r['Check'] ?? '') === 'Stale open epic');
    assert.ok(stale);
    assert.match(stale['Suggested action'] ?? '', /tpm-jira-park-epic/);
  });

  test('the Inactive skip names the closed-epic and stale checks', () => {
    for (const text of [BODY, PROCESS]) {
      const match = SKIP_INACTIVE.exec(text);
      assert.ok(match, 'no Inactive skip rule');
      assert.equal(checkTitle(Number(match[1])), 'Closed epic still holding open tickets');
      assert.equal(checkTitle(Number(match[2])), 'Stale open epic');
    }
    assert.match(BODY, /Inactive epics and listed exceptions produce no flag in checks 5 and 7/);
  });

  test('the unclassified check defers to the Gap Finder', () => {
    assert.equal(checkTitle(8), 'Best-guess L2 for an unclassified epic');
    assert.match(CHECKS, /Do not compute org-wide unclassified counts; the Gap Finder owns those/);
    assert.match(BODY, /Never compute org-wide unclassified counts/);
    assert.match(PROCESS, /complements the Initiative Gap Finder rather than duplicating it/);
  });
});

describe('gap finder rules', () => {
  test('Inactive and Declined drop out; IceBox and Opportunity do not', () => {
    const excluded = gapFinderExclusions();
    assert.equal(excluded.length, 10);
    assert.ok(excluded.includes('Inactive'));
    assert.ok(excluded.includes('Declined'));
    assert.ok(!excluded.includes('IceBox'));
    assert.ok(!excluded.includes('Opportunity'));
  });

  test('KTLO is TPMO-817 and a double link is unclassified, in the rules and the skill', () => {
    const rules = section({ text: CHECKS, title: 'Gap Finder rules' });
    assert.match(rules, /\*\*KTLO:\*\* the chain reaches TPMO-817/);
    assert.match(rules, /chains to both KTLO and another initiative/);
    assert.match(rules, /at most 8 hops/);
    assert.match(rules, /first parent in link order that resolves wins/);
    assert.match(rules, /Unclassified and Capability together are the "incorrectly mapped" share/);
    const notL2 = checkRows().find((r) => clean(r['#'] ?? '') === '2');
    assert.match(clean(notL2?.['Flag'] ?? ''), /Capability group/);
    assert.match(BODY, /chain reaches `TPMO-817` is KTLO/);
    assert.match(checkTitle(3), /KTLO and initiative both/);
  });

  test('the Contents link facts agree across files', () => {
    for (const text of [CHECKS, BODY]) assert.ok(text.includes('10071'));
    assert.match(CHECKS, /There is no link type named "Partly Makes Up"/);
    assert.match(BODY, /`relation` = `partly makes up`/);
  });
});

describe('flag table', () => {
  test('the quality rule lists the columns in order', () => {
    const rules = section({ text: BODY, title: 'Quality rules' });
    const line = rules.split('\n').find((l) => l.includes('| # | Check |'));
    assert.ok(line, 'no flag table header');
    const cells = line.slice(line.indexOf('|'), line.lastIndexOf('|') + 1);
    assert.deepEqual(tableHeader(`${cells}\n| --- |`, '#'), FLAG_COLUMNS);
  });

  test('the output is Markdown and never HTML', () => {
    assert.match(BODY, /The output is a Markdown flag table, never an HTML report/);
  });

  test('the shared Not linked to an L2 wording is used', () => {
    assert.ok(BODY.includes('"Not linked to an L2"'));
    assert.ok(checkRows().some((r) => clean(r['Flag'] ?? '') === 'Not linked to an L2'));
  });
});

describe('read-only and write gate', () => {
  test('tasks 1 and 2 never write; task 3 waits for an approved dry run', () => {
    const gate = section({ text: BODY, title: 'Write gate' });
    assert.match(gate, /Tasks 1 and 2 only read \*\*Jira\*\*/);
    assert.match(gate, /Task 3 writes to \*\*Jira\*\* only after the user approves a dry run/);
    assert.match(gate, /Change nothing until the user says yes/);
  });

  test('task 3 shows the dry run, creates before deleting, then verifies', () => {
    const task = section({ text: BODY, title: 'Task 3: Apply approved relinks', level: 3 });
    assert.deepEqual(numberedItems(task), [1, 2, 3, 4, 5, 6]);
    const dry = task.indexOf('dry run');
    const create = task.indexOf('jira_create_issue_link');
    const remove = task.indexOf('delete the old link');
    const verify = task.indexOf('Verify by re-reading');
    assert.ok(dry > 0 && dry < create && create < remove && remove < verify);
  });

  test('task 3 loads the shared write discipline', () => {
    assert.match(
      section({ text: BODY, title: 'Task 3: Apply approved relinks', level: 3 }),
      /jira_write_discipline\.md/
    );
    assert.match(DISCIPLINE, /<!-- shared-block:jira-write-discipline -->/);
    assert.match(DISCIPLINE, /Create a new link before deleting the old one/);
  });
});

describe('audit playbook', () => {
  test('the four audit documents are listed and carry the simulation line', () => {
    const docs = tableWith(section({ text: PLAYBOOK, title: 'Audit documents' }), 'Document');
    assert.deepEqual(
      docs.map((r) => clean(r['Document'] ?? '')),
      ['Proposal', 'Change ledger', 'Simulated portfolio view', 'Invisible work']
    );
    const line = 'SIMULATION. No change in this document has been applied.';
    assert.ok(PLAYBOOK.includes(line));
    assert.ok(BODY.includes(line));
  });

  test('ticket counts are never capacity, in the skill and the playbook', () => {
    assert.match(BODY, /Every percentage is labelled as a ticket count, never as capacity/);
    assert.match(PLAYBOOK, /Quoting ticket counts as capacity/);
  });

  test('every trap is numbered in order', () => {
    const traps = tableWith(
      section({ text: PLAYBOOK, title: 'Ways this data misleads' }),
      '#',
      'Trap'
    );
    assert.deepEqual(
      traps.map((r) => Number(clean(r['#'] ?? ''))),
      Array.from({ length: traps.length }, (_, i) => i + 1)
    );
  });
});
