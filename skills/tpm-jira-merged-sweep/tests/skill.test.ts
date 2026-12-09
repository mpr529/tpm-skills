/**
 * Tests for the tpm-jira-merged-sweep skill. `registerPackageSmoke` checks the package; the blocks
 * below check the write gate, the apply order, the proposal layout and the shared write rules, so a
 * doc edit that breaks one fails here.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { numberedItems, registerPackageSmoke, section, Skill } from './skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const BODY = SKILL.read();
const GROUPS = SKILL.read('references/merged_groups.md');
const PARK_COPY = join(
  import.meta.dirname,
  '../../tpm-jira-park-epic/references/jira_write_discipline.md'
);

registerPackageSmoke(SKILL);

describe('write gate', () => {
  test('names Jira, Group A only, and waits for approval', () => {
    const gate = section({ text: BODY, title: 'Write gate' });
    assert.match(gate, /\*\*Jira\*\*/);
    assert.match(gate, /only for the Group A tickets/);
    assert.match(gate, /change nothing until the owner says yes/);
    assert.match(gate, /Groups B and C are never transitioned/);
  });

  test('the sweep never applies in the turn it proposes', () => {
    const sweep = section({ text: BODY, title: 'Task 1: Sweep', level: 3 });
    assert.match(sweep, /Do not apply it in the same turn it is shown/);
  });
});

describe('apply order', () => {
  test('re-read comes before transition, and verify after', () => {
    const apply = section({ text: BODY, title: 'Task 2: Apply', level: 3 });
    const reread = apply.indexOf('Re-read every proposed ticket');
    const transition = apply.indexOf('jira_transition_issue');
    const verify = apply.indexOf('§ Verify');
    assert.ok(reread > 0 && reread < transition && transition < verify);
  });

  test('the verify query matches the documented one', () => {
    assert.ok(section({ text: GROUPS, title: 'Verify' }).includes('status = Merged'));
  });
});

describe('proposal layout', () => {
  test('four numbered parts, Group A first', () => {
    const layout = section({ text: GROUPS, title: 'Proposal layout' });
    assert.deepEqual(numberedItems(layout), [1, 2, 3, 4]);
    assert.match(layout, /1\. \*\*Merged-to-Done proposal \(Group A\)\.\*\*/);
  });

  test('the counts line names every group and both skip reasons', () => {
    const layout = section({ text: GROUPS, title: 'Proposal layout' });
    for (const part of ['A: <n>', 'B: <n>', 'C: <n>', 'not in Merged', 'too recent']) {
      assert.ok(layout.includes(part), part);
    }
  });

  test('the quality rules keep Group B and C out of the proposal', () => {
    assert.match(BODY, /Only Group A tickets appear in the Merged-to-Done proposal/);
  });
});

describe('group C causes', () => {
  test('every cause has a way to tell', () => {
    const causes = section({ text: GROUPS, title: 'Group C causes' });
    const rows = causes.split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| Cause'));
    assert.ok(rows.length >= 4);
    for (const row of rows) assert.ok(row.split('|')[2]?.trim().length, row);
  });
});

describe('shared write discipline', () => {
  test('the copy is identical to the park skill copy', () => {
    assert.equal(
      SKILL.read('references/jira_write_discipline.md'),
      readFileSync(PARK_COPY, 'utf8')
    );
  });
});
