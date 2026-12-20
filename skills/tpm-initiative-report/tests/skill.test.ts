/**
 * Tests for the tpm-initiative-report skill. `registerPackageSmoke` checks the package; add a `describe` block
 * for each table, formula, template, and rule this skill defines, so a doc edit that breaks one
 * fails here (see skills/tpm-raid-log/tests/skill.test.ts for the pattern).
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { registerPackageSmoke, section, Skill } from '../../../scripts/skill-smoke.ts';
import { isArrayOf, isString, parseJson } from '../../../scripts/test-json.ts';

const SKILL = new Skill(import.meta.filename);

registerPackageSmoke(SKILL);

const instructions = (): string => section({ text: SKILL.read(), title: 'Instructions' });
const flow = (): string => SKILL.read('references/slides_flow.md');
const mainAgent = (): string => section({ text: flow(), title: 'Main agent' });
const brief = (): string => section({ text: flow(), title: 'Sub-agent brief' });

describe('Jira data reaches the builder through the extract script', () => {
  test('Steps 3 and 4 list the keys, save the result unchanged and run the extractor', () => {
    const text = instructions();
    assert.match(text, /node scripts\/extract_live_data\.ts --list-keys/);
    assert.match(
      text,
      /if it came back inline, write it unchanged to a file\. Never retype Jira data/
    );
    assert.match(
      text,
      /node scripts\/extract_live_data\.ts \[--status-field <id>\] \[--link-type <name>\] --out "\$TPMO_OUTPUT_DIR\/tpmo_live_data\.json" <result files>/
    );
    assert.match(text, /On exit 3, fetch the keys it lists and run again with every result file/);
  });

  test('the quality rules reject a live data file typed by hand', () => {
    assert.match(
      section({ text: SKILL.read(), title: 'Quality rules' }),
      /written by `extract_live_data\.ts` from Jira calls made in this run.*not typed by hand/
    );
  });
});

describe('Slides flow: sub-agents send and check, the main agent keeps a checklist', () => {
  test('one sub-agent per 3 slides, named for both hosts, with a main-agent fallback', () => {
    const text = mainAgent();
    assert.match(text, /groups of 3 in plan order/);
    assert.match(text, /Claude Code: the Agent tool/);
    assert.match(text, /Cursor: the Task tool/);
    assert.match(
      text,
      /Where the host cannot start sub-agents, follow the brief yourself for every slide/
    );
    assert.match(text, /do not open the batch files yourself/);
  });

  test('redo rules: retry transient errors, resend copy mistakes, rebuild wrong batches', () => {
    const text = mainAgent();
    assert.match(text, /at most two attempts per slide/);
    assert.match(text, /looks transient.*Send its group's brief again for those slides only/);
    assert.match(text, /a copy mistake\): delete that slide/);
    assert.match(text, /byte-identical to the sent ones \(`cmp`\)/);
  });

  test('order.json is sent after the batches, then the starting slide is deleted', () => {
    const text = mainAgent();
    const answers = text.indexOf('**Record the answers.**');
    const order = text.indexOf('Send `order.json` as one `update_presentation` call, unchanged');
    const start = text.indexOf('**Delete the starting slides.**');
    assert.ok(answers > 0 && order > answers && start > order, 'step order');
    assert.match(text, /renumbered 0, 1, 2/);
  });

  test('the order is checked after the starting slide is deleted, and reported', () => {
    const text = mainAgent();
    const start = text.indexOf('**Delete the starting slides.**');
    const check = text.indexOf('**Check the order.**');
    const report = text.indexOf('**Report**');
    assert.ok(start > 0 && check > start && report > check, 'step order');
    assert.match(text, /`check_order\.ts` against `plan\.json`, as in "Checking the slide order"/);
    assert.match(text, /and the order check line\./);
    const detail = SKILL.read('references/run_details.md');
    assert.match(detail, /^## Checking the slide order$/m);
    assert.match(
      detail,
      /node <skill-dir>\/scripts\/check_order\.ts --plan "\$TPMO_OUTPUT_DIR\/slides\/plan\.json" --deck "\$TPMO_OUTPUT_DIR\/order_read\.json"/
    );
    for (const line of ['is where slide N belongs', 'missing slide', 'extra slide']) {
      assert.ok(detail.includes(`**\`${line}\`:**`), line);
    }
    assert.match(SKILL.read(), /`check_order\.ts` exits 3/);
  });

  test('the brief sends each batch as written, runs verify_slide.ts, answers a line each', () => {
    const text = brief();
    assert.match(
      text,
      /exactly as written: do not edit, reformat, shorten, merge, reorder or retype/
    );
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
      'pageElements.table.tableRows.tableCells.text.textElements.textRun.content',
    ]) {
      assert.ok(fields.includes(needed), needed);
    }
  });
});

describe('a missing Google MCP stops the run before Jira is fetched', () => {
  test('Troubleshooting stops before fetching Jira, with no PPTX fallback', () => {
    assert.match(
      section({ text: SKILL.read(), title: 'Troubleshooting' }),
      /\*\*The Google Drive or Google Slides MCP is missing or not signed in:\*\* stop and tell the user before fetching Jira; there is no PPTX fallback\./
    );
  });

  test('Prerequisites check both servers before Step 1', () => {
    assert.match(
      section({ text: SKILL.read(), title: 'Prerequisites' }),
      /Check both are present and signed in before Step 1; if either is not, stop before fetching Jira/
    );
  });
});
