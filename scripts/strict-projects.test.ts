import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { hasFields, isArrayOf, isBoolean, isString, optional, parseJson } from './test-json.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

interface Tsconfig {
  extends?: string | string[];
  compilerOptions?: { strict?: boolean };
  include?: string[];
  references?: { path: string }[];
}

const isTsconfig = hasFields<Tsconfig>({
  extends: optional(
    (value): value is string | string[] => isString(value) || isArrayOf(isString)(value)
  ),
  compilerOptions: optional(hasFields<{ strict?: boolean }>({ strict: optional(isBoolean) })),
  include: optional(isArrayOf(isString)),
  references: optional(isArrayOf(hasFields<{ path: string }>({ path: isString }))),
});

/** tsconfig files are JSON with comments; strip line comments outside strings. */
function readTsconfig(rel: string): Tsconfig {
  const text = readFileSync(join(root, rel), 'utf8');
  const withoutComments = text.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*/g, (_match, str?: string) =>
    str === undefined ? '' : str
  );
  return parseJson(withoutComments, isTsconfig, rel);
}

function projectFile(fromConfig: string, path: string): string {
  const target = normalize(join(dirname(fromConfig), path));
  return target.endsWith('.json') ? target : join(target, 'tsconfig.json');
}

function referencedProjects(config = 'tsconfig.json'): string[] {
  const found: string[] = [];
  for (const ref of readTsconfig(config).references ?? []) {
    const file = relative(root, join(root, projectFile(config, ref.path)));
    found.push(file, ...referencedProjects(file));
  }
  return found;
}

test('every project tsc -b builds sets strict: true in its own tsconfig', () => {
  const projects = referencedProjects();
  assert.ok(projects.length > 0, 'tsconfig.json references no project');
  for (const project of projects) {
    assert.equal(
      readTsconfig(project).compilerOptions?.strict,
      true,
      `${project} must set "strict": true; there is no strict-off list`
    );
  }
});

test('every tsconfig with sources is a project tsc -b builds', () => {
  const projects = new Set(referencedProjects());
  const configs = execFileSync('git', ['ls-files', '--', 'tsconfig*.json', '**/tsconfig*.json'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
  const unbuilt = configs.filter((file) => readTsconfig(file).include && !projects.has(file));
  assert.deepEqual(unbuilt, [], 'add these to the references in tsconfig.json');
});

test('no tsconfig turns strict off', () => {
  const configs = execFileSync('git', ['ls-files', '--', 'tsconfig*.json', '**/tsconfig*.json'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
  for (const file of configs) {
    assert.notEqual(
      readTsconfig(file).compilerOptions?.strict,
      false,
      `${file} sets strict: false`
    );
  }
});
