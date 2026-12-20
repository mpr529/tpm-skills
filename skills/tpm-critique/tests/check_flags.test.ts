// check_flags.ts proves each persona review usable, checks every Flags quote against the artifact
// (Quality rule 1), and builds the Cross-Persona Synthesis table from the Flags rows.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import type { TestContext } from 'node:test';

import {
  clean,
  defined,
  fencedBlocks,
  section,
  Skill,
  tableHeader,
  tableWith,
} from '../../../scripts/skill-smoke.ts';
import {
  buildSynthesis,
  gradeFor,
  normalize,
  parseReview,
  parseThemes,
  PERSONAS,
  priority,
  REVIEW_FIELDS,
  synthesisTable,
} from '../scripts/check_flags.ts';
import type { Review } from '../scripts/check_flags.ts';

const SCRIPT = join(import.meta.dirname, '../scripts/check_flags.ts');
const FIXTURES = join(import.meta.dirname, 'fixtures');
const ARTIFACT = join(FIXTURES, 'artifact.md');
const REVIEWS = ['em', 'pm', 'vp'].map((id) => join(FIXTURES, 'reviews', `${id}.md`));
const SKILL = new Skill(import.meta.filename);
const REFERENCE = SKILL.read('references/tpm_critique_references.md');
const EXIT_PROBLEM = 3;
const EXIT_INPUT = 2;

const artifact = (): string => readFileSync(ARTIFACT, 'utf8');
const review = (id: string): Review =>
  parseReview(id, readFileSync(join(FIXTURES, 'reviews', `${id}.md`), 'utf8'), artifact());

