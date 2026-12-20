import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { isRecord, isString, readJson } from '../../../scripts/test-json.ts';
import {
  NO_NEED_TEXT,
  jiraIssues,
  needByWarning,
  parseDate,
  readAsks,
  summarize,
} from '../scripts/extract_asks.ts';
import { scan } from '../scripts/finalize_deck.ts';

const SCRIPT = join(import.meta.dirname, '..', 'scripts', 'extract_asks.ts');
const TODAY = '2026-11-18';

function withDir<T>(body: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'extract-asks-'));
  try {
    return body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function dump(payload: unknown, path: string): string {
  writeFileSync(path, JSON.stringify(payload));
  return path;
}

const EXTRACT = {
  initiative: { key: 'TPMO-9001' },
  generated: '2026-11-18',
  capabilities: [{ key: 'TPMO-9101' }, { key: 'TPMO-9102' }],
};
const HEADER = [
  'Quarter',
  'Ask Status',
  'Asking Pillar',
  'Initiative L1 Jira Key',
  'Initiative L1 Name',
  'Capability L2 Jira Key',
  'Capability L2 Name',
  'Dependency (what we need)',
  'Why / Impact',
  'Need-By (date)',
  'Priority',
  'Dependent Team',
  'Dependent Pillar',
  'Pillar Product Lead',
  'Dependency Ticket (team L3 epic)',
  'Linked in Jira?',
];

function row(kw: Record<string, string> = {}): string[] {
  const base: Record<string, string> = {
    Quarter: 'Q4 2026',
    'Ask Status': 'Committed',
    'Asking Pillar': 'Data Foundation',
    'Initiative L1 Jira Key': 'TPMO-9001',
    'Initiative L1 Name': 'Sample',
    'Capability L2 Jira Key': 'TPMO-9101',
    'Capability L2 Name': 'Sample L2',
    'Dependency (what we need)': 'Something we need',
    'Why / Impact': 'Because',
    'Need-By (date)': '2026-12-31',
    Priority: 'High',
    'Dependent Team': 'Auth',
    'Dependent Pillar': 'Frameworks',
    'Pillar Product Lead': 'Pat Lee',
    'Dependency Ticket (team L3 epic)': 'AUTH-1',
    'Linked in Jira?': 'Yes',
    ...kw,
  };
  return HEADER.map((h) => base[h] ?? '');
}

const tab = (...rows: string[][]) => ({ values: [HEADER, ...rows] });

interface Issue {
  key: string;
  fields: {
    summary: string;
    labels: string[];
    status: { name: string; statusCategory: { key: string } };
    issuelinks: unknown[];
  };
}

function issue(
  key: string,
  { cat = 'indeterminate', status = 'In Progress', labels = [] as string[] } = {}
): Issue {
  return {
    key,
    fields: {
      summary: `${key} work`,
      labels: [...labels],
      status: { name: status, statusCategory: { key: cat } },
      issuelinks: [],
    },
  };
}

interface Ask {
  id: string;
  flags: string[];
  needs_point: boolean;
  need: string;
  need_missing: boolean;
  need_by: string | null;
  need_by_text: string | null;
  ticket: string | null;
}
interface Summary {
  outbound: Ask[];
  inbound: Ask[];
  counts: Record<string, number>;
  other_inbound_teams: string[];
  warnings: string[];
  label_not_on_list: { key: string }[];
  flag_meanings: Record<string, string>;
}

interface RunOptions {
  issues?: Issue[];
  teams?: string[];
  label?: string | null;
  pillar?: string;
}

function run(
  rows: string[][],
  { issues = [], teams = [], label = null, pillar = 'Data Foundation' }: RunOptions = {}
): Summary {
  return withDir((d) => {
    const parsed = readAsks(dump(tab(...rows), join(d, 'asks.json')));
    const found = jiraIssues([dump({ issues }, join(d, 'jira.json'))]);
    return summarize({
      extract: EXTRACT,
      rows: parsed,
      issues: found,
      pillar,
      teams,
      label,
      today: TODAY,
      soon: 45,
      sheetUrl: null,
    }) as unknown as Summary;
  });
}

const ids = (asks: Ask[]) => asks.map((a) => a.id);

describe('Direction', () => {
  test('our pillar asking for our l2 is we need', () => {
    const out = run([row()]);
    assert.deepEqual(ids(out.outbound), ['A2']);
    assert.deepEqual(out.inbound, []);
  });

  test('asked of us by l2 ticket or named team', () => {
    const asked = { 'Asking Pillar': 'Sustainability', 'Initiative L1 Jira Key': 'TPMO-5' };
    const ofUs = { 'Dependent Pillar': 'Data Foundation' };
    const out = run(
      [
        row({ ...asked, ...ofUs, 'Capability L2 Jira Key': 'TPMO-9102' }),
        row({
          ...asked,
          ...ofUs,
          'Capability L2 Jira Key': 'TPMO-50',
          'Dependency Ticket (team L3 epic)': 'TPMO-9101',
        }),
        row({
          ...ofUs,
          'Asking Pillar': 'Frameworks',
          'Initiative L1 Jira Key': 'TPMO-6',
          'Capability L2 Jira Key': 'TPMO-60',
          'Dependent Team': 'Fact Repo',
          'Dependency Ticket (team L3 epic)': 'FR-1',
        }),
      ],
      { teams: ['Fact Repo'] }
    );
    assert.deepEqual(ids(out.inbound).sort(), ['A2', 'A3', 'A4']);
  });

  test('other asks of the pillar are counted not shown', () => {
    const out = run([
      row({
        'Asking Pillar': 'Frameworks',
        'Initiative L1 Jira Key': 'TPMO-6',
        'Capability L2 Jira Key': 'TPMO-60',
        'Dependent Team': 'Cube',
        'Dependent Pillar': 'Data Foundation',
      }),
    ]);
    assert.deepEqual([out.outbound, out.inbound], [[], []]);
    assert.equal(out.counts['other_inbound'], 1);
    assert.deepEqual(out.other_inbound_teams, ['Cube']);
  });

  test('a team cell matches when one named part is ours', () => {
    const asked = {
      'Asking Pillar': 'Frameworks',
      'Initiative L1 Jira Key': 'TPMO-6',
      'Capability L2 Jira Key': 'TPMO-60',
      'Dependent Pillar': 'Data Foundation',
      'Dependent Team': 'Fact Repo / Data Modeling & Extensibility',
      'Dependency Ticket (team L3 epic)': 'FR-1',
    };
    assert.deepEqual(ids(run([row(asked)], { teams: ['Fact Repo'] }).inbound), ['A2']);
  });

  test('another pillar named for our l2 is owner unclear', () => {
    const fr = { 'Asking Pillar': 'Financial Reporting', 'Initiative L1 Jira Key': 'TPMO-28' };
    const out = run([row({ ...fr, 'Dependent Pillar': 'AI & Automation' })]);
    assert.ok(out.inbound[0]?.flags.includes('OWNER UNCLEAR'));
    const rp = { 'Asking Pillar': 'Reports and Productivity', 'Initiative L1 Jira Key': 'TPMO-28' };
    const blank = run([row({ ...rp, 'Dependent Pillar': '' })]);
    assert.ok(!blank.inbound[0]?.flags.includes('OWNER UNCLEAR'));
  });

  test('intra pillar and completed rows are left out', () => {
    const out = run([
      row({ 'Ask Status': 'Not an Ask - Intra-Pillar' }),
      row({ 'Ask Status': 'Completed' }),
    ]);
    assert.deepEqual(out.outbound, []);
    assert.equal(out.counts['completed'], 1);
  });

  test('a row asked and delivered by our pillar is skipped', () => {
    const out = run([
      row({
        'Dependent Pillar': 'Data Foundation',
        'Ask Status': 'New',
        'Need-By (date)': '2026-12-01',
      }),
    ]);
    assert.deepEqual([out.outbound, out.inbound], [[], []]);
    assert.equal(out.counts['other_inbound'], 0);
  });
});

describe('Flags', () => {
  const flags = (kw: Record<string, string> = {}, issues: Issue[] = []) =>
    run([row(kw)], { issues }).outbound[0]?.flags;

  test('list statuses that mean no longer committed', () => {
    assert.deepEqual(flags({ 'Ask Status': 'Not Committed' }), ['NOT COMMITTED']);
    assert.deepEqual(flags({ 'Ask Status': 'Deferred' }), ['DEFERRED']);
    assert.deepEqual(flags({ 'Ask Status': 'Flagged' }), ['FLAGGED']);
    assert.deepEqual(flags({ 'Ask Status': 'Previously Committed' }), ['RE-CONFIRM']);
  });

  test('past need by unless the ticket is done', () => {
    assert.ok(flags({ 'Need-By (date)': '2026-11-1' })?.includes('PAST NEED-BY'));
    const done = flags({ 'Need-By (date)': '2026-11-01' }, [
      issue('AUTH-1', { cat: 'done', status: 'Closed' }),
    ]);
    assert.deepEqual(done, ['DONE IN JIRA']);
  });

  test('not started only when the need by is close', () => {
    const todo = [issue('AUTH-1', { cat: 'new', status: 'New' })];
    assert.deepEqual(flags({ 'Need-By (date)': '2026-12-31' }, todo), ['NOT STARTED']);
    assert.deepEqual(flags({ 'Need-By (date)': '2027-03-31' }, todo), []);
  });

  test('a late ask whose ticket is not started shows both flags', () => {
    const todo = [issue('AUTH-1', { cat: 'new', status: 'New' })];
    const late = { 'Need-By (date)': '2026-11-01' };
    assert.deepEqual(flags(late, todo), ['PAST NEED-BY', 'NOT STARTED']);
    const started = [issue('AUTH-1', { cat: 'indeterminate', status: 'In Progress' })];
    assert.deepEqual(flags(late, started), ['PAST NEED-BY']);
  });

  test('uncommitted with a close need by', () => {
    const scoping = { 'Ask Status': 'Needs Scoping' };
    assert.deepEqual(flags({ ...scoping, 'Need-By (date)': '2026-12-15' }), ['NOT COMMITTED YET']);
    assert.deepEqual(flags({ ...scoping, 'Need-By (date)': '2027-03-31' }), []);
  });

  test('hygiene flags do not ask for a talking point', () => {
    const out = run([row({ 'Dependency Ticket (team L3 epic)': 'N/A', 'Need-By (date)': '' })]);
    const a = out.outbound[0];
    assert.deepEqual(a?.flags, ['NOT LINKED', 'NO NEED-BY']);
    assert.equal(a?.needs_point, false);
  });

  test('asap is kept as text and not flagged as missing', () => {
    const a = run([row({ 'Need-By (date)': 'ASAP' })]).outbound[0];
    assert.deepEqual([a?.need_by, a?.need_by_text], [null, 'ASAP']);
    assert.ok(!a?.flags.includes('NO NEED-BY'));
  });

  test('sheet date formats still flag a past need by', () => {
    assert.ok(flags({ 'Need-By (date)': '11/1/2026' })?.includes('PAST NEED-BY'));
    assert.ok(flags({ 'Need-By (date)': 'Nov 1, 2026' })?.includes('PAST NEED-BY'));
    assert.ok(flags({ 'Need-By (date)': '11/1/26' })?.includes('PAST NEED-BY'));
  });

  test('text that is not a date is warned and shown as written', () => {
    const out = run([row({ 'Need-By (date)': 'end of sprint' })]);
    const a = out.outbound[0];
    assert.deepEqual([a?.need_by, a?.need_by_text], [null, 'end of sprint']);
    assert.ok(!a?.flags.includes('NO NEED-BY'));
    assert.ok(out.warnings.some((w) => w.includes('end of sprint')));
    assert.deepEqual(run([row({ 'Need-By (date)': 'Q1 2027' })]).warnings, []);
  });

  test('a blank dependency shows the ticket summary or a placeholder', () => {
    const blank = { 'Dependency (what we need)': '' };
    const withTicket = run([row(blank)], { issues: [issue('AUTH-1')] });
    assert.equal(withTicket.outbound[0]?.need, 'AUTH-1 work');
    assert.ok(withTicket.warnings.some((w) => w.includes('no Dependency text')));
    assert.equal(withTicket.outbound[0]?.need_missing, false);
    const without = run([row(blank)]);
    assert.equal(without.outbound[0]?.need, NO_NEED_TEXT);
    assert.equal(without.outbound[0]?.need_missing, true);
    assert.equal(run([row()]).outbound[0]?.need_missing, false);
    assert.ok([...without.outbound, ...without.inbound].every((a) => a.need));
  });

  test('the placeholder stays bracketed so finalize keeps it for the leads', () => {
    const cell = {
      text: { textElements: [{ textRun: { content: `${NO_NEED_TEXT}  CUBE-11\n` } }] },
    };
    const deck = {
      slides: [
        {
          objectId: 's7',
          pageElements: [{ objectId: 'asks_tb', table: { tableRows: [{ tableCells: [cell] }] } }],
        },
      ],
    };
    const [items] = scan(deck);
    assert.deepEqual(
      items.map((i) => i.kind),
      ['bracket']
    );
  });

  test('the first key in a ticket cell is the ticket', () => {
    const cell = 'https://jira.example.com/browse/CUBE-1105 (epic)';
    const out = run([row({ 'Dependency Ticket (team L3 epic)': cell })], {
      issues: [issue('CUBE-1105', { cat: 'done', status: 'Closed' })],
    });
    assert.equal(out.outbound[0]?.ticket, 'CUBE-1105');
    assert.deepEqual(out.outbound[0]?.flags, ['DONE IN JIRA']);
  });
});

describe('Output', () => {
  test('slipping asks come first then by need by', () => {
    const out = run([
      row({ 'Need-By (date)': '2027-01-31' }),
      row({ 'Ask Status': 'Not Committed', 'Need-By (date)': '2027-02-15' }),
      row({ 'Need-By (date)': '2026-12-15' }),
    ]);
    assert.deepEqual(ids(out.outbound), ['A3', 'A4', 'A2']);
    assert.equal(out.counts['needs_point'], 1);
  });

  test('label finds jira asks missing from the list', () => {
    const labelled = [
      issue('AUTH-1', { labels: ['df-ask'] }),
      issue('CUBE-9', { labels: ['df-ask'] }),
    ];
    const out = run([row()], { issues: labelled, label: 'df-ask' });
    assert.deepEqual(
      out.label_not_on_list.map((x) => x.key),
      ['CUBE-9']
    );
  });

  test('a labelled issue linked to our l2 is shown as not on list', () => {
    const linked = issue('SUS-9', { labels: ['df-ask'] });
    linked.fields.issuelinks = [{ outwardIssue: { key: 'TPMO-9102' } }];
    const out = run([row()], { issues: [linked], label: 'df-ask' });
    assert.deepEqual(
      out.inbound.map((a) => [a.id, a.flags]),
      [['SUS-9', ['NOT ON LIST']]]
    );
    assert.deepEqual(out.label_not_on_list, []);
  });

  test('flag meanings cover every flag used', () => {
    const out = run([row({ 'Ask Status': 'Deferred' })]);
    assert.deepEqual(Object.keys(out.flag_meanings), ['DEFERRED']);
  });
});

function cli(args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
}

describe('Cli', () => {
  test('columns by name and the pillar inferred from the list', () => {
    withDir((d) => {
      const values = [[...HEADER].reverse(), row().reverse()];
      const asks = dump({ values }, join(d, 'asks.json'));
      const ex = dump(EXTRACT, join(d, 'extract.json'));
      const out = join(d, 'out.json');
      const r = cli(['--extract', ex, '--asks', asks, '--out', out]);
      assert.equal(r.status, 0, r.stderr);
      const data = readJson(
        out,
        (value): value is Summary & { pillar: string } =>
          isRecord(value) && isString(value['pillar']) && isRecord(value['counts']),
        'asks summary'
      );
      assert.deepEqual([data.pillar, data.counts['outbound']], ['Data Foundation', 1]);
    });
  });

  test('list tickets names what to fetch', () => {
    withDir((d) => {
      const tbd = row({ 'Dependency Ticket (team L3 epic)': 'TBD' });
      const asks = dump(tab(row(), tbd), join(d, 'asks.json'));
      const ex = dump(EXTRACT, join(d, 'extract.json'));
      const r = cli(['--extract', ex, '--asks', asks, '--label', 'df-ask', '--list-tickets']);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout), { keys: ['AUTH-1'], jql: 'labels = "df-ask"' });
    });
  });

  test('missing column or unknown pillar exits 2', () => {
    withDir((d) => {
      const ex = dump(EXTRACT, join(d, 'extract.json'));
      const bad = dump({ values: [['Quarter']] }, join(d, 'bad.json'));
      let r = cli(['--extract', ex, '--asks', bad]);
      assert.equal(r.status, 2);
      assert.ok(r.stderr.includes('missing columns'));
      const other = dump(tab(row({ 'Initiative L1 Jira Key': 'TPMO-1' })), join(d, 'other.json'));
      r = cli(['--extract', ex, '--asks', other]);
      assert.equal(r.status, 2);
      assert.ok(r.stderr.includes('pass --pillar'));
    });
  });

  test('a bad today exits 2', () => {
    withDir((d) => {
      const asks = dump(tab(row()), join(d, 'asks.json'));
      const ex = dump(EXTRACT, join(d, 'extract.json'));
      const r = cli(['--extract', ex, '--asks', asks, '--today', '11/18/2026']);
      assert.equal(r.status, 2);
      assert.ok(r.stderr.includes('YYYY-MM-DD'));
    });
  });
});

