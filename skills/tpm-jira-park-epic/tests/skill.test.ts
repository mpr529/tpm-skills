/**
 * Tests for the tpm-jira-park-epic skill. `registerPackageSmoke` checks the package; the blocks
 * below check the status table, the Gap Finder list, the write order, the note template and the
 * write gate, so a doc edit that breaks one fails here.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { clean, registerPackageSmoke, section, Skill, tableWith } from './skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const BODY = SKILL.read();
const REFS = SKILL.read('references/park_references.md');
const PROCESS = SKILL.read('references/process-reference.md');

const NOTE_TEMPLATE =
  'Parked YYYY-MM-DD by <who>: <why>. Revisit at <when>; reopen under <L2 key> or decline.';
const NOTE_PATTERN =
  /Parked \d{4}-\d{2}-\d{2} by [^:]+: [^.]+\. Revisit at [^;]+; reopen under [A-Z]+-\d+ or decline\./;

function statusRows(): Record<string, string>[] {
  return tableWith(section({ text: REFS, title: 'Status meanings' }), 'Status', 'Use to park');
}

function gapFinderExclusions(): string[] {
  const block = section({ text: REFS, title: 'Gap Finder exclusions' });
  const line = block.split('\n').find((l) => l.startsWith('`'));
  assert.ok(line, 'no exclusion list line');
  return [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1] ?? '');
}

registerPackageSmoke(SKILL);

describe('status meanings', () => {
  test('Inactive is the only status used to park', () => {
    const parkable = statusRows().filter((r) => clean(r['Use to park'] ?? '') === 'Yes');
    assert.deepEqual(
      parkable.map((r) => clean(r['Status'] ?? '')),
      ['Inactive']
    );
  });

  test('Inactive is a Done-category status and IceBox is To Do', () => {
    const byStatus = new Map(statusRows().map((r) => [clean(r['Status'] ?? ''), r]));
    assert.equal(clean(byStatus.get('Inactive')?.['Status category'] ?? ''), 'Done');
    assert.equal(clean(byStatus.get('IceBox')?.['Status category'] ?? ''), 'To Do');
  });

  test('the skill refuses every non-parking status it names', () => {
    for (const row of statusRows()) {
      const status = clean(row['Status'] ?? '');
      if (status === 'Inactive' || status === 'Backlog') continue;
      assert.ok(BODY.includes(status), `${status} is not named in SKILL.md`);
    }
    assert.match(BODY, /IceBox, Declined and Done are never used to park an epic/);
  });
});

describe('gap finder exclusions', () => {
  test('Inactive and Declined drop out; IceBox does not', () => {
    const excluded = gapFinderExclusions();
    assert.ok(excluded.includes('Inactive'));
    assert.ok(excluded.includes('Declined'));
    assert.ok(!excluded.includes('IceBox'));
  });

  test('every status the table calls Done-category and closed is excluded or Done', () => {
    const excluded = gapFinderExclusions();
    for (const row of statusRows()) {
      const status = clean(row['Status'] ?? '');
      if (status === 'Done' || clean(row['Status category'] ?? '') !== 'Done') continue;
      assert.ok(excluded.includes(status), `${status} is Done-category but not excluded`);
    }
  });
});

describe('write order', () => {
  test('park applies link, then description, then status', () => {
    const park = section({ text: BODY, title: 'Task 1: Park', level: 3 });
    const step = park.split('\n').find((l) => l.includes('Apply in this order'));
    assert.ok(step, 'no apply step');
    const link = step.indexOf('jira_create_issue_link');
    const note = step.indexOf('jira_batch_update_issues');
    const status = step.indexOf('jira_transition_issue');
    assert.ok(link > 0 && link < note && note < status, 'tools out of order');
    assert.match(step, /link first, then the description note, then the status/);
  });

  test('unpark keeps the same order', () => {
    const unpark = section({ text: BODY, title: 'Task 2: Unpark', level: 3 });
    assert.match(unpark, /link change first, then the description, then the status/);
  });

  test('the quality rule states the same order', () => {
    assert.match(BODY, /Writes happen in the order link, description, status/);
  });
});

describe('note template', () => {
  test('the quality rule carries the template', () => {
    assert.ok(section({ text: BODY, title: 'Quality rules' }).includes(NOTE_TEMPLATE));
  });

  test('the park example fills the template', () => {
    const example = section({ text: BODY, title: 'Examples' });
    assert.match(example, NOTE_PATTERN);
  });
});

describe('write gate', () => {
  test('names Jira and waits for an approved dry run', () => {
    const gate = section({ text: BODY, title: 'Write gate' });
    assert.match(gate, /\*\*Jira\*\*/);
    assert.match(gate, /dry run/);
    assert.match(gate, /Change nothing until the user says yes/);
  });

  test('both tasks show a dry run before writing', () => {
    for (const title of ['Task 1: Park', 'Task 2: Unpark']) {
      const task = section({ text: BODY, title, level: 3 });
      const dry = task.indexOf('dry run');
      const apply = task.search(/Apply/);
      assert.ok(dry > 0 && dry < apply, `${title}: dry run must come before apply`);
    }
  });
});

describe('ktlo rule', () => {
  test('the skill confirms before any KTLO parent and the reference explains why', () => {
    assert.match(BODY, /Never park feature work under KTLO/);
    assert.match(PROCESS, /KTLO is a capacity category/);
  });
});

describe('queries', () => {
  test('the open-children query and its fallback are both documented', () => {
    const queries = section({ text: REFS, title: 'Queries' });
    assert.ok(queries.includes('"Epic Link" = KEY AND resolution = Unresolved'));
    assert.ok(queries.includes('parent = KEY AND resolution = Unresolved'));
    assert.ok(BODY.includes('parent = KEY'), 'troubleshooting names the fallback');
  });
});
