/**
 * tpm-monday-board-launch-report contract: read-only MCP use, one definition of each section, and
 * the per-assignee intro that people paste word for word.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  defined,
  headings,
  numberedItems,
  registerPackageSmoke,
  section,
  Skill,
  tableWith,
} from './skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const REFERENCE = SKILL.read('references/monday_board_launch_report.md');
const PROCESS = SKILL.read('process-reference.md');
const BODY = SKILL.read();
const SECTIONS = ['In progress', 'Past due', 'Upcoming'];
const INTRO =
  'HI! This is a list of your items from the **{board name}** Monday Board. ' +
  'Please follow these links and provide updates for each item. Thank you!';

function inOrder(text: string, words: string[]): boolean {
  const positions = words.map((w) => {
    const at = text.indexOf(w);
    assert.ok(at >= 0, `${JSON.stringify(w)} not found`);
    return at;
  });
  return positions.every((at, i) => i === 0 || defined(positions[i - 1]) <= at);
}

registerPackageSmoke(SKILL);

describe('read only', () => {
  test('only the three read tools are used', () => {
    const tools = new Set([...BODY.matchAll(/`(search|get_[a-z_]+)`/g)].map((m) => defined(m[1])));
    assert.deepEqual(tools, new Set(['search', 'get_board_info', 'get_board_items_page']));
  });

  test('no monday write tool is named anywhere in the package', () => {
    assert.doesNotMatch(
      SKILL.packageText(),
      /\b(create_item|create_items|create_update|create_board|change_item_column_values|update_items|delete_\w+|move_object|all_monday_api|all_api_write|create_notification)\b/
    );
  });

  test('a missing server stops the run instead of guessing', () => {
    const prerequisites = section({ text: BODY, title: 'Prerequisites' });
    assert.ok(prerequisites.includes('If the Monday MCP server is not connected, stop'));
    assert.ok(prerequisites.includes('Do not build a report from pasted guesses or memory'));
  });

  test('tool schemas are read before calling', () => {
    assert.ok(section({ text: BODY, title: 'Prerequisites' }).includes("read each tool's schema"));
  });

  test('there is no write gate because the skill writes nothing', () => {
    assert.equal(section({ text: BODY, title: 'Write gate' }), '');
  });
});

describe('section definitions', () => {
  test('the three sections appear in the same order everywhere', () => {
    for (const [name, text] of [
      ['SKILL.md definitions', section({ text: BODY, title: 'Section definitions' })],
      ['SKILL.md output', section({ text: BODY, title: 'Output format' })],
      ['reference schema', section({ text: REFERENCE, title: 'Report output schema' })],
    ] as const) {
      const marked = name === 'reference schema';
      const words = SECTIONS.map((s) => (marked ? `**${s}**` : s));
      assert.ok(inOrder(text, words), name);
    }
  });

  test('section definition subheadings are exactly the three sections', () => {
    assert.deepEqual(headings(section({ text: BODY, title: 'Section definitions' }), 3), SECTIONS);
  });

  test('past due is strictly before today and upcoming is the current calendar week', () => {
    const definitions = section({ text: BODY, title: 'Section definitions' });
    assert.ok(definitions.includes('**`end` date < today** (strictly before today)'));
    assert.ok(definitions.includes('Monday through Sunday'));
    assert.ok(definitions.includes('including today'));
    assert.ok(REFERENCE.includes('strictly before'));
  });

  test('overdue in progress items are listed once under in progress', () => {
    const pastDue = section({
      text: section({ text: BODY, title: 'Section definitions' }),
      title: 'Past due',
      level: 3,
    });
    assert.ok(pastDue.includes('list it **once**, under **In progress**'));
    assert.ok(
      section({ text: BODY, title: 'Quality rules' }).includes('no item appears under both')
    );
  });

  test('hierarchy rules cover done container and leaf parents', () => {
    const rules = section({ text: BODY, title: 'Hierarchy rules' });
    assert.deepEqual(numberedItems(rules), [1, 2, 3]);
    assert.ok(rules.includes('Done parent'));
    assert.ok(rules.includes('one or more subitems'));
    assert.ok(rules.includes('zero subitems'));
    const terms = tableWith(
      section({ text: REFERENCE, title: 'Definitions' }),
      'Term',
      'Definition'
    );
    const names = new Set(terms.map((t) => (t['Term'] ?? '').replace(/^\*+|\*+$/g, '')));
    for (const name of ['Container parent', 'Leaf parent', 'Terminal status']) {
      assert.ok(names.has(name), name);
    }
  });

  test('terminal statuses are excluded by default', () => {
    assert.ok(BODY.includes('Terminal / excluded-from-actionable'));
    assert.ok(REFERENCE.includes('Terminal status'));
  });
});

describe('intro', () => {
  test('skill prints the intro word for word', () => {
    assert.ok(BODY.includes(INTRO));
  });

  test('process reference template has the same wording', () => {
    const normalized = PROCESS.replaceAll('[BOARD_DISPLAY_NAME]', '{board name}');
    assert.ok(normalized.includes(INTRO));
  });

  test('quality rules require the intro and omit empty assignees', () => {
    const rules = section({ text: BODY, title: 'Quality rules' });
    assert.deepEqual(numberedItems(rules), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.ok(rules.includes('word for word'));
    assert.ok(rules.includes('no block for a person with zero rows'));
  });

  test('each item is a markdown link to a pulse url', () => {
    assert.ok(section({ text: BODY, title: 'Quality rules' }).includes('No orphan links'));
    assert.ok(BODY.includes('canonical pulse URL'));
    assert.ok(REFERENCE.includes('…/pulses/{id}'));
  });
});

describe('report schema', () => {
  test('header and assignee blocks are documented', () => {
    const header = tableWith(
      section({ text: REFERENCE, title: 'Global header', level: 3 }),
      'Field',
      'Required'
    );
    assert.deepEqual(
      header.slice(0, 3).map((r) => r['Field']),
      ['Board title', 'Board URL', 'Reporting date (**today**)']
    );
    const block = tableWith(
      section({ text: REFERENCE, title: 'Per-assignee block', level: 3 }),
      'Section',
      'Required'
    );
    assert.deepEqual(
      block.map((r) => r['Required']),
      Array<string>(5).fill('Yes')
    );
  });

  test('report states today and the week window once', () => {
    assert.ok(section({ text: BODY, title: 'Quality rules' }).includes('once, as ISO dates'));
  });
});
