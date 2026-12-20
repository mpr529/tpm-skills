/**
 * Tests for the tpm-highlights-video skill. `registerPackageSmoke` checks the package; the blocks
 * below pin the step detail that SKILL.md points to in references/, so moving or dropping a rule
 * fails here (see skills/tpm-raid-log/tests/skill.test.ts for the pattern).
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { registerPackageSmoke, section, Skill } from '../../../scripts/skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const BODY = SKILL.read();
const TOOLCHAIN = SKILL.read('references/toolchain_setup.md');
const INTERVIEW = SKILL.read('references/clip_interview.md');
const RENDER = SKILL.read('references/render_review.md');

function step(name: string): string {
  return section({
    text: section({ text: BODY, title: 'Task 1' }),
    title: `Step ${name}`,
    level: 3,
  });
}

registerPackageSmoke(SKILL);

describe('step detail lives in the reference each step names', () => {
  test('step 1 points to the toolchain setup, which keeps the install gate', () => {
    assert.ok(step('1').includes('`references/toolchain_setup.md`'));
    assert.ok(step('1').includes('only after an explicit yes'));
    for (const phrase of [
      'assemble.ts --install --dry-run',
      'Run the installer only after an explicit yes',
      '--accept-package-agreements',
      'never runs anything with administrator rights',
      '`--npm-registry https://registry.npmjs.org` to **every** assembler command',
      'An integrity mismatch (`EINTEGRITY`) is not a login problem',
    ]) {
      assert.ok(TOOLCHAIN.includes(phrase), phrase);
    }
  });

  test('step 2 points to the interview, which asks every reel and clip question', () => {
    assert.ok(step('2').includes('`references/clip_interview.md`'));
    assert.ok(step('2').includes('Do not move to the next clip until it has a named creator'));
    const reel = section({ text: INTERVIEW, title: 'Reel questions' });
    for (const phrase of [
      'reel be called',
      'Light or dark theme?',
      'lower-third callouts',
      'music bed',
    ]) {
      assert.ok(reel.includes(phrase), phrase);
    }
    assert.ok(INTERVIEW.includes('a pill holds **30 characters**'));
    assert.ok(
      section({ text: INTERVIEW, title: 'Output location' }).includes(
        '`--output-dir` and `--output-name`'
      )
    );
  });

  test('steps 3 to 7 point to the render reference, which keeps the review and report rules', () => {
    for (const name of ['3', '5', '7'])
      assert.ok(step(name).includes('`references/render_review.md`'), name);
    assert.ok(step('5').includes('**Open and look at every snapshot**'));
    for (const phrase of [
      'Use absolute paths to clips inside the folder that holds `manifest.json`',
      'never invent a name or write "Unknown"',
      '**Open and look at every snapshot.**',
      'never edit the generated HTML',
      '**last line of stdout**',
      'every `warning:` line the assembler printed',
      'open it only after the user says yes',
    ]) {
      assert.ok(RENDER.includes(phrase), phrase);
    }
  });
});
