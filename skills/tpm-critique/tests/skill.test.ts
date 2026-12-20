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
const BODY = SKILL.read();
const REFERENCE = SKILL.read('references/tpm_critique_references.md');
const CALIBRATIONS = SKILL.read('references/artifact_calibrations.md');
const PROMPT_FILES: Record<string, string> = {
  'Engineering Manager': 'references/persona_engineering_manager.md',
  'Product Manager': 'references/persona_product_manager.md',
  'UX Designer': 'references/persona_ux_designer.md',
  'Technical Program Manager': 'references/persona_technical_program_manager.md',
  'VP / Project Sponsor': 'references/persona_vp_sponsor.md',
};
const PERSONAS = [
  'Engineering Manager',
  'Product Manager',
  'UX Designer',
  'Technical Program Manager',
  'VP / Project Sponsor',
];
const REVIEW_FIELDS = [
  '**Overall Rating:**',
  "**What's Working:**",
  '**What Needs Improvement:**',
  '**Specific Suggested Edits:**',
];
const LETTERS = ['A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D', 'D-', 'F'];

interface Band {
  low: number;
  high: number;
  letter: string;
}

function scale(): Band[] {
  const rows = tableWith(section({ text: REFERENCE, title: 'Rating Scale' }), 'Score', 'Letter');
  return rows.map((row) => {
    const score = clean(row['Score'] ?? '');
    const letter = clean(row['Letter'] ?? '');
    if (score.includes('or below')) {
      const top = score.match(/^\d+/);
      assert.ok(top, `no number in ${score}`);
      return { low: 0, high: Number(top[0]), letter };
    }
    const bounds = score.split(/[–-]/).map(Number);
    assert.equal(bounds.length, 2, score);
    return { low: defined(bounds[0]), high: defined(bounds[1]), letter };
  });
}

function grade(score: number): string {
  const matches = scale()
    .filter(({ low, high }) => low <= score && score <= high)
    .map(({ letter }) => letter);
  assert.equal(matches.length, 1, `${score} maps to ${JSON.stringify(matches)}`);
  return defined(matches[0]);
}

/** The documented priority derivation; flags map persona to red, yellow, or clear. */
function synthesisPriority(flags: Record<string, string>): string {
  const red = Object.keys(flags).filter((persona) => flags[persona] === 'red');
  const yellow = Object.keys(flags).filter((persona) => flags[persona] === 'yellow');
  if (red.length >= 2 || red.includes('VP')) return 'High';
  if (red.length === 1 || yellow.length >= 2) return 'Med';
  return 'Low';
}

function personaPrompt(name: string): string {
  return section({ text: SKILL.read(defined(PROMPT_FILES[name])), title: `${name} Prompt` });
}

function calibrations(): string[] {
  return headings(section({ text: CALIBRATIONS, title: 'Artifact Type Calibrations' }), 3);
}

registerPackageSmoke(SKILL);

describe('rating scale', () => {
  test('every score from zero to one hundred has exactly one grade', () => {
    for (let score = 0; score <= 100; score++) {
      assert.ok(LETTERS.includes(grade(score)), String(score));
    }
  });

  test('band edges', () => {
    // prettier-ignore
    const edges: [number, string][] = [
      [100, 'A'], [95, 'A'], [94, 'A-'], [90, 'A-'], [89, 'B+'], [87, 'B+'], [86, 'B'], [83, 'B'],
      [82, 'B-'], [80, 'B-'], [79, 'C+'], [77, 'C+'], [76, 'C'], [73, 'C'], [72, 'C-'], [70, 'C-'],
      [69, 'D'], [65, 'D'], [64, 'D-'], [60, 'D-'], [59, 'F'], [0, 'F'],
    ];
    for (const [score, letter] of edges) {
      assert.equal(grade(score), letter, String(score));
    }
  });

  test('grades never improve as the score drops', () => {
    const letters: number[] = [];
    for (let score = 100; score >= 0; score--) letters.push(LETTERS.indexOf(grade(score)));
    assert.deepEqual(
      letters,
      [...letters].sort((a, b) => a - b)
    );
  });

  test('inline scale in every output template matches the table', () => {
    for (const name of PERSONAS) assertInlineScale(personaPrompt(name));
  });

  function assertInlineScale(prompt: string): void {
    const inline = prompt.match(/using ONLY this scale: ([^\]]+)\]/)?.[1];
    assert.ok(inline, 'no inline "using ONLY this scale:" in the output template');
    const pairs: Band[] = [...inline.matchAll(/(\d+)-(\d+)=([A-F][+-]?)/g)].map((m) => ({
      low: Number(m[1]),
      high: Number(m[2]),
      letter: defined(m[3]),
    }));
    const below = inline.match(/(\d+) or below=([A-F])/);
    assert.ok(below, 'the inline scale has no "or below" band');
    pairs.push({ low: 0, high: Number(below[1]), letter: defined(below[2]) });
    assert.deepEqual(pairs, scale());
  }
});

