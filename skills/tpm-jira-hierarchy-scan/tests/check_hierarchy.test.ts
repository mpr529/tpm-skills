import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { isArrayOf, isRecord, isUnknown, parseJson, readJson } from '../../../scripts/test-json.ts';
import {
  check,
  countedTwiceFlags,
  ALL_CHECKS,
  EXIT_INPUT,
  EXIT_OK,
  type Exception,
  type Flag,
  type Issue,
  isYearBucket,
  lostFlag,
  main,
  markdown,
  MAX_HOPS,
  parentGraph,
  resolveChain,
  type Result,
  siblingFlags,
  upwardIssue,
} from '../scripts/check_hierarchy.ts';

const FIXTURES = join(import.meta.dirname, 'fixtures', 'hierarchy');
const TODAY = new Date('2026-12-09T00:00:00Z');
const NOVEMBER = new Date('2026-11-09T00:00:00Z');
const fixture = (name: string) => join(FIXTURES, `${name}.json`);
const issues = (name: string): Issue[] => {
  const data = readJson(fixture(name), isUnknown);
  const list = Array.isArray(data) ? data : isRecord(data) ? data['issues'] : undefined;
  assert.ok(isArrayOf(isRecord)(list), `${name}: expected an issue list`);
  return list as Issue[];
};
const EPICS = issues('epics');
const PARENTS = issues('parents');
const CHILDREN = issues('children');
const CHANGELOG = issues('changelog');
const EXCEPTIONS = readJson(fixture('exceptions'), isArrayOf(isRecord)) as unknown as Exception[];

function run(today = TODAY, exceptions: Exception[] = EXCEPTIONS): Result {
  return check({
    epics: EPICS,
    parents: PARENTS,
    children: CHILDREN,
    changelog: CHANGELOG,
    exceptions,
    today,
  });
}

const flagsFor = (result: Result, key: string): Flag[] => result.flags.filter((f) => f.key === key);
const checksFor = (result: Result, key: string): number[] =>
  flagsFor(result, key).map((f) => f.check);
const chainFor = (result: Result, key: string) => result.chains.find((c) => c.key === key);

describe('chains', () => {
  const graph = parentGraph([...PARENTS, ...EPICS]);

  test('an epic under an L2 resolves to its initiative and L2', () => {
    assert.deepEqual(resolveChain('ABC-1', graph), {
      key: 'ABC-1',
      initiative: 'TPMO-9000',
      l2: 'TPMO-9001',
      ktlo: false,
      reason: 'resolved',
    });
  });

  test('a chain through a container resolves', () => {
    assert.equal(resolveChain('ABC-8', graph).l2, 'TPMO-9001');
  });

  test(`a chain of exactly ${MAX_HOPS} hops resolves and one more is too deep`, () => {
    assert.equal(resolveChain('ABC-11', graph).reason, 'resolved');
    assert.equal(resolveChain('ABC-10', graph).reason, 'too-deep');
  });

  test('a cycle stops without resolving', () => {
    assert.equal(resolveChain('ABC-9', graph).reason, 'cycle');
  });

  test('an epic with no link is no-link and a chain into KTLO is KTLO', () => {
    assert.equal(resolveChain('ABC-12', graph).reason, 'no-link');
    assert.equal(resolveChain('ABC-13', graph).ktlo, true);
  });

  test('a direct Initiative parent makes the epic its own L2 (the Capability group)', () => {
    assert.equal(resolveChain('ABC-5', graph).l2, 'ABC-5');
  });

  test('a direct Initiative parent wins over a container chain listed first, as in the Gap Finder', () => {
    assert.deepEqual(resolveChain('ABC-18', graph), {
      key: 'ABC-18',
      initiative: 'TPMO-9200',
      l2: 'ABC-18',
      ktlo: false,
      reason: 'resolved',
    });
  });

  test('links are read by their "partly makes up" direction, either way round', () => {
    assert.equal(resolveChain('ABC-19', graph).l2, 'TPMO-9001');
    assert.deepEqual(graph.parents.get('ABC-70'), ['TPMO-9001']);
    assert.equal(
      upwardIssue({
        type: { name: 'Related', outward: 'relates to' },
        outwardIssue: { key: 'X-1' },
      }),
      undefined
    );
    assert.equal(
      upwardIssue({
        type: { name: 'Contents', inward: 'is made up of' },
        inwardIssue: { key: 'X-2' },
      }),
      undefined
    );
  });
});

