import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  clean,
  defined,
  numberedItems,
  registerPackageSmoke,
  section,
  Skill,
  tableWith,
} from '../../../scripts/skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const REFERENCE = SKILL.read('references/raid_references.md');
const TASKS = SKILL.read('references/task_steps.md');
const LEVELS = ['Low', 'Medium', 'High'];

/** `probability|impact` -> P1/P2/P3 from the Risk Priority Matrix table, in table order. */
function priorityMatrix(): Map<string, string> {
  const rows = tableWith(
    section({ text: REFERENCE, title: 'Risk Priority Matrix' }),
    'Low impact',
    'High impact'
  );
  const matrix = new Map<string, string>();
  for (const row of rows) {
    const probability = clean(row[''] ?? '').split(/\s+/)[0] ?? '';
    for (const impact of LEVELS) {
      matrix.set(`${probability}|${impact}`, clean(row[`${impact} impact`] ?? ''));
    }
  }
  return matrix;
}

function priority({
  matrix,
  probability,
  impact,
}: {
  matrix: Map<string, string>;
  probability: string;
  impact: string;
}): string {
  const value = matrix.get(`${probability}|${impact}`);
  assert.ok(value, `no priority for ${probability} probability, ${impact} impact`);
  return value;
}

function entryFields(heading: string): Map<string, Record<string, string>> {
  const rows = tableWith(
    section({ text: REFERENCE, title: heading, level: 3 }),
    'Field',
    'Required'
  );
  return new Map(rows.map((row) => [clean(row['Field'] ?? ''), row]));
}

function field(heading: string, name: string): Record<string, string> {
  const row = entryFields(heading).get(name);
  assert.ok(row, `${heading} has no ${name} field`);
  return row;
}

/** The names in the first match of `pattern`, split on commas and a closing "and". */
function listBefore(text: string, pattern: RegExp): string[] {
  const listed = pattern.exec(text)?.[1] ?? '';
  return listed.split(/,\s*(?:and\s+)?|\s+and\s+/).map((name) => name.trim());
}

function task1Categories(): string[] {
  const task1 = section({ text: TASKS, title: 'Task 1: Generate Initial RAID Log' });
  return listBefore(task1, /spanning (.+?) categories/);
}

registerPackageSmoke(SKILL);

describe('priority matrix', () => {
  test('matrix covers every probability and impact', () => {
    const matrix = priorityMatrix();
    assert.equal(matrix.size, 9);
    assert.deepEqual(new Set(matrix.values()), new Set(['P1', 'P2', 'P3']));
  });

  test('only high probability and high impact is p1', () => {
    const matrix = priorityMatrix();
    const p1 = [...matrix].filter(([, value]) => value === 'P1').map(([key]) => key);
    assert.deepEqual(p1, ['High|High']);
  });

  test('priority never drops as probability or impact rises', () => {
    const matrix = priorityMatrix();
    const rank: Record<string, number> = { P1: 1, P2: 2, P3: 3 };
    const rankOf = (probability: string, impact: string): number =>
      rank[priority({ matrix, probability, impact })] ?? Number.NaN;
    for (const [i, level] of LEVELS.slice(0, -1).entries()) {
      const higher = defined(LEVELS[i + 1]);
      for (const other of LEVELS) {
        assert.ok(rankOf(higher, other) <= rankOf(level, other));
        assert.ok(rankOf(other, higher) <= rankOf(other, level));
      }
    }
  });

  test('priority levels are defined with an action', () => {
    const body = section({ text: REFERENCE, title: 'Risk Priority Matrix' });
    for (const level of ['P1', 'P2', 'P3']) {
      assert.ok(body.includes(`**${level}** —`), level);
    }
  });
});

