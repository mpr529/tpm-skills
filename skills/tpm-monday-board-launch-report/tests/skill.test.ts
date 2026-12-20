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
  withoutFences,
} from '../../../scripts/skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const REFERENCE = SKILL.read('references/monday_board_launch_report.md');
const PROCESS = SKILL.read('references/process-reference.md');
const BODY = SKILL.read();
const CLASSIFY = SKILL.read('references/classification.md');
const PAGING = SKILL.read('references/paging.md');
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

function numberedItem(body: string, number: number): string {
  for (const line of withoutFences(body).split('\n')) {
    const match = line.match(/^(\d+)\.[ \t](.*)$/);
    if (match && Number(match[1]) === number) return match[2] ?? '';
  }
  return assert.fail(`no numbered item ${number}`);
}

/** The first capture group of `pattern` in `text`; fails with `message` when nothing matches. */
function lineMatching({
  text,
  pattern,
  message,
}: {
  text: string;
  pattern: RegExp;
  message: string;
}): string {
  return text.match(pattern)?.[1] ?? assert.fail(message);
}

function straightQuotes(text: string): string {
  return text.replaceAll('\u2019', "'");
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
    const troubleshooting = section({ text: BODY, title: 'Troubleshooting' });
    assert.ok(troubleshooting.includes('The Monday MCP server is not connected:** stop'));
    assert.ok(troubleshooting.includes('Do not build a report from pasted guesses or memory'));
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
      ['classification definitions', section({ text: CLASSIFY, title: 'Section definitions' })],
      ['classification output', section({ text: CLASSIFY, title: 'Output format' })],
      ['reference schema', section({ text: REFERENCE, title: 'Report output schema' })],
    ] as const) {
      const marked = name === 'reference schema';
      const words = SECTIONS.map((s) => (marked ? `**${s}**` : s));
      assert.ok(inOrder(text, words), name);
    }
  });

  test('section definition subheadings are exactly the three sections', () => {
    assert.deepEqual(
      headings(section({ text: CLASSIFY, title: 'Section definitions' }), 3),
      SECTIONS
    );
  });

  test('past due is strictly before today and upcoming is the current calendar week', () => {
    const definitions = section({ text: CLASSIFY, title: 'Section definitions' });
    assert.ok(definitions.includes('**`end` date < today** (strictly before today)'));
    assert.ok(definitions.includes('Monday through Sunday'));
    assert.ok(definitions.includes('including today'));
    assert.ok(REFERENCE.includes('strictly before'));
  });

  test('overdue in progress items are listed once under in progress', () => {
    const pastDue = section({
      text: section({ text: CLASSIFY, title: 'Section definitions' }),
      title: 'Past due',
      level: 3,
    });
    assert.ok(pastDue.includes('list it **once**, under **In progress**'));
    assert.ok(
      section({ text: BODY, title: 'Quality rules' }).includes('no item appears under both')
    );
  });

  test('subitem past due uses the timeline end, then the date column', () => {
    const pastDue = section({
      text: section({ text: CLASSIFY, title: 'Section definitions' }),
      title: 'Past due',
      level: 3,
    });
    const subitems = lineMatching({
      text: pastDue,
      pattern: /^\*\*Subitems:\*\* (.*)$/m,
      message: 'no Subitems past-due rule',
    });
    assert.ok(subitems.includes('use **timeline end** if present'));
    assert.ok(subitems.includes('otherwise use **`Date`**'));
    assert.ok(subitems.includes('**< today**'));
  });

  test('upcoming excludes active rows and needs a start in this week', () => {
    const upcoming = section({
      text: section({ text: CLASSIFY, title: 'Section definitions' }),
      title: 'Upcoming',
      level: 3,
    });
    assert.deepEqual(numberedItems(upcoming), [1, 2, 3]);
    assert.ok(numberedItem(upcoming, 1).includes('**Not** In progress'));
    assert.ok(numberedItem(upcoming, 2).includes('≥ today'));
    assert.ok(numberedItem(upcoming, 3).includes('calendar week that contains today'));
    assert.ok(numberedItem(upcoming, 3).includes('including today'));
  });

  test('the date-only upcoming fallback keeps the week window and skips in progress', () => {
    const upcoming = section({
      text: section({ text: CLASSIFY, title: 'Section definitions' }),
      title: 'Upcoming',
      level: 3,
    });
    const fallback = lineMatching({
      text: upcoming,
      pattern: /^If \*\*no parent timeline\*\* exists(.*)$/m,
      message: 'no date-only Upcoming fallback',
    });
    assert.ok(fallback.includes('same **week window**'));
    assert.ok(fallback.includes('excluding rows already counted as In progress'));
  });

  test('hierarchy rules say what to do with each parent kind', () => {
    const rules = section({ text: CLASSIFY, title: 'Hierarchy rules' });
    assert.deepEqual(numberedItems(rules), [1, 2, 3]);
    const [done, container, leaf] = [1, 2, 3].map((n) => numberedItem(rules, n));
    assert.ok(done?.includes('**Terminal parent**'));
    for (const label of ['`is_done`', '**Abandoned**', '**Duplicate**']) {
      assert.ok(done?.includes(label), label);
    }
    assert.ok(done?.includes('Ignore the parent and all its subitems'));
    assert.ok(done?.includes('do not list any of them'));
    assert.ok(done?.includes('even subitems that are still open'));
    assert.ok(container?.includes('one or more subitems'));
    assert.ok(container?.includes('parent is **not** terminal'));
    assert.ok(container?.includes('Do not evaluate the parent row'));
    assert.ok(container?.includes('evaluate **only subitems**'));
    assert.ok(leaf?.includes('zero subitems'));
    assert.ok(leaf?.includes('evaluate the **parent row** normally'));
    const hierarchy = numberedItem(section({ text: BODY, title: 'Quality rules' }), 3);
    assert.ok(hierarchy.includes('no subitem of a terminal parent (Done, Abandoned, Duplicate'));
  });

  test('the reference defines container, leaf and terminal terms', () => {
    const rows = tableWith(
      section({ text: REFERENCE, title: 'Definitions' }),
      'Term',
      'Definition'
    );
    const terms = new Map(
      rows.map((row) => [(row['Term'] ?? '').replace(/^\*+|\*+$/g, ''), row['Definition'] ?? ''])
    );
    for (const name of ['Container parent', 'Leaf parent', 'Terminal status']) {
      assert.ok(terms.has(name), name);
    }
    assert.ok(terms.get('Container parent')?.includes('**one or more subitems**'));
    assert.ok(terms.get('Leaf parent')?.includes('**zero** subitems'));
    assert.ok(terms.get('Container parent')?.includes('unless the parent has a terminal status'));
    assert.ok(
      terms
        .get('Terminal status')
        ?.includes('A terminal **parent** also removes all of its subitems')
    );
  });

  test('terminal statuses are excluded by default', () => {
    const definitions = section({ text: CLASSIFY, title: 'Section definitions' });
    assert.ok(CLASSIFY.includes('Terminal / excluded-from-actionable'));
    const parent = lineMatching({
      text: definitions,
      pattern: /^- Parent: (.*)$/m,
      message: 'no Parent terminal list',
    });
    const subitem = lineMatching({
      text: definitions,
      pattern: /^- Subitem: (.*)$/m,
      message: 'no Subitem terminal list',
    });
    const exclusion = straightQuotes(
      numberedItem(section({ text: BODY, title: 'Quality rules' }), 5)
    );
    for (const label of ['Done', 'Abandoned', 'Duplicate']) {
      assert.ok(parent.includes(`**${label}**`), label);
    }
    assert.ok(exclusion.includes('Done, Abandoned, Duplicate on parents'));
    for (const label of ['Done', "Won't do"]) {
      assert.ok(straightQuotes(subitem).includes(`**${label}**`), label);
    }
    assert.ok(exclusion.includes("Done, Won't do on subitems"));
    assert.ok(REFERENCE.includes('Terminal status'));
  });
});

