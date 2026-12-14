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
  lineIgnored,
  markdownSection,
  packageScripts,
  parsePipeTable,
  pnpmRunRefs,
  repoRoot as root,
} from './docs-lib.ts';
import { hasFields, isArrayOf, isString, isUnknown, parseJson } from './test-json.ts';

const read = (file: string): string => readFileSync(join(root, file), 'utf8');

/** Collect every failure before asserting, so one run lists all of them. */
function assertNoProblems(problems: string[], hint: string): void {
  assert.deepEqual(problems, [], `${problems.length} problem(s). ${hint}\n${problems.join('\n')}`);
}

// ---------------------------------------------------------------------------
// Skill and AGENTS.md tables print compact. Padded Markdown tables read as whitespace padding
// to SkillSpector (`P9`, `MP2`), the opposite of what most repos want.
// ---------------------------------------------------------------------------

const PADDED_CELL = /[^\s|] {2,}\|/;
const PADDED_RULE = /^\|\s*:?-{4,}/;

test('oxfmt prints skill tables compact', () => {
  const config = parseJson(
    read('.oxfmtrc.jsonc'),
    hasFields<{ overrides: { files: string[]; options: unknown }[] }>({
      overrides: isArrayOf(
        hasFields<{ files: string[]; options: unknown }>({
          files: isArrayOf(isString),
          options: isUnknown,
        })
      ),
    }),
    '.oxfmtrc.jsonc'
  );
  const override = config.overrides.find((entry) => entry.files.includes('skills/**/*.md'));
  assert.ok(override, '.oxfmtrc.jsonc has a skills/**/*.md override');
  assert.deepEqual(override.options, { proseWrap: 'never', printWidth: 1 });
});

