/**
 * Tests for the tpm-pillar-review-deck skill. `registerPackageSmoke` checks the package; each
 * `describe` block below pins a rule the skill defines, so a doc edit that drops one fails here.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  ASK_STATES,
  ASK_VERDICTS,
  BOARD_CALLS,
  DECK_TOKENS,
  KT_TOKENS,
  L1_TOKENS,
} from '../scripts/build_requests.ts';
import { TEMPLATE_PAGES } from '../scripts/deck_constants.ts';
import { DEPS, INTEGRITY } from '../scripts/setup.ts';
import { numberedItems, registerPackageSmoke, section, Skill, tableHeader } from './skill-smoke.ts';
import { hasFields, isArrayOf, isNumber, isRecord, isString, readJson } from './test-json.ts';

const SKILL = new Skill(import.meta.filename);

// The CLI is an installed package, not part of the skill. Point INITIATIVE_CLI_BUNDLE at an installed
// `@workiva/initiative-cli/bundle/initiative.mjs` (`node scripts/setup.ts --deps <dir>`) to run the
// tests that execute it; without it they are skipped.
const CLI_BUNDLE = process.env['INITIATIVE_CLI_BUNDLE'];
const NEEDS_CLI = {
  skip: CLI_BUNDLE ? false : 'set INITIATIVE_CLI_BUNDLE to run the installed CLI',
};

registerPackageSmoke(SKILL);

const agents = (): string => SKILL.read('references/source_agents.md');
const steps = (): string => SKILL.read('references/step_details.md');
const instructions = (): string => section({ text: SKILL.read(), title: 'Instructions' });

describe('source sub-agents', () => {
  test('SKILL.md sends prep meetings and the board deck to sub-agents, with a fallback', () => {
    const text = instructions();
    assert.match(text, /one read-only sub-agent per meeting/);
    assert.match(text, /timestamped quotes/);
    assert.match(text, /sub-agent reads the board deck and returns a tile table/);
    assert.match(text, /\[trace check\]\(references\/source_agents\.md#key-topic-trace-check\)/);
    const prereqs = section({ text: SKILL.read(), title: 'Prerequisites' });
    assert.match(prereqs, /Claude Code: Agent tool; Cursor: Task tool/);
    assert.match(prereqs, /without them, the main agent does the same reading/);
  });

  test('every brief names both hosts and has a no-sub-agent fallback', () => {
    const text = agents();
    assert.match(text, /Claude Code: the Agent tool/);
    assert.match(text, /Cursor: the Task tool/);
    assert.match(text, /\*\*No sub-agents\.\*\* Where the host cannot start one/);
    assert.match(
      section({ text, title: 'Key topic trace check' }),
      /\*\*No sub-agents\.\*\* Run the same check yourself/
    );
    assert.match(text, /Sub-agents are read-only/);
  });

  test('the meeting reader returns candidates resting on timestamped quotes and deck slides', () => {
    const brief = section({ text: agents(), title: 'Meeting reader' });
    assert.match(brief, /Read each transcript in full/);
    assert.match(brief, /`\[hh:mm:ss\]` timestamp/);
    assert.match(brief, /A candidate without a quote is not a candidate/);
    assert.match(brief, /`notes only`/);
    assert.match(
      brief,
      /\| # \| Working title \| Why leadership now \| Related L2 \| Suggested owner \| Sources \| Disagreement \|/
    );
    assert.match(brief, /## Status facts/);
  });

  test('the board deck reader returns the tile table', () => {
    const brief = section({ text: agents(), title: 'Board deck reader' });
    assert.match(brief, /\| Slide \| Area \| Month \| Tile \| Gate \| Status color \|/);
    assert.match(brief, /green On Track, amber At Risk, red Critical/);
    assert.match(brief, /## Last month/);
    assert.match(brief, /do not match tiles to Jira/);
  });

  test('the trace check reads each cited passage and reports in a fixed JSON shape', () => {
    const check = section({ text: agents(), title: 'Key topic trace check' });
    for (const problem of ['unsupported', 'wrong', 'overstated', 'stale', 'quoted']) {
      assert.match(check, new RegExp(`\\*\\*${problem}\\*\\*`), problem);
    }
    assert.match(check, /"problem": "unsupported\|wrong\|overstated\|stale\|quoted"/);
    assert.match(check, /`context`, `options`, and `ask`/);
    assert.match(check, /send the checker only the changed fields once more/);
    assert.match(check, /set it to `""` so its slide keeps the bracketed prompt/);
  });

  test('Step 9 drafts from the quotes and runs the trace check before approval', () => {
    const step9 = section({ text: steps(), title: 'Step 9' });
    assert.match(step9, /Do not read the transcripts here as well/);
    assert.match(step9, /only from the quoted passages/);
    const stages = [
      'Merge the answers',
      'The TPM picks',
      'Run the key topic trace check',
      'Show each draft',
    ];
    const at = stages.map((s) => step9.indexOf(s));
    assert.ok(
      at.every((i) => i >= 0),
      'Step 9 is missing a stage'
    );
    assert.deepEqual(
      [...at].sort((a, b) => a - b),
      at,
      'Step 9 stages are out of order'
    );
  });
});

describe('leftover check', () => {
  test('Step 11 and the update both run check_deck.ts on the deck read back', () => {
    const text = steps();
    assert.match(
      section({ text, title: 'Step 11' }),
      /node <skill-dir>\/scripts\/check_deck\.ts --deck deck-after\.json/
    );
    assert.match(
      section({ text, title: 'Update an existing deck' }),
      /check_deck\.ts --deck deck-after\.json/
    );
    assert.match(instructions(), /check_deck\.ts --deck deck-after\.json/);
    assert.ok(section({ text, title: 'Step 11' }).includes('taken before its batch went in'));
  });
});

describe('quality rules', () => {
  test('the step details give the full text of every short rule, numbered the same way', () => {
    const short = numberedItems(section({ text: SKILL.read(), title: 'Quality rules' }));
    const full = numberedItems(section({ text: steps(), title: 'Quality rule details' }));
    assert.deepEqual(full, short);
    assert.equal(short.length, 15);
  });

  test('rule 15 is the leftover check', () => {
    assert.match(
      section({ text: SKILL.read(), title: 'Quality rules' }),
      /^15\. .*check_deck\.ts/m
    );
  });
});

describe('allocation percents', () => {
  const allocation = (): string =>
    section({ text: SKILL.read('references/data_sources.md'), title: 'Allocation' });

  test('defines the percent as a share of completed work days and matches on PMO key', () => {
    assert.match(allocation(), /share of the pillar's completed work days in the review quarter/);
    assert.match(allocation(), /by PMO key/);
  });

  test('hands the TPM the percents instead of writing them into the deck', () => {
    assert.match(allocation(), /never writes these percents into the deck/);
    assert.match(instructions(), /^13\. .*never writes them into the deck/m);
    assert.match(steps(), /## Step 13: Allocation percents/);
  });

  test('keeps the blank `_ac` line beside the "+N more" line', () => {
    assert.match(allocation(), /\+N more L2s in Jira/);
    assert.match(allocation(), /blank line/);
  });

  test('runs the sum check only where every L2 is listed, and never estimates', () => {
    assert.match(allocation(), /only on a pillar L1 slide that lists every one of its L2s/);
    assert.match(allocation(), /leave `—%`/);
    assert.match(allocation(), /Never estimate a percent/);
  });

  test('names no dashboard address', () => {
    assert.doesNotMatch(SKILL.read('references/data_sources.md'), /script\.google\.com/);
  });
});

describe('cone forecast contract', () => {
  /**
   * `fixtures/cone-cli-output.json` is real `initiative cone --json` output (the bundled CLI in
   * tpm-utility-apps, `cone --input`) covering every state and verdict. When the CLI changes what
   * it emits, regenerate the fixture; this test then fails until the skill's mapping covers it.
   */
  const output = readJson(
    new URL('./fixtures/cone-cli-output.json', import.meta.url).pathname,
    hasFields({
      schemaVersion: isNumber,
      generatedAt: isString,
      source: hasFields({ cache: isRecord }),
      cone: isArrayOf(isRecord),
    }),
    'cone-cli-output.json'
  );
  const cone = (): string =>
    section({ text: SKILL.read('references/data_sources.md'), title: 'Cone forecast' });
  const ticked = (text: string): string[] =>
    [...text.matchAll(/`([^`]*)`/g)].map((m) => m[1] ?? '');
  const rowFor = (field: string): string =>
    cone()
      .split('\n')
      .find((line) => line.startsWith('|') && line.split('|')[1]?.includes(`\`${field}\``)) ?? '';

  test('reads the schema version the skill was written for', () => {
    assert.equal(output.schemaVersion, 1);
  });

  test('maps or deliberately skips every field the CLI emits', () => {
    const mapped = ticked(
      cone()
        .split('\n')
        .filter((line) => line.startsWith('|'))
        .map((line) => line.split('|')[1] ?? '')
        .join(' ')
    );
    // Identity and display fields the skill takes from Jira or from its own review.json.
    const skipped = new Set([
      'key',
      'summary',
      'issueType',
      'status',
      'browseUrl',
      'needBy',
      'needByAsEntered',
    ]);
    const fields = new Set<string>();
    for (const result of output.cone) {
      for (const [name, value] of Object.entries(result)) {
        if (name === 'forecast') {
          for (const inner of Object.keys(isRecord(value) ? value : {})) {
            fields.add(`forecast.${inner}`);
          }
        } else {
          fields.add(name);
        }
      }
    }
    // Every forecast field is mapped to a name in the table's first column, or listed here as
    // deliberately skipped, so a field the CLI adds or renames fails until the skill covers it.
    const forecastMapped = new Set(['earliestEnd', 'averageEnd', 'latestEnd']);
    const forecastSkipped = new Set([
      'totalPoints',
      'completedPoints',
      'ticketCount',
      'unpointedCount',
      'velocityMean',
    ]);
    for (const field of fields) {
      if (field.startsWith('forecast.')) {
        const inner = field.slice('forecast.'.length);
        assert.ok(
          forecastMapped.has(inner) || forecastSkipped.has(inner),
          `forecast.${inner} is neither mapped nor skipped`
        );
        continue;
      }
      if (skipped.has(field)) continue;
      assert.ok(mapped.includes(field), `the cone table does not map \`${field}\``);
    }
    for (const inner of forecastMapped) {
      assert.ok(fields.has(`forecast.${inner}`), `the CLI no longer emits forecast.${inner}`);
      assert.ok(
        mapped.includes(`forecast.${inner}`) || mapped.includes(inner),
        `the cone table does not map forecast.${inner}`
      );
    }
  });

  test('installs the pinned CLI and runs it from the Jira MCP, never from a token', () => {
    assert.match(cone(), /node <skill-dir>\/scripts\/setup\.ts --deps work\/deps/);
    assert.match(cone(), /@workiva\/initiative-cli/);
    assert.match(cone(), /node <cone-cli> cone/);
    assert.doesNotMatch(cone(), /vendor\/initiative/);
    assert.doesNotMatch(cone(), /gh api/);
    assert.match(cone(), /--add-issues/);
    assert.match(cone(), /--add-children/);
    assert.match(cone(), /--add-parent-children/);
    assert.match(cone(), /exits `3`/);
    assert.match(cone(), /stale_input/);
    assert.match(cone(), /never edit `fetchedAt`/);
    assert.doesNotMatch(cone(), /JIRA_API_TOKEN/);
    assert.doesNotMatch(cone(), /direct tickets only/);
  });

  test(
    'pins a published version of the CLI with its integrity',
    {
      skip:
        DEPS['@workiva/initiative-cli'] === '0.0.0'
          ? 'placeholder pin: fill it in once @workiva/initiative-cli is published (tpm-utility-apps#1089)'
          : false,
    },
    () => {
      const pin = DEPS['@workiva/initiative-cli'] ?? '';
      assert.notEqual(pin, '0.0.0');
      assert.match(pin, /^\d+\.\d+\.\d+$/);
      assert.match(
        INTEGRITY['@workiva/initiative-cli'] ?? '',
        /^sha512-(?!0+==$)[A-Za-z0-9+/]{86}==$/
      );
    }
  );

  test(
    'the installed CLI still answers the recorded input with the recorded verdicts',
    NEEDS_CLI,
    () => {
      const run = spawnSync(
        process.execPath,
        [
          CLI_BUNDLE ?? '',
          'cone',
          ...['F-1:2099-06-30', 'F-1:2026-11-02', 'D-1:2026-12-01', 'D-1:2026-10-01', 'C-1'],
          ...['N-1:2099-01-01', 'H-1', 'T-1', 'X-9'],
          ...['--input', new URL('./fixtures/cone-cli-input.json', import.meta.url).pathname],
          '--json',
        ],
        { encoding: 'utf8', env: { INITIATIVE_CACHE_TTL: '0' } }
      );
      assert.equal(run.status, 1, run.stderr);
      const got = JSON.parse(run.stdout) as { cone: Array<Record<string, unknown>> };
      // Dates move with the clock, so compare what the skill reads: fields, states, verdicts.
      const shape = (rows: Array<Record<string, unknown>>) =>
        rows.map((r) => [r['key'], r['state'], r['verdict'], Object.keys(r).join()]);
      assert.deepEqual(shape(got.cone), shape(output.cone));
    }
  );

  describe('the documented loop, run on the installed CLI', NEEDS_CLI, () => {
    const cli = CLI_BUNDLE ?? '';
    const issue = (key: string, type: string) => ({
      key,
      self: 'https://jira.example.com/rest/api/2/issue/1',
      fields: {
        summary: key,
        issuetype: { name: type },
        status: { name: 'Open', statusCategory: { name: 'To Do', key: 'new' } },
        created: '2026-09-01T10:00:00.000+0000',
      },
    });
    const run = (dir: string, ...args: string[]) =>
      spawnSync(process.execPath, [cli, ...args], {
        encoding: 'utf8',
        cwd: dir,
        env: { INITIATIVE_CACHE_TTL: '600' },
      });
    const workDir = (t: { after: (fn: () => void) => void }) => {
      const dir = mkdtempSync(join(tmpdir(), 'cone-loop-'));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      return dir;
    };

    test('--add-issues records a key Jira did not return as absent, and exit 3 asks for the epic children', (t) => {
      const dir = workDir(t);
      writeFileSync(
        join(dir, 'r.json'),
        JSON.stringify({ total: 1, issues: [issue('E-1', 'Epic')] })
      );
      const added = run(
        dir,
        'cone',
        'E-1',
        'GONE-1',
        '--input',
        'in.json',
        '--add-issues',
        'r.json'
      );
      assert.equal(added.status, 0, added.stderr);
      const file = JSON.parse(readFileSync(join(dir, 'in.json'), 'utf8')) as {
        tickets: Record<string, { issue?: unknown }>;
      };
      assert.equal(file.tickets['GONE-1']?.issue, null);
      assert.ok(file.tickets['E-1']?.issue);

      const result = run(dir, 'cone', 'E-1:2099-01-01', '--input', 'in.json', '--json');
      assert.equal(result.status, 3, result.stderr);
      const out = JSON.parse(result.stdout) as { needs: Array<{ kind: string; keys?: string[] }> };
      assert.equal(out.needs[0]?.kind, 'epicChildren');
    });

    test('refuses a file older than the cache window with stale_input, exit 2', (t) => {
      const dir = workDir(t);
      const old = { fetchedAt: '2020-01-01T00:00:00.000Z', tickets: {} };
      writeFileSync(join(dir, 'in.json'), JSON.stringify(old));
      const result = run(dir, 'cone', 'E-1:2099-01-01', '--input', 'in.json', '--json');
      assert.equal(result.status, 2);
      assert.match(result.stdout + result.stderr, /stale_input/);
    });
  });

  test('lists every state the CLI emits, and no state it does not', () => {
    const emitted = [...new Set(output.cone.map((r) => String(r['state'])))].sort();
    const listed = ticked(rowFor('state').split('|')[2] ?? '')
      .filter((value) => /^[a-z_]+$/.test(value) && value !== 'state')
      .sort();
    assert.deepEqual(listed, emitted);
  });

  test('every state and verdict the table lists is one the deck builder accepts', () => {
    const states = ticked(rowFor('state').split('|')[2] ?? '').filter(
      (value) => /^[a-z_]+$/.test(value) && value !== 'state'
    );
    for (const state of states) {
      assert.ok(
        (ASK_STATES as readonly string[]).includes(state),
        `build_requests rejects state ${state}`
      );
    }
    for (const result of output.cone) {
      assert.ok(
        (ASK_VERDICTS as readonly string[]).includes(String(result['verdict'])),
        `build_requests rejects verdict ${String(result['verdict'])}`
      );
    }
  });

  test('says what a cancelled ticket means for the ask', () => {
    assert.match(cone(), /`cancelled` ticket was closed as Won't Do, so it was not delivered/);
  });

  test('lists every verdict the CLI emits, and no verdict it does not', () => {
    const emitted = [...new Set(output.cone.map((r) => String(r['verdict'])))].sort();
    const listed = [
      ...new Set(
        ticked(rowFor('verdict').split('|')[2] ?? '')
          .map((value) => (value === '""' ? '' : value))
          .filter((value) => /^[a-z_]*$/.test(value) && value !== 'verdict')
      ),
    ].sort();
    assert.deepEqual(listed, emitted);
  });
});