describe('entry schema', () => {
  test('risk priority is derived never overridden', () => {
    const offered = field('Risk entry', 'Priority')['Acceptable values / format'] ?? '';
    assert.deepEqual(new Set(offered.match(/P\d/g)), new Set(priorityMatrix().values()));
    assert.ok(offered.includes('never manually overridden'));
  });

  test('risk levels use the matrix vocabulary', () => {
    for (const name of ['Probability', 'Impact']) {
      const offered = (field('Risk entry', name)['Acceptable values / format'] ?? '')
        .split('·')
        .map((value) => value.trim());
      assert.deepEqual(offered, LEVELS);
    }
  });

  test('owner is a named person and dates are never tbd', () => {
    assert.ok(
      (field('Risk entry', 'Owner')['Acceptable values / format'] ?? '').includes(
        'Never a team name'
      )
    );
    assert.ok(
      (field('Risk entry', 'Target resolution date')['Acceptable values / format'] ?? '').includes(
        'Never "TBD"'
      )
    );
  });

  test('each entry type has its own id prefix', () => {
    for (const [heading, prefix] of [
      ['Risk entry', 'R-001'],
      ['Issue entry', 'I-001'],
      ['Assumption entry', 'A-001'],
      ['Decision entry', 'D-001'],
    ] as const) {
      assert.ok(section({ text: REFERENCE, title: heading, level: 3 }).includes(prefix), heading);
    }
  });

  test('issue entry differs from risk in the documented ways', () => {
    const body = section({ text: REFERENCE, title: 'Issue entry', level: 3 });
    for (const phrase of ['No `Probability` field', 'Resolution plan', 'Date materialized']) {
      assert.ok(body.includes(phrase), phrase);
    }
  });

  test('decision entries capture options and rationale', () => {
    const names = new Set(entryFields('Decision entry').keys());
    for (const name of ['Options considered', 'Rationale', 'Revisit trigger']) {
      assert.ok(names.has(name), name);
    }
  });

  test('every schema field is marked required or optional', () => {
    for (const heading of ['Risk entry', 'Assumption entry', 'Decision entry']) {
      for (const row of entryFields(heading).values()) {
        assert.ok(['Yes', 'No'].includes(row['Required'] ?? ''), heading);
      }
    }
  });

  test('task 1 risk categories are schema categories', () => {
    const named = task1Categories();
    const schema = (field('Risk entry', 'Category')['Acceptable values / format'] ?? '')
      .split('·')
      .map((value) => value.trim());
    assert.equal(named.length, 5, 'task 1 names five risk categories');
    for (const name of named) {
      assert.ok(schema.includes(name), `${name} is not a Risk category`);
    }
  });

  test('risk statuses are the ones the schema lists', () => {
    const statuses = (field('Risk entry', 'Status')['Acceptable values / format'] ?? '')
      .split('·')
      .map((value) => value.trim());
    assert.deepEqual(statuses, ['Open', 'In progress', 'Resolved', 'Accepted']);
  });

  test('assumption last_updated is optional in the schema', () => {
    const row = field('Assumption entry', 'Last updated');
    assert.equal(row['Required'], 'No');
  });

  test('assumption statuses are the ones the schema and triage use', () => {
    const statuses = (field('Assumption entry', 'Status')['Acceptable values / format'] ?? '')
      .split('·')
      .map((value) => value.trim());
    assert.deepEqual(statuses, ['Unvalidated', 'Confirmed', 'Invalidated']);
    const [unvalidated, , invalidated] = statuses;
    const triage = section({ text: TASKS, title: 'Task 2: Triage Existing RAID Log' });
    assert.ok(triage.includes(`remain ${unvalidated}`), `triage checks ${unvalidated} assumptions`);
    const rules = section({ text: SKILL.read(), title: 'Quality rules' });
    assert.ok(
      rules.includes(`${invalidated} assumptions are **immediately converted**`),
      `quality rule 5 converts ${invalidated} assumptions`
    );
  });
});

