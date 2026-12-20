/**
 * Tests for the tpm-jira-park-epic skill. `registerPackageSmoke` checks the package; the blocks
 * below check the status table, the Gap Finder list, the write order, the note template and the
 * write gate, so a doc edit that breaks one fails here.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  clean,
  registerPackageSmoke,
  section,
  Skill,
  tableWith,
} from '../../../scripts/skill-smoke.ts';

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

function stepOf(taskTitle: string, n: number): string {
  return (
    section({ text: BODY, title: taskTitle, level: 3 })
      .split('\n')
      .find((l) => l.startsWith(`${n}. `)) ?? ''
  );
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

  test('park reads the new link id, since creating a link does not return it', () => {
    assert.match(BODY, /does not return the new link's id, so read it with `jira_get_issue_links`/);
  });

  test('unpark keeps the same order', () => {
    const unpark = section({ text: BODY, title: 'Task 2: Unpark', level: 3 });
    assert.match(unpark, /link change first, then the description, then the status/);
    assert.match(unpark, /resolution and resolution date are empty/);
    assert.match(unpark, /reopen transition/);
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
    assert.ok(BODY.includes('parent = KEY'), 'step 2 names the fallback');
  });
});

describe('l2 chain', () => {
  const park = () => section({ text: BODY, title: 'Task 1: Park', level: 3 });

  test('resolves the chain through container epics before proposing a link', () => {
    const step = park()
      .split('\n')
      .find((l) => l.startsWith('3. '));
    assert.ok(step, 'no step 3');
    assert.match(step, /Resolve its L2 chain before proposing any link/);
    assert.match(park(), /up to 8 hops/);
    assert.match(park(), /keep that chain and add no link/);
  });

  test('an L2 must be a TPMO Epic, not an Initiative or another type', () => {
    assert.match(park(), /TPMO \*\*Epic\*\* \(an L2 Capability\)/);
    assert.match(
      section({ text: REFS, title: 'Chain outcomes' }),
      /A first TPMO issue that is not an Epic.*Ask which L2 under that Initiative it belongs to/
    );
    assert.match(park(), /park_references\.md` § Chain outcomes/);
    const verify = park()
      .split('\n')
      .find((l) => l.startsWith('10. '));
    assert.ok(verify, 'no step 10');
    assert.match(verify, /the TPMO Epic from the dry run/);
  });

  test('links only when no chain was found, and matches links by direction text', () => {
    const apply = park()
      .split('\n')
      .find((l) => l.includes('Apply in this order'));
    assert.match(apply ?? '', /only when step 3 found no chain to keep/);
    assert.match(
      section({ text: REFS, title: 'Contents link' }),
      /type\.outward` is "partly makes up"/
    );
  });

  test('an unreadable chain stops the skill instead of counting as no L2', () => {
    assert.match(park(), /Never treat a chain you could not read as having no L2/);
  });

  test('chain outcomes keep KTLO feature work out and ask for an L2 when none is reached', () => {
    const outcomes = section({ text: REFS, title: 'Chain outcomes' });
    assert.match(outcomes, /Never park feature work under KTLO/);
    assert.match(outcomes, /Ask the user for the L2 it would land under/);
    assert.match(outcomes, /More than one L2.*Stop and ask which chain to keep/);
    assert.match(park(), /Never park feature work under KTLO/);
  });

  test('the example shows a container chain kept with no new link', () => {
    assert.match(section({ text: BODY, title: 'Examples' }), /keeps that chain and adds no link/);
  });
});

describe('description round trip', () => {
  const park = () => section({ text: BODY, title: 'Task 1: Park', level: 3 });

  test('the description is read as wiki markup, or the skill stops', () => {
    assert.match(park(), /must be read as Jira wiki markup/);
    assert.match(park(), /If the read returns Markdown or HTML, stop/);
  });

  test('verification compares the text below the note with the backup', () => {
    const verify = park()
      .split('\n')
      .find((l) => l.startsWith('10. '));
    assert.match(verify ?? '', /equals the backed-up description/);
    assert.match(verify ?? '', /line endings and trailing spaces normalized/);
  });

  test('the backup is a required file', () => {
    const step = park()
      .split('\n')
      .find((l) => l.startsWith('7. '));
    assert.match(step ?? '', /backup file and show the path\. This is required/);
    assert.doesNotMatch(BODY, /if the host has a file system, or print it/);
  });
});

describe('partial writes', () => {
  test('troubleshooting covers a failed transition after the link and note landed', () => {
    const trouble = section({ text: BODY, title: 'Troubleshooting' });
    assert.match(trouble, /transition to Inactive fails after the link and the note both landed/);
    assert.match(trouble, /retry the transition/);
    assert.match(trouble, /undo the link by id and restore the description from the backup/);
  });

  test('the write gate says a partial write stops and offers retry or undo', () => {
    assert.match(section({ text: BODY, title: 'Write gate' }), /If a write fails partway, stop/);
  });
});

describe('unpark safeguards', () => {
  const step = (n: number) => stepOf('Task 2: Unpark', n);

  test('step 1 reads resolutiondate and does not stop on the resolution Inactive set', () => {
    assert.match(step(1), /resolutiondate/);
    assert.match(step(1), /whose status is not Inactive/);
    assert.match(step(1), /a resolution here is expected, not a reason to stop/);
    assert.doesNotMatch(step(1), /as in Task 1 step 1/);
  });

  test('step 2 rechecks that the chain still reaches one L2', () => {
    assert.match(step(2), /Check it still reaches exactly one L2/);
  });

  test('choosing the reopen transition writes nothing before the dry run', () => {
    assert.match(step(3), /select it as the first step of the dry run/);
    assert.match(step(3), /Nothing is written in this step/);
    assert.doesNotMatch(step(3), /take it/);
  });

  test('unpark backs up and re-reads before writing, and checks the round trip', () => {
    assert.match(step(6), /Back up the epic.*This is required/);
    assert.match(step(7), /Re-read the epic right before writing/);
    assert.match(step(9), /equals the backup/);
  });

  test('no project-specific workflow is stated as the rule', () => {
    assert.doesNotMatch(BODY, /\bFED\b/);
    assert.doesNotMatch(REFS, /\bFED\b/);
  });
});

describe('park steps', () => {
  const step = (n: number) => stepOf('Task 1: Park', n);

  test('step 1 stops on a key that is not an epic or is already resolved', () => {
    assert.match(step(1), /whose issue type is not Epic, or that is already resolved/);
  });

  test('step 2 and step 11 write every ticket as KEY (Summary)', () => {
    assert.match(step(2), /each ticket as `KEY \(Summary\)`/);
    assert.match(step(11), /`KEY \(Summary\)`/);
  });

  test('step 4 stops and lists statuses when no Inactive transition exists, and never substitutes another', () => {
    assert.match(step(4), /If there is none, stop and list the available statuses/);
    assert.match(step(4), /Never substitute IceBox, Declined or Done/);
  });

  test('step 8 re-reads the epic right before writing', () => {
    assert.match(step(8), /Re-read the epic right before writing/);
  });

  test('step 10 checks the open-ticket count against step 2', () => {
    assert.match(step(10), /open-ticket count matches step 2/);
  });
});

describe('ticket format', () => {
  test('quality rules write every ticket as KEY (Summary)', () => {
    assert.ok(
      section({ text: BODY, title: 'Quality rules' }).includes(
        'Every ticket in a dry run or report is written `KEY (Summary)`.'
      )
    );
  });
});

describe('ktlo capability', () => {
  test('the chain walk reads the L2 parents, so an L2 under TPMO-817 is KTLO', () => {
    const park = section({ text: BODY, title: 'Task 1: Park', level: 3 });
    assert.match(park, /read its own `Contents` parents too/);
    assert.match(park, /an L2 whose parent is TPMO-817/);
    assert.match(
      section({ text: REFS, title: 'Contents link' }),
      /read that L2's own `Contents` parents/
    );
  });
});

describe('resolution in the dry run', () => {
  test('the write gate and both dry runs name resolution Done', () => {
    assert.match(section({ text: BODY, title: 'Write gate' }), /Inactive sets resolution Done/);
    assert.match(
      section({ text: BODY, title: 'Task 1: Park', level: 3 }),
      /dry run.*Inactive sets resolution Done/
    );
    assert.match(
      section({ text: BODY, title: 'Task 2: Unpark', level: 3 }),
      /clear resolution Done/
    );
  });
});

describe('no decline path', () => {
  test('the skill stops instead of declining', () => {
    assert.match(BODY, /This skill never declines/);
    assert.match(section({ text: BODY, title: 'Limitations' }), /never declines an epic/);
    assert.doesNotMatch(BODY, /dry run that declines/);
  });
});