describe('cross-file contracts', () => {
  const tickedIn = (text: string): string[] =>
    [...text.matchAll(/`([^`]*)`/g)].map((m) => m[1] ?? '');
  const contract = (): string => SKILL.read('references/template_contract.md');

  test('the template contract lists every token the builder replaces, grouped as the script groups them', () => {
    const tokens = section({ text: contract(), title: 'Tokens' });
    const group = (pattern: RegExp): string[] => tickedIn(tokens.match(pattern)?.[1] ?? '');
    const deckWide = group(/Deck-wide, replaced everywhere in one pass: ([^.]+)\./);
    const perTopic = group(/Per key topic page, replaced with[^:]*: ([^.]+)\./);
    const perL1 = group(/Per appendix page: ([^.]+)\./);
    assert.ok(deckWide.length > 0, 'no deck-wide token list in template_contract.md');
    assert.ok(perTopic.length > 0, 'no key topic token list in template_contract.md');
    assert.ok(perL1.length > 0, 'no appendix token list in template_contract.md');
    assert.deepEqual(deckWide, [...DECK_TOKENS]);
    assert.deepEqual(perTopic, [...KT_TOKENS]);
    assert.deepEqual(perL1, [...L1_TOKENS]);
  });

  test('the template contract slide table lists the template pages in script order', () => {
    const table = section({ text: contract(), title: 'Slides, in order' });
    const listed = tickedIn(table).filter((v) => /^s\d+_pg$|^kt\d_pg$|^dm_pg$/.test(v));
    assert.deepEqual(listed, [...TEMPLATE_PAGES]);
  });

  test('the template file id agrees in SKILL.md, the process reference and the contract', () => {
    const inSkill = SKILL.read().match(/template, `([^`]+)`/)?.[1];
    const inProcess = SKILL.read('references/process-reference.md').match(
      /template deck \(`([^`]+)`/
    )?.[1];
    const inContract = contract().match(/file id `([^`]+)`/)?.[1];
    assert.ok(inSkill, 'SKILL.md names no template file id');
    assert.equal(inProcess, inSkill);
    assert.equal(inContract, inSkill);
  });

  test('every board call the builder accepts is listed in data_sources.md and review_json.md', () => {
    const calls = Object.keys(BOARD_CALLS).sort();
    const rows = section({
      text: SKILL.read('references/data_sources.md'),
      title: 'Board roadmap rows',
    });
    const callsTable = rows.split('| `board.items[]` field')[0] ?? '';
    const listed = [...callsTable.matchAll(/^\| `([^`]+)` \|/gm)]
      .map((m) => m[1] ?? '')
      .filter((v) => v !== 'call')
      .sort();
    assert.deepEqual(listed, calls);
    const sentence =
      SKILL.read('references/review_json.md').match(/`call`: one of ([^.]+)\./)?.[1] ?? '';
    assert.deepEqual(tickedIn(sentence).sort(), calls);
  });

  test('the pillar Jira labels agree between data_sources.md and the process reference', () => {
    const table = section({
      text: SKILL.read('references/data_sources.md'),
      title: 'Pillar → Jira label',
    });
    const labels: Record<string, string> = {};
    for (const m of table.matchAll(/^\| ([^|]+) \| `([a-z_]+)` \|/gm)) {
      labels[(m[1] ?? '').trim()] = m[2] ?? '';
    }
    assert.ok(Object.keys(labels).length > 0, 'no pillar labels in data_sources.md');
    const sentence = SKILL.read('references/process-reference.md').match(
      /carrying the pillar's Jira label \(([^;]+); the table is in/
    )?.[1];
    assert.ok(sentence, 'the process reference names no pillar labels');
    const restated: Record<string, string> = {};
    for (const part of sentence.split(', ')) {
      const m = part.match(/^([^`]+) `([^`]+)`$/);
      assert.ok(m, `cannot read pillar label "${part}"`);
      restated[(m[1] ?? '').trim()] = m[2] ?? '';
    }
    assert.deepEqual(restated, labels);
  });

  test('the template contract enumerates the asks copy wherever it enumerates the other copies', () => {
    const text = contract();
    const gray = text.match(/Batch 1 deletes the gray note[^.]+\./)?.[0] ?? '';
    assert.match(gray, /`ak_nt`/, 'the gray notes paragraph omits the asks copy note');
    const update = section({ text, title: 'Update mode' });
    assert.match(update, /`ak_pg` may be missing/, 'update mode omits the asks copy');
    assert.match(update, /key efforts, and asks slides/, 'update mode omits the asks slide shapes');
    const style = section({ text, title: 'Style map' });
    const redRow = style.split('\n').find((line) => line.includes('Ask status beyond cone')) ?? '';
    for (const state of ['ticket missing', 'ticket not found', 'cancelled']) {
      assert.ok(redRow.includes(state), `the style map red ask statuses omit ${state}`);
      assert.ok(
        section({ text, title: 'Asks of the pillar (`ak_pg`)' }).includes(state),
        `the asks colour summary omits ${state}`
      );
    }
    const shorter = section({ text, title: 'Shorter slide text' });
    assert.match(shorter, /^\| `ak_pg` \|/m, 'the shorter slide text table omits the asks copy');
  });
});

describe('available scripts', () => {
  test('the table lists check_deck.ts', () => {
    const scripts = section({ text: SKILL.read(), title: 'Available Scripts' });
    assert.deepEqual(tableHeader(scripts, 'Script', 'Purpose'), ['Script', 'Purpose']);
    assert.match(scripts, /scripts\/check_deck\.ts/);
  });
});
