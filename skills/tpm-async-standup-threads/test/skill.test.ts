/**
 * tpm-async-standup-threads contract: the algorithm and its checklist agree, the Slack write is
 * gated, and scheduled mode only relaxes what it says it relaxes.
 */

import assert from 'node:assert/strict';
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
  test('checklist and step headings list the same steps in order', () => {
    const checklist = fencedBlocks(ALGORITHM)[0] ?? '';
    const listed = [...checklist.matchAll(/- \[ \] Step (\w+):/g)].map((m) => m[1]);
    const stepHeadings = [...ALGORITHM.matchAll(/^### Step (\w+) —/gm)].map((m) => m[1]);
    assert.deepEqual(listed, STEP_IDS);
    assert.deepEqual(stepHeadings, STEP_IDS);
  });

  test('step zero aborts when a tool is missing', () => {
    assert.ok(ALGORITHM.includes('Abort if a Slack or Jira tool is missing'));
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
      tableWith(SCHEDULED, 'Gate', 'Scheduled mode').map((row) => [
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
    const text = flat(SCHEDULED);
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
    const setup = SCHEDULED.split('**Each scheduled run:**')[0] ?? '';
    for (const needle of ['`mode: scheduled`', '**Board id**', 'channel ID', 'Pre-authorized:']) {
      assert.ok(setup.includes(needle), needle);
    }
  });
});

describe('description', () => {
  test('description states the slack mcp requirement', () => {
    const description = SKILL.frontmatter()['description'] ?? '';
    assert.ok(description.includes('Requires a Slack MCP'));
    assert.ok(description.includes('one Slack thread-starter message per swim lane'));
  });

  test('not this skill points ticket lists elsewhere', () => {
    assert.ok(section({ text: BODY, title: 'Task detection' }).includes('use tpm-status-report'));
  });
});
