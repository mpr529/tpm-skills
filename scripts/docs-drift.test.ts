/**
 * Doc drift checks: facts in the Markdown that code or the file tree can disprove.
 *
 * To silence one line, add `<!-- docs-drift-ignore: reason -->` to it. To exempt a whole case,
 * add it to the matching allowlist below with a reason. Helpers live in `scripts/docs-lib.ts`.
 */
import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import test from 'node:test';

import { parse } from 'yaml';

import {
  extractLinks,
  headingSlugs,
  packageScripts,
  parsePipeTable,
  pnpmRunRefs,
  repoRoot as root,
} from './docs-lib.ts';

const read = (file: string): string => readFileSync(join(root, file), 'utf8');

/** Collect every failure before asserting, so one run lists all of them. */
function assertNoProblems(problems: string[], hint: string): void {
  assert.deepEqual(problems, [], `${problems.length} problem(s). ${hint}\n${problems.join('\n')}`);
}

// ---------------------------------------------------------------------------
// Skill tables print compact. Padded Markdown tables read as whitespace padding
// to SkillSpector (`P9`, `MP2`), the opposite of what most repos want.
// ---------------------------------------------------------------------------

const PADDED_CELL = /[^\s|] {2,}\|/;
const PADDED_RULE = /^\|\s*:?-{4,}/;

test('oxfmt prints skill tables compact', () => {
  const config = JSON.parse(read('.oxfmtrc.jsonc')) as {
    overrides: Array<{ files: string[]; options: unknown }>;
  };
  const override = config.overrides.find((entry) => entry.files.includes('skills/**/*.md'));
  assert.ok(override, '.oxfmtrc.jsonc has a skills/**/*.md override');
  assert.deepEqual(override.options, { proseWrap: 'never', printWidth: 1 });
});

test('no skill markdown has a padded table', () => {
  const files = globSync('skills/**/*.md', { cwd: root })
    .filter((file) => !file.split('/').includes('vendor'))
    .sort();
  assert.ok(files.length > 0);
  const found: string[] = [];
  for (const file of files) {
    let fenced = false;
    read(file)
      .split('\n')
      .forEach((line, index) => {
        if (/^\s*(```|~~~)/.test(line)) {
          fenced = !fenced;
          return;
        }
        if (fenced || !line.startsWith('|')) return;
        if (PADDED_CELL.test(line) || PADDED_RULE.test(line)) found.push(`${file}:${index + 1}`);
      });
  }
  assert.deepEqual(
    found.slice(0, 10),
    [],
    'padded table rows; run `pnpm run format` (Oxfmt prints skill tables compact)'
  );
});

// ---------------------------------------------------------------------------
// The top-level docs: links, anchors and pnpm scripts resolve
// ---------------------------------------------------------------------------

const TOP_LEVEL_DOCS = [
  'AGENTS.md',
  'CONTRIBUTING.md',
  'REVIEW.md',
  'README.md',
  'SECURITY.md',
  '.cursor/BUGBOT.md',
  '.github/workflows/README.md',
  ...readdirSync(join(root, 'automations'))
    .map((name) => `automations/${name}/README.md`)
    .filter((file) => existsSync(join(root, file)))
    .sort(),
];

test('relative links and #anchors in the top-level docs resolve', () => {
  const problems: string[] = [];
  for (const doc of TOP_LEVEL_DOCS) {
    for (const target of extractLinks(read(doc))) {
      const [pathPart = '', fragment = ''] = target.split('#');
      const path = decodeURIComponent(pathPart.split('?')[0] ?? '');
      const file = path ? normalize(join(dirname(doc), path)) : doc;
      if (path && !existsSync(join(root, file))) {
        problems.push(`${doc} links ${target}, which does not exist`);
        continue;
      }
      if (fragment && file.endsWith('.md') && !/^L\d+/.test(fragment)) {
        if (!headingSlugs(read(file)).has(fragment)) {
          problems.push(`${doc} links ${target}, but ${file} has no #${fragment} heading`);
        }
      }
    }
  }
  assertNoProblems(problems, 'Fix the path or heading anchor.');
});

/** `pnpm run` scripts the docs name that belong to another repo, with the reason. */
const OTHER_REPO_SCRIPTS = new Map([
  ['fetch:vendored', 'Workiva/ai-marketplace script that checks / marketplace-sync does not run'],
]);

test('pnpm run <script> in the top-level docs names a real package.json script', () => {
  const scripts = packageScripts();
  const problems = TOP_LEVEL_DOCS.flatMap((doc) =>
    pnpmRunRefs(read(doc))
      .filter((script) => !scripts.has(script) && !OTHER_REPO_SCRIPTS.has(script))
      .map((script) => `${doc}: no "${script}" script in package.json`)
  );
  assertNoProblems(problems, 'Rename the command to the current script.');
});

// ---------------------------------------------------------------------------
// .github/workflows/README.md has a row for every PR job
// ---------------------------------------------------------------------------

test('.github/workflows/README.md lists every job in ci.yml and jira.yml', () => {
  const rows = parsePipeTable(read('.github/workflows/README.md'));
  const listed = new Set(rows.map((row) => `${row['Workflow']} ${row['Job id']}`));
  const problems: string[] = [];
  for (const workflow of ['ci.yml', 'jira.yml']) {
    const doc = parse(read(`.github/workflows/${workflow}`)) as { jobs: Record<string, unknown> };
    for (const jobId of Object.keys(doc.jobs)) {
      if (!listed.has(`\`${workflow}\` \`${jobId}\``)) {
        problems.push(`${workflow} job ${jobId} has no row`);
      }
    }
  }
  assertNoProblems(
    problems,
    'Add a row to .github/workflows/README.md: job id, check name, effect.'
  );
});
