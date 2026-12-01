/**
 * tpm-debate contract: the persona table, the cost rule, the transcript rules, and the
 * synthesizer's required sections.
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
const BODY = SKILL.read();
const REFERENCE = SKILL.read('references/debate_references.md');
const PROCESS = SKILL.read('references/process-reference.md');
const DEFAULT_N = 3;
const DEFAULT_R = 3;
const MAX_N = 5;

function personas(): Record<string, string>[] {
  return tableWith(
    section({ text: REFERENCE, title: 'Personas' }),
    'Order',
    'agent_id',
    'Label',
    'Directive'
  );
}

/** N persona calls per round for R rounds, plus one synthesis call. */
function callCount(n: number, r: number): number {
  return n * r + 1;
}

function strictMajority(agree: number, polled: number): boolean {
  return agree * 2 > polled;
}

function oneTo(last: number): number[] {
  return Array.from({ length: last }, (_, i) => i + 1);
}

registerPackageSmoke(SKILL);

describe('personas', () => {
  test('table has five ordered unique personas', () => {
    const rows = personas();
    assert.deepEqual(
      rows.map((r) => r['Order']),
      ['1', '2', '3', '4', '5']
    );
    assert.equal(new Set(rows.map((r) => r['agent_id'])).size, 5);
    assert.equal(new Set(rows.map((r) => r['Label'])).size, 5);
    assert.equal(rows.length, MAX_N);
  });

  test('agent ids are snake case in backticks', () => {
    for (const row of personas()) {
      assert.match(row['agent_id'] ?? '', /^`[a-z]+(?:_[a-z]+)*`$/);
    }
  });

  test('default personas are the first three rows', () => {
    const labels = personas()
      .map((r) => r['Label'])
      .slice(0, DEFAULT_N);
    assert.deepEqual(labels, ['Systems thinker', 'Pragmatist', 'Edge-case finder']);
    const intro = section({ text: REFERENCE, title: 'Personas' });
    assert.ok(intro.includes('default N=3: Systems thinker, Pragmatist, Edge-case finder'));
  });

  test('cap matches the number of personas', () => {
    assert.ok(BODY.includes('**maximum 5**'));
    assert.ok(BODY.includes('the persona table has five rows'));
    assert.ok(REFERENCE.includes('N is capped at 5'));
  });

  test('every persona has a directive sentence', () => {
    for (const row of personas()) {
      assert.ok((row['Directive'] ?? '').endsWith('.'), row['Label'] ?? '');
    }
  });

  test('the contrarian is always available as the last persona', () => {
    const last = personas().at(-1);
    assert.equal(last?.['Label'], 'Contrarian');
    assert.ok((last?.['Directive'] ?? '').includes('avoid false consensus'));
  });
});

describe('cost', () => {
  test('documented example is correct', () => {
    assert.equal(callCount(5, 5), 26);
    assert.ok(BODY.includes('`5 × 5 + 1 = 26`'));
  });

  test('default run needs no confirmation and larger runs do', () => {
    assert.equal(callCount(DEFAULT_N, DEFAULT_R), 10);
    assert.ok(section({ text: BODY, title: 'Quality rules' }).includes('If N or R is above 3'));
    assert.ok(BODY.includes('**default 3**'));
  });

  test('process reference states the same formula', () => {
    assert.ok(PROCESS.includes('N × R + 1'));
  });
});

describe('transcript', () => {
  test('transcript rules are numbered', () => {
    assert.deepEqual(
      numberedItems(section({ text: REFERENCE, title: 'Transcript rules' })),
      [1, 2, 3, 4]
    );
  });

  test('same round output is hidden until the round ends', () => {
    const rules = section({ text: REFERENCE, title: 'Transcript rules' });
    assert.ok(rules.includes("never another persona's round-_k_ output"));
    assert.ok(rules.includes('in persona table order'));
    assert.ok(rules.includes('same for parallel and sequential runs'));
  });

  test('sequential fallback uses the same n and r', () => {
    const fallback = section({ text: REFERENCE, title: 'Sequential fallback pattern' });
    assert.ok(fallback.includes('same N and R as a parallel run (defaults N=3, R=3)'));
    assert.ok(BODY.includes('**Sequential fallback:** use the same N and R'));
  });

  test('steering is authoritative but arguable', () => {
    assert.ok(REFERENCE.includes('`user_steering` block'));
    assert.ok(REFERENCE.includes('may still disagree'));
  });
});

describe('synthesizer', () => {
  test('six required sections in order', () => {
    const body = section({ text: REFERENCE, title: 'Synthesizer output' });
    const titles = [...body.matchAll(/`# ([^`]+)`/g)].map((m) => defined(m[1]));
    assert.deepEqual(
      titles.map((t) => defined(t.split(' (')[0]).split(' /')[0]),
      [
        'Executive summary',
        'Agreements',
        'Disagreements and judgment calls',
        'Recommended path',
        'Open questions',
        'Interesting moments',
      ]
    );
  });

  test('agreement means strict majority of n', () => {
    const body = section({ text: REFERENCE, title: 'Synthesizer output' });
    for (const m of body.matchAll(/(\d) of (\d)/g)) {
      assert.ok(strictMajority(Number(m[1]), Number(m[2])), m[0]);
    }
    assert.ok(body.includes('more than N/2'));
  });

  test('the synthesizer is neutral and cannot invent facts', () => {
    assert.ok(REFERENCE.includes('must not invent facts absent from the transcript'));
  });

  test('quality rules make positions attributable', () => {
    const rules = section({ text: BODY, title: 'Quality rules' });
    assert.deepEqual(numberedItems(rules), oneTo(9));
    assert.ok(rules.includes('Name the persona behind every position'));
    assert.ok(rules.includes('never overwrite a prior synthesis'));
  });

  test('saved file name is dated', () => {
    assert.ok(BODY.includes('tpm-debate-[YYYY-MM-DD].md'));
  });

  test('reference headings cover what the skill loads it for', () => {
    const names = headings(REFERENCE, 2);
    for (const expected of ['Personas', 'Transcript rules', 'Synthesizer output']) {
      assert.ok(
        names.some((n) => n.startsWith(expected)),
        expected
      );
    }
  });
});

describe('chooser', () => {
  test('which skill table routes rebuttal rounds here', () => {
    const rows = tableWith(section({ text: BODY, title: 'Which skill?' }), 'Skill', 'Use it to');
    const debate = rows.find((r) => r['Skill'] === '`tpm-debate`');
    assert.ok(debate, 'no `tpm-debate` row');
    assert.ok((debate['Use it to'] ?? '').includes('rebuttal rounds'));
  });
});
