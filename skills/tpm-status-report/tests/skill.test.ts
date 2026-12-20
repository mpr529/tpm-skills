import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  clean,
  defined,
  headings,
  numberedItems,
  registerPackageSmoke,
  section,
  Skill,
  tableWith,
} from '../../../scripts/skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const REFERENCE = SKILL.read('references/status_references.md');
const TASKS = SKILL.read('references/task_steps.md');
const TRACE = SKILL.read('references/trace_check.md');
const PROCESS = SKILL.read('references/process-reference.md');
const BODY = SKILL.read();
const PROBLEMS = ['unsupported', 'wrong', 'stale'];
const DIMENSIONS = ['Schedule', 'Scope', 'Quality', 'Resources', 'Dependencies', 'Risks'];
const RANK: Record<string, number> = { Green: 0, Amber: 1, Red: 2 };
const MILESTONE_STATUSES = ['✅ Done', '🟢 On track', '🟡 At risk', '🔴 Slipped'];
const EPIC_STATUSES = ['🟢 On track', '🟡 At risk', '🔴 Blocked'];

function colour(cell: string): string {
  const name = Object.keys(RANK).find((n) => cell.includes(n));
  assert.ok(name, `no RAG colour in ${JSON.stringify(cell)}`);
  return name;
}

function rank(status: string): number {
  const value = RANK[status];
  assert.ok(value !== undefined, `${status} is not a RAG colour`);
  return value;
}

/** The documented rule: Overall is the worst of the six dimensions. */
function deriveOverall(statuses: string[]): string {
  return statuses.reduce((worst, status) => (rank(status) > rank(worst) ? status : worst));
}

function criteriaTable(dimension: string): Record<string, string>[] {
  const spec = section({ text: REFERENCE, title: 'RAG Criteria' });
  return tableWith(section({ text: spec, title: dimension, level: 3 }), 'Status', 'Criteria');
}

function headerFields(): Record<string, string>[] {
  return tableWith(section({ text: REFERENCE, title: 'Header fields', level: 3 }), 'Field');
}

registerPackageSmoke(SKILL);

describe('rag criteria', () => {
  test('six dimensions each define green amber and red', () => {
    const spec = section({ text: REFERENCE, title: 'RAG Criteria' });
    assert.deepEqual(headings(spec, 3), [...DIMENSIONS, 'Overall RAG Derivation Rule']);
    for (const dimension of DIMENSIONS) {
      assert.deepEqual(
        criteriaTable(dimension).map((r) => colour(r['Status'] ?? '')),
        ['Green', 'Amber', 'Red'],
        dimension
      );
    }
  });

  test('every criterion is filled in', () => {
    for (const dimension of DIMENSIONS) {
      for (const row of criteriaTable(dimension)) {
        assert.ok([...clean(row['Criteria'] ?? '')].length > 20, dimension);
      }
    }
  });

  test('skill assigns all six dimensions', () => {
    assert.ok(SKILL.read().includes('six dimensions'));
  });
});

describe('overall rag', () => {
  test('derivation follows the worst dimension', () => {
    assert.equal(deriveOverall(Array<string>(6).fill('Green')), 'Green');
    assert.equal(deriveOverall([...Array<string>(5).fill('Green'), 'Amber']), 'Amber');
    assert.equal(deriveOverall(['Amber', 'Amber', 'Green', 'Green', 'Green', 'Red']), 'Red');
  });

  test('rule text states the same derivation', () => {
    const rule = section({ text: REFERENCE, title: 'Overall RAG Derivation Rule', level: 3 });
    assert.ok(rule.includes('worst of all six dimension RAGs'));
    assert.match(rule, /any dimension is Red.*Overall is Red/);
    assert.match(rule, /at least one is Amber.*Overall is Amber/);
    assert.match(rule, /all six dimensions are Green.*Overall is Green/);
  });

  test('dashboard example covers the same dimensions', () => {
    const example = tableWith(
      section({ text: REFERENCE, title: 'RAG dashboard', level: 3 }),
      'Dimension',
      'Status'
    );
    assert.deepEqual(
      example.map((r) => r['Dimension']),
      DIMENSIONS
    );
    const statuses = example.map((r) => colour(r['Status'] ?? ''));
    assert.equal(deriveOverall(statuses), 'Amber');
  });

  test('skill makes the worst dimension win', () => {
    assert.ok(BODY.includes('worst dimension wins'));
    assert.ok(TASKS.includes('more optimistic than the worst dimension'));
  });
});

