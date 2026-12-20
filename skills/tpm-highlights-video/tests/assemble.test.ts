import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';

import { HELP } from '../scripts/cli_args.ts';
import {
  EXIT_INTERNAL,
  EXIT_MANIFEST,
  EXIT_OK,
  EXIT_RENDER,
  EXIT_TOOLCHAIN,
  NODE_MIN_MAJOR,
} from '../scripts/core.ts';
import { SCRIPT_TEXT } from './assemble_fixtures.ts';

describe('skill docs agree with the assembler', () => {
  const skillDir = path.join(import.meta.dirname, '..');
  const doc = (name: string): string => readFileSync(path.join(skillDir, name), 'utf8');

  test('the command-line reference lists every flag the parser accepts', () => {
    const flags = (text: string): string[] =>
      [...new Set([...text.matchAll(/(?<![\w-])--[a-z][a-z-]+/g)].map(([flag]) => flag))].sort();
    const cli = doc('references/assemble_cli.md');
    const block = cli.slice(cli.indexOf('```'), cli.lastIndexOf('```'));
    assert.deepEqual(
      flags(block),
      flags(HELP).filter((flag) => flag !== '--help')
    );
    assert.ok(block.includes('node <path-to-this-skill>/scripts/assemble.ts --manifest PATH'));
  });

  test('step 0 stops below the node floor the assembler enforces', () => {
    const skill = doc('SKILL.md');
    const step0 = skill.slice(skill.indexOf('### Step 0'), skill.indexOf('### Step 1'));
    assert.ok(step0.includes('node -p process.versions.node'));
    assert.ok(step0.includes(`below ${NODE_MIN_MAJOR}, stop here`));
    assert.ok(step0.includes(`nvm install ${NODE_MIN_MAJOR}`));
    assert.ok(step0.includes('winget install --id OpenJS.NodeJS.LTS -e'));
    assert.ok(SCRIPT_TEXT.includes("'OpenJS.NodeJS.LTS'"));
    assert.ok(
      skill.indexOf('### Step 0') < skill.indexOf('node <path-to-this-skill>/scripts/assemble.ts')
    );
  });

  test('every assembler command in the docs runs the typescript entry point with node', () => {
    for (const name of [
      'SKILL.md',
      'references/assemble_cli.md',
      'references/toolchain_setup.md',
      'references/clip_interview.md',
      'references/render_review.md',
    ]) {
      const commands = [...doc(name).matchAll(/^.*scripts\/assemble\.\w+ .*$/gm)].map(
        ([line]) => line
      );
      assert.ok(commands.length > 0, name);
      for (const command of commands) {
        assert.match(
          command,
          /^node <path-to-this-skill>\/scripts\/assemble\.ts /,
          `${name}: ${command}`
        );
      }
    }
  });

  test('the exit-code table matches the codes the assembler returns', () => {
    const skill = doc('SKILL.md');
    const table = skill.slice(skill.indexOf('## Troubleshooting'), skill.indexOf('## Limitations'));
    const codes = [...table.matchAll(/^\| (\d) \| ([^|]+) \|/gm)].map(([, code, meaning]) => [
      Number(code),
      meaning?.trim(),
    ]);
    assert.deepEqual(codes, [
      [EXIT_OK, 'success'],
      [EXIT_INTERNAL, 'unexpected internal error'],
      [EXIT_TOOLCHAIN, 'toolchain unusable'],
      [EXIT_MANIFEST, 'invalid manifest or inputs'],
      [EXIT_RENDER, 'a render step failed'],
    ]);
  });
});
