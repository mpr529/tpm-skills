import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  defined,
  fencedBlocks,
  numberedItems,
  registerPackageSmoke,
  section,
  Skill,
  tableWith,
} from './skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const BODY = SKILL.read();
const ALGORITHM = section({ text: BODY, title: 'Instructions' });
const RULES = section({ text: BODY, title: 'Quality rules' });
const SCHEDULED = section({ text: BODY, title: 'Scheduled mode' });
const SCHEDULED_RUN = SKILL.read('references/scheduled_setup.md');
const LANES = SKILL.read('references/jira_lanes.md');
const STEP_IDS = ['0', '1', '2', '3', '3b', '4', '5'];

function flat(text: string): string {
  return text.replace(/\s+/g, ' ');
}

/** Text of quality rule `number`, up to the next numbered rule. */
function rule(number: number): string {
  const items = RULES.matchAll(/^(\d+)\. ([\s\S]+?)(?=^\d+\. |(?![\s\S]))/gm);
  const found = [...items].find((m) => m[1] === String(number));
  assert.ok(found, `quality rule ${number} missing`);
  return defined(found[2]);
}

registerPackageSmoke(SKILL);

describe('algorithm', () => {
  test('step headings run zero to five in order', () => {
    const stepHeadings = [...ALGORITHM.matchAll(/^### Step (\w+) —/gm)].map((m) => m[1]);
    assert.deepEqual(stepHeadings, STEP_IDS);
  });

  test('step zero aborts when a tool is missing', () => {
    assert.ok(ALGORITHM.includes('If any is missing, **stop** without fetching Jira or posting'));
    assert.ok(rule(1).includes('Abort without the Slack post and read tools or the Jira tools'));
  });

  test('thread starter is the bare lane name and emoji', () => {
    const template = fencedBlocks(ALGORITHM).find((block) => block.includes('{Lane Name}'));
    assert.ok(template !== undefined, 'no fenced {Lane Name} template');
    assert.equal(template.trim(), '{Lane Name} {emoji}');
    assert.ok(BODY.includes('🥁'));
    assert.ok(BODY.includes('🧵'));
    assert.ok(rule(8).includes('Bare thread-starters only'));
  });

  test('posts are sequential top level messages', () => {
    const step = section({ text: ALGORITHM, title: 'Step 4', level: 3 });
    assert.ok(step.includes('no thread/reply parameter set'));
    assert.ok(step.includes('separate sequential calls (not parallel)'));
    assert.ok(rule(10).includes('Sequential posts, not parallel'));
  });

  test('every run reads the channel back', () => {
    assert.ok(
      section({ text: ALGORITHM, title: 'Step 5', level: 3 }).includes('get_channel_history')
    );
    assert.ok(rule(15).includes('Read back after posting'));
  });
});

describe('jira query', () => {
  test('no jira custom field id is hardcoded', () => {
    assert.doesNotMatch(BODY, /customfield_\d+/);
    assert.ok(rule(4).includes('Never hardcode Epic Link/Epic Name field IDs'));
  });

  test('open sprints is only ever mentioned as a prohibition', () => {
    const text = flat(BODY);
    const mentions: number[] = [];
    for (
      let at = text.indexOf('openSprints()');
      at !== -1;
      at = text.indexOf('openSprints()', at + 1)
    ) {
      mentions.push(at);
    }
    assert.ok(mentions.length);
    for (const at of mentions) {
      assert.match(text.slice(Math.max(0, at - 120), at), /\b(do not|never)\b/i);
    }
  });

  test('one sprint is pinned and pagination runs to exhaustion', () => {
    assert.ok(rule(5).includes('Pin one sprint'));
    assert.ok(rule(6).includes('Paginate Jira search to exhaustion'));
  });

  test('subtasks are grouped through their parent', () => {
    assert.ok(rule(14).includes('grouped through'));
  });
});

describe('quality rules', () => {
  test('rules are numbered one to fifteen', () => {
    assert.deepEqual(
      numberedItems(RULES),
      Array.from({ length: 15 }, (_, i) => i + 1)
    );
  });

  test('rule references point at the rule that says it', () => {
    assert.ok(rule(2).toLowerCase().includes('channel'));
    assert.ok(rule(3).toLowerCase().includes('preview'));
    assert.ok(rule(3).includes('explicit go'));
    assert.ok(BODY.includes('(quality rule 2)'));
    assert.ok(BODY.includes('(rule 3)'));
  });

  test('scheduled mode only when the prompt declares it', () => {
    assert.ok(rule(13).includes('Scheduled mode only when the prompt declares it'));
    assert.ok(flat(SCHEDULED).includes('never enter it from an interactive session'));
    assert.ok(flat(SCHEDULED_RUN).includes('never enter it from an interactive session'));
  });
});

describe('write gate', () => {
  test('slack post needs channel confirmation and an explicit go', () => {
    const gate = section({ text: BODY, title: 'Write gate' });
    assert.ok(gate.includes('**Slack**'));
    assert.ok(gate.includes('confirm the'));
    assert.ok(gate.includes('explicit go'));
    assert.ok(gate.includes('post nothing'));
  });

  test('scheduled gates table skips only the go', () => {
    const rows = new Map(
      tableWith(SCHEDULED_RUN, 'Gate', 'Scheduled mode').map((row) => [
        row['Gate'] ?? '',
        row['Scheduled mode'] ?? '',
      ])
    );
    const gate = (prefix: string): string => {
      const found = [...rows].find(([name]) => name.startsWith(prefix));
      assert.ok(found, `no "${prefix}" gate row`);
      return found[1];
    };
    assert.ok(gate('Explicit go').startsWith('**Skipped.**'));
    assert.ok(gate('Channel confirm').includes('pre-authorization'));
    assert.equal(rows.get('Every other rule'), 'Applies unchanged');
  });

  test('scheduled run aborts rather than guess', () => {
    const text = flat(SCHEDULED_RUN);
    for (const phrase of [
      'Zero or more than one → abort without posting',
      'abort without posting** rather than post an incomplete lane list',
      'names more than one, abort',
      'never fall back to `sprint in openSprints()`',
    ]) {
      assert.ok(text.includes(phrase), phrase);
    }
  });

  test('scheduled prompt carries everything the run needs', () => {
    const setup = SKILL.read('references/scheduled_setup.md');
    assert.ok(SCHEDULED.includes('references/scheduled_setup.md'));
    for (const needle of ['`mode: scheduled`', '**Board id**', 'channel ID', 'Pre-authorized:']) {
      assert.ok(setup.includes(needle), needle);
    }
  });
});

describe('description', () => {
  test('body states the slack mcp requirement', () => {
    assert.ok(section({ text: BODY, title: 'Prerequisites' }).includes('a Slack MCP server'));
    assert.ok(
      section({ text: BODY, title: 'Purpose' }).includes('thread-starter message per **swim lane**')
    );
  });

  test('not this skill points ticket lists elsewhere', () => {
    assert.ok(section({ text: BODY, title: 'Task detection' }).includes('use tpm-status-report'));
  });
});

/** The `node -e` program in the grouping command of references/jira_lanes.md. */
function groupingProgram(): string {
  const block = fencedBlocks(LANES).find((b) => b.startsWith("node -e '"));
  assert.ok(block, 'no node -e grouping command in jira_lanes.md');
  const program = block.match(/^node -e '([\s\S]*?)' <epic-link-field-id> <saved-file>/)?.[1];
  assert.ok(program, 'the grouping command does not take the field id then the saved files');
  return program;
}

const SPRINT_PAGE_1 = {
  issues: [
    { key: 'ATL-1', fields: { issuetype: { name: 'Story' }, cf_epic: 'ATL-100' } },
    { key: 'ATL-2', fields: { issuetype: { name: 'Story' }, cf_epic: { key: 'ATL-100' } } },
    { key: 'ATL-3', fields: { issuetype: { name: 'Sub-task' }, parent: { key: 'ATL-1' } } },
    {
      key: 'ATL-4',
      fields: {
        issuetype: { name: 'Sub-task' },
        parent: { key: 'ATL-200', fields: { issuetype: { name: 'Epic' } } },
      },
    },
    { key: 'ATL-5', fields: { issuetype: { name: 'Bug' }, cf_epic: null } },
    { key: 'ATL-100', fields: { issuetype: { name: 'Epic' } } },
  ],
};
const SPRINT_PAGE_2 = [
  {
    key: 'ATL-6',
    fields: {
      issuetype: { name: 'Sub-task' },
      parent: { key: 'ATL-99', fields: { issuetype: { name: 'Story' } } },
    },
  },
  { key: 'ATL-7', fields: { issuetype: { name: 'Story' }, cf_epic: 'ATL-200' } },
];

describe('lane grouping', () => {
  test('the grouping command counts lanes across pages, through parents, most tickets first', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'lanes-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const page1 = join(dir, 'page1.json');
    const page2 = join(dir, 'page2.json');
    writeFileSync(page1, JSON.stringify(SPRINT_PAGE_1));
    writeFileSync(page2, JSON.stringify(SPRINT_PAGE_2));
    const out = execFileSync(process.execPath, ['-e', groupingProgram(), 'cf_epic', page1, page2], {
      encoding: 'utf8',
    });
    assert.deepEqual(out.trim().split('\n'), [
      'ATL-100\t3',
      'ATL-200\t2',
      'skipped (no epic)\t1\tATL-5',
      'unresolved parent\t1\tATL-6',
    ]);
  });

  test('the grouping rules and pagination moved to jira_lanes.md intact', () => {
    assert.ok(
      ALGORITHM.includes(
        'Read [`references/jira_lanes.md`](references/jira_lanes.md) before Step 1'
      )
    );
    for (const phrase of [
      'com.pyxis.greenhopper.jira:gh-epic-link',
      'com.pyxis.greenhopper.jira:gh-epic-label',
      'a full page is a truncation signal, not completion',
      '**warn that the result is truncated**',
      "sub-task → parent story → that story's Epic Link",
      'If still no epic, skip the issue',
      'never open the raw file',
    ]) {
      assert.ok(LANES.includes(phrase), phrase);
    }
    assert.doesNotMatch(LANES, /customfield_\d+/);
  });
});