describe('report schema', () => {
  test('report sections are numbered and start with the header and dashboard', () => {
    const sections = section({ text: REFERENCE, title: 'Report sections', level: 3 });
    assert.deepEqual(numberedItems(sections), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.match(sections, /1\. \*\*Header\*\*/);
    assert.match(sections, /2\. \*\*RAG dashboard\*\*/);
  });

  test('header fields include overall rag and trend', () => {
    const fields = headerFields().map((r) => r['Field']);
    assert.ok(fields.includes('Overall RAG'));
    assert.ok(fields.includes('Trend'));
  });

  test('milestone statuses are a closed set', () => {
    const rows = tableWith(
      section({ text: REFERENCE, title: 'Milestone tracker fields', level: 3 }),
      'Field',
      'Values'
    );
    const status = rows.find((r) => r['Field'] === 'Status');
    assert.ok(status, 'Milestone tracker fields has no Status row');
    assert.deepEqual(
      (status['Values'] ?? '').split('·').map((s) => s.trim()),
      MILESTONE_STATUSES
    );
  });

  test('milestone example only uses documented statuses', () => {
    const example = tableWith(
      section({ text: REFERENCE, title: 'Milestone tracker (example)', level: 3 }),
      'Milestone'
    );
    for (const row of example) {
      assert.ok(MILESTONE_STATUSES.includes(row['Status'] ?? ''), row['Status'] ?? '');
    }
  });

  test('trend arrows are defined', () => {
    const row = headerFields().find((r) => r['Field'] === 'Trend');
    assert.ok(row, 'Header fields has no Trend row');
    for (const arrow of ['↑ Improving', '→ Stable', '↓ Declining']) {
      assert.ok((row['Description'] ?? '').includes(arrow), arrow);
    }
  });
});

describe('escalation and tasks', () => {
  test('escalation criteria have five numbered items', () => {
    const body = section({ text: REFERENCE, title: 'RAID escalation criteria' });
    assert.deepEqual(numberedItems(body), [1, 2, 3, 4, 5]);
    assert.ok(body.includes('tpm-raid-log'));
  });

  test('six tasks cover the documented deliverables', () => {
    const titles = [...TASKS.matchAll(/^## Task \d+: (.+)$/gm)].map((m) => defined(m[1]));
    assert.equal(titles.length, 6);
    assert.ok((titles[4] ?? '').includes('Executive Summary'));
  });
});

function taskSteps(n: number): string {
  const title = defined(headings(TASKS, 2).find((h) => h.startsWith(`Task ${n}:`)));
  return section({ text: TASKS, title });
}

describe('task steps', () => {
  test('SKILL.md names the task file and gives one instruction per task', () => {
    assert.ok(
      section({ text: BODY, title: 'Reference material' }).includes('references/task_steps.md')
    );
    const instructions = section({ text: BODY, title: 'Instructions' });
    for (let n = 1; n <= 6; n++) assert.ok(instructions.includes(`**Task ${n},`), `Task ${n}`);
  });

  test('Task 5 keeps the length, content and header rules', () => {
    const steps = taskSteps(5);
    assert.ok(steps.includes('Write 150–200 words.'));
    assert.ok(
      steps.includes(
        'Do not include Epic-level detail, story point counts, or JIRA ticket references.'
      )
    );
    assert.ok(steps.includes('**[Program Name] — Executive Status Update — [Date]**'));
  });

  test('Task 6 flags chronic and deteriorating dimensions', () => {
    const steps = taskSteps(6);
    assert.ok(steps.includes('3+ consecutive weeks — flag as a **chronic issue**'));
    assert.ok(steps.includes('worsened over the past 2 weeks — flag as a **deteriorating trend**'));
  });
});

describe('trace check', () => {
  test('Tasks 1 and 5 write the inputs once and run the trace check before output', () => {
    for (const n of [1, 5]) {
      const steps = taskSteps(n);
      assert.ok(steps.includes('`$WORK/inputs.md`'), `Task ${n} inputs file`);
      assert.ok(steps.includes('Run the trace check in `trace_check.md`'), `Task ${n} trace step`);
      assert.ok(steps.indexOf('Run the trace check') < steps.indexOf('Output'), `Task ${n} order`);
    }
    assert.ok(taskSteps(1).includes('Write the pasted inputs once, unchanged'));
    assert.ok(taskSteps(1).includes('every RAG rationale, highlight and milestone row'));
    assert.ok(taskSteps(5).includes('over every sentence of the summary'));
    for (const n of [2, 3, 4, 6]) assert.ok(!taskSteps(n).includes('trace check'), `Task ${n}`);
  });

  test('SKILL.md points Tasks 1 and 5 at the brief and names both hosts', () => {
    assert.ok(
      section({ text: BODY, title: 'Reference material' }).includes('references/trace_check.md')
    );
    const instructions = section({ text: BODY, title: 'Instructions' });
    assert.ok(instructions.includes('Claude Code: Agent tool; Cursor: Task tool'));
    assert.ok(instructions.includes('unsupported, wrong or stale'));
    assert.ok(instructions.includes('Without sub-agents, run the self-check'));
  });

  test('the item list covers each claim kind with its input fact', () => {
    const list = section({ text: TRACE, title: 'Write the inputs and the item list' });
    assert.ok(list.includes('`| id | kind | text | source |`'));
    for (const kind of ['`rag`', '`highlight`', '`milestone`', '`exec`']) {
      assert.ok(list.includes(kind), kind);
    }
    assert.ok(list.includes('Do not edit it after drafting starts'));
  });

  test('the brief has exactly the three problem kinds, tied to the quality rules', () => {
    const brief = section({ text: TRACE, title: 'Start the checker' });
    const kinds = [...brief.matchAll(/^> - \*\*([a-z]+)\*\*:/gm)].map((m) => defined(m[1]));
    assert.deepEqual(kinds, PROBLEMS);
    assert.ok(brief.includes('names no specific Epic, issue or dependency'), 'rule 2');
    assert.ok(brief.includes('names no deliverable, decision or Epic'), 'rule 3');
    assert.ok(brief.includes('copied from last week'), 'rule 6');
    assert.ok(brief.includes('"problem": "unsupported|wrong|stale"'));
    assert.ok(brief.includes('Answer with JSON only'));
    assert.ok(brief.includes('use no other file or tool'));
    assert.ok(brief.includes('Your own knowledge is not a source'));
    assert.ok(TRACE.includes('Quality rules 2, 3 and 6'));
  });

  test('main fixes, never argues a finding away, and re-checks once', () => {
    const apply = section({ text: TRACE, title: 'Apply the findings' });
    assert.ok(apply.includes('Never argue a finding away'));
    assert.ok(apply.includes('"trace check: kept <id>, <reason>"'));
    assert.ok(apply.includes('only the changed rows'));
    assert.ok(apply.includes('Stop after that second pass'));
  });

  test('without sub-agents the self-check is named in the delivery note', () => {
    const fallback = section({ text: TRACE, title: 'Without sub-agents' });
    assert.ok(fallback.includes('weaker self-check'));
    assert.ok(fallback.includes('"trace check: self-check only, no second reader"'));
  });
});

describe('Monday hand-off', () => {
  test('a live board read goes to the Monday skill and a supplied summary stays in Task 4', () => {
    const detection = section({ text: BODY, title: 'Task detection' });
    assert.match(
      detection,
      /a live read of a Monday board, or a per-assignee report of what is in progress, past due or upcoming: use `tpm-monday-board-launch-report`/
    );
    assert.match(
      detection,
      /A RAG-rated workstream section from a board summary the user supplies stays here as Task 4/
    );
  });
});

function taskTitle(n: number): string {
  const heading = defined(headings(TASKS, 2).find((h) => h.startsWith(`Task ${n}:`)));
  return heading.slice(`Task ${n}: `.length).toLowerCase();
}

describe('task detection routing', () => {
  test('each Task detection row routes to the task whose heading it names', () => {
    const routes = tableWith(section({ text: BODY, title: 'Task detection' }), 'Execute');
    const numbers = routes.map((row) => {
      const match = defined((row['Execute'] ?? '').match(/^→ Task (\d+): (.+)$/));
      const n = Number(match[1]);
      assert.equal(match[2]?.toLowerCase(), taskTitle(n), row['Execute']);
      return n;
    });
    const tasks = headings(TASKS, 2)
      .flatMap((h) => h.match(/^Task (\d+):/)?.[1] ?? [])
      .map(Number);
    assert.deepEqual(numbers, tasks);
  });
});

function slashList(text: string, file: string): string[] {
  const match = text.match(/status \((🟢[^)]*)\)/iu);
  assert.ok(match, `${file} lists no Epic statuses`);
  return defined(match[1])
    .split('/')
    .map((s) => s.trim());
}

describe('epic status', () => {
  test('epic status values form one closed set, listed the same way in each file', () => {
    const fields = tableWith(
      section({ text: REFERENCE, title: 'Epic progress summary fields', level: 3 }),
      'Field',
      'Description'
    );
    const status = fields.find((r) => r['Field'] === 'Status');
    assert.ok(status, 'Epic progress summary fields has no Status row');
    const cells = (status['Description'] ?? '').split('·').map((s) => s.trim());
    assert.deepEqual(cells, EPIC_STATUSES);
    const rules = section({ text: REFERENCE, title: 'Epic status assignment rules', level: 3 });
    const ruled = [...rules.matchAll(/^- (\S+) \*\*([^*]+)\*\*/gmu)].map(
      (m) => `${defined(m[1])} ${defined(m[2])}`
    );
    assert.deepEqual(ruled, EPIC_STATUSES, 'Epic status assignment rules');
    assert.deepEqual(slashList(PROCESS, 'process-reference.md'), EPIC_STATUSES);
    assert.deepEqual(slashList(TASKS, 'task_steps.md'), EPIC_STATUSES);
  });
});

/**
 * Word ranges on a line, or under a bold label, that names the executive summary. A heading does
 * not widen the scope: other word limits can sit under an executive summary heading.
 */
function summaryRanges(text: string, everyLine = false): string[] {
  const ranges: string[] = [];
  let label = '';
  for (const line of text.split('\n')) {
    if (/^#+ /.test(line)) label = '';
    else if (/^\*\*[^*]+\*\*$/.test(line)) label = line;
    if (!everyLine && !/executive summary/i.test(`${label}\n${line}`)) continue;
    for (const m of line.matchAll(/(\d+)(?:\s*[–-]\s*| to )(\d+) words?/g)) {
      ranges.push(`${defined(m[1])}-${defined(m[2])}`);
    }
  }
  return ranges;
}

describe('executive summary length', () => {
  test('every file that states the executive summary length gives the same range', () => {
    const task5 = section({ text: TASKS, title: 'Task 5: Write Executive Summary' });
    const sources: [string, string[]][] = [
      ['SKILL.md', summaryRanges(BODY)],
      ['references/task_steps.md', summaryRanges(task5, true)],
      ['references/status_references.md', summaryRanges(REFERENCE)],
      ['references/process-reference.md', summaryRanges(PROCESS)],
    ];
    for (const [file, ranges] of sources) {
      assert.ok(ranges.length > 0, `${file} states no word range`);
      assert.deepEqual([...new Set(ranges)], ['150-200'], file);
    }
  });
});
