import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { section, Skill, tableWith } from '../../../scripts/skill-smoke.ts';
import {
  STATES,
  capabilitiesOf,
  describeAssignee,
  loadTabs,
  stateOf,
  ticketsFor,
} from '../scripts/ledger_state.ts';
import { readTab } from '../scripts/sheet_rows.ts';

const SKILL = new Skill(import.meta.filename);
const PATHS = SKILL.read('references/onboarding_paths.md');
const HERE = import.meta.dirname;
const SCRIPT = join(HERE, '..', 'scripts', 'ledger_state.ts');
const LEDGERS = join(HERE, 'fixtures', 'ledgers.json');
const CACHE = join(HERE, 'fixtures', 'jira_cache.json');
const TABS = loadTabs({
  ledgers: readTab([LEDGERS], 'ledgers').rows,
  cache: readTab([CACHE], 'cache').rows,
});

function run(...args: string[]): { code: number | null; lines: string[] } {
  const result = spawnSync(
    process.execPath,
    [SCRIPT, '--ledgers', LEDGERS, '--jira-cache', CACHE, ...args],
    { encoding: 'utf8' }
  );
  return { code: result.status, lines: (result.stdout + result.stderr).trimEnd().split('\n') };
}

describe('state of a key', () => {
  test('the script checks the states in the documented order', () => {
    const rows = tableWith(
      section({ text: PATHS, title: 'Reading the state' }),
      'State',
      'How you see it'
    );
    const documented = rows.map((r) => {
      const bold = (r['How you see it'] ?? '').match(/\*\*(.+?)\*\*/)?.[1] ?? '';
      return bold.split(/[:.]/)[0]?.trim() ?? '';
    });
    assert.deepEqual([...STATES], documented);
  });

  test('each state resolves from the saved tabs', () => {
    const cases: Record<string, string> = {
      'TPMO-9001': 'Enrolled',
      'TPMO-9099': 'Archived',
      'TPMO-9005': 'Done in Jira',
      'TPMO-9004': 'Missing ledger',
      'TPMO-9010': 'Not enrolled',
      'TPMO-9011': 'Not enrolled',
      'TPMO-9999': 'Not found',
    };
    for (const [key, state] of Object.entries(cases)) assert.equal(stateOf(key, TABS), state, key);
    const done = loadTabs({
      ledgers: [{ ledger_key: 'TPMO-1', ledger_type: 'L1', link_state: '', jira_status: 'Done' }],
      cache: [],
    });
    assert.equal(stateOf('TPMO-1', done), 'Enrolled, Done in Jira');
  });

  test('capabilities match l1_keys exactly, never as a substring', () => {
    assert.ok(PATHS.includes('never as a substring'));
    const caps = capabilitiesOf('TPMO-9001', TABS);
    assert.deepEqual(caps, ['TPMO-9002', 'TPMO-9003', 'TPMO-9004', 'TPMO-9005', 'TPMO-9099']);
    assert.ok(!caps.includes('TPMO-9012'));
    assert.ok(capabilitiesOf('TPMO-9100', TABS).includes('TPMO-9003'));
  });

  test('the elevated-risks tickets leave out capabilities Done in Jira', () => {
    assert.deepEqual(ticketsFor('TPMO-9001', TABS), [
      'TPMO-9001',
      'TPMO-9002',
      'TPMO-9003',
      'TPMO-9004',
    ]);
  });

  test('a key prints itself, its capabilities and the tickets to read', () => {
    const { code, lines } = run('--key', 'TPMO-9001');
    assert.equal(code, 0);
    assert.equal(lines[0], 'TPMO-9001 · Initiative · Customer Trust · Jordan Avery · Enrolled');
    assert.ok(lines.includes('  TPMO-9004 · Capability · Audit Trail · Dana Cho · Missing ledger'));
    assert.ok(
      lines.includes(
        'Tickets for the elevated-risks check: TPMO-9001, TPMO-9002, TPMO-9003, TPMO-9004'
      )
    );
    assert.doesNotMatch(lines.join('\n'), /@/);
  });

  test('a capability prints its initiatives; a blank assignee is said', () => {
    const cap = run('--key', 'TPMO-9004').lines;
    assert.ok(
      cap.includes('Initiative: TPMO-9001 · Initiative · Customer Trust · Jordan Avery · Enrolled')
    );
    assert.match(
      run('--key', 'TPMO-9300').lines[0] ?? '',
      /\(no assignee in Jira\) · Not enrolled$/
    );
    assert.deepEqual(run('--key', 'TPMO-9999').lines, [
      'TPMO-9999 · Initiative ·  · (no assignee in Jira) · Not found',
    ]);
  });
});

describe('path F: all of one person’s initiatives', () => {
  test('exact name, leaving out DEMO and Done initiatives', () => {
    assert.deepEqual(describeAssignee('Jordan Avery', TABS), [
      'Initiatives assigned to Jordan Avery: 1',
      'TPMO-9001 · Customer Trust · Enrolled · missing a ledger: TPMO-9004',
    ]);
  });

  test('through capabilities when no initiative matches', () => {
    const lines = describeAssignee('Dana Cho', TABS);
    assert.match(lines[0] ?? '', /found through their capabilities: 1/);
    assert.equal(lines[1], 'TPMO-9001 · Customer Trust · Enrolled · missing a ledger: TPMO-9004');
  });

  test('a partial name is used when it matches one person and asked when several', () => {
    assert.match(describeAssignee('Riley', TABS)[0] ?? '', /assigned to Riley Park \(partial name/);
    assert.match(describeAssignee('r', TABS)[0] ?? '', /matches several people; ask which/);
    assert.match(describeAssignee('Nobody Here', TABS)[0] ?? '', /ask for the keys/);
    const pathF = section({ text: PATHS, title: 'Path F', level: 2 });
    assert.ok(pathF.includes('only when only a partial name was given'));
    assert.ok(pathF.includes('leave out `DEMO-` keys and initiatives Done in Jira'));
  });

  test('bad input exits 2', () => {
    assert.equal(run().code, 2);
    assert.equal(run('--key', 'TPMO-1', '--assignee', 'X').code, 2);
    assert.equal(run('--key', 'not a key').code, 2);
    assert.equal(
      spawnSync(process.execPath, [
        SCRIPT,
        '--ledgers',
        CACHE,
        '--jira-cache',
        CACHE,
        '--key',
        'TPMO-1',
      ]).status,
      2
    );
  });
});
