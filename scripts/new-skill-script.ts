#!/usr/bin/env node
/**
 * Add a TypeScript script and its starter test to an existing skill.
 *
 *   pnpm run new:skill-script -- <skill> <script>
 *
 * Writes skills/<skill>/scripts/<script>.ts and skills/<skill>/tests/<script>.test.ts. For a skill's
 * first script it also writes scripts/package.json and scripts/tsconfig.json and adds the project to
 * the root tsconfig.json, the shape AGENTS.md "Executable skills" describes.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL_RE = /^[a-z0-9-]{1,64}$/;
const SCRIPT_RE = /^[a-z][a-z0-9_]*$/;
const SKILL_REFERENCE_RE = /^skills\/[^/]+\/scripts$/;

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

function fail(message: string): never {
  console.error(`new:skill-script: ${message}`);
  process.exit(1);
}

interface Reference {
  path: string;
}

function isReferenceList(value: unknown): value is Reference[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item: unknown) =>
        typeof item === 'object' && item !== null && 'path' in item && typeof item.path === 'string'
    )
  );
}

/** Root tsconfig.json text with `skills/<skill>/scripts` added among the skill projects, in order. */
function withReference(text: string, path: string): string {
  const config: unknown = JSON.parse(text);
  if (typeof config !== 'object' || config === null || !('references' in config)) {
    fail('tsconfig.json has no references list');
  }
  const references = config.references;
  if (!isReferenceList(references)) fail('tsconfig.json references are not { path } entries');
  if (references.some((ref) => ref.path === path)) return text;
  const after = references.findIndex((ref) => SKILL_REFERENCE_RE.test(ref.path) && ref.path > path);
  references.splice(after === -1 ? references.length : after, 0, { path });
  return `${JSON.stringify(config, null, 2)}\n`;
}

function scriptStub(script: string): string {
  return `#!/usr/bin/env node
/**
 * TODO: what ${script}.ts checks or builds, and which SKILL.md step runs it.
 *
 *   ${script}.ts <input file>
 *
 * Exit codes: 0 done; 2 bad input.
 */
import { readFileSync } from 'node:fs';

const USAGE = 'usage: node scripts/${script}.ts <input file>';
export const EXIT_OK = 0;
export const EXIT_INPUT = 2;

export function main(argv: string[]): number {
  const [input] = argv;
  if (input === undefined) {
    console.error(\`${script}: \${USAGE}\`);
    return EXIT_INPUT;
  }
  console.log(readFileSync(input, 'utf8').length);
  return EXIT_OK;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
`;
}

function testStub(script: string): string {
  return `import assert from 'node:assert/strict';
import { test } from 'node:test';

import { EXIT_INPUT, main } from '../scripts/${script}.ts';

test('${script}.ts with no input exits with the input error', () => {
  assert.equal(main([]), EXIT_INPUT);
});
`;
}

const [skill, rawScript] = process.argv.slice(2).filter((arg) => arg !== '--');
const script = rawScript?.replace(/\.ts$/, '');
if (!skill || !script || !SKILL_RE.test(skill) || !SCRIPT_RE.test(script)) {
  fail(
    'usage: pnpm run new:skill-script -- <skill> <script>  (script: lowercase snake_case, as in check_raid)'
  );
}
const skillDir = join(repoRoot, 'skills', skill);
if (!existsSync(join(skillDir, 'SKILL.md'))) fail(`skills/${skill}/SKILL.md does not exist`);
const scriptsDir = join(skillDir, 'scripts');
const scriptPath = join(scriptsDir, `${script}.ts`);
const testPath = join(skillDir, 'tests', `${script}.test.ts`);
for (const path of [scriptPath, testPath]) {
  if (existsSync(path)) fail(`${path.slice(repoRoot.length + 1)} already exists`);
}

const written: string[] = [];
const write = (path: string, text: string): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, 'utf8');
  written.push(path.slice(repoRoot.length + 1));
};

const firstScript = !existsSync(join(scriptsDir, 'package.json'));
if (firstScript) {
  write(join(scriptsDir, 'package.json'), `${JSON.stringify({ type: 'module' }, null, 2)}\n`);
}
if (!existsSync(join(scriptsDir, 'tsconfig.json'))) {
  write(
    join(scriptsDir, 'tsconfig.json'),
    `{
  "extends": "../../../tsconfig.node.json",
  "compilerOptions": { "strict": true, "outDir": "../../../node_modules/.cache/tsc/${skill}" },
  "include": ["*.ts"]
}
`
  );
}
const rootTsconfig = join(repoRoot, 'tsconfig.json');
const before = readFileSync(rootTsconfig, 'utf8');
const after = withReference(before, `skills/${skill}/scripts`);
if (after !== before) write(rootTsconfig, after);
write(scriptPath, scriptStub(script));
write(testPath, testStub(script));

const engines: unknown = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
const node =
  typeof engines === 'object' && engines !== null && 'engines' in engines
    ? JSON.stringify(engines.engines).match(/\^(\d+)\./)?.[1]
    : undefined;
process.stdout.write(`Wrote ${written.join(', ')}.\n`);
process.stdout.write(
  [
    'Next:',
    `- replace the TODO in scripts/${script}.ts and test what it really does`,
    `- add these rows to the \`## Available Scripts\` table (\`| Script | Purpose |\`) in skills/${skill}/SKILL.md:`,
    `    | [\`scripts/${script}.ts\`](scripts/${script}.ts) | TODO: what it checks or builds |`,
    ...(firstScript
      ? [
          '    | `scripts/package.json`, `scripts/tsconfig.json` | Module marker and strict TypeScript settings |',
        ]
      : []),
    `- say "Node ${node ?? '<engines.node major>'} or newer" under \`## Prerequisites\` in SKILL.md`,
    `- run \`pnpm run bump:skill -- ${skill} minor "<changes>"\`, \`pnpm run test:skills\`, and \`pnpm run typecheck\``,
    '',
  ].join('\n')
);