describe('Need-by dates', () => {
  test('a leap day parses only in a leap year, in every sheet format', () => {
    for (const text of ['2028-02-29', '2/29/2028', 'Feb 29, 2028', '2/29/28']) {
      assert.equal(parseDate(text), '2028-02-29', text);
    }
    for (const text of ['2027-02-29', '2/29/2027', 'Feb 29, 2027']) {
      assert.equal(parseDate(text), null, text);
      assert.ok(needByWarning(text, null)?.includes(text), text);
    }
  });

  test('a day past the end of the month is not a date', () => {
    assert.equal(parseDate('4/31/2026'), null);
    assert.equal(parseDate('2026-04-31'), null);
    assert.equal(parseDate('2026-04-30'), '2026-04-30');
  });

  test('the soon window counts across a leap day', () => {
    const soon = (needBy: string, today: string) =>
      withDir((d) => {
        const parsed = readAsks(
          dump(
            tab(row({ 'Ask Status': 'Needs Scoping', 'Need-By (date)': needBy })),
            join(d, 'a.json')
          )
        );
        const out = summarize({
          extract: EXTRACT,
          rows: parsed,
          issues: new Map(),
          pillar: 'Data Foundation',
          teams: [],
          label: null,
          today,
          soon: 45,
          sheetUrl: null,
        });
        return (out as unknown as Summary).outbound[0]?.flags;
      });
    assert.deepEqual(soon('2028-04-14', '2028-02-29'), ['NOT COMMITTED YET']);
    assert.deepEqual(soon('2028-04-15', '2028-02-29'), []);
    assert.deepEqual(soon('2028-04-14', '2028-02-28'), []);
    assert.deepEqual(soon('2027-04-14', '2027-02-28'), ['NOT COMMITTED YET']);
    assert.deepEqual(soon('2027-04-15', '2027-02-28'), []);
  });

  test('a need-by on today is not past, the day before is', () => {
    const flagsOn = (needBy: string) =>
      run([row({ 'Need-By (date)': needBy })]).outbound[0]?.flags ?? [];
    assert.ok(!flagsOn(TODAY).includes('PAST NEED-BY'));
    assert.ok(flagsOn('2026-11-17').includes('PAST NEED-BY'));
  });
});
