/** tpm-heads-up-onboarding contract: the state table, the five paths, and the read-only promise. */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { clean, defined, registerPackageSmoke, section, Skill, tableWith } from './skill-smoke.ts';

const SKILL = new Skill(import.meta.filename);
const PATHS = SKILL.read('references/onboarding_paths.md');
const MOVING = SKILL.read('references/moving_a_raid_log.md');
const CONFIG = SKILL.read('references/heads_up_config.md');
const STATES = [
  'Archived',
  'Enrolled, Done in Jira',
  'Enrolled',
  'Done in Jira',
  'Missing ledger',
  'Not enrolled',
  'Not found',
];

interface LedgerRow {
  link_state?: string;
  jira_status?: string;
}

interface CacheRow {
  type: string;
  status_category: string;
  l1_keys: string;
}

/** Resolve a key's state in the documented order; the first match wins. */
function stateFor({
  ledger,
  cache,
  enrolledL1s,
}: {
  ledger: LedgerRow | null;
  cache: CacheRow | null;
  enrolledL1s: Set<string>;
}): string {
  if (ledger) {
    if (ledger.link_state === 'Archived') return 'Archived';
    if (ledger.jira_status === 'Done') return 'Enrolled, Done in Jira';
    return 'Enrolled';
  }
  if (!cache) return 'Not found';
  if (cache.type === 'Capability') {
    if (cache.status_category === 'Done') return 'Done in Jira';
    if (cache.l1_keys.split(',').some((key) => enrolledL1s.has(key))) return 'Missing ledger';
  }
  return 'Not enrolled';
}

registerPackageSmoke(SKILL);

describe('state table', () => {
  test('states are listed in the order they are checked', () => {
    const rows = tableWith(
      section({ text: PATHS, title: 'Reading the state' }),
      'State',
      'How you see it'
    );
    const listed = rows.map((r) => {
      const bold = (r['How you see it'] ?? '').match(/\*\*(.+?)\*\*/)?.[1];
      assert.ok(bold !== undefined, `no bold state in ${r['How you see it']}`);
      return bold;
    });
    assert.deepEqual(
      listed.map((s) => defined(s.split(':')[0]).trim()).slice(0, 3),
      STATES.slice(0, 3)
    );
    assert.equal(listed.at(-1)?.split('.')[0], 'Not found');
    assert.ok(
      section({ text: PATHS, title: 'Reading the state' }).includes(
        'first that matches is the state'
      )
    );
  });

  test('each state resolves as documented', () => {
    const enrolled = new Set(['TPMO-9001']);
    const cases: [LedgerRow | null, CacheRow | null, string][] = [
      [{ link_state: 'Archived' }, null, 'Archived'],
      [{ link_state: 'Active', jira_status: 'Done' }, null, 'Enrolled, Done in Jira'],
      [{ link_state: 'Active', jira_status: 'To Do' }, null, 'Enrolled'],
      [null, { type: 'Capability', status_category: 'Done', l1_keys: 'TPMO-9001' }, 'Done in Jira'],
      [
        null,
        { type: 'Capability', status_category: 'In Progress', l1_keys: 'TPMO-9001' },
        'Missing ledger',
      ],
      [
        null,
        { type: 'Capability', status_category: 'In Progress', l1_keys: 'TPMO-9005' },
        'Not enrolled',
      ],
      [null, { type: 'Initiative', status_category: 'To Do', l1_keys: '' }, 'Not enrolled'],
      [null, null, 'Not found'],
    ];
    for (const [ledger, cache, expected] of cases) {
      assert.equal(stateFor({ ledger, cache, enrolledL1s: enrolled }), expected);
    }
  });

  test('columns read are the ones the state logic uses', () => {
    const rows = tableWith(section({ text: PATHS, title: 'Reading the state' }), 'Tab', 'Columns');
    const byTab = new Map(rows.map((r) => [clean(r['Tab'] ?? ''), r['Columns'] ?? '']));
    const ledgers = byTab.get('Ledgers');
    const cache = byTab.get('Jira cache');
    assert.ok(ledgers !== undefined, 'no Ledgers tab row');
    assert.ok(cache !== undefined, 'no Jira cache tab row');
    for (const column of ['link_state', 'jira_status', 'ledger_key', 'l1_key']) {
      assert.ok(ledgers.includes(column), column);
    }
    for (const column of ['status_category', 'l1_keys', 'type']) {
      assert.ok(cache.includes(column), column);
    }
  });

  test('demo initiatives are never onboarded', () => {
    assert.ok(PATHS.includes('`DEMO-`'));
  });
});

