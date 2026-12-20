import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { clean, section, Skill, tableWith } from '../../../scripts/skill-smoke.ts';
import {
  FILTERS,
  PRIORITY,
  PRIORITY_ORDER,
  STALE_DAYS,
  compareRisks,
  priorityOf,
  query,
  render,
  shape,
  stateOf,
} from '../scripts/query_risks.ts';
import { readTab } from '../scripts/sheet_rows.ts';

const SKILL = new Skill(import.meta.filename);
const RULES = SKILL.read('references/computed_rules.md');
const HERE = import.meta.dirname;
const SCRIPT = join(HERE, '..', 'scripts', 'query_risks.ts');
const LEDGERS = join(HERE, 'fixtures', 'ledgers.json');
const RISKS = join(HERE, 'fixtures', 'risks.json');
const CACHE = join(HERE, 'fixtures', 'jira_cache.json');
const APP = 'https://app.example.com/exec';
type Only = Parameters<typeof query>[0]['options']['only'];
const TODAY = '2026-12-04';

interface Answer {
  counts: Record<string, number>;
  left_out: Record<string, number>;
  risks: { id: string; [key: string]: unknown }[];
  no_ledger: { listed: { key: string; state: string }[]; total: Record<string, number> };
  not_on_risks_tab?: string[];
  [key: string]: unknown;
}

function isAnswer(value: unknown): value is Answer {
  return typeof value === 'object' && value !== null && 'counts' in value && 'risks' in value;
}