function run(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function scratch(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'critique-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

describe('reviews', () => {
  test('a full review is usable and its flags are read in order', () => {
    const em = review('em');
    assert.deepEqual(em.problems, []);
    assert.equal(em.score, 78);
    assert.equal(em.grade, 'C+');
    assert.deepEqual(
      em.flags.map((f) => [f.id, f.severity, f.theme]),
      [
        ['em-1', 'material', 'Vague progress claim'],
        ['em-2', 'material', 'Unowned dependency'],
      ]
    );
  });

  test('a quote matches across curly quotes, case and spacing, and an invented one does not', () => {
    assert.equal(review('em').flags[0]?.found, true);
    const vp = review('vp');
    assert.deepEqual(
      vp.flags.map((f) => f.found),
      [true, false]
    );
    assert.equal(normalize('  “Mostly   DONE” — *now*'), '"mostly done" - now');
  });

  test('a review without a Flags table is unusable', () => {
    assert.deepEqual(review('pm').problems, ['no Flags table']);
  });

  test('missing fields, a bad severity and a wrong heading are each named', () => {
    const text = [
      '## Product Manager Review',
      '**Overall Rating:** 90/100 — A-',
      '## Flags',
      '| Theme | Severity | Quote |',
      '| --- | --- | --- |',
      '| Scope | severe | "Finish the remaining tenant waves" |',
    ].join('\n');
    const bad = parseReview('ux', text, artifact());
    assert.ok(bad.problems.includes('no "## UX Designer Review" heading'));
    assert.ok(bad.problems.includes("missing **What's Working:**"));
    assert.ok(bad.problems.some((p) => p.includes('severity is "severe"')));
  });

  test('a grade that does not match the scale is reported', () => {
    const text = readFileSync(REVIEWS[0] ?? '', 'utf8').replace('78/100 — C+', '78/100 — B');
    const em = parseReview('em', text, artifact());
    assert.equal(em.gradeMismatch, true);
    assert.ok(em.warnings.some((w) => w.includes('the scale gives C+')));
  });

  test('a file not named for a persona id is bad input', () => {
    assert.throws(() => parseReview('cto', '', ''), /em, pm, ux, vp or tpm/);
  });
});

describe('synthesis', () => {
  test('priority follows the derivation rules', () => {
    const none = { EM: '✅', PM: '✅', UX: '✅', VP: '✅', TPM: '✅' };
    assert.equal(priority({ ...none, EM: '🔴', PM: '🔴' }), 'High');
    assert.equal(priority({ ...none, VP: '🔴' }), 'High');
    assert.equal(priority({ ...none, EM: '🔴' }), 'Med');
    assert.equal(priority({ ...none, UX: '🟡', PM: '🟡' }), 'Med');
    assert.equal(priority({ ...none, UX: '🟡' }), 'Low');
  });

  test('cells come from severities, missing reviews show a dash, and rows sort by priority', () => {
    const reviews = ['em', 'pm', 'vp'].map(review);
    const { rows, problems } = buildSynthesis(
      reviews,
      parseThemes('Unclear progress: em-1\nDate risk: em-2, vp-1\n')
    );
    assert.deepEqual(problems, []);
    assert.deepEqual(
      rows.map((r) => [r.theme, r.cells, r.priority]),
      [
        ['Date risk', { EM: '🔴', PM: '—', UX: '—', VP: '🟡', TPM: '—' }, 'Med'],
        ['Unclear progress', { EM: '🔴', PM: '—', UX: '—', VP: '✅', TPM: '—' }, 'Med'],
      ]
    );
    const table = synthesisTable(rows, reviews);
    assert.ok(table.includes('| Theme | EM | PM | UX | VP | TPM | Priority |'));
    assert.ok(
      table.includes('Not completed: Product Manager, UX Designer, Technical Program Manager.')
    );
    assert.ok(table.includes('Left out, quote not in the artifact: vp-2.'));
  });

  test('a flag left out, used twice, or not found is a grouping problem', () => {
    const reviews = ['em', 'vp'].map(review);
    const { problems } = buildSynthesis(reviews, parseThemes('A: em-1, vp-2\nB: em-1'));
    assert.ok(problems.includes('theme "A": vp-2 is not a found flag of a usable review'));
    assert.ok(problems.includes('em-1 is in both "A" and "B"'));
    assert.ok(problems.includes('em-2 is in no theme'));
    assert.ok(problems.includes('vp-1 is in no theme'));
  });

  test('a themes line without ids is bad input', () => {
    assert.throws(() => parseThemes('Just a theme'), /Theme name: em-1, pm-2/);
  });
});

describe('command line', () => {
  test('prints one line per review and per flag, and exits 3 on a problem', () => {
    const { status, stdout } = run(['--artifact', ARTIFACT, ...REVIEWS]);
    assert.equal(status, EXIT_PROBLEM);
    const lines = stdout.trim().split('\n');
    assert.equal(lines[0], 'em ok: Engineering Manager 78/100 — C+, 2 flags');
    assert.equal(lines[1], 'pm unusable: no Flags table');
    assert.ok(
      lines.includes('vp-2 minor | Invented claim | "billing is already done" | NOT FOUND')
    );
    assert.ok(lines.includes('vp-1 minor | Buried date risk | "GA by end of Q3" | found'));
  });

  test('exits 0 when every review is usable and every quote found', () => {
    assert.equal(run(['--artifact', ARTIFACT, REVIEWS[0] ?? '']).status, 0);
  });

  test('with themes it prints the synthesis table', (t) => {
    const themes = join(scratch(t), 'themes.txt');
    writeFileSync(themes, 'Vague progress: em-1\nDate risk: em-2, vp-1\n');
    const { stdout } = run(['--artifact', ARTIFACT, '--themes', themes, ...REVIEWS]);
    assert.ok(stdout.includes('## Cross-Persona Synthesis'));
    assert.ok(stdout.includes('| Date risk | 🔴 | — | — | 🟡 | — | Med |'));
    assert.ok(stdout.includes('warning: 2 themes; aim for 4 to 8'));
  });

  test('with themes it exits 0 when the reviews are sound and every flag is grouped', (t) => {
    const themes = join(scratch(t), 'themes.txt');
    writeFileSync(themes, 'Everything: em-1, em-2\n');
    const { status, stdout } = run(['--artifact', ARTIFACT, '--themes', themes, REVIEWS[0] ?? '']);
    assert.equal(status, 0, stdout);
  });

  test('with themes it still exits 3 for a quote not in the artifact', (t) => {
    const dir = scratch(t);
    const bad = join(dir, 'em.md');
    writeFileSync(
      bad,
      readFileSync(REVIEWS[0] ?? '', 'utf8').replace(
        'assumes the billing team finishes its schema change',
        'a sentence the artifact never says'
      )
    );
    const themes = join(dir, 'themes.txt');
    writeFileSync(themes, 'Vague progress: em-1\n');
    const { status, stdout } = run(['--artifact', ARTIFACT, '--themes', themes, bad]);
    assert.equal(status, EXIT_PROBLEM);
    assert.ok(stdout.includes('NOT FOUND'));
    assert.ok(!stdout.includes('problem:'), 'the themes grouping itself is clean');
  });

  test('the docs stop the themes loop on problem lines, not on the exit code', () => {
    const synthesis = section({ text: REFERENCE, title: 'Cross-Persona Synthesis Format' });
    assert.ok(synthesis.includes('with no `problem:` line, the table is final'));
    assert.ok(SKILL.read().includes('until it prints no `problem:` line'));
    assert.ok(SKILL.read().includes('exit 3 with no `problem:` line is expected'));
  });

  test('with themes it still exits 3 for an unusable review', (t) => {
    const themes = join(scratch(t), 'themes.txt');
    writeFileSync(themes, 'Everything: em-1, em-2\n');
    const { status, stdout } = run([
      '--artifact',
      ARTIFACT,
      '--themes',
      themes,
      REVIEWS[0] ?? '',
      REVIEWS[1] ?? '',
    ]);
    assert.equal(status, EXIT_PROBLEM);
    assert.ok(stdout.includes('pm unusable'));
  });

  test('bad arguments exit 2 with the usage line', () => {
    const { status, stderr } = run([REVIEWS[0] ?? '']);
    assert.equal(status, EXIT_INPUT);
    assert.match(stderr, /usage: node scripts\/check_flags\.ts/);
  });
});

describe('the script agrees with the reference files', () => {
  test('persona ids, names and prompt files match the work folder table', () => {
    const rows = tableWith(
      section({ text: REFERENCE, title: 'Work folder' }),
      'Persona',
      '<id>',
      'Prompt file'
    );
    assert.deepEqual(
      rows.map((r) => [clean(r['Persona'] ?? ''), clean(r['<id>'] ?? '')]),
      PERSONAS.map((p) => [p.name, p.id])
    );
    for (const row of rows) {
      assert.ok(SKILL.read(`references/${clean(row['Prompt file'] ?? '')}`));
    }
  });

  test('every persona prompt asks for the fields and the Flags table the script reads', () => {
    for (const persona of PERSONAS) {
      const file = defined(
        tableWith(
          section({ text: REFERENCE, title: 'Work folder' }),
          'Persona',
          'Prompt file'
        ).find((r) => clean(r['Persona'] ?? '') === persona.name)
      );
      const prompt =
        fencedBlocks(SKILL.read(`references/${clean(file['Prompt file'] ?? '')}`))[0] ?? '';
      for (const field of REVIEW_FIELDS)
        assert.ok(prompt.includes(field), `${persona.id}: ${field}`);
      assert.ok(prompt.includes(`## ${persona.name} Review`), persona.id);
      assert.deepEqual(tableHeader(prompt.slice(prompt.indexOf('## Flags')), 'Theme'), [
        'Theme',
        'Severity',
        'Quote',
      ]);
      assert.ok(prompt.includes('material'), persona.id);
      assert.ok(prompt.includes('3 to 20'), persona.id);
    }
  });

  test('the grade floors match the rating scale table', () => {
    const rows = tableWith(section({ text: REFERENCE, title: 'Rating Scale' }), 'Score', 'Letter');
    for (const row of rows) {
      const low = clean(row['Score'] ?? '').includes('or below')
        ? 0
        : Number(clean(row['Score'] ?? '').split(/[–-]/)[0]);
      assert.equal(gradeFor(low), clean(row['Letter'] ?? ''), row['Score']);
    }
  });

  test('the reference documents the command, the exit codes and the themes file', () => {
    const check = section({ text: REFERENCE, title: 'Flags check' });
    assert.ok(
      check.includes(
        'node <skill-dir>/scripts/check_flags.ts --artifact <artifact path> <work>/reviews/*.md'
      )
    );
    assert.ok(check.includes('`3` a review unusable, a quote not found or a grade mismatch'));
    const synthesis = section({ text: REFERENCE, title: 'Cross-Persona Synthesis Format' });
    assert.ok(synthesis.includes('--themes <work>/themes.txt'));
    assert.ok(synthesis.includes('`Timeline credibility: em-1, pm-2, vp-1`'));
  });
});
