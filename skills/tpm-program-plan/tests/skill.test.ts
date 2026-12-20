import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  clean,
  defined,
  fencedBlocks,
  headings,
  registerPackageSmoke,
  section,
  Skill,
  tableHeader,
  tableWith,
} from '../../../scripts/skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const SCHEMA = SKILL.read('references/program_plan_schema.md');
const REFERENCES = SKILL.read('references/program_plan_references.md');
const IMPORT = section({ text: SCHEMA, title: '6a.' });
const STATUS_LABELS = ['Not started', 'On track', 'At risk', 'Done', 'Missed'];
const M_ID = /^M\d{2,}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Rows of a CSV file as Python's `csv.reader` reads them: a quote opens a field only at its start,
 * `""` inside quotes is one quote, a blank line is an empty row, and a final newline adds no row.
 */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let started = false;
  for (let index = 0; index < text.length; index++) {
    const char = defined(text[index]);
    if (quoted) {
      if (char !== '"') {
        field += char;
      } else if (text[index + 1] === '"') {
        field += '"';
        index++;
      } else {
        quoted = false;
      }
    } else if (char === '"' && field === '') {
      quoted = true;
      started = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
      started = true;
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index++;
      if (started || field) row.push(field);
      rows.push(row);
      row = [];
      field = '';
      started = false;
    } else {
      field += char;
      started = true;
    }
  }
  if (started || field) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function csvHeader(): string[] {
  const block = fencedBlocks(IMPORT).find((b) => b.startsWith('Name,'));
  assert.ok(block, '§6a has no CSV block starting with "Name,"');
  return parseCsv(block)[0] ?? [];
}

function columnMapping(): Record<string, string>[] {
  return tableWith(IMPORT, 'CSV column', 'Monday column type');
}

/** Check an import file against the rules in schema section 6a. */
function csvErrors(text: string): string[] {
  const rows = parseCsv(text);
  const header = rows[0];
  if (!header || JSON.stringify(header) !== JSON.stringify(csvHeader())) {
    return ['header row is not the documented one'];
  }
  const errors: string[] = [];
  const ids = rows
    .slice(1)
    .filter((r) => r.length > 1)
    .map((r) => defined(r[1]));
  for (const [offset, row] of rows.slice(1).entries()) {
    const number = offset + 2;
    if (row.length !== header.length) {
      errors.push(`row ${number}: ${row.length} fields`);
      continue;
    }
    const [name, mId, date, , , depends, critical, status] = row as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    if (!name) errors.push(`row ${number}: empty Name`);
    if (!M_ID.test(mId)) errors.push(`row ${number}: bad M-ID ${JSON.stringify(mId)}`);
    if (date && !ISO_DATE.test(date)) {
      errors.push(`row ${number}: date ${JSON.stringify(date)} is not YYYY-MM-DD`);
    }
    for (const dep of depends.split(',').map((d) => d.trim())) {
      if (dep && !ids.includes(dep)) {
        errors.push(`row ${number}: depends on unknown ${JSON.stringify(dep)}`);
      }
    }
    if (!['Y', 'N'].includes(critical)) {
      errors.push(`row ${number}: Critical path ${JSON.stringify(critical)}`);
    }
    if (!STATUS_LABELS.includes(status)) {
      errors.push(`row ${number}: Status ${JSON.stringify(status)}`);
    }
  }
  if (JSON.stringify(ids) !== JSON.stringify([...ids].sort())) {
    errors.push('rows are not in M-ID order');
  }
  return errors;
}

registerPackageSmoke(SKILL);