describe('personas', () => {
  test('five persona prompts exist and each names its review heading', () => {
    for (const name of PERSONAS) {
      const prompt = personaPrompt(name);
      assert.ok(prompt, name);
      assert.ok(prompt.includes(`## ${name} Review`), name);
    }
  });

  test('every prompt requires the same four review fields in order', () => {
    for (const name of PERSONAS) {
      const prompt = personaPrompt(name);
      const positions = REVIEW_FIELDS.map((f) => prompt.indexOf(f));
      assert.ok(
        positions.every((p) => p >= 0),
        `${name} is missing a review field`
      );
      assert.deepEqual(
        positions,
        [...positions].sort((a, b) => a - b),
        name
      );
    }
  });

  test('the skill calls a review usable only with those fields', () => {
    const usable = BODY.match(/A review is usable when it contains (.+?)\./)?.[1];
    assert.ok(usable, 'SKILL.md does not say when a review is usable');
    for (const name of [
      'Overall Rating',
      "What's Working",
      'What Needs Improvement',
      'Specific Suggested Edits',
    ]) {
      assert.ok(usable.includes(name), name);
    }
  });

  test('every prompt has the four placeholders and artifact fence', () => {
    for (const name of PERSONAS) {
      const prompt = personaPrompt(name);
      for (const placeholder of [
        '[ARTIFACT]',
        '[AUDIENCE]',
        '[PURPOSE]',
        '[CONCERNS]',
        '[ARTIFACT_TYPE_CALIBRATION]',
      ]) {
        assert.ok(prompt.includes(placeholder), `${name}: ${placeholder}`);
      }
      assert.ok(prompt.includes('=== ARTIFACT START ==='), name);
      assert.ok(prompt.includes('=== ARTIFACT END ==='), name);
    }
  });

  test('scores are independent per persona', () => {
    assert.ok(
      section({ text: BODY, title: 'Quality rules' }).includes(
        'Each persona assigns their own rating independently'
      )
    );
    for (const name of PERSONAS) {
      assert.ok(personaPrompt(name).toLowerCase().includes('independent'), name);
    }
  });
});

describe('calibration', () => {
  test('skill points to the reference for the fourteen types', () => {
    const step = section({ text: BODY, title: 'Task 1' })
      .split('3. Classify the artifact type')[1]
      ?.split('\n\n')[0];
    assert.ok(step !== undefined, 'Task 1 has no "3. Classify the artifact type" step');
    assert.ok(step.includes('references/artifact_calibrations.md'));
    assert.ok(step.includes("grep -E '^(### |Signals:)'"));
    assert.ok(step.includes('14 types'));
    assert.equal(calibrations().length, 14);
  });

  test('every calibration but general lists the signals that select it', () => {
    const block = section({ text: CALIBRATIONS, title: 'Artifact Type Calibrations' });
    for (const name of calibrations()) {
      if (name.startsWith('General')) continue;
      assert.ok(block.includes(`### ${name}\n\nSignals:`), name);
    }
  });

  test('general is the default and calibrates nothing', () => {
    const general = section({
      text: section({ text: CALIBRATIONS, title: 'Artifact Type Calibrations' }),
      title: 'General',
      level: 3,
    });
    assert.ok(general.includes('No artifact-type-specific calibration applies'));
  });
});

describe('synthesis', () => {
  test('synthesis table has one column per persona plus priority', () => {
    const block =
      fencedBlocks(section({ text: REFERENCE, title: 'Cross-Persona Synthesis Format' })).find(
        (b) => b.includes('## Cross-Persona Synthesis')
      ) ?? '';
    const header = tableHeader(block, 'Theme', 'Priority');
    assert.deepEqual(header, ['Theme', 'EM', 'PM', 'UX', 'VP', 'TPM', 'Priority']);
  });

  test('priority derivation', () => {
    const clear = { EM: 'clear', PM: 'clear', UX: 'clear', VP: 'clear', TPM: 'clear' };
    assert.equal(synthesisPriority({ ...clear, EM: 'red', PM: 'red' }), 'High');
    assert.equal(synthesisPriority({ ...clear, VP: 'red' }), 'High');
    assert.equal(synthesisPriority({ ...clear, EM: 'red' }), 'Med');
    assert.equal(synthesisPriority({ ...clear, UX: 'yellow', PM: 'yellow' }), 'Med');
    assert.equal(synthesisPriority({ ...clear, UX: 'yellow' }), 'Low');
  });

  test('priority rules text matches the function', () => {
    const rules = section({ text: REFERENCE, title: 'Cross-Persona Synthesis Format' });
    assert.ok(
      rules.includes('flagged 🔴 by 2 or more personas, OR flagged 🔴 by the VP/Sponsor alone')
    );
    assert.ok(
      rules.includes('flagged 🔴 by exactly 1 persona (non-VP), OR flagged 🟡 by 2 or more')
    );
    assert.ok(rules.includes('flagged 🟡 by exactly 1 persona only'));
  });

  test('action list is ordered by priority then persona count', () => {
    const text = section({ text: REFERENCE, title: 'Prioritized Action List Format' });
    assert.ok(text.includes('ordered strictly by priority'));
    assert.ok(text.includes('number of personas that flagged the issue'));
    assert.ok(
      section({ text: BODY, title: 'Quality rules' }).includes(
        'The action list is ordered by impact and urgency'
      )
    );
  });

  test('action list names every persona in bold', () => {
    const text = section({ text: REFERENCE, title: 'Prioritized Action List Format' });
    for (const name of PERSONAS) {
      assert.ok(text.includes(`- **${name}**`), name);
    }
  });
});

describe('task routing', () => {
  test('single persona review task exists', () => {
    assert.match(BODY, /^## Task 2: Single-persona review/m);
  });

  test('a missing artifact is asked for never invented', () => {
    assert.ok(
      section({ text: BODY, title: 'Quality rules' }).includes('never review a placeholder')
    );
    assert.ok(BODY.includes('Please share the artifact to review'));
  });
});
