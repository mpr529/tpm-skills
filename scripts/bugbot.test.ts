import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { markdownSection, parsePipeTable, repoRoot as root } from './docs-lib.ts';

const bugbot = readFileSync(join(root, '.cursor/BUGBOT.md'), 'utf8');

/** Bugbot truncates each rules file at 30,000 characters (cursor.com/docs/bugbot). */
const BUGBOT_RULE_LIMIT = 30_000;

test('.cursor/BUGBOT.md fits in one Bugbot rule', () => {
  assert.ok(
    bugbot.length <= BUGBOT_RULE_LIMIT,
    `${bugbot.length} characters; Bugbot truncates past ${BUGBOT_RULE_LIMIT}`
  );
});

test('.cursor/BUGBOT.md lists every GitHub secret a workflow uses', () => {
  const dir = join(root, '.github/workflows');
  const used = new Set<string>();
  for (const file of readdirSync(dir).filter((name) => /\.ya?ml$/.test(name))) {
    for (const [, name = ''] of readFileSync(join(dir, file), 'utf8').matchAll(
      /secrets\.([A-Z0-9_]+)/g
    )) {
      used.add(name);
    }
  }
  const inventory = markdownSection(bugbot, 'Secret inventory');
  const missing = [...used].filter((name) => !inventory.includes(`\`${name}\``)).sort();
  assert.deepEqual(missing, [], 'add these to "Secret inventory" in .cursor/BUGBOT.md');
});

test('.cursor/BUGBOT.md has a "Do not flag" table', () => {
  const spans = parsePipeTable(markdownSection(bugbot, 'Do not flag')).flatMap((row) =>
    [...(Object.values(row)[0] ?? '').matchAll(/`([^`]+)`/g)].map(([, span = '']) => span)
  );
  assert.ok(spans.length > 0, '.cursor/BUGBOT.md has a "Do not flag" table');
});

test('.cursor/BUGBOT.md keeps the log and workflow-secret rules', () => {
  for (const phrase of [
    'sensitive data in logs',
    'describe_request_error',
    'toJSON(secrets)',
    'Authorization',
  ]) {
    assert.ok(bugbot.includes(phrase), `.cursor/BUGBOT.md is missing ${phrase}`);
  }
});