describe('intro', () => {
  test('the classification rules hold the intro word for word', () => {
    assert.ok(CLASSIFY.includes(INTRO));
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
    assert.ok(
      numberedItem(section({ text: BODY, title: 'Quality rules' }), 2).includes(
        'every bullet links a Monday pulse URL'
      )
    );
    assert.ok(CLASSIFY.includes('canonical pulse URL'));
    assert.ok(REFERENCE.includes('…/pulses/{id}'));
  });

  test('output groups by assignee and omits empty blocks', () => {
    const output = section({ text: CLASSIFY, title: 'Output format' });
    assert.ok(output.includes('Group by **assignee**'));
    assert.ok(
      output.includes(
        '**Omit** an assignee block entirely if they have **no** rows in ' +
          '**In progress**, **Past due**, or **Upcoming**'
      )
    );
  });

  test('task detection routes a past due only request to that slice', () => {
    const routes = tableWith(section({ text: BODY, title: 'Task detection' }), 'Do this');
    const pastDueOnly = routes.filter((row) =>
      (row['If the user wants…'] ?? '').toLowerCase().includes('only what is past due')
    );
    assert.equal(pastDueOnly.length, 1);
    assert.ok(pastDueOnly[0]?.['Do this']?.includes('output only the **Past due**'));
    assert.ok(pastDueOnly[0]?.['Do this']?.includes('or only the **Upcoming** subsection'));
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

describe('paging sub-agent', () => {
  test('step 3 starts one pager in both hosts and has a fallback', () => {
    const step = numberedItem(section({ text: BODY, title: 'Instructions' }), 3);
    assert.ok(step.includes('one paging sub-agent'));
    assert.ok(step.includes('Claude Code: Agent tool; Cursor: Task tool'));
    assert.ok(step.includes('Without sub-agents, page the board yourself'));
    assert.ok(step.includes('references/paging.md'));
  });

  test('the brief follows the cursor, saves pages unchanged and answers in one JSON line', () => {
    const brief = section({ text: PAGING, title: 'Start the pager' });
    for (const phrase of [
      '`includeSubItems: true`',
      '`includeColumns: true`',
      'Write each result unchanged',
      '`nextCursor`',
      'stop when `has_more` is false',
      'halve `limit` and retry the same cursor, at most twice per page',
      'Never call a tool that creates, changes or deletes anything on Monday',
      'Answer with one line of JSON only',
      '"complete": true|false',
    ]) {
      assert.ok(brief.includes(phrase), phrase);
    }
  });

  test('a partial fetch is retried once and never classified', () => {
    const check = section({ text: PAGING, title: 'Check the answer' });
    assert.ok(check.includes('start the pager once more'));
    assert.ok(check.includes('never classify a board that was only partly fetched'));
    assert.ok(
      section({ text: PAGING, title: 'Without sub-agents' }).includes('page the board yourself')
    );
  });

  test('the pager names only read tools', () => {
    const tools = new Set(
      [...PAGING.matchAll(/`(search|get_[a-z_]+)`/g)].map((m) => defined(m[1]))
    );
    assert.deepEqual(tools, new Set(['get_board_items_page']));
  });
});

describe('classify step', () => {
  test('step 2 saves the board info that the script checks ids and labels against', () => {
    const step = numberedItem(section({ text: BODY, title: 'Instructions' }), 2);
    assert.ok(step.includes('save the result unchanged to `$WORK/board_info.json`'));
    assert.ok(step.includes('**never invent column IDs**'));
  });

  test('step 4 runs the script with ids and labels from step 2 only', () => {
    const step = numberedItem(section({ text: BODY, title: 'Instructions' }), 4);
    assert.ok(
      step.includes(
        'scripts/classify_board.ts --info "$WORK/board_info.json" --pages "$WORK/pages"'
      )
    );
    assert.ok(step.includes('passing ids and labels from Step 2 only'));
    assert.ok(
      step.includes('`$WORK/pages-2` in place of `$WORK/pages`'),
      'step 4 reads the retry folder'
    );
    assert.ok(step.includes('[--sub-date <id>]'), 'sub-date is optional, as in the script');
    assert.ok(step.includes('`--only`'));
    assert.ok(step.includes('`--note`'));
  });

  test('step 5 clears warnings and delivers the report as written', () => {
    const step = numberedItem(section({ text: BODY, title: 'Instructions' }), 5);
    assert.ok(step.includes('fix every `classify_board: warning:` line'));
    assert.ok(
      step.includes('run Step 4 again with `--board-url'),
      'step 5 says how to fix a warning'
    );
    assert.ok(step.includes('do not re-sort or re-word it'));
  });

  test('the script covers quality rules 3 to 8', () => {
    assert.ok(
      section({ text: BODY, title: 'Quality rules' }).includes(
        '`classify_board.ts` applies rules 3–8'
      )
    );
  });

  test('the scripts table lists the classifier', () => {
    const rows = tableWith(
      section({ text: BODY, title: 'Available Scripts' }),
      'Script',
      'Purpose'
    );
    assert.ok(rows.some((r) => (r['Script'] ?? '').includes('scripts/classify_board.ts')));
  });
});

describe('status report hand-off', () => {
  test('task detection hands a RAG-rated section from a supplied summary to tpm-status-report', () => {
    const detection = section({ text: BODY, title: 'Task detection' });
    assert.match(detection, /reads the board live through the Monday MCP and reports by assignee/);
    assert.match(
      detection,
      /A RAG-rated workstream health section built from a board summary the user supplies goes to `tpm-status-report` \(Task 4\)/
    );
  });
});
