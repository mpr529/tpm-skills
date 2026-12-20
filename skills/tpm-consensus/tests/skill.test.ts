import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { registerPackageSmoke, section, Skill, tableWith } from '../../../scripts/skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const BODY = SKILL.read();
const REFERENCE = SKILL.read('references/consensus_references.md');
const PROCESS = SKILL.read('references/process-reference.md');
const SCHEMA_SECTIONS = ['## Structured findings', '## Confidence', '## If wrong'];

function strictMajority(agree: number, polled: number): boolean {
  return agree * 2 > polled;
}

function framingFor(index: number): number {
  return ((index - 1) % 5) + 1;
}

function lineWhere({
  text,
  predicate,
  what,
}: {
  text: string;
  predicate: (line: string) => boolean;
  what: string;
}): string {
  const line = text.split('\n').find(predicate);
  assert.ok(line !== undefined, `no line ${what}`);
  return line;
}

/** Every `a of n` pair in `text` as numbers; `slashPairs` reads `a/n`. */
function ofPairs(text: string): [number, number][] {
  return [...text.matchAll(/(\d) of (\d)/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

function slashPairs(text: string): [number, number][] {
  return [...text.matchAll(/(\d)\/(\d)/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

function framingRows(): Record<string, string>[] {
  return tableWith(
    section({ text: REFERENCE, title: 'Framing variants' }),
    'Agent index',
    'Framing line'
  );
}

registerPackageSmoke(SKILL);

describe('majority', () => {
  test('strict majority is more than half', () => {
    const yes: [number, number][] = [
      [2, 2],
      [2, 3],
      [3, 4],
      [3, 5],
    ];
    const no: [number, number][] = [
      [1, 2],
      [2, 4],
      [1, 3],
      [2, 5],
    ];
    assert.ok(yes.every(([a, n]) => strictMajority(a, n)));
    assert.ok(!no.some(([a, n]) => strictMajority(a, n)));
  });

  test('consensus examples in the key definitions are all strict majorities', () => {
    const definition = lineWhere({
      text: section({ text: REFERENCE, title: 'Key definitions' }),
      predicate: (line) => line.startsWith('- **Consensus (mode)**'),
      what: 'starting "- **Consensus (mode)**"',
    });
    const pairs = ofPairs(definition);
    assert.deepEqual(pairs, [
      [2, 2],
      [2, 3],
      [3, 4],
      [3, 5],
    ]);
    for (const [agree, polled] of pairs) {
      assert.ok(strictMajority(agree, polled), definition);
    }
  });

  test('consensus examples in the reference are all strict majorities', () => {
    const table = tableWith(
      section({ text: REFERENCE, title: 'Aggregation definitions' }),
      'Concept',
      'Operational rule'
    );
    const row = table.find((r) => (r['Concept'] ?? '').includes('Consensus'));
    assert.ok(row, 'no Consensus row in Aggregation definitions');
    const rule = row['Operational rule'] ?? '';
    for (const [agree, polled] of slashPairs(rule)) {
      assert.ok(strictMajority(agree, polled), rule);
    }
    const checklist = lineWhere({
      text: REFERENCE,
      predicate: (line) => line.includes('strict majority only'),
      what: 'with "strict majority only"',
    });
    for (const [agree, polled] of slashPairs(checklist)) {
      assert.ok(strictMajority(agree, polled), checklist);
    }
  });

  test('split examples are never a strict majority', () => {
    const split = lineWhere({
      text: section({ text: REFERENCE, title: 'Key definitions' }),
      predicate: (line) => line.startsWith('- **Split**'),
      what: 'starting "- **Split**"',
    });
    for (const [agree, polled] of ofPairs(split)) {
      assert.ok(!strictMajority(agree, polled), split);
    }
  });

  test('outlier means exactly one run', () => {
    assert.ok(
      section({ text: REFERENCE, title: 'Key definitions' }).includes('**exactly one** run')
    );
    assert.ok(REFERENCE.includes('**exactly 1/N**'));
  });
});

describe('framing', () => {
  test('five presets are numbered and distinct', () => {
    const rows = framingRows();
    assert.deepEqual(
      rows.map((r) => r['Agent index']),
      ['1', '2', '3', '4', '5']
    );
    assert.equal(new Set(rows.map((r) => r['Framing line'])).size, 5);
  });

  test('every preset is a role line with no facts', () => {
    for (const row of framingRows()) {
      const line = row['Framing line'] ?? '';
      assert.match(line, /^You are the \*\*[a-z-]+\*\* reviewer: /);
      assert.doesNotMatch(line, /\d/);
    }
  });

  test('presets start again above five', () => {
    assert.deepEqual(
      Array.from({ length: 7 }, (_, i) => framingFor(i + 1)),
      [1, 2, 3, 4, 5, 1, 2]
    );
    assert.ok(REFERENCE.includes('agent 6 uses framing 1'));
  });

  test('default and cap agree across files', () => {
    assert.ok(BODY.includes('**default N=3**'));
    assert.ok(BODY.includes('**maximum N=5**'));
    assert.ok(section({ text: BODY, title: 'Quality rules' }).includes('Never exceed N=5'));
    assert.match(REFERENCE, /Default \*\*3\*\*/);
  });
});

describe('output schema', () => {
  test('every agent returns the same three sections in order', () => {
    const schema = section({ text: REFERENCE, title: 'Required structured output' });
    const positions = SCHEMA_SECTIONS.map((s) => schema.indexOf(s));
    assert.ok(
      positions.every((p) => p >= 0),
      'a schema section is missing'
    );
    assert.deepEqual(
      positions,
      [...positions].sort((a, b) => a - b)
    );
    for (const heading of SCHEMA_SECTIONS) {
      assert.ok(BODY.includes(`\`${heading}\``), heading);
    }
  });

  test('report section order is the same in skill and checklist', () => {
    const order = [
      'Executive synthesis',
      'Consensus',
      'Splits',
      'Outliers',
      'Metrics line',
      'Recommended next steps',
    ];
    const step = lineWhere({
      text: BODY,
      predicate: (line) => line.includes('Write the merged report'),
      what: 'with "Write the merged report"',
    });
    const positions = order.map((name) => step.indexOf(`**${name}**`));
    assert.ok(
      positions.every((p) => p >= 0),
      'a report section is missing from the step'
    );
    assert.deepEqual(
      positions,
      [...positions].sort((a, b) => a - b)
    );
    const checklist = section({ text: REFERENCE, title: 'Final report checklist' });
    for (const name of [
      'Consensus',
      'Splits',
      'Outliers',
      'Executive synthesis',
      'Recommended next steps',
    ]) {
      assert.ok(checklist.includes(`**${name}**`), name);
    }
  });

  test('metrics line has one documented shape', () => {
    const line = 'Agents polled: N | Raw ideas:';
    assert.ok(BODY.includes(line));
    assert.ok(REFERENCE.includes(line));
  });

  test('saved report never overwrites an earlier one', () => {
    assert.ok(BODY.includes('tpm-consensus-[YYYY-MM-DD].md'));
    assert.ok(BODY.includes('never overwrite a prior report'));
  });

  test('failed runs are counted out of completed runs', () => {
    assert.ok(
      section({ text: BODY, title: 'Quality rules' }).includes(
        'Count agreement against **completed** runs'
      )
    );
    assert.ok(BODY.includes('N: 5 requested, 4 completed'));
  });
});

describe('chooser', () => {
  test('which skill table names all three judgment skills', () => {
    const rows = tableWith(section({ text: BODY, title: 'Which skill?' }), 'Skill', 'Use it to');
    assert.deepEqual(
      rows.map((r) => (r['Skill'] ?? '').replace(/^`+|`+$/g, '')),
      ['tpm-critique', 'tpm-consensus', 'tpm-debate']
    );
  });

  test('process reference names the same cap', () => {
    assert.match(PROCESS, /max(imum)?.{0,40}5|5.{0,40}max/i);
  });
});

describe('runs', () => {
  const schema = section({ text: REFERENCE, title: 'Required structured output' });
  const brief = section({ text: REFERENCE, title: 'Run brief' });

  test('every run states a discrete Choice in the output format vocabulary', () => {
    const choice = schema.split('\n').find((line) => line.includes('**Choice:**'));
    assert.ok(choice, 'the schema has no Choice line');
    assert.ok(schema.indexOf('**Choice:**') < schema.indexOf('**Top conclusion**'));
    for (const word of ['`Go`', '`No-go`', '`Conditional`', 'top-1 and top-2', '`n/a`']) {
      assert.ok(choice.includes(word), word);
    }
    assert.ok(
      schema.includes('A run is usable when it has all three sections and a **Choice:** line')
    );
    assert.ok(
      BODY.includes('A run is usable when it has the three schema sections and a `Choice:` line')
    );
  });

  test('choices are counted from the Choice lines, not prose', () => {
    const normalize = section({ text: REFERENCE, title: 'Normalization before aggregation' });
    assert.ok(
      normalize.includes(
        "Count discrete choices from each run's **Choice:** line, not from its prose"
      )
    );
    assert.ok(normalize.includes('top-1** and **top-2** from the **Choice:** lines'));
    assert.ok(BODY.includes('count discrete choices from the `Choice:` lines'));
  });

  test('runs use no tools and only the shared context', () => {
    assert.ok(brief.includes('from the shared context in this message alone'));
    assert.ok(brief.includes('Never call a tool'));
    assert.ok(brief.includes('add no facts from outside the shared context'));
    assert.ok(brief.includes('<framing line for this agent index>'));
    assert.ok(
      section({ text: REFERENCE, title: 'Recommended tooling' }).includes(
        'The analysis runs use none'
      )
    );
    assert.ok(
      section({ text: BODY, title: 'Task 1' }).includes('use no tools and only that context')
    );
  });
});