describe('paths', () => {
  test('task detection lists paths a to g', () => {
    const rows = tableWith(section({ text: SKILL.read(), title: 'Task detection' }), 'Path');
    const letters = rows.flatMap((r) => {
      const letter = (r['Path'] ?? '').match(/^([A-Z])\b/)?.[1];
      return letter === undefined ? [] : [letter];
    });
    assert.deepEqual([...new Set(letters)].sort(), [...'ABCDEFG']);
    assert.deepEqual(letters, [...letters].sort());
  });

  test('references never skip confirmation outright', () => {
    for (const [name, text] of [
      ['onboarding_paths.md', PATHS],
      ['moving_a_raid_log.md', MOVING],
    ] as const) {
      assert.doesNotMatch(text, /\bno confirmation\b|\bwithout confirmation\b/i, name);
    }
    assert.ok(
      section({ text: PATHS, title: 'Path F', level: 2 }).includes(
        'only when only a partial name was given'
      )
    );
  });

  test('every path has a section or a dedicated reference', () => {
    const lines = PATHS.split('\n');
    for (const letter of 'ABCE') {
      assert.ok(
        lines.some((line) => line.startsWith(`## Path ${letter}:`)),
        `no "## Path ${letter}:" heading`
      );
    }
    assert.ok(MOVING.includes('# Moving a RAID log into Heads Up'));
    assert.ok(SKILL.read().includes('references/moving_a_raid_log.md'));
  });

  test('enrolling is a person in the app not the agent', () => {
    const body = SKILL.read();
    assert.ok(
      section({ text: body, title: 'Limitations' }).includes(
        'it never enrolls, refreshes, accepts or changes anything'
      )
    );
    assert.ok(
      body.includes(
        'Enrolling, refreshing links, accepting drafts and sending risks to Jira are done by a person'
      )
    );
  });

  test('nobody without an assignee can enroll', () => {
    assert.ok(section({ text: PATHS, title: 'Path B', level: 2 }).includes('no assignee'));
  });

  test('who can do what names every action', () => {
    const body = section({ text: PATHS, title: 'Path E', level: 2 });
    for (const action of ['Accept or reject a draft', 'Delete', 'Enroll an initiative']) {
      assert.ok(body.includes(action), action);
    }
  });
});

describe('handoff', () => {
  test('raid log drafting is handed to the write skill after the ledger is confirmed', () => {
    const steps = section({ text: SKILL.read(), title: 'Instructions' });
    assert.ok(steps.includes('confirm the target ledger exists'));
    assert.ok(steps.includes('`tpm-heads-up-write`'));
    assert.ok(
      section({ text: SKILL.read(), title: 'Quality rules' }).includes(
        'A RAID log is never drafted in this skill'
      )
    );
  });

  test('batch limits match the write skill', () => {
    assert.ok(
      MOVING.includes('Offer batches by ledger only when there are several target ledgers')
    );
    assert.ok(MOVING.includes('**14 days**'));
    assert.ok(MOVING.includes('3 or more drafts'));
  });

  test('raid items map onto the one heads up item type', () => {
    const rows = tableWith(section({ text: MOVING, title: 'How RAID items map' }), 'In the source');
    const mapped = new Map(rows.map((r) => [r['In the source'] ?? '', r['In Heads Up'] ?? '']));
    const target = (source: string): string => {
      const value = mapped.get(source);
      assert.ok(value !== undefined, `no "${source}" row`);
      return value;
    };
    assert.ok(target('Issue (already happening)').includes('Materialized'));
    assert.ok(target('Dependency').includes('**Dependency**'));
    assert.ok(target('Decision needed').includes('**Decisions & Alignment**'));
    assert.ok(target('Assumption').includes('No home yet'));
  });
});

describe('read only', () => {
  test('only read tools are named', () => {
    const tools = new Set(
      [...SKILL.read().matchAll(/`((?:get|append|update|batch|insert|copy)_[a-z_]+)`/g)].map(
        (m) => m[1]
      )
    );
    assert.deepEqual(tools, new Set(['get_spreadsheet', 'get_values']));
  });

  test('rules keep it read only and email free', () => {
    const rules = section({ text: SKILL.read(), title: 'Rules' });
    assert.ok(rules.includes('Never call a tool that changes a spreadsheet'));
    assert.ok(rules.includes('Never show an email address'));
    assert.ok(rules.includes('Do not read tokens or credentials'));
  });

  test('it declares itself read only and has no write gate', () => {
    assert.ok((SKILL.frontmatter()['metadata.tags'] ?? '').includes('read-only'));
    assert.equal(section({ text: SKILL.read(), title: 'Write gate' }), '');
  });

  test('config links resolve from the app url', () => {
    assert.match(CONFIG, /`APP_URL`\s*\|\s*`https:\/\/[^`]+\/exec`/);
    assert.ok(CONFIG.includes('?l1=TPMO-9001'));
    assert.ok(CONFIG.includes('?l2=TPMO-9002'));
  });
});