describe('schema', () => {
  test('numbered sections run one to twelve in order', () => {
    const numbers = headings(SCHEMA, 2)
      .filter((h) => /^\d/.test(h))
      .map((h) => {
        const number = h.match(/^(\d+a?)\./)?.[1];
        assert.ok(number, `${h} is not numbered "N." or "Na."`);
        return number;
      });
    const expected = Array.from({ length: 12 }, (_, i) => String(i + 1));
    expected.splice(expected.indexOf('6') + 1, 0, '6a');
    assert.deepEqual(numbers, expected);
  });

  test('milestone table carries the columns the csv needs', () => {
    const header = tableHeader(
      section({ text: SCHEMA, title: '6. Milestone plan' }),
      'M-ID',
      'Milestone'
    );
    for (const column of ['Target date', 'Owner', 'Depends on (M-IDs)', 'Critical path? (Y/N)']) {
      assert.ok(header.includes(column), column);
    }
  });

  test('workstream table maps to jira epics', () => {
    const header = tableHeader(
      section({ text: SCHEMA, title: '5. Workstreams' }),
      'Workstream',
      'Proposed Epic name'
    );
    assert.ok(header.includes('Proposed Epic owner'));
  });

  test('dependency register types are a closed list', () => {
    const register = tableHeader(section({ text: SCHEMA, title: '7. Dependency register' }), 'ID');
    const column = register.find((c) => c.startsWith('Type'));
    assert.ok(column, 'the dependency register has no Type column');
    for (const kind of ['Internal', 'Vendor', 'Infra', 'Compliance', 'Data', 'Other']) {
      assert.ok(column.includes(kind), kind);
    }
  });

  test('reference dependency types match the register column', () => {
    const register = tableHeader(section({ text: SCHEMA, title: '7. Dependency register' }), 'ID');
    const column = register.find((c) => c.startsWith('Type')) ?? '';
    const kinds = (column.match(/\(([^)]*)\)/)?.[1] ?? '').split(' / ').map((k) => k.trim());
    const rows = tableWith(REFERENCES, 'Type', 'Typical external owner');
    const referenced = rows.map((r) => clean(r['Type'] ?? ''));
    assert.ok(kinds.length > 0, 'the register Type column lists no kinds');
    assert.deepEqual([...referenced].sort(), [...kinds].sort());
  });

  test('every restated RACI list names the template decisions in order', () => {
    const decision = (text: string): string =>
      text
        .toLowerCase()
        .replace(/^(.*?)\s*\((\w+)\)$/, '$2 $1')
        .replace(/\s*\/\s*/g, '/')
        .replace(/\s+/g, ' ')
        .trim();
    const template = tableWith(REFERENCES, 'Activity / deliverable', 'Sponsor').map((row) =>
      decision(clean(row['Activity / deliverable'] ?? ''))
    );
    assert.equal(template.length, 5, 'the RACI template covers five program decisions');
    const lists: [string, string, RegExp][] = [
      [
        'program_plan_schema.md §4',
        section({ text: SCHEMA, title: '4. Stakeholders' }),
        /^- \*\*RACI\*\* — For: (.+?) \(use the RACI template/m,
      ],
      [
        'task_steps.md Task 3',
        section({ text: SKILL.read('references/task_steps.md'), title: 'Task 3' }),
        /\*\*RACI\*\* for: (.+?)\. Use/,
      ],
      [
        'process-reference.md prompt 3',
        section({
          text: SKILL.read('references/process-reference.md'),
          title: '3. Build RACI',
          level: 3,
        }),
        /A RACI table for these decisions: (.+)$/m,
      ],
    ];
    for (const [name, text, pattern] of lists) {
      const list = text.match(pattern)?.[1];
      assert.ok(list, `${name} has no RACI decision list`);
      assert.deepEqual(list.split(/[;,]\s*/).map(decision), template, name);
    }
  });

  test('RACI template gives each decision exactly one Accountable', () => {
    const columns = tableHeader(REFERENCES, 'Activity / deliverable', 'Sponsor').slice(1);
    const rows = tableWith(REFERENCES, 'Activity / deliverable', 'Sponsor');
    assert.ok(rows.length > 0, 'the RACI template has no decisions');
    for (const row of rows) {
      const activity = clean(row['Activity / deliverable'] ?? '');
      const accountable = columns.filter((column) => clean(row[column] ?? '') === 'A');
      assert.equal(
        accountable.length,
        1,
        `${activity} has ${accountable.length} Accountable columns, expected one`
      );
    }
  });

  test('the granularity guide never suggests a count outside the milestone rule', () => {
    const rule = SKILL.read().match(/a milestone plan has (\d+)–(\d+) entries/);
    assert.ok(rule, 'SKILL.md states no milestone count rule');
    const [low, high] = [Number(rule[1]), Number(rule[2])];
    const rows = tableWith(REFERENCES, 'Program length (indicative)', 'Typical milestone count');
    assert.ok(rows.length > 0, 'the granularity guide has no rows');
    for (const row of rows) {
      const length = clean(row['Program length (indicative)'] ?? '');
      const counts = clean(row['Typical milestone count'] ?? '')
        .split('–')
        .map(Number);
      for (const count of counts) {
        assert.ok(
          Number.isInteger(count) && count >= low && count <= high,
          `${length} suggests ${count} milestones, outside ${low}–${high}`
        );
      }
    }
  });
});

