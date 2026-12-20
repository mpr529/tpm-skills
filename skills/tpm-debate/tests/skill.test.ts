import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  defined,
  fencedBlocks,
  headings,
  numberedItems,
  registerPackageSmoke,
  section,
  Skill,
  tableWith,
} from '../../../scripts/skill-smoke.ts';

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

const FLOW = SKILL.read('references/transcript_flow.md');
const MIN_TURN_WORDS = 100;
const MAX_TURN_WORDS = 800;

/** The fenced sh block in transcript_flow.md that contains `needle`, placeholders filled in. */
function flowScript(
  needle: string,
  { work, round, ids }: { work: string; round: number; ids: string[] }
): string {
  const block = fencedBlocks(FLOW).find((b) => b.includes(needle));
  assert.ok(block, `no shell block with ${needle}`);
  return block
    .replaceAll('<work>', work)
    .replaceAll('<k>', String(round))
    .replaceAll('<agent_ids in table order>', ids.join(' '));
}

function runSh(script: string): string {
  return execFileSync('sh', ['-c', script], { encoding: 'utf8' });
}

function turn(round: number, label: string, words: number): string {
  return `## Round ${round}: ${label}\n\n${Array.from({ length: words }, () => 'word').join(' ')}\n`;
}

function agentIds(): string[] {
  return personas().map((r) => (r['agent_id'] ?? '').replace(/`/g, ''));
}

describe('transcript files', () => {
  test('SKILL.md sends personas and the synthesizer to files, not pasted transcripts', () => {
    const task = section({ text: BODY, title: 'Task 1' });
    assert.ok(task.includes('Read `references/transcript_flow.md` before step 2'));
    assert.ok(task.includes('writes its turn to `round-<k>/<agent_id>.md`'));
    assert.ok(task.includes('in persona table order with `cat`'));
    assert.ok(task.includes('Do not read the turns'));
    assert.ok(task.includes('reads `transcript.md` and writes `synthesis.md`'));
  });

  test('the persona brief reads only the transcript and writes one round file', () => {
    const brief = section({ text: FLOW, title: 'Persona brief' });
    assert.ok(brief.includes('Read `<work>/transcript.md` in full'));
    assert.ok(brief.includes('never open anything under `<work>/round-*`'));
    assert.ok(brief.includes('Write your turn to `<work>/round-<k>/<agent_id>.md`'));
    assert.ok(brief.includes('the first line exactly `## Round <k>: <Label>`'));
    assert.ok(brief.includes('150 to 400 words'));
    assert.ok(brief.includes('Answer with one line only'));
    assert.ok(REFERENCE.includes('Default target 150–400 words per agent per round'));
  });

  test('the usable-turn bounds agree between SKILL.md and the check', () => {
    const usable = BODY.match(
      /turn file starts with `## Round <k>: <Label>` and has (\d+) to (\d+) words/
    );
    assert.ok(usable, 'SKILL.md does not say when a turn is usable');
    assert.deepEqual([Number(usable[1]), Number(usable[2])], [MIN_TURN_WORDS, MAX_TURN_WORDS]);
    const check = flowScript('wc -w', { work: '/x', round: 1, ids: ['a'] });
    assert.ok(check.includes(`-ge ${MIN_TURN_WORDS}`));
    assert.ok(check.includes(`-le ${MAX_TURN_WORDS}`));
  });

  test('the turn check passes good turns and names bad ones without printing them', (t) => {
    const work = mkdtempSync(join(tmpdir(), 'debate-'));
    t.after(() => rmSync(work, { recursive: true, force: true }));
    const ids = agentIds().slice(0, 4);
    mkdirSync(join(work, 'round-2'));
    writeFileSync(join(work, 'round-2', `${ids[0]}.md`), turn(2, 'Systems thinker', 200));
    writeFileSync(join(work, 'round-2', `${ids[1]}.md`), turn(1, 'Pragmatist', 200));
    writeFileSync(join(work, 'round-2', `${ids[2]}.md`), turn(2, 'Edge-case finder', 20));
    const out = runSh(flowScript('wc -w', { work, round: 2, ids }))
      .trim()
      .split('\n');
    assert.equal(out.length, 4);
    assert.match(out[0] ?? '', new RegExp(`^${ids[0]} ok \\d+$`));
    assert.match(
      out[1] ?? '',
      new RegExp(`^${ids[1]} unusable: first line '## Round 1: Pragmatist'`)
    );
    assert.match(out[2] ?? '', new RegExp(`^${ids[2]} unusable: .*, 25 words$`));
    assert.match(out[3] ?? '', new RegExp(`^${ids[3]} unusable: first line '', 0 words$`));
    assert.ok(!out.join('\n').includes('word word'), 'the check printed turn text');
  });

  test('the append command adds the round in persona table order', (t) => {
    const work = mkdtempSync(join(tmpdir(), 'debate-'));
    t.after(() => rmSync(work, { recursive: true, force: true }));
    const rows = personas().slice(0, DEFAULT_N);
    const ids = rows.map((r) => (r['agent_id'] ?? '').replace(/`/g, ''));
    writeFileSync(join(work, 'transcript.md'), '# Debate transcript\n');
    mkdirSync(join(work, 'round-1'));
    for (const row of [...rows].reverse()) {
      const id = (row['agent_id'] ?? '').replace(/`/g, '');
      writeFileSync(join(work, 'round-1', `${id}.md`), turn(1, row['Label'] ?? '', 150));
    }
    const output = runSh(flowScript('>> "$W/transcript.md"', { work, round: 1, ids }));
    assert.equal(output, '', 'the append printed the turns');
    const transcript = readFileSync(join(work, 'transcript.md'), 'utf8');
    const order = [...transcript.matchAll(/^## Round 1: (.+)$/gm)].map((m) => m[1]);
    assert.deepEqual(order, ['Systems thinker', 'Pragmatist', 'Edge-case finder']);
  });

  test('a round reads the transcript before that round only', () => {
    const round = section({ text: FLOW, title: 'Each round' });
    assert.ok(round.includes('holds rounds 1 to k−1 and the steering before round k'));
    assert.ok(round.includes('Transcript rule 1'));
    assert.ok(round.includes('## user_steering after round <k>'));
    assert.ok(round.includes('Interactive mode only'));
  });

  test('the synthesizer reads the file and its check lists six headings', () => {
    const synth = section({ text: FLOW, title: 'Synthesizer brief' });
    assert.ok(synth.includes('Read `<work>/transcript.md` in full'));
    assert.ok(synth.includes('"Synthesizer output (required sections)"'));
    assert.ok(synth.includes("grep '^# ' <work>/synthesis.md"));
    assert.ok(synth.includes('plain header line (not a heading)'));
    assert.ok(synth.includes('cp <work>/synthesis.md'));
    assert.ok(headings(REFERENCE, 2).includes('Synthesizer output (required sections)'));
  });

  test('inline pasting stays as the fallback for sub-agents without files', () => {
    const inline = section({ text: FLOW, title: 'Inline fallback' });
    assert.ok(inline.includes('cannot read or write files'));
    assert.ok(inline.includes('paste it in place of the read instruction'));
    assert.ok(inline.includes('Transcript: inline'));
    assert.ok(BODY.includes('**Inline fallback:**'));
  });
});
