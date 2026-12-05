import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { markdownSection, parsePipeTable, repoRoot as root } from './docs-lib.ts';

const guide = readFileSync(join(root, 'REVIEW.md'), 'utf8');

/** H2 headings REVIEW.md shares with Workiva/tpm-utility-apps, so reviewers find the same sections in both. */
const REVIEW_HEADINGS = [
  'How to use this file',
  'What matters most',
  'Before you review',
  'Review checklist',
  'Repo-specific gotchas',
  'Do not flag',
  'Reporting findings',
  'Keeping this file current',
  'Related docs',
];

const skillNames = readdirSync(join(root, 'skills'))
  .filter((name) => existsSync(join(root, 'skills', name, 'SKILL.md')))
  .sort();

/** Backticked names in the Skills column of the "Routing clusters" table. */
function routedSkills(): Set<string> {
  const rows = parsePipeTable(markdownSection(guide, 'Routing clusters'));
  return new Set(
    rows.flatMap((row) =>
      [...(row['Skills'] ?? '').matchAll(/`([^`]+)`/g)].map(([, name = '']) => name)
    )
  );
}

test('REVIEW.md keeps the sections it shares with tpm-utility-apps', () => {
  const headings = [...guide.matchAll(/^## (.+?)\s*$/gm)].map(([, heading = '']) => heading);
  assert.deepEqual(
    headings,
    REVIEW_HEADINGS,
    'REVIEW.md sections are shared with tpm-utility-apps'
  );
});

test('REVIEW.md routing clusters name every skill', () => {
  const clusters = markdownSection(guide, 'Routing clusters');
  const missing = skillNames.filter((name) => !clusters.includes(`\`${name}\``));
  assert.deepEqual(missing, [], 'add these to "Routing clusters" in REVIEW.md');
});

test('REVIEW.md routing clusters name only existing skills', () => {
  const named = routedSkills();
  assert.ok(named.size > 0, 'the "Routing clusters" table has a Skills column with skill names');
  const stale = [...named].filter((name) => !skillNames.includes(name)).sort();
  assert.deepEqual(stale, [], 'remove these from "Routing clusters" in REVIEW.md');
});