describe('parity with the Gap Finder', () => {
  // Recorded from the Gap Finder's own resolveEpic over these fixtures; see the file's note.
  const recorded = readJson(fixture('gap-finder-resolve'), isRecord) as unknown as {
    epics: Record<
      string,
      { found: boolean; initiativeKey: string | null; capabilityKey: string | null }
    >;
  };
  const result = run();

  test('every open epic resolves to the initiative and L2 the Gap Finder recorded', () => {
    const keys = Object.keys(recorded.epics);
    assert.ok(keys.length > 20);
    for (const key of keys) {
      const expected = recorded.epics[key];
      const chain = chainFor(result, key);
      assert.ok(expected && chain, key);
      if (expected.found) {
        assert.deepEqual(
          { initiative: chain.initiative, l2: chain.l2, ktlo: chain.ktlo },
          { initiative: expected.initiativeKey, l2: expected.capabilityKey, ktlo: false },
          key
        );
      } else {
        // No initiative chain: the Gap Finder ignores KTLO here, so only a KTLO chain may remain.
        assert.ok(!chain.initiative || chain.ktlo, key);
      }
    }
  });
});

describe('checks 1 and 2', () => {
  const result = run();

  test('check 1: two L2 parents, and a container plus a direct link', () => {
    assert.match(flagsFor(result, 'ABC-3')[0]?.wrong ?? '', /two L2s: TPMO-9001, TPMO-9002/);
    assert.match(flagsFor(result, 'ABC-7')[0]?.wrong ?? '', /via ABC-70 and directly/);
  });

  test('a container-only chain is never flagged', () => {
    assert.deepEqual(checksFor(result, 'ABC-8'), []);
  });

  test('the Gap Finder cases are left to the Gap Finder', () => {
    // Direct Initiative (Capability group), KTLO plus an initiative (dual-linked), a parent that is
    // not an L2, no link, and a direct Initiative next to a container chain.
    for (const key of ['ABC-5', 'ABC-4', 'ABC-6', 'ABC-12', 'ABC-18']) {
      assert.deepEqual(checksFor(run(TODAY, []), key), [], key);
    }
    assert.equal('noTpmoChain' in result, false);
  });

  test('check 2: milestone siblings under different L2s are both flagged', () => {
    assert.deepEqual(checksFor(result, 'ABC-1'), [2]);
    assert.deepEqual(checksFor(result, 'ABC-2'), [2]);
  });

  test('check 2 ignores siblings linked straight to the same Initiative or to KTLO', () => {
    for (const key of ['ABC-14', 'ABC-15', 'ABC-16', 'ABC-17']) {
      assert.deepEqual(checksFor(result, key), [], key);
    }
  });

  test('a chain into KTLO is KTLO', () => {
    assert.equal(chainFor(result, 'ABC-13')?.ktlo, true);
  });
});

describe('checks 3 to 5', () => {
  const result = run();

  test('check 3: a recent closed epic with open tickets, counted by status', () => {
    assert.match(
      flagsFor(result, 'ABC-20')[0]?.wrong ?? '',
      /2 open tickets \(1 Backlog, 1 In Progress\)/
    );
  });

  test('check 3 skips an Inactive epic and one closed outside the window', () => {
    assert.deepEqual(checksFor(result, 'ABC-21'), []);
    assert.deepEqual(checksFor(result, 'ABC-22'), []);
  });

  test('check 4: a cleared Epic Link, noting a closed epic', () => {
    assert.match(
      flagsFor(result, 'ABC-100')[0]?.wrong ?? '',
      /ABC-20 on 2026-12-02 \(that epic is now closed\)/
    );
    assert.match(flagsFor(result, 'ABC-101')[0]?.wrong ?? '', /ABC-31 on 2026-11-05$/);
  });

  test('check 4 never flags a ticket that never had an epic or still has one', () => {
    assert.deepEqual(checksFor(result, 'ABC-102'), []);
    assert.deepEqual(checksFor(result, 'ABC-103'), []);
  });

  test('check 5: idle tickets suggest parking; recent or started tickets do not', () => {
    assert.equal(flagsFor(result, 'ABC-31')[0]?.action, 'Park it? (tpm-jira-park-epic)');
    assert.deepEqual(checksFor(result, 'ABC-32'), []);
    assert.deepEqual(checksFor(result, 'ABC-35'), []);
  });

  test('check 5 skips Inactive epics', () => {
    assert.deepEqual(checksFor(result, 'ABC-34'), []);
    assert.equal(result.skipped.inactive, 2);
  });

  test('year buckets are flagged only in December', () => {
    assert.deepEqual(checksFor(result, 'ABC-33'), [5]);
    const november = run(NOVEMBER);
    assert.deepEqual(checksFor(november, 'ABC-33'), []);
    assert.equal(november.skipped.yearBuckets, 4);
  });

  test('in December an active bucket for this year is flagged to close; a later year is not', () => {
    const active = result.flags.find((f) => f.key === 'ABC-36');
    assert.equal(active?.check, 5);
    assert.match(active?.wrong ?? '', /Year bucket still open in December with 1 open tickets/);
    assert.equal(active?.action, 'Close before cloning the 2027 bucket');
    const stale = result.flags.find((f) => f.key === 'ABC-33');
    assert.equal(stale?.action, 'Close before cloning the 2027 bucket');
    assert.deepEqual(checksFor(result, 'ABC-37'), []);
  });

  test("in December a later year's bucket is skipped, never flagged as stale", () => {
    assert.deepEqual(checksFor(result, 'ABC-38'), []);
    assert.equal(result.skipped.yearBuckets, 2);
  });
});

