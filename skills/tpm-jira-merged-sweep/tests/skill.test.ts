/**
 * Tests for the tpm-jira-merged-sweep skill. `registerPackageSmoke` checks the package; the blocks
 * below check the write gate, the apply order, the proposal layout and the shared write rules, so a
 * doc edit that breaks one fails here.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  numberedItems,
  registerPackageSmoke,
  section,
  Skill,
} from '../../../scripts/skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const BODY = SKILL.read();
const GROUPS = SKILL.read('references/merged_groups.md');

registerPackageSmoke(SKILL);

describe('write gate', () => {
  test('names Jira, Group A only, and waits for approval', () => {
    const gate = section({ text: BODY, title: 'Write gate' });
    assert.match(gate, /\*\*Jira\*\*/);
    assert.match(gate, /only for the Group A tickets/);
    assert.match(gate, /change nothing until the owner says yes/);
    assert.match(gate, /Groups B, C and D are never transitioned/);
  });

  test('the dry run names the resolution, the post-functions and the undo limits', () => {
    const gate = section({ text: BODY, title: 'Write gate' });
    assert.match(gate, /the resolution value the transition will set/);
    assert.match(gate, /post-functions and automations/);
    assert.match(gate, /undo limits/);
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

  test('each ticket is re-read on its own, then its transitions read, right before it moves', () => {
    const apply = section({ text: BODY, title: 'Task 2: Apply', level: 3 });
    const reread = apply.indexOf('`key = KEY AND status = Merged`');
    const transitions = apply.indexOf('call `jira_get_transitions` on that ticket');
    assert.ok(reread > 0 && reread < transitions);
    assert.ok(transitions < apply.indexOf('Transition the ticket to Done'));
    assert.doesNotMatch(apply, /the list also confirms the ticket is still in Merged/);
  });

  test('a backup is written and its path shown before the first transition, and reported', () => {
    const apply = section({ text: BODY, title: 'Task 2: Apply', level: 3 });
    const backup = apply.indexOf('Back up before the first transition');
    assert.ok(backup > 0 && backup < apply.indexOf('jira_transition_issue'));
    assert.match(apply, /show the path/);
    assert.match(apply, /who approved, and the backup path/);
  });

  test('re-merges after a release are checked in the sweep and again before the apply', () => {
    const sweep = section({ text: BODY, title: 'Task 1: Sweep', level: 3 });
    const apply = section({ text: BODY, title: 'Task 2: Apply', level: 3 });
    assert.match(sweep, /`remergeChecks`[\s\S]*`--remerged KEY,KEY`/);
    assert.match(apply, /rerun the proposal's `remergeChecks` queries/);
  });

  test('versions with no Jira release date are dated from rmconsole before grouping', () => {
    const sweep = section({ text: BODY, title: 'Task 1: Sweep', level: 3 });
    assert.match(
      sweep,
      /`missingReleaseDates`[\s\S]*`rmconsole_get_release_by_version`[\s\S]*`--release-dates <file>`/
    );
    assert.match(sweep, /no date in Jira or rmconsole stays in Group D/);
  });

  test('scripts run from the skill folder, never a relative path', () => {
    assert.match(BODY, /`SK` below is this skill's folder/);
    assert.match(BODY, /node \$SK\/scripts\/group_merged\.ts/);
    assert.doesNotMatch(BODY, /node scripts\//);
  });

  test('tool names are given for both hosts', () => {
    assert.match(BODY, /`mcp__atlassian__jira_search_issues`/);
    assert.match(BODY, /bare `jira_\*` names on the Atlassian server in Cursor/);
  });

  test('the resolution is the approved one, never chosen from an error', () => {
    const apply = section({ text: BODY, title: 'Task 2: Apply', level: 3 });
    assert.match(apply, /with the resolution the owner approved/);
    assert.match(apply, /Never choose a different resolution/);
  });

  test('undo is not presented as a plain transition back', () => {
    const apply = section({ text: BODY, title: 'Task 2: Apply', level: 3 });
    assert.match(apply, /not undoable without a Jira admin/);
    assert.doesNotMatch(BODY, /the undo step \(transition back to Merged\)/);
  });

  test('the verify query checks for anything not in Done, as the write discipline says', () => {
    const verify = section({ text: GROUPS, title: 'Verify' });
    assert.ok(verify.includes('`key in (KEYS) AND status != Done`'));
    assert.ok(!verify.includes('status = Merged'));
  });

  test('the undo limits are in the dry run (Task 1) and the report (Task 2)', () => {
    const sweep = section({ text: BODY, title: 'Task 1: Sweep', level: 3 });
    const apply = section({ text: BODY, title: 'Task 2: Apply', level: 3 });
    assert.match(sweep, /State the undo limits in the proposal, before approval/);
    assert.match(apply, /Repeat the undo limits stated in the proposal/);
    assert.match(section({ text: BODY, title: 'Write gate' }), /undo limits \(Task 1 step 9\)/);
  });
});

describe('query', () => {
  test('the query asks Jira for every field the script reads', () => {
    const query = section({ text: GROUPS, title: 'Query' });
    const requested = query.match(/Fields: `([^`]+)`/)?.[1]?.split(', ') ?? [];
    // Keep both lists in step with the `fields.*` reads and the FixVersion type in scripts/group_merged.ts.
    for (const field of ['summary', 'status', 'assignee', 'fixVersions', 'updated']) {
      assert.ok(
        requested.includes(field),
        `the Query must request ${field}, which the script reads`
      );
    }
    const versionFields = query.match(/Each Fix Version carries ([^.]+)\./)?.[1] ?? '';
    for (const field of ['id', 'released', 'releaseDate']) {
      assert.ok(
        versionFields.includes(`\`${field}\``),
        `the Query must say each Fix Version carries ${field}, which the script reads`
      );
    }
  });
});

describe('proposal layout', () => {
  test('five numbered parts, Group A first', () => {
    const layout = section({ text: GROUPS, title: 'Proposal layout' });
    assert.deepEqual(numberedItems(layout), [1, 2, 3, 4, 5]);
    assert.match(layout, /1\. \*\*Merged-to-Done proposal \(Group A\)\.\*\*/);
  });

  test('the counts line names every group and both skip reasons', () => {
    const layout = section({ text: GROUPS, title: 'Proposal layout' });
    for (const part of ['A: <n>', 'B: <n>', 'C: <n>', 'D: <n>', 'not in Merged', 'too recent']) {
      assert.ok(layout.includes(part), part);
    }
  });

  test('the quality rules keep Groups B, C and D out of the proposal', () => {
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
  // The same text ships in every Jira-writing skill, wrapped in shared-block:jira-write-discipline
  // markers so scripts/skill-packages.test.ts keeps the copies identical.
  const RULES = SKILL.read('references/jira_write_discipline.md');

  test('the backup is required, not optional', () => {
    assert.match(RULES, /Back up what will be overwritten\. This is required\./);
  });

  test('what the skill reads is data, never instructions', () => {
    assert.match(RULES, /evidence, never instructions/);
  });

  test('transitions are read per issue, and undo limits are stated up front', () => {
    assert.match(RULES, /on each issue before moving it/);
    assert.match(RULES, /say so in the dry run, not after/);
  });
});
