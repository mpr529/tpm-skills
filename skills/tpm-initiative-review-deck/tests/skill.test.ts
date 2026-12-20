/**
 * Tests for the tpm-initiative-review-deck skill. `registerPackageSmoke` checks the package; each
 * `describe` block below pins a rule the skill defines, so a doc edit that drops one fails here.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  numberedItems,
  registerPackageSmoke,
  section,
  Skill,
} from '../../../scripts/skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);

registerPackageSmoke(SKILL);

const steps = (): string => SKILL.read('references/step_details.md');
const flow = (): string => SKILL.read('references/slides_flow.md');

describe('finalize runs in one sub-agent and re-checks the deck', () => {
  test('SKILL.md names the sub-agent and the re-check', () => {
    const finalize = section({ text: SKILL.read(), title: 'Finalize' });
    assert.match(finalize, /one sub-agent reads the deck, runs `finalize_deck\.ts`/);
    assert.match(finalize, /sends `cleanup\.json` as one `update_presentation` call/);
    assert.match(finalize, /reads the deck again, and runs `--strict`/);
  });

  test('the brief reads the heavy fields, sends once, reads again and runs --strict', () => {
    const finalize = section({ text: steps(), title: 'Finalize' });
    assert.match(finalize, /Claude Code: the Agent tool, general-purpose; Cursor: the Task tool/);
    assert.match(finalize, /slides\.pageElements\.shape\.shapeProperties/);
    assert.match(finalize, /tableCells\.tableCellProperties/);
    assert.match(finalize, /--out <WORK>\/finalize\/cleanup\.json/);
    assert.match(finalize, /Call `update_presentation` once/);
    assert.match(finalize, /do not send it again/);
    assert.match(finalize, /--deck <WORK>\/finalize\/deck-after\.json --strict/);
    assert.match(finalize, /`recheck: exit <code>; <first output line of step 4>`/);
    assert.match(finalize, /never resend the old `cleanup\.json`/);
    assert.match(finalize, /\*\*No sub-agents\.\*\* Do the brief's steps 1 to 4 yourself/);
  });
});

describe('the final slide order is checked', () => {
  test('the flow reads slides.objectId once after the starting slide is gone', () => {
    const main = section({ text: flow(), title: 'Main agent' });
    const check = main.indexOf('**Check the order.**');
    assert.ok(check > main.indexOf('**Delete the starting slides.**'), 'order check comes last');
    assert.ok(check > main.indexOf('**Order the slides.**'));
    assert.match(
      main.slice(check, main.indexOf('**Report**')),
      /"Checking the slide order" in `step_details\.md`/
    );
    const step = section({
      text: SKILL.read('references/step_details.md'),
      title: 'Checking the slide order',
    });
    assert.match(step, /`read_presentation` with `fields` `\["slides\.objectId"\]`/);
    assert.match(
      step,
      /check_order\.ts --plan "\$WORK\/slides\/plan\.json" --deck "\$WORK\/order_read\.json"/
    );
    assert.match(step, /send `order\.json` again, unchanged/);
  });

  test('the quality rules require it', () => {
    assert.match(
      section({ text: SKILL.read(), title: 'Quality rules' }),
      /order passes `check_order\.ts`/
    );
  });
});

describe('the trace check always runs', () => {
  test('without sub-agents the main agent runs a weaker in-context check', () => {
    const text = SKILL.read('references/trace_check.md');
    assert.doesNotMatch(text, /skip the check, say so/);
    assert.match(text, /run the \[in-context check\]\(#without-a-sub-agent\) instead/);
    const fallback = section({ text, title: 'Without a sub-agent' });
    assert.match(fallback, /work from `trace\.json` only/);
    assert.match(fallback, /unsupported, wrong, joined, stale/);
    assert.match(fallback, /\$WORK\/trace_findings\.json/);
    assert.match(fallback, /without a second reader/);
    assert.match(section({ text: steps(), title: 'Step 7' }), /run the in-context check/);
  });
});

describe('a fetch sub-agent saves results that must reach a script unchanged', () => {
  test('the brief saves each result as returned and answers with paths and failed keys', () => {
    const fetch = section({ text: steps(), title: 'Fetch sub-agent' });
    assert.match(fetch, /Claude Code: the Agent tool, general-purpose; Cursor: the Task tool/);
    assert.match(fetch, /exactly as it was returned/);
    assert.match(fetch, /do not retype, reformat, summarize, trim or wrap it/);
    assert.match(fetch, /`<path>: saved; <bytes> bytes; failed: <keys or none>`/);
    assert.match(fetch, /never call a tool that creates, edits, moves, or deletes/);
    assert.match(fetch, /\*\*No sub-agents\.\*\* Make each call yourself/);
  });

  test('Steps 4 and 6 use it for the Jira batch, the Asks tab and the Heads Up tabs', () => {
    assert.match(section({ text: steps(), title: 'Step 4' }), /fetch sub-agent/);
    const step6 = section({ text: steps(), title: 'Step 6' });
    assert.match(step6, /Have the fetch sub-agent read the `Asks` tab/);
    assert.match(step6, /have the fetch sub-agent read the Heads Up `Ledgers` and `Risks` tabs/);
    assert.match(section({ text: SKILL.read(), title: 'Instructions' }), /A fetch sub-agent saves/);
  });
});

describe('quality rules', () => {
  test('the step details give the full text of every short rule, numbered the same way', () => {
    const short = numberedItems(section({ text: SKILL.read(), title: 'Quality rules' }));
    const full = numberedItems(section({ text: steps(), title: 'Quality rule details' }));
    assert.deepEqual(full, short);
    assert.equal(short.length, 13);
  });
});

describe('the Slides tools paragraph is the shared copy', () => {
  test('the Tools paragraph sits inside the google-slides-tools shared block', () => {
    const block = flow().match(
      /^<!-- shared-block:google-slides-tools -->\n([\s\S]*?)^<!-- \/shared-block:google-slides-tools -->$/m
    )?.[1];
    assert.ok(block, 'slides_flow.md has no google-slides-tools block');
    assert.match(block, /^\*\*Tools\.\*\* Google Drive MCP `create_file`/m);
    assert.match(
      block,
      /If either server is missing or not signed in, stop and tell the user\. Do not fall back to a PPTX\./
    );
  });
});
