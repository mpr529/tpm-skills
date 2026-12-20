/**
 * Tests for the tpm-sprint-review-slide skill. `registerPackageSmoke` checks the package; add a `describe` block
 * for each table, formula, template, and rule this skill defines, so a doc edit that breaks one
 * fails here (see skills/tpm-raid-log/tests/skill.test.ts for the pattern).
 */

import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { describe, test } from 'node:test';

import { registerPackageSmoke, section, Skill, tableWith } from '../../../scripts/skill-smoke.ts';
import { isArrayOf, isString, parseJson } from '../../../scripts/test-json.ts';

const SKILL = new Skill(import.meta.filename);

registerPackageSmoke(SKILL);

const instructions = (): string => section({ text: SKILL.read(), title: 'Instructions' });
const flow = (): string => SKILL.read('references/slides_flow.md');
const mainAgent = (): string => section({ text: flow(), title: 'Main agent' });
const brief = (): string => section({ text: flow(), title: 'Sub-agent brief' });

test('SKILL.md links the sample slide.json it ships as an asset', () => {
  assert.ok(existsSync(SKILL.path('assets/example_slide.json')));
  assert.ok(SKILL.read().includes('[assets/example_slide.json](assets/example_slide.json)'));
});

describe('the files the docs name exist and are listed', () => {
  test('the Available Scripts table names every script in scripts/', () => {
    const table = section({ text: SKILL.read(), title: 'Available Scripts' });
    const shipped = readdirSync(SKILL.path('scripts')).filter((file) => file.endsWith('.ts'));
    assert.ok(shipped.length > 0);
    for (const file of shipped) {
      assert.ok(
        table.includes(`scripts/${file}`),
        `Available Scripts does not name scripts/${file}`
      );
    }
  });

  test('every team preset has a File label, with no slash in it', () => {
    const rows = tableWith(SKILL.read('references/team_projects.md'), 'Team', 'File label');
    assert.ok(rows.length > 0);
    for (const row of rows) {
      const label = row['File label'] ?? '';
      assert.ok(label && !label.includes('/'), `${row['Team'] ?? '?'} has File label "${label}"`);
    }
  });
});

describe('ticket counts come from sprint_tools.ts, never a hand tally', () => {
  test('Step 3 saves every page unchanged and runs summarize', () => {
    const text = instructions();
    assert.match(text, /Save every page unchanged to a file/);
    assert.match(text, /node \$SK\/scripts\/sprint_tools\.ts summarize <page files…>/);
    assert.match(text, /Never tally tickets by hand/);
    const detail = section({
      text: SKILL.read('references/step_details.md'),
      title: "Step 3: Pull the sprint's work",
    });
    assert.match(detail, /when a page came back inline, write it to a file unchanged/);
  });

  test('the quality rules tie done / total to the summarize counts', () => {
    assert.match(
      section({ text: SKILL.read(), title: 'Quality rules' }),
      /matches the counts `sprint_tools\.ts summarize` printed in Step 3; none was tallied by hand/
    );
  });
});

describe('Slides flow: one sub-agent sends and checks the slide', () => {
  test('one sub-agent, named for both hosts, with a main-agent fallback', () => {
    const text = mainAgent();
    assert.match(
      text,
      /Start one sub-agent \(Claude Code: the Agent tool, general-purpose; Cursor: the Task tool\)/
    );
    assert.match(text, /Where the host cannot start a sub-agent, follow the brief yourself/);
    assert.match(text, /do not open the batch file yourself/);
  });

  test('redo rules: at most two attempts, copy mistakes deleted and resent', () => {
    const text = mainAgent();
    assert.match(text, /at most two attempts/);
    assert.match(text, /a copy mistake\): delete the slide/);
    assert.match(text, /fix `slide\.json`, rebuild with `slides_requests\.ts`/);
  });

  test('the brief runs verify_slide.ts and answers in one line', () => {
    const text = brief();
    assert.match(text, /Your slide: `1 sprint01 <WORK>\/slides\/batch-01\.json`/);
    assert.match(
      text,
      /node <skill-dir>\/scripts\/verify_slide\.ts --batch <batch file> --page <page file>/
    );
    assert.match(text, /Answer with one line per slide and nothing else/);
  });

  test('the read_slide_page mask holds every field verify_slide.ts compares', () => {
    const mask = /`fields` `(\[[^`]*\])`/.exec(brief())?.[1];
    assert.ok(mask, 'the brief names a field mask');
    const fields = parseJson(mask, isArrayOf(isString), 'field mask');
    for (const needed of [
      'objectId',
      'pageElements.objectId',
      'pageElements.shape.text.textElements.textRun.content',
      'pageElements.shape.text.textElements.textRun.style.fontFamily',
    ]) {
      assert.ok(fields.includes(needed), needed);
    }
  });
});