describe('exceptions and output', () => {
  test('a listed exception suppresses its check, or every check when none is named', () => {
    const result = run();
    assert.deepEqual(checksFor(result, 'ABC-30'), []);
    assert.deepEqual(checksFor(result, 'ABC-39'), []);
    assert.equal(result.skipped.exceptions, 2);
    const unsuppressed = run(TODAY, []);
    assert.deepEqual(checksFor(unsuppressed, 'ABC-30'), [5]);
    assert.deepEqual(checksFor(unsuppressed, 'ABC-39'), [5]);
  });

  test('flags are sorted by check, then key', () => {
    const checks = run().flags.map((f) => f.check);
    assert.deepEqual(
      checks,
      [...checks].sort((a, b) => a - b)
    );
  });

  test('the Markdown table uses the SKILL.md columns and KEY (Summary)', () => {
    const table = markdown(run()).split('\n');
    assert.equal(
      table[0],
      "| # | Check | Ticket | What's wrong | Suggested action | Owner | Status |"
    );
    assert.match(table[2] ?? '', /^\| 1 \| 1 \| ABC-3 \(Saved Searches\) \|.*\| New \|$/);
    assert.equal(table.at(-1), 'Checks run: 1, 2, 3, 4, 5.');
  });

  test('checks that need missing input are reported as not run', () => {
    assert.deepEqual(run().checksRun, ALL_CHECKS);
    const bare = check({ epics: EPICS, parents: PARENTS, today: TODAY });
    assert.deepEqual(bare.checksRun, [1, 2]);
    assert.equal(
      markdown(bare).split('\n').at(-1),
      'Checks run: 1, 2. Not run: 3, 4, 5 (missing input).'
    );
  });
});

describe('command line', () => {
  test('no input exits with the input error', () => {
    assert.equal(main([]), EXIT_INPUT);
  });

  test('a bad date or format exits with the input error', () => {
    assert.equal(main(['--epics', fixture('epics'), '--today', '12/09/2026']), EXIT_INPUT);
    assert.equal(main(['--epics', fixture('epics'), '--format', 'html']), EXIT_INPUT);
  });

  test('a date that is not on the calendar exits with the input error', () => {
    for (const today of ['2026-13-45', '2026-02-31', '2026-00-10']) {
      assert.equal(main(['--epics', fixture('epics'), '--today', today]), EXIT_INPUT, today);
    }
  });

  test('a missing file exits with the input error', () => {
    assert.equal(main(['--epics', join(FIXTURES, 'missing.json')]), EXIT_INPUT);
  });

  test('a list entry that is not an object exits with the input error', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hierarchy-'));
    const write = (name: string, body: string): string => {
      const path = join(dir, name);
      writeFileSync(path, body);
      return path;
    };
    assert.equal(main(['--epics', write('null.json', 'null')]), EXIT_INPUT);
    assert.equal(main(['--epics', write('epics.json', '[null]')]), EXIT_INPUT);
    assert.equal(main(['--epics', write('issues.json', '{"issues": [3]}')]), EXIT_INPUT);
    for (const body of ['[null]', '[{"check": 5}]', '[{"key": "ABC-1", "check": "5"}]']) {
      const exceptions = write('exceptions.json', body);
      assert.equal(
        main(['--epics', fixture('epics'), '--exceptions', exceptions]),
        EXIT_INPUT,
        body
      );
    }
  });

  test('a full run exits cleanly and prints JSON', () => {
    const logged: string[] = [];
    const original = console.log;
    console.log = (text: string) => logged.push(text);
    try {
      const code = main([
        '--epics',
        fixture('epics'),
        '--parents',
        fixture('parents'),
        '--children',
        fixture('children'),
        '--today',
        '2026-12-09',
      ]);
      assert.equal(code, EXIT_OK);
    } finally {
      console.log = original;
    }
    const printed = parseJson(logged.join('\n'), isRecord, 'stdout');
    assert.ok(isArrayOf(isRecord)(printed['flags']) && printed['flags'].length > 0);
    assert.ok(readFileSync(fixture('epics'), 'utf8').includes('ABC-1'));
  });
});