describe('quality rules', () => {
  test('quality rules are numbered one to eight', () => {
    const numbers = numberedItems(section({ text: SKILL.read(), title: 'Quality rules' }));
    assert.deepEqual(numbers, [1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe('process reference', () => {
  test('generate prompt asks for the risk and assumption counts task 1 uses', () => {
    const task1 = section({ text: TASKS, title: 'Task 1: Generate Initial RAID Log' });
    const processRef = SKILL.read('references/process-reference.md');
    const prompt = section({ text: processRef, title: '1. Generate initial RAID log', level: 3 });
    const risks = /Generate (\d+–\d+) Risks/.exec(task1)?.[1];
    const assumptions = /Generate (\d+–\d+) Assumptions/.exec(task1)?.[1];
    assert.ok(risks && assumptions, 'task 1 states its risk and assumption counts');
    assert.ok(
      prompt.includes(`identify ${risks} likely risks`),
      `the generate prompt must ask for ${risks} risks`
    );
    assert.ok(
      prompt.includes(`identify ${assumptions} assumptions`),
      `the generate prompt must ask for ${assumptions} assumptions`
    );
  });

  test('generate prompt asks for the risk categories task 1 uses', () => {
    const processRef = SKILL.read('references/process-reference.md');
    const prompt = section({ text: processRef, title: '1. Generate initial RAID log', level: 3 });
    const lower = (names: string[]) => names.map((name) => name.toLowerCase());
    assert.deepEqual(
      lower(listBefore(prompt, /likely risks across (.+?) categories/)),
      lower(task1Categories())
    );
  });
});

describe('escalation', () => {
  test('escalation list has five criteria', () => {
    assert.deepEqual(
      numberedItems(section({ text: REFERENCE, title: 'Escalation Criteria' })),
      [1, 2, 3, 4, 5]
    );
  });

  test('p1 without a mitigation plan escalates in skill and reference', () => {
    assert.ok(REFERENCE.includes('Priority is P1 and no mitigation plan'));
    assert.ok(SKILL.read().includes('P1 items with no mitigation plan'));
  });

  test('skill tasks point at the reference for the matrix', () => {
    assert.ok(SKILL.read().includes('Risk Priority Matrix'));
  });
});

describe('write gate', () => {
  test('write gate names google drive and waits for confirmation', () => {
    const gate = section({ text: SKILL.read(), title: 'Write gate' });
    assert.ok(gate.includes('Google Drive'));
    assert.match(gate, /after the user confirms|when the user accepts/);
  });

  test('confluence and markdown are never written by the skill', () => {
    const gate = section({ text: SKILL.read(), title: 'Write gate' });
    assert.ok(gate.includes('Confluence and Markdown output are never written by the skill'));
  });
});

describe('task routing', () => {
  test('every task task detection names has an instruction step and a section in task_steps.md', () => {
    const detection = section({ text: SKILL.read(), title: 'Task detection' });
    const named = [...new Set([...detection.matchAll(/\bTask (\d+)\b/g)].map((m) => Number(m[1])))];
    assert.deepEqual(named, [1, 2, 3, 4, 5]);
    const declared = [...TASKS.matchAll(/^## Task (\d+):/gm)].map((m) => Number(m[1]));
    assert.deepEqual(declared, named);
    const instructions = section({ text: SKILL.read(), title: 'Instructions' });
    for (const n of named) assert.match(instructions, new RegExp(`\\*\\*Task ${n}: `), `Task ${n}`);
    assert.ok(instructions.includes("read that task's section in [`references/task_steps.md`]"));
  });
});

describe('routing out', () => {
  test('the description hands Heads Up risks to the read skill', () => {
    const description = SKILL.frontmatter()['description'] ?? '';
    assert.match(description, /Not for: Heads Up risks \(tpm-heads-up-read\)\.$/);
    assert.ok(description.length <= 150, `description is ${description.length} characters`);
  });

  test('task detection hands a full status report to tpm-status-report', () => {
    assert.match(
      section({ text: SKILL.read(), title: 'Task detection' }),
      /A full program status report goes to `tpm-status-report`; Task 4 here writes only the RAID summary/
    );
  });
});
