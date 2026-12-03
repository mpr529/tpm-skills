/**
 * Tests for the tpm-sprint-review-slide skill. `registerPackageSmoke` checks the package; add a `describe` block
 * for each table, formula, template, and rule this skill defines, so a doc edit that breaks one
 * fails here (see skills/tpm-raid-log/tests/skill.test.ts for the pattern).
 */

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';

import { registerPackageSmoke, Skill } from './skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);

registerPackageSmoke(SKILL);

test('SKILL.md links the sample slide.json it ships as an asset', () => {
  assert.ok(existsSync(SKILL.path('assets/example_slide.json')));
  assert.ok(SKILL.read().includes('[assets/example_slide.json](assets/example_slide.json)'));
});