const UP = { name: 'Contents', inward: 'is made up of', outward: 'partly makes up' };
function epic(key: string, summary: string, ups: [string, string][] = []): Issue {
  return {
    key,
    fields: {
      summary,
      issuetype: { name: 'Epic' },
      issuelinks: ups.map(([up, type]) => ({
        type: UP,
        outwardIssue: { key: up, fields: { issuetype: { name: type } } },
      })),
    },
  };
}

describe('review fixes', () => {
  test('check 1 leaves a direct L2 plus a container into KTLO to the Gap Finder', () => {
    const linked = [
      epic('ABC-9', 'Report Exports', [
        ['TPMO-9001', 'Epic'],
        ['ABC-70', 'Epic'],
      ]),
      epic('ABC-70', 'Maintenance Container', [['TPMO-817', 'Initiative']]),
      epic('TPMO-9001', 'Search Speed', [['TPMO-9000', 'Initiative']]),
    ];
    const graph = parentGraph(linked);
    assert.equal(resolveChain('ABC-70', graph).ktlo, true);
    assert.deepEqual(countedTwiceFlags(linked[0] as Issue, graph), []);
  });

  test('check 2 groups a bare summary with its suffixed sibling', () => {
    const a = epic('ABC-50', 'Search Filters');
    const b = epic('ABC-51', 'Search Filters Phase 2');
    const chains = new Map([
      [
        'ABC-50',
        {
          key: 'ABC-50',
          initiative: 'TPMO-9000',
          l2: 'TPMO-9001',
          ktlo: false,
          reason: 'resolved',
        },
      ],
      [
        'ABC-51',
        {
          key: 'ABC-51',
          initiative: 'TPMO-9000',
          l2: 'TPMO-9002',
          ktlo: false,
          reason: 'resolved',
        },
      ],
    ]);
    assert.deepEqual(
      siblingFlags([a, b], chains as Parameters<typeof siblingFlags>[1]).map((f) => f.key),
      ['ABC-50', 'ABC-51']
    );
    const twins = new Map([...chains].map(([k, c]) => [k, c]));
    assert.deepEqual(
      siblingFlags(
        [epic('ABC-50', 'Search Filters'), epic('ABC-52', 'Search Filters')],
        twins as Parameters<typeof siblingFlags>[1]
      ),
      []
    );
  });

  test('a year bucket needs the bucket shape, not just a year', () => {
    for (const summary of [
      '2026 Support Bucket',
      'Tech Debt (2026)',
      'AI Tooling and Observability - 2026',
      'Backlog for all FRESH a11y tickets for 2026',
      'Tools 🪣',
    ]) {
      assert.equal(isYearBucket(summary), true, summary);
    }
    for (const summary of [
      'Java 2025 LTS migration',
      'Migrate reports to Java 2025 LTS',
      'Q1 2026 | Amplitude',
      '2026-Q1-Support',
      'Amplitude Q4 2025',
      'Shell: Analytics (old error from 2024)',
    ]) {
      assert.equal(isYearBucket(summary), false, summary);
    }
  });

  test('check 4 reads a cleared Epic Link with no toString key, and orders by time', () => {
    const ticket: Issue = {
      key: 'ABC-110',
      fields: { summary: 'Orphan', issuetype: { name: 'Story' }, resolution: null },
      changelog: {
        histories: [
          // Later in time, earlier as a string: 10:00 at -0600 is 16:00 UTC.
          {
            created: '2026-12-02T10:00:00.000-0600',
            items: [{ field: 'Epic Link', from: 'ABC-20', fromString: 'ABC-20', to: null }],
          },
          {
            created: '2026-12-02T15:00:00.000+0000',
            items: [{ field: 'Epic Link', fromString: 'ABC-19', toString: 'ABC-20' }],
          },
        ],
      },
    };
    assert.match(lostFlag(ticket, new Set())?.wrong ?? '', /Lost its epic ABC-20 on 2026-12-02/);
  });
});