function ask(...args: string[]): Answer {
  const result = spawnSync(
    process.execPath,
    [SCRIPT, '--ledgers', LEDGERS, '--risks', RISKS, '--app-url', APP, '--today', TODAY, ...args],
    { encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stderr);
  const parsed: unknown = JSON.parse(result.stdout);
  assert.ok(isAnswer(parsed), 'query_risks printed no answer object');
  return parsed;
}

const ids = (answer: Answer): string[] => answer.risks.map((r) => r.id);

describe('the script keeps its own copy of computed_rules.md', () => {
  test('priority matrix matches the documented table', () => {
    const rows = tableWith(
      section({ text: RULES, title: 'Priority' }),
      'Unlikely',
      'Almost certain'
    );
    assert.equal(rows.length, Object.keys(PRIORITY).length);
    for (const row of rows) {
      const severity = clean(Object.values(row)[0] ?? '');
      for (const likelihood of ['Unlikely', 'Possible', 'Likely', 'Almost certain']) {
        assert.equal(PRIORITY[severity]?.[likelihood], clean(row[likelihood] ?? ''), severity);
      }
    }
    assert.equal(priorityOf('', 'Likely'), 'Unrated');
    assert.ok(RULES.includes('**Unrated** if either is blank'));
  });

  test('update-due thresholds match the documented line', () => {
    const line = RULES.match(/\*\*High (\d+) · Medium (\d+) · Low (\d+) · Unrated (\d+)\*\*/);
    assert.ok(line, 'no thresholds line in computed_rules.md');
    assert.deepEqual(
      [STALE_DAYS['High'], STALE_DAYS['Medium'], STALE_DAYS['Low'], STALE_DAYS['Unrated']],
      line.slice(1).map(Number)
    );
  });

  test('sort order matches the documented order', () => {
    const order = section({ text: RULES, title: 'Order' });
    assert.ok(order.includes('Materialized, then Raised to L1, then Priority'));
    assert.ok(order.includes(`Priority (${PRIORITY_ORDER.join(', ')})`));
    assert.ok(order.includes('`last_updated` oldest first'));
  });

  test('dates are Chicago calendar days', () => {
    assert.ok(RULES.includes('America/Chicago'));
    const late = shape(
      { risk_id: 'R-1', status: 'Open', last_updated: '2026-11-27T05:30:00.000Z' },
      { today: TODAY, appUrl: APP }
    );
    assert.equal(late.update_due, true, 'counted in UTC it would be 7 days, not 8');
    assert.equal(late.days_over, 1);
  });
});

describe('query risks', () => {
  test('an initiative is its L1 view in the app order', () => {
    const answer = ask('--initiative', 'TPMO-9001');
    assert.deepEqual(ids(answer), ['R-0104', 'R-0102', 'R-0101', 'R-0105', 'R-0110']);
    assert.deepEqual(answer.left_out, { deleted: 1, archived_or_no_ledger: 0, demo: 0 });
  });

  test('all capabilities widens to every risk of the initiative on a live ledger', () => {
    const answer = ask('--initiative', 'TPMO-9001', '--all-capabilities', '--only', 'open');
    assert.deepEqual(ids(answer).sort(), ['R-0101', 'R-0102', 'R-0103', 'R-0104', 'R-0110']);
    assert.equal(answer.left_out['archived_or_no_ledger'], 1);
  });

  test('a closed risk is never open, raised, due or missing a next step', () => {
    const answer = ask('--capability', 'TPMO-9002');
    const closed = answer.risks.find((r) => r.id === 'R-0111');
    assert.ok(closed);
    assert.equal(closed['raised'], false);
    assert.equal(closed['update_due'], false);
    assert.equal(closed['outcome'], 'Done');
    assert.equal(answer.counts['open'], 2);
    assert.equal(answer.counts['no_next_step'], 1);
  });

  test('filters combine and counts follow the rules', () => {
    const answer = ask('--company', '--only', 'update-due');
    assert.deepEqual(ids(answer), ['R-0101', 'R-0109', 'R-0110']);
    assert.equal(ask('--company', '--only', 'raised').counts['raised_to_l1'], 2);
    assert.deepEqual(ids(ask('--company', '--only', 'open', '--only', 'high')), [
      'R-0104',
      'R-0101',
    ]);
  });

  test('flag days add the prior days', () => {
    const r = ask('--risk', 'R-0104').risks[0];
    assert.equal(r?.['materialized_days'], 13);
    assert.equal(r?.['raised_days'], 3);
  });

  test('demo keys are left out unless asked for', () => {
    assert.equal(ask('--company').left_out['demo'], 1);
    assert.deepEqual(ids(ask('--initiative', 'DEMO-24')), ['R-0108']);
    assert.ok(ids(ask('--company', '--include-demo')).includes('R-0108'));
  });

  test('owners show as names, never emails, and the limit holds', () => {
    const answer = ask('--company', '--limit', '2');
    assert.equal(answer.risks.length, 2);
    assert.equal(answer.counts['matched'], 8);
    assert.doesNotMatch(JSON.stringify(ask('--company')), /@/);
  });

  test('a single risk lookup reports one not on the tab', () => {
    const answer = ask('--risk', 'R-0101', '--risk', 'R-0404');
    assert.deepEqual(ids(answer), ['R-0101']);
    assert.deepEqual(answer.not_on_risks_tab, ['R-0404']);
  });

  test('bad input exits 2', () => {
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' }).status;
    const base = ['--ledgers', LEDGERS, '--risks', RISKS, '--app-url', APP];
    assert.equal(run(...base), 2, 'no scope');
    assert.equal(run(...base, '--company', '--risk', 'R-1'), 2, 'two scopes');
    assert.equal(run(...base, '--company', '--only', 'stale'), 2, 'unknown filter');
    assert.equal(run('--ledgers', LEDGERS, '--risks', RISKS, '--company', '--app-url', 'x'), 2);
    assert.equal(run('--ledgers', RISKS, '--risks', RISKS, '--app-url', APP, '--company'), 2);
    assert.deepEqual([...FILTERS].sort(), [
      'high',
      'materialized',
      'no-next-step',
      'open',
      'raised',
      'update-due',
    ]);
  });
});

describe('keys with no ledger', () => {
  const ledgers = new Map(readTab([LEDGERS], 'l').rows.map((r) => [r['ledger_key'] ?? '', r]));
  const cache = new Map(readTab([CACHE], 'c').rows.map((r) => [r['key'] ?? '', r]));
  const state = (key: string) => stateOf({ key, ledgers, cache });

  test('each state resolves in the documented order', () => {
    assert.equal(state('TPMO-9001'), null);
    assert.equal(state('TPMO-9099'), 'Archived');
    assert.equal(state('TPMO-9005'), 'Done in Jira');
    assert.equal(state('TPMO-9004'), 'Missing ledger');
    assert.equal(state('TPMO-9010'), 'Not enrolled');
    assert.equal(state('TPMO-9011'), 'Not enrolled');
    assert.equal(state('TPMO-9999'), 'Not found');
    const skill = section({
      text: SKILL.read('references/data_model.md'),
      title: 'When a key has no ledger',
    });
    const order = [
      '**Archived:**',
      '**Done in Jira:**',
      '**Missing ledger:**',
      '**Not enrolled:**',
      '**Not found:**',
    ];
    const positions = order.map((s) => skill.indexOf(s));
    assert.ok(
      positions.every((p) => p >= 0),
      'a state is missing from data_model.md'
    );
    assert.deepEqual(
      positions,
      [...positions].sort((a, b) => a - b)
    );
  });

  test('company-wide and multi-initiative answers list what has no ledger', () => {
    const company = ask('--company', '--jira-cache', CACHE);
    assert.deepEqual(company.no_ledger.total, {
      'Missing ledger': 1,
      'Done in Jira': 1,
      'Not enrolled': 2,
      Archived: 1,
    });
    const two = ask(
      '--initiative',
      'TPMO-9001',
      '--initiative',
      'TPMO-9010',
      '--jira-cache',
      CACHE
    );
    assert.deepEqual(two.no_ledger.listed.map((n) => n.key).sort(), [
      'TPMO-9004',
      'TPMO-9005',
      'TPMO-9010',
      'TPMO-9011',
      'TPMO-9099',
    ]);
  });

  test('a single key with no ledger is reported, not shown as a ledger with no risks', () => {
    const answer = ask('--capability', 'TPMO-9004', '--jira-cache', CACHE);
    assert.deepEqual(answer.no_ledger.listed, [
      { key: 'TPMO-9004', name: 'Audit Trail', state: 'Missing ledger' },
    ]);
    assert.match(
      JSON.stringify(ask('--capability', 'TPMO-9004').no_ledger),
      /read the Jira cache tab/
    );
  });
});

describe('order and output', () => {
  test('compareRisks puts materialized, then raised, then priority, then oldest first', () => {
    const base = shape({ risk_id: 'R-1', status: 'Open' }, { today: TODAY, appUrl: APP });
    const risk = (changes: Partial<typeof base>) => ({ ...base, ...changes });
    const list = [
      risk({ id: 'low-new', priority: 'Low', last_updated: '2026-12-01T00:00:00Z' }),
      risk({ id: 'low-old', priority: 'Low', last_updated: '2026-11-01T00:00:00Z' }),
      risk({ id: 'high', priority: 'High' }),
      risk({ id: 'raised', raised: true, priority: 'Unrated' }),
      risk({ id: 'materialized', materialized: true, priority: 'Low' }),
    ].sort(compareRisks);
    assert.deepEqual(
      list.map((r) => r.id),
      ['materialized', 'raised', 'high', 'low-old', 'low-new']
    );
  });

  test('an open risk with no readable last_updated is listed under undated', () => {
    const ledgers = readTab([LEDGERS], 'l').rows;
    const risks = readTab([RISKS], 'r').rows;
    const options = {
      scope: { kind: 'company' as const, keys: [], allCapabilities: false },
      only: [],
      includeDemo: false,
      limit: 100,
      today: TODAY,
      appUrl: APP,
    };
    assert.deepEqual(query({ ledgers, risks, cache: null, options })['undated'], []);
    const target = query({ ledgers, risks, cache: null, options })['risks'] as Answer['risks'];
    const open = target.find((r) => r['status'] !== 'Closed');
    assert.ok(open, 'the fixture has an open risk');
    const edited = risks.map((r) =>
      r['risk_id'] === open.id ? { ...r, last_updated: 'not a date' } : r
    );
    const answer = query({ ledgers, risks: edited, cache: null, options });
    assert.deepEqual(answer['undated'], [open.id]);
    const shown = (answer['risks'] as Answer['risks']).find((r) => r.id === open.id);
    assert.equal(shown?.['update_due'], false);
    assert.ok(SKILL.read('references/querying.md').includes('- `undated`:'));
  });

  test('undated still lists open risks under --only update-due, honoring the other filters', () => {
    const ledgers = readTab([LEDGERS], 'l').rows;
    const risks = readTab([RISKS], 'r').rows;
    const base = {
      scope: { kind: 'company' as const, keys: [], allCapabilities: false },
      only: [] as Only,
      includeDemo: false,
      limit: 100,
      today: TODAY,
      appUrl: APP,
    };
    const all = query({ ledgers, risks, cache: null, options: base })['risks'] as Answer['risks'];
    const open = all.filter((r) => r['status'] !== 'Closed');
    assert.ok(open.length >= 1, 'the fixture has an open risk');
    const [broken] = open;
    const edited = risks.map((r) => (r['risk_id'] === broken?.id ? { ...r, last_updated: '' } : r));
    const run = (only: Only) =>
      query({ ledgers, risks: edited, cache: null, options: { ...base, only } });
    const due = run(['update-due']);
    assert.deepEqual(due['undated'], [broken?.id]);
    assert.ok(!(due['risks'] as Answer['risks']).some((r) => r.id === broken?.id));
    const keeps = (flag: 'raised' | 'materialized') => (broken?.[flag] ? [broken.id] : []);
    assert.deepEqual(run(['update-due', 'open'])['undated'], [broken?.id]);
    assert.deepEqual(run(['update-due', 'raised'])['undated'], keeps('raised'));
    assert.deepEqual(run(['update-due', 'materialized'])['undated'], keeps('materialized'));
  });

  test('render prints valid JSON with one line per risk', () => {
    const risks = readTab([RISKS], 'r').rows;
    const ledgers = readTab([LEDGERS], 'l').rows;
    const answer = query({
      ledgers,
      risks,
      cache: null,
      options: {
        scope: { kind: 'company', keys: [], allCapabilities: false },
        only: [],
        includeDemo: false,
        limit: 3,
        today: TODAY,
        appUrl: APP,
      },
    });
    const text = render(answer);
    assert.deepEqual(JSON.parse(text), JSON.parse(JSON.stringify(answer)));
    assert.equal(text.split('\n').filter((l) => l.startsWith('  {"id"')).length, 3);
  });
});
