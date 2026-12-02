/**
 * Tests for the tpm-initiative-review-deck skill. `registerPackageSmoke` checks the package; add a `describe` block
 * for each table, formula, template, and rule this skill defines, so a doc edit that breaks one
 * fails here (see skills/tpm-raid-log/tests/skill.test.ts for the pattern).
 */

import { registerPackageSmoke, Skill } from './skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);

registerPackageSmoke(SKILL);
