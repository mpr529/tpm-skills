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
} from '../../../scripts/skill-smoke.ts';
import {
  ALL_CHECKS,
  CHECK_CLOSED_WITH_OPEN,
  CHECK_COUNTED_TWICE,
  CHECK_LOST_EPIC,
  CHECK_SIBLINGS_SPLIT,
  CHECK_STALE,
  KTLO_KEY,
  LINK_UP,
  MAX_HOPS,
} from '../scripts/check_hierarchy.ts';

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
  test('checks are numbered 1 to 5, match the script, and each has a detail section', () => {
    const rows = checkRows();
    assert.deepEqual(
      rows.map((r) => Number(clean(r['#'] ?? ''))),
      ALL_CHECKS
    );
    assert.equal(checkTitle(CHECK_COUNTED_TWICE), 'Epic counted twice');
    assert.equal(checkTitle(CHECK_SIBLINGS_SPLIT), 'Sibling epics split across L2s');
    assert.equal(checkTitle(CHECK_CLOSED_WITH_OPEN), 'Closed epic still holding open tickets');
    assert.equal(checkTitle(CHECK_LOST_EPIC), 'Ticket that lost its epic');
    assert.equal(checkTitle(CHECK_STALE), 'Stale open epic');
    for (const row of rows) {
      const n = clean(row['#'] ?? '');
      const title = clean(row['Check'] ?? '');
      assert.ok(CHECKS.includes(`### ${n}. ${title}`), `no detail section for check ${n}`);
    }
  });

  test('the stale check hands off to the park skill', () => {
    const stale = checkRows().find((r) => clean(r['Check'] ?? '') === 'Stale open epic');
    assert.ok(stale);
    assert.match(stale['Suggested action'] ?? '', /park it \(`tpm-jira-park-epic`\)/);
    assert.match(BODY, /never transitions or edits an issue/);
  });

  test('the Inactive skip names the closed-epic and stale checks', () => {
    for (const text of [BODY, PROCESS]) {
      const match = SKIP_INACTIVE.exec(text);
      assert.ok(match, 'no Inactive skip rule');
      assert.equal(checkTitle(Number(match[1])), 'Closed epic still holding open tickets');
      assert.equal(checkTitle(Number(match[2])), 'Stale open epic');
    }
    assert.match(BODY, /Inactive epics and listed exceptions produce no flag in checks 3 and 5/);
  });

  test('unclassified, dual-linked and Capability epics are read from the Gap Finder, never computed', () => {
    const list = section({ text: CHECKS, title: "The Gap Finder's incorrectly mapped epics" });
    assert.match(list, /`initiative epics <PROJECT>\.\.\. --json`/);
    assert.match(list, /Gap Finder project report/);
    assert.match(list, /\*\*Why\*\* column/);
    for (const reason of [
      'no_upward_link',
      'no_initiative_in_chain',
      'depth_exceeded',
      'cycle',
      'lookup_failed',
      'dual_linked',
    ]) {
      assert.ok(list.includes(`\`${reason}\``), reason);
    }
    assert.match(list, /Never compute org-wide unclassified counts; the Gap Finder owns those/);
    assert.match(
      BODY,
      /Never compute org-wide unclassified counts, and never recompute these groups/
    );
    assert.match(PROCESS, /complements the Initiative Gap Finder rather than duplicating it/);
  });

  test('relink reads the new link id back, since creating a link does not return it', () => {
    assert.match(BODY, /does not return the new link's id, so take it from this re-read/);
  });

  test('the script reports which checks ran', () => {
    assert.match(CHECKS, /A check missing from `checksRun` was not run; it is not clean/);
    assert.match(BODY, /`checksRun` says which checks ran/);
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
    assert.match(rules, /A direct Initiative parent wins over any other chain/);
    assert.match(rules, /Unclassified and Capability together are the "incorrectly mapped" share/);
    assert.match(BODY, /chain reaches `TPMO-817` is KTLO/);
    assert.equal(KTLO_KEY, 'TPMO-817');
    assert.equal(MAX_HOPS, Number(/at most (\d+) hops/.exec(rules)?.[1]));
    assert.equal(MAX_HOPS, Number(/at most (\d+) hops/.exec(PROCESS)?.[1]));
    assert.equal(MAX_HOPS, Number(/up to (\d+) hops/.exec(PROCESS)?.[1]));
    assert.equal(MAX_HOPS, Number(/at most (\d+) hops/.exec(BODY)?.[1]));
  });

  test('the Contents link facts agree across files and the script', () => {
    assert.ok(CHECKS.includes('10071'));
    assert.match(CHECKS, /There is no link type named "Partly Makes Up"/);
    assert.ok(CHECKS.includes(`"${LINK_UP}"`));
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
    assert.ok(
      section({ text: CHECKS, title: "The Gap Finder's incorrectly mapped epics" }).includes(
        '("Not linked to an L2")'
      )
    );
  });
});

describe('read-only and write gate', () => {
  test('tasks 1 and 2 never write; task 3 waits for an approved dry run', () => {
    const gate = section({ text: BODY, title: 'Write gate' });
    assert.match(gate, /Tasks 1 and 2 only read \*\*Jira\*\*/);
    assert.match(gate, /Task 3 writes to \*\*Jira\*\* only after the user approves a dry run/);
    assert.match(gate, /Change nothing until the user says yes/);
  });

  test('task 3 shows the dry run, re-reads after approval, creates before deleting, then verifies', () => {
    const task = section({ text: BODY, title: 'Task 3: Apply approved relinks', level: 3 });
    assert.deepEqual(numberedItems(task), [1, 2, 3, 4, 5, 6, 7]);
    const dry = task.indexOf('dry run');
    const backup = task.indexOf('local backup file');
    const reread = task.indexOf('re-read that epic');
    const create = task.indexOf('jira_create_issue_link');
    const remove = task.indexOf('delete the old link');
    const verify = task.indexOf('Verify by re-reading');
    assert.ok(dry > 0 && dry < backup && backup < reread);
    assert.ok(reread < create && create < remove && remove < verify);
    assert.match(task, /the backup path from step 3/);
  });

  test('every relink action maps to writes', () => {
    const actions = tableWith(
      section({ text: CHECKS, title: 'Relink actions (Task 3)' }),
      'Action'
    );
    assert.deepEqual(
      actions.map((r) => clean(r['Action'] ?? '')),
      [
        'Link under an L2',
        'Keep one link (two L2 parents, or a container and a direct L2)',
        'Change the container link to Related',
        'Move to the right L2',
      ]
    );
    for (const row of actions)
      assert.match(row['Writes, in order'] ?? '', /jira_(create|delete)_issue_link/);
    for (const row of checkRows()) {
      const action = clean(row['Suggested action'] ?? '');
      if (/link|Related/i.test(action)) {
        assert.ok(
          /Keep one link|Related|Confirm which L2/.test(action),
          `check ${row['#']}: "${action}" has no mapped writes`
        );
      }
    }
  });

  test('task 3 loads the shared write discipline', () => {
    assert.match(
      section({ text: BODY, title: 'Task 3: Apply approved relinks', level: 3 }),
      /jira_write_discipline\.md/
    );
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