test('no skill markdown or AGENTS.md has a padded table', () => {
  const files = globSync('skills/**/*.md', { cwd: root })
    .filter((file) => !file.split('/').includes('vendor'))
    .sort();
  files.push('AGENTS.md');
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

// ---------------------------------------------------------------------------
// A skill whose scripts are TypeScript states the Node it needs as the `engines.node` major
// ("Node 26 or newer") and names only scripts it ships. A skill not converted yet keeps its old
// wording; it is listed here with the migration phase that converts it and leaves the list then.
// The changelog is history, so it is skipped.
// ---------------------------------------------------------------------------

const NODE_FLOOR_PENDING: ReadonlyMap<string, string> = new Map([]);
const SCRIPT_CODE = /\.(?:js|mjs|ts|mts|py)$/;

/** Skill Markdown a reader acts on: no changelog, no ignored lines. */
function currentSkillText(markdown: string): string {
  const lines: string[] = [];
  let skipping = false;
  for (const line of markdown.split('\n')) {
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (heading) skipping = /changelog/i.test(heading[1] ?? '');
    if (!skipping && !lineIgnored(line)) lines.push(line);
  }
  return lines.join('\n');
}

test('every skill with TypeScript scripts states the engines.node floor', () => {
  const pkg = parseJson(
    read('package.json'),
    hasFields<{ engines: { node: string } }>({
      engines: hasFields<{ node: string }>({ node: isString }),
    }),
    'package.json'
  );
  const major = pkg.engines.node.match(/^\^(\d+)\.0\.0$/)?.[1];
  assert.ok(major, `engines.node ${pkg.engines.node} is not ^N.0.0`);
  const floor = `Node ${major} or newer`;
  const problems: string[] = [];
  const withScripts = readdirSync(join(root, 'skills')).filter((skill) =>
    existsSync(join(root, 'skills', skill, 'scripts'))
  );
  for (const skill of [...NODE_FLOOR_PENDING.keys()]) {
    if (!withScripts.includes(skill)) problems.push(`${skill} is pending but ships no scripts/`);
  }
  for (const skill of withScripts.sort()) {
    const scripts = readdirSync(join(root, 'skills', skill, 'scripts'));
    const untyped = scripts.filter((name) => SCRIPT_CODE.test(name) && !name.endsWith('.ts'));
    const phase = NODE_FLOOR_PENDING.get(skill);
    if (phase) {
      if (untyped.length === 0) problems.push(`${skill} is converted; drop it from pending`);
      continue;
    }
    for (const name of untyped) problems.push(`${skill}: scripts/${name} is not TypeScript`);
    const docs = globSync(`skills/${skill}/{SKILL,process-reference}.md`, { cwd: root });
    const refs = globSync(`skills/${skill}/references/**/*.md`, { cwd: root });
    for (const file of [...docs, ...refs].sort()) {
      const text = currentSkillText(read(file));
      if (docs.includes(file) && !text.includes(floor)) problems.push(`${file}: no "${floor}"`);
      for (const [mention] of text.matchAll(/\bNode(?:\.js)?\s+\d+(?:\+| or newer)?/g)) {
        if (mention !== floor) problems.push(`${file}: "${mention}" is not "${floor}"`);
      }
      if (/\.nvmrc|\bpython3?\b/i.test(text)) problems.push(`${file}: names .nvmrc or Python`);
      for (const [name = ''] of text.matchAll(/[\w.-]+\.(?:mjs|mts|js|ts|py)\b/g)) {
        if (/(?:^|\.)test\.\w+$/.test(name) || name === 'Node.js') continue;
        const reference = globSync(`skills/${skill}/references/**/${name}`, { cwd: root });
        const vendored = globSync(`skills/${skill}/vendor/${name}`, { cwd: root });
        if (!scripts.includes(name) && reference.length === 0 && vendored.length === 0) {
          problems.push(`${file}: ${name} is not in scripts/ or references/`);
        }
      }
    }
  }
  assertNoProblems(
    problems,
    `Say "${floor}" in SKILL.md and process-reference.md, name the .ts scripts (or a file under vendor/), or list the skill as pending with its phase.`
  );
});

// ---------------------------------------------------------------------------

const EXECUTABLE_SKILLS_HEADING = 'Executable skills';

function skillsWithScripts(): string[] {
  return readdirSync(join(root, 'skills'))
    .filter((skill) => existsSync(join(root, 'skills', skill, 'scripts')))
    .sort();
}

test('every skill with scripts/ has the shape the AGENTS.md Executable skills section describes', () => {
  const skills = skillsWithScripts();
  assert.ok(skills.length > 0);
  const rootReferences = new Set(
    parseJson(
      read('tsconfig.json'),
      hasFields<{ references: { path: string }[] }>({
        references: isArrayOf(hasFields<{ path: string }>({ path: isString })),
      }),
      'tsconfig.json'
    ).references.map((ref) => ref.path)
  );
  const problems: string[] = [];
  for (const skill of skills) {
    const dir = `skills/${skill}`;
    const scripts = readdirSync(join(root, dir, 'scripts'));
    if (!scripts.some((name) => name.endsWith('.ts')))
      problems.push(`${dir}/scripts/ has no .ts script`);
    const pkgPath = join(root, dir, 'scripts', 'package.json');
    if (
      !existsSync(pkgPath) ||
      JSON.stringify(parseJson(readFileSync(pkgPath, 'utf8'), isUnknown, pkgPath)) !==
        '{"type":"module"}'
    ) {
      problems.push(`${dir}/scripts/package.json must hold only {"type": "module"}`);
    }
    const tsconfigPath = `${dir}/scripts/tsconfig.json`;
    if (existsSync(join(root, tsconfigPath))) {
      const config = parseJson(read(tsconfigPath), isUnknown, tsconfigPath);
      const expected = {
        extends: '../../../tsconfig.node.json',
        compilerOptions: { strict: true, outDir: `../../../node_modules/.cache/tsc/${skill}` },
        include: ['*.ts'],
      };
      if (JSON.stringify(config) !== JSON.stringify(expected)) {
        problems.push(`${tsconfigPath} differs from the shared shape: ${JSON.stringify(expected)}`);
      }
    } else {
      problems.push(`${tsconfigPath} is missing`);
    }
    if (!rootReferences.has(`${dir}/scripts`))
      problems.push(`tsconfig.json does not reference ${dir}/scripts`);
    if (globSync(`${dir}/tests/*.test.ts`, { cwd: root }).length === 0) {
      problems.push(`${dir}/tests/ has no *.test.ts`);
    }
  }
  assertNoProblems(
    problems,
    'Give the skill the shape in AGENTS.md "Executable skills", or update that section.'
  );
});

test('every skills/ path the AGENTS.md Executable skills section names exists', () => {
  const section = markdownSection(read('AGENTS.md'), EXECUTABLE_SKILLS_HEADING);
  assert.ok(section, 'AGENTS.md has no "Executable skills" section');
  const paths = [...section.matchAll(/`(skills\/[^`]+)`/g)]
    .map((match) => match[1] ?? '')
    .filter((path) => !path.includes('*'));
  assert.ok(paths.length > 0);
  const missing = paths.filter((path) => !existsSync(join(root, path)));
  assertNoProblems(missing, 'Fix the path in AGENTS.md "Executable skills".');
});