describe('monday import', () => {
  test('csv header is exactly the mapped columns in order', () => {
    assert.deepEqual(
      csvHeader(),
      columnMapping().map((r) => clean(r['CSV column'] ?? ''))
    );
  });

  test('every csv column maps to a plan field or a default', () => {
    for (const row of columnMapping()) {
      assert.ok(clean(row['Maps from plan field'] ?? ''), row['CSV column'] ?? '');
    }
  });

  test('owner email column maps from the milestone table owner email column', () => {
    const row = columnMapping().find((r) => clean(r['CSV column'] ?? '') === 'Owner email');
    assert.ok(row, 'the column mapping has no Owner email row');
    const source = clean(row['Maps from plan field'] ?? '');
    const plan = tableHeader(
      section({ text: SCHEMA, title: '6. Milestone plan' }),
      'M-ID',
      'Milestone'
    );
    assert.ok(plan.includes(source), `"${source}" is not a column in the milestone table`);
    assert.match(source, /email/i, 'the Owner email CSV column must map from an email column');
  });

  test('status labels documented for the board are the ones the csv accepts', () => {
    const status = columnMapping().find((r) => clean(r['CSV column'] ?? '') === 'Status');
    assert.ok(status, 'the column mapping has no Status row');
    const labels = [...(status['Notes'] ?? '').matchAll(/`([^`]+)`/g)].map((m) => defined(m[1]));
    assert.deepEqual(labels.slice(0, 5), STATUS_LABELS);
    assert.equal(labels.at(-1), 'Not started', 'imported items default to Not started');
  });

  test('a conforming file has no errors', () => {
    const sample =
      `${csvHeader().join(',')}\n` +
      'Design review,M01,2026-11-02,,"Review signed off, no open items",,Y,Not started\n' +
      'Beta,M02,2026-12-01,,"Zero P1 bugs, ""soft"" launch ok","M01",N,Not started\n' +
      'GA,M03,,,Launched to all regions,"M01,M02",Y,Not started\n';
    assert.deepEqual(csvErrors(sample), []);
  });

  test('each documented rule catches a violation', () => {
    const header = csvHeader().join(',');
    const bad: Record<string, string> = {
      date: 'A,M01,11/02/2026,,c,,Y,Not started',
      dependency: 'A,M01,2026-11-02,,c,M09,Y,Not started',
      'critical path': 'A,M01,2026-11-02,,c,,Maybe,Not started',
      status: 'A,M01,2026-11-02,,c,,Y,Blocked',
      'm-id': 'A,Milestone 1,2026-11-02,,c,,Y,Not started',
    };
    for (const [rule, row] of Object.entries(bad)) {
      assert.ok(csvErrors(`${header}\n${row}\n`).length, rule);
    }
  });

  test('rows must be in id order', () => {
    const header = csvHeader().join(',');
    const rows = 'B,M02,,,c,,N,Not started\nA,M01,,,c,,Y,Not started\n';
    assert.ok(csvErrors(`${header}\n${rows}`).includes('rows are not in M-ID order'));
  });

  test('the rules the validator encodes are written in the schema', () => {
    for (const phrase of [
      'One data row per §6 milestone',
      'ISO format `YYYY-MM-DD`',
      '`Critical path` is `Y` or `N`',
      '`Status` is `Not started`',
      'double any embedded double quote',
    ]) {
      assert.ok(IMPORT.includes(phrase), phrase);
    }
  });

  test('task seven points at the single definition', () => {
    const task = section({ text: SKILL.read(), title: 'Task 7' });
    assert.ok(task.includes('references/program_plan_schema.md'));
    assert.ok(task.includes('§6a'));
  });
});

describe('write gate', () => {
  test('write gate names jira and waits for approval', () => {
    const gate = section({ text: SKILL.read(), title: 'Write gate' });
    assert.ok(gate.includes('Jira'));
    assert.match(gate, /confirm|approv|explicit/i);
  });
});

describe('task steps moved to references', () => {
  const BODY = SKILL.read();
  const STEPS = SKILL.read('references/task_steps.md');

  test('SKILL.md says to read the task section before running it', () => {
    const instructions = section({ text: BODY, title: 'Instructions' });
    assert.ok(instructions.includes('`references/task_steps.md`'));
    for (let task = 1; task <= 7; task++) {
      assert.ok(
        section({ text: STEPS, title: `Task ${task}:` }),
        `task_steps.md has no Task ${task}`
      );
    }
  });

  test('Brief mode keeps its extraction rules', () => {
    const brief = section({ text: STEPS, title: 'Brief mode' });
    for (const rule of [
      'never a second north star',
      'never contradict them',
      'EAP, Beta, LA, GA',
      '§11 surfaces',
      '§9 links the Brief',
    ]) {
      assert.ok(brief.includes(rule), rule);
    }
    assert.ok(section({ text: BODY, title: 'Task 1' }).includes('§ Brief mode'));
  });

  test('task details that left SKILL.md are kept in task_steps.md', () => {
    const steps: [string, string[]][] = [
      ['Task 1:', ['6–12 milestones', 'Contents', 'name any workstream with no matching Epic']],
      ['Task 2:', ['8–12 sentences', '`From-team → To-team: artifact, need-by`', '**merge**']],
      [
        'Task 3:',
        [
          'program plan baseline approval; material scope change; committed date change; launch go/no-go; RAID executive escalation',
          '`[TBD Name]`',
          '**three sentences**',
        ],
      ],
      [
        'Task 4:',
        [
          'Epic title, PMO level L2/L3',
          '**Program milestones**',
          '**JIRA-authoritative** vs. **Monday-only**',
          'resolve it in favor of the plan',
        ],
      ],
      ['Task 5:', ['P1 / P2 / P3', '**five concrete edits**']],
      [
        'Task 6:',
        [
          'Title, Owner, Validation method, Validation date',
          'Probability, Impact, Owner, Mitigation, Target date',
          'Made by',
          '**Do not invent**',
        ],
      ],
      ['Task 7:', ['`M01`… in schedule order', '**5–7 numbered steps**']],
    ];
    for (const [task, phrases] of steps) {
      const text = section({ text: STEPS, title: task });
      for (const phrase of phrases) assert.ok(text.includes(phrase), `${task} ${phrase}`);
    }
  });
});

describe('fresh-context checks', () => {
  const BODY = SKILL.read();
  const CHECKS = SKILL.read('references/plan_checks.md');
  const brief = section({ text: CHECKS, title: 'Brief and RAID seed check' });
  const epics = section({ text: CHECKS, title: 'Epic reader' });

  test('Brief mode and Task 6 start a fresh-context check before showing output', () => {
    assert.match(
      section({ text: BODY, title: 'Task 1' }),
      /fresh-context sub-agent runs the Brief check \(rule 9\)/
    );
    assert.match(
      section({ text: BODY, title: 'Task 6' }),
      /fresh-context sub-agent runs the RAID seed check/
    );
  });

  test('sub-agents are named for both hosts and have a fallback that says so', () => {
    for (const text of [brief, epics]) {
      assert.ok(text.includes('Claude Code: the Agent tool'));
      assert.ok(text.includes('Cursor: the Task tool'));
    }
    const fallback = section({ text: brief, title: 'Without sub-agents', level: 3 });
    assert.ok(fallback.includes('weaker'));
    assert.ok(fallback.includes('not a fresh reader'));
    assert.ok(epics.includes('Without sub-agents, read the Initiative and its Epics yourself'));
  });

  test('the Brief check covers rule 9 and answers in a fixed JSON shape', () => {
    for (const phrase of [
      '§2 Mission',
      '§3 puts in scope',
      'Section 6 (EAP, Beta, LA, GA)',
      '§9 does not link the Brief',
      '"problem": "contradicts|missing|unbacked"',
    ]) {
      assert.ok(brief.includes(phrase), phrase);
    }
  });

  test('the RAID seed check allows only plan content', () => {
    for (const phrase of [
      '"problem": "invented|changed|dropped"',
      'Your own knowledge is not a source',
      'never kept with a guessed value',
    ]) {
      assert.ok(brief.includes(phrase), phrase);
    }
    assert.ok(brief.includes('Stop after that second pass'));
  });

  test('the Epic reader is read only and returns the compact table', () => {
    assert.ok(epics.includes('`| Key | Level | Summary | Parent | Owner |`'));
    assert.ok(epics.includes('never create, link, edit, transition or delete'));
    assert.ok(section({ text: BODY, title: 'Task 1' }).includes('read-only Epic reader sub-agent'));
    assert.ok(
      section({ text: BODY, title: 'Write gate' }).includes(
        'never give the Epic reader a tool that creates'
      )
    );
  });
});
