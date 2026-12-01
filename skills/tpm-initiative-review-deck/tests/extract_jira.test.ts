import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';

import {
  DEFAULT_CHANGELOG_NAMES,
  DEFAULT_FIELDS,
  MAX_GROUPS,
  MAX_GROUP_DESCRIPTION,
  MAX_GROUP_HEADING,
  buildCapability,
  buildRoles,
  computeSignals,
  customerZero,
  humanizeMentions,
  jiraBaseUrl,
  milestoneFromDescription,
  movesSince,
  personNames,
  personSection,
  reviewGroups,
  section,
} from '../scripts/extract_jira.ts';
import type { Capability, Group, Move, Role } from '../scripts/extract_jira.ts';
import { defined } from './assert-defined.ts';
import { isArrayOf, isRecord, readJson } from './test-json.ts';

const HERE = import.meta.dirname;
const SCRIPT = join(HERE, '..', 'scripts', 'extract_jira.ts');
const FIXTURES = join(HERE, 'fixtures');
const INITIATIVE = join(FIXTURES, 'jira_initiative.json');
const EPICS = join(FIXTURES, 'jira_epics.json');

interface Fields {
  assignee?: unknown;
  description: string;
  issuelinks: { inwardIssue?: { key: string } }[];
  labels?: string[];
  customfield_39721?: unknown;
}
interface Payload {
  results: { data: { key: string; fields: Fields } }[];
}
interface Leads {
  pmo: string | null;
  product: string | null;
  engineering: string | null;
  ux: string | null;
}
interface Extract {
  initiative: { title: string; rag: string; leads: Leads };
  baseline_date: string;
  capabilities: (Capability & { key: string })[];
  groups: Group[] | null;
  signals: {
    em_load: Record<string, unknown>;
    green_with_written_risk: string[];
    stale_updates: string[];
    provisional_language: string[];
    passed_dates: unknown[];
    quarter_clusters: Record<string, unknown>;
    moves: unknown[];
    role_load: Record<string, Record<string, unknown>>;
  };
}

function run(args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
}

const isPayload = (value: unknown): value is Payload =>
  isRecord(value) && isArrayOf(isRecord)(value['results']);
const isExtract = (value: unknown): value is Extract =>
  isRecord(value) && isRecord(value['initiative']) && Array.isArray(value['capabilities']);
const loadPayload = (path: string) => readJson(path, isPayload, path);
const firstFields = (payload: Payload) => defined(payload.results[0]).data.fields;
const byKey = (data: Extract) => new Map(data.capabilities.map((c) => [c.key, c]));
const roleMap = (roles: Role[]) => Object.fromEntries(roles.map((r) => [r.role, r.name]));
const BASE = ['--initiative-key', 'TPMO-9001', '--generated', '2026-11-03'];

describe('ExtractJiraTest', () => {
  let tmp = '';
  let out = '';
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'extract-jira-'));
    out = join(tmp, 'extract.json');
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  function extract(extra: string[] = [], inputs: string[] = [INITIATIVE, EPICS]): Extract {
    const result = run([...BASE, '--out', out, ...extra, ...inputs]);
    assert.equal(result.status, 0, result.stderr);
    return readJson(out, isExtract, 'extract.json');
  }

  function dumpTo(name: string, payload: unknown): string {
    const path = join(tmp, name);
    writeFileSync(path, JSON.stringify(payload));
    return path;
  }

  test('capabilities follow the contents links and skip other link types', () => {
    const keys = extract().capabilities.map((c) => c.key);
    assert.deepEqual(
      keys,
      Array.from({ length: 8 }, (_, i) => `TPMO-91${String(i + 1).padStart(2, '0')}`)
    );
    assert.ok(!keys.includes('TPMO-9999'));
  });

  test('initiative fields and leads', () => {
    const ini = extract().initiative;
    assert.equal(ini.title, 'Example Platform Reliability');
    assert.equal(ini.rag, 'On Track (Green)');
    assert.deepEqual(ini.leads, {
      pmo: 'Riley Park',
      product: 'Pat Morgan',
      engineering: 'Jordan Lee',
      ux: 'Casey Kim',
    });
  });

  test('status update date handles two and four digit years', () => {
    const caps = byKey(extract());
    assert.equal(caps.get('TPMO-9101')?.update, '2026-11-02');
    assert.equal(caps.get('TPMO-9103')?.update, '2026-11-03');
    assert.equal(caps.get('TPMO-9106')?.update, null);
  });

  test('placeholder sections are empty and real ones are kept', () => {
    const caps = byKey(extract());
    assert.equal(caps.get('TPMO-9101')?.blockers, '');
    assert.equal(caps.get('TPMO-9103')?.risks, '');
    assert.equal(caps.get('TPMO-9102')?.blockers, 'On hold until requirements are written.');
    assert.equal(caps.get('TPMO-9105')?.risks, 'Vendor support load competes with roadmap work.');
  });

  test('moves are limited to the baseline window', () => {
    const data = extract();
    assert.equal(data.baseline_date, '2026-10-20');
    const moves = data.capabilities.flatMap((c) => c.moves);
    assert.deepEqual(
      moves.map((m) => [m.date, m.from, m.to]),
      [['2026-10-28', '2026-12-31', '2027-01-31']]
    );
  });

  test('a prior review date becomes the baseline', () => {
    const data = extract(['--prior-date', '2026-09-01']);
    assert.equal(data.baseline_date, '2026-09-01');
    assert.equal(data.capabilities.flatMap((c) => c.moves).length, 2);
  });

  test('signals', () => {
    const signals = extract().signals;
    assert.deepEqual(signals.em_load['Alex Rivera'], {
      open: 4,
      at_risk: 2,
      keys: ['TPMO-9101', 'TPMO-9103', 'TPMO-9105', 'TPMO-9108'],
    });
    assert.deepEqual(signals.green_with_written_risk, ['TPMO-9105']);
    assert.deepEqual(signals.stale_updates, ['TPMO-9105']);
    assert.deepEqual(signals.provisional_language, ['TPMO-9103']);
    assert.deepEqual(signals.passed_dates, [
      { key: 'TPMO-9108', field: 'eap', date: '2026-09-30' },
    ]);
    assert.deepEqual(signals.quarter_clusters['2027 Q1'], {
      capabilities: 4,
      not_started: 1,
      keys: ['TPMO-9101', 'TPMO-9105', 'TPMO-9106', 'TPMO-9108'],
    });
    assert.equal(signals.moves.length, 1);
  });

  test('a status update goes stale after fourteen days', () => {
    const caps = extract().capabilities;
    const staleOn = (generated: string) => computeSignals(caps, generated)['stale_updates'];
    assert.deepEqual(staleOn('2026-10-15'), []);
    assert.deepEqual(staleOn('2026-10-16'), ['TPMO-9105']);
  });

  test('missing epics exit 3 and list the keys to fetch', () => {
    const result = run([...BASE, '--out', out, INITIATIVE]);
    assert.equal(result.status, 3);
    assert.ok(result.stderr.includes('TPMO-9101'));
    assert.equal(existsSync(out), false);
  });

  test('missing initiative exit 3', () => {
    const result = run([...BASE, '--out', out, EPICS]);
    assert.equal(result.status, 3);
    assert.ok(result.stderr.includes('fetch it'));
  });

  test('a key that is not an initiative exit 2', () => {
    const result = run([
      '--initiative-key',
      'TPMO-9101',
      '--generated',
      '2026-11-03',
      '--out',
      out,
      INITIATIVE,
      EPICS,
    ]);
    assert.equal(result.status, 2);
    assert.ok(result.stderr.includes('Epic, not an Initiative'));
  });

  test('bad date exit 2', () => {
    const result = run([
      '--initiative-key',
      'TPMO-9001',
      '--generated',
      '11/03/2026',
      '--out',
      out,
      INITIATIVE,
      EPICS,
    ]);
    assert.equal(result.status, 2);
  });

  test('roles combine fields and description headings', () => {
    const roles = defined(byKey(extract()).get('TPMO-9101')).roles;
    assert.deepEqual(roleMap(roles), {
      PM: 'Pat Morgan',
      EM: 'Alex Rivera',
      Eng: 'Sam Ortiz',
      UX: 'Dana Cho',
      TPM: 'Riley Park',
    });
    assert.deepEqual(
      roles.slice(0, 2).map((r) => r.role),
      ['PM', 'EM']
    );
  });

  test('roles fall back to assignee and skip unknowns', () => {
    const cap = defined(byKey(extract()).get('TPMO-9102'));
    const roles = roleMap(cap.roles);
    assert.ok(!('UX' in roles));
    assert.ok(!('Eng' in roles));
    assert.equal(roles['TPM'] ?? null, cap.assignee || null);
  });

  test('role load counts open capabilities per person', () => {
    const load = extract().signals.role_load;
    assert.deepEqual(new Set(Object.keys(load)), new Set(['EM', 'Eng', 'UX']));
    assert.ok('Dana Cho' in defined(load['UX']));
  });

  test('person names convert mentions and drop placeholders and empty sections', () => {
    const desc =
      'h2. Engineering Lead\r\n\r\n[~brady.becker] / Blake Roberts\r\n' +
      'h2. UXD Lead\r\nn/a\r\nh2. UX Designer\r\n\r\nh2. Beta Date\r\nTBD\r\n';
    assert.deepEqual(personNames(desc, 'Engineering Lead'), ['Brady Becker', 'Blake Roberts']);
    assert.deepEqual(personNames(desc, 'UXD Lead', 'UX Designer'), []);
    assert.equal(personSection(desc, 'UX Designer'), null);
    assert.deepEqual(personNames(null, 'UXD Lead'), []);
    assert.deepEqual(personNames('h2. UXD Lead\r\nChih Hsiao / tbh\r\n', 'UXD Lead'), [
      'Chih Hsiao',
    ]);
  });

  test('retired lead headings are not read', () => {
    const desc =
      'h2. TPM Lead\r\n\r\nAshley Guttormson\r\nh2. Product Lead\r\n\r\nPete Marzullo\r\n';
    assert.equal(personSection(desc, 'TPM Lead'), 'Ashley Guttormson');
    assert.deepEqual(personNames(desc, 'Product Lead'), ['Pete Marzullo']);
    const old = 'h2. PMO Lead\r\n\r\nJenna Smith\r\nh2. UX Lead\r\n\r\nOld Ux\r\n';
    assert.deepEqual(buildRoles({ f: { assignee: null }, ids: DEFAULT_FIELDS, desc: old }), []);
  });

  test('the initiative leads ignore retired headings', () => {
    const payload = loadPayload(INITIATIVE);
    const fields = firstFields(payload);
    fields.assignee = null;
    fields.description =
      'h2. Product Manager\n\nOld Pm\nh2. UX Lead\n\nOld Ux\nh2. PMO Lead\n\nOld Tpm\n' +
      'h2. Engineering Lead\n\nJordan Lee\n';
    const path = dumpTo('initiative.json', payload);
    const leads = extract([], [path, EPICS]).initiative.leads;
    assert.deepEqual(leads, { pmo: null, product: null, engineering: 'Jordan Lee', ux: null });
  });

  test('a name under a retired heading is warned about', () => {
    const initiative = loadPayload(INITIATIVE);
    const fields = firstFields(initiative);
    fields.assignee = null;
    fields.description =
      'h2. Product Manager\n\nOld Pm\nh2. UX Lead\n\nOld Ux\nh2. PMO Lead\n\nOld Tpm\n';
    const epics = loadPayload(EPICS);
    const epic = defined(epics.results.find((r) => r.data.key === 'TPMO-9102')).data;
    epic.fields.customfield_39721 = null;
    epic.fields.description = 'h2. Product Lead\n\nOld Pm\nh2. PMO Lead\n\nOld Tpm\n';
    const links = fields.issuelinks;
    links.push(defined(links.find((link) => link.inwardIssue?.key === 'TPMO-9102')));
    const paths = [dumpTo('initiative.json', initiative), dumpTo('epics.json', epics)];
    const result = run([...BASE, '--out', out, ...paths]);
    assert.equal(result.status, 0, result.stderr);
    const warnings = result.stderr.split('\n').filter((line) => line.includes('retired'));
    for (const [key, old, now] of [
      ['TPMO-9001', 'PMO Lead', 'TPM Lead'],
      ['TPMO-9001', 'UX Lead', 'UXD Lead'],
      ['TPMO-9001', 'Product Manager', 'Product Lead'],
      ['TPMO-9102', 'Product Lead', 'Product Manager'],
    ] as const) {
      assert.ok(
        warnings.some(
          (line) => line.includes(key) && line.includes(`\`${old}\``) && line.includes(`\`${now}\``)
        ),
        JSON.stringify([key, old, warnings])
      );
    }
    // TPMO-9102 has an assignee, so its TPM is filled and its PMO Lead heading is moot.
    assert.ok(
      !warnings.some((line) => line.includes('TPMO-9102') && line.includes('`PMO Lead`')),
      warnings.join('\n')
    );
    // TPMO-9102 is linked twice; its warning is printed once.
    assert.equal(warnings.length, 4, warnings.join('\n'));
  });

  test('no retired heading warning on the fixtures', () => {
    const result = run([...BASE, '--out', out, INITIATIVE, EPICS]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!result.stderr.includes('retired'));
  });

  test('the assignee is the tpm and the tpm lead section is the fallback', () => {
    const desc = 'h2. TPM Lead\nStale Name\nh2. Product Manager\nPat\n';
    const roles = (f: unknown) => roleMap(buildRoles({ f, ids: DEFAULT_FIELDS, desc }));
    assert.equal(roles({ assignee: { displayName: 'Riley Park' } })['TPM'], 'Riley Park');
    assert.equal(roles({ assignee: null })['TPM'], 'Stale Name');
    assert.equal(roles({ assignee: { displayName: 'Riley Park' } })['PM'], 'Pat');
  });

  test('the initiative tpm is the assignee else the tpm lead section', () => {
    assert.equal(extract().initiative.leads.pmo, 'Riley Park');
    const payload = loadPayload(INITIATIVE);
    const fields = firstFields(payload);
    fields.assignee = null;
    fields.description = fields.description.replace(
      'TPM Lead\n\nRiley Park',
      'TPM Lead\n\nSam Fallback'
    );
    const path = dumpTo('initiative.json', payload);
    assert.equal(extract([], [path, EPICS]).initiative.leads.pmo, 'Sam Fallback');
    fields.assignee = { displayName: 'Alex Assignee' };
    dumpTo('initiative.json', payload);
    assert.equal(extract([], [path, EPICS]).initiative.leads.pmo, 'Alex Assignee');
  });

  test('the uxr lead section fills ux when the ux fields are empty', () => {
    const desc = 'h2. UXD Lead\nDana Cho\nh2. UXR Lead\nRu Researcher\nh2. UX Lead\nOld Name\n';
    const names = (f: unknown) =>
      buildRoles({ f, ids: DEFAULT_FIELDS, desc }).find((r) => r.role === 'UX')?.name;
    assert.equal(names({}), 'Dana Cho / Ru Researcher');
    assert.equal(names({ customfield_39722: { displayName: 'Field Person' } }), 'Field Person');
  });

  test('eap and ga fall back to the description when the field is empty', () => {
    const read = (text: string, heading = 'EAP Date') =>
      milestoneFromDescription(`h2. ${heading}\n${text}\nh2. Next\nx`, heading);
    assert.equal(read('2026-11-15'), '2026-11-15');
    assert.equal(read('11/15/2026'), '2026-11-15');
    assert.equal(read('Nov 15, 2026'), '2026-11-15');
    assert.equal(read('November 15 2026'), '2026-11-15');
    assert.equal(read('Nov 15, 2026', 'GA Date'), '2026-11-15');
    for (const text of [
      'Yes',
      'No',
      'TBD',
      'N/A',
      '2026-Q4',
      'Q4 2026',
      'November 2026',
      'Nov 15',
      '11/15',
      'Nov 31, 2026',
      'Moved from 2026-10-01',
      '2026-11-150',
      '',
    ]) {
      assert.equal(read(text), null, text);
    }
    assert.equal(milestoneFromDescription(null, 'EAP Date'), null);
  });

  test('text after the description date is ignored', () => {
    const read = (text: string) => milestoneFromDescription(`h2. GA Date\n${text}\n`, 'GA Date');
    assert.equal(read('2026-11-15 (moved from Oct)'), '2026-11-15');
    assert.equal(read('Nov 15, 2026 - pending legal'), '2026-11-15');
    assert.equal(read('11/15/2026 target'), '2026-11-15');
    assert.equal(read('*2026-11-15* tentative.'), '2026-11-15');
  });

  test('heading line dates struck dates and two date lines', () => {
    const read = (desc: string) => milestoneFromDescription(desc, 'EAP Date');
    assert.equal(read('h2. EAP Date: 2026-11-15\nh2. GA Date\n2026-12-01\n'), '2026-11-15');
    assert.equal(read('h2. EAP Date - Nov 15, 2026\n'), '2026-11-15');
    assert.equal(read('h2. EAP Date (target)\n2026-11-15\n'), '2026-11-15');
    assert.equal(read('h2. EAP Date\n-2026-10-01- 2026-11-15\n'), '2026-11-15');
    assert.equal(read('h2. EAP Date\n* -10/01/2026- 11/15/2026\n'), '2026-11-15');
    assert.equal(read('h2. EAP Date\n2026-10-01 (slipped to 2026-11-15)\n'), null);
    assert.equal(read('h2. EAP Date\n2026-11-15 to 2026-12-01\n'), null);
    assert.equal(read('h2. EAP Date\n2026-10-01 or 2026-11-15\n2026-12-01\n'), '2026-12-01');
  });

  test('an empty section does not read the next heading or its date', () => {
    assert.equal(
      milestoneFromDescription('h2. EAP Date\nh2. GA Date\n2026-10-01\n', 'EAP Date'),
      null
    );
    assert.equal(
      milestoneFromDescription(
        'h2. EAP Date\r\nh2. Blockers\r\nNone\r\n2026-10-01\r\n',
        'EAP Date'
      ),
      null
    );
    assert.equal(
      milestoneFromDescription('h2. EAP Date\nh2. GA Date\n2026-10-01\n', 'GA Date'),
      '2026-10-01'
    );
    assert.equal(section('h2. Blockers\nh2. Elevated Risks & Issues\n* risk\n', 'Blockers'), '');
  });

  test('the description date is read from panels and suffixed headings', () => {
    const read = milestoneFromDescription;
    assert.equal(
      read('{panel:title=EAP Date|borderStyle=solid}\n2026-11-15\n{panel}', 'EAP Date'),
      '2026-11-15'
    );
    assert.equal(
      read('h2. GA Date (target)\r\n\r\n*11/15/2026*\r\nh2. Next\r\nx', 'GA Date'),
      '2026-11-15'
    );
    assert.equal(
      read('h2. EAP Date\n\n- TBD\n- Nov 15, 2026\nh2. Next\nx', 'EAP Date'),
      '2026-11-15'
    );
    assert.equal(read('{panel:title=EAP Date}\nQ4\n{panel}', 'EAP Date'), null);
  });

  test('eap and ga fields are normalised before the description fallback', () => {
    const ids = DEFAULT_FIELDS;
    const desc = 'h2. EAP Date\n2026-09-01\nh2. GA Date\n2026-10-01\n';
    const build = (eap: unknown, ga: unknown) =>
      buildCapability({
        issue: {
          key: 'TPMO-1',
          fields: {
            summary: 'x',
            status: { name: 'Open' },
            description: desc,
            [String(ids['eap'])]: eap,
            [String(ids['ga'])]: ga,
          },
        },
        ids,
        baseline: '2026-10-20',
      });
    let cap = build('2026-08-03', { value: '2026-12-01' });
    assert.deepEqual([cap.eap, cap.ga], ['2026-08-03', '2026-12-01']);
    cap = build('2026-08-03T10:00:00.000+00:00', '');
    assert.deepEqual([cap.eap, cap.ga], ['2026-08-03', '2026-10-01']);
    cap = build(['2026-08-03'], { id: '10001' });
    assert.deepEqual([cap.eap, cap.ga], ['2026-09-01', '2026-10-01']);
    cap = build('Q4 2026', 'TBD');
    assert.deepEqual([cap.eap, cap.ga], ['2026-09-01', '2026-10-01']);
  });

  test('a jira field wins over the description date', () => {
    assert.equal(byKey(extract()).get('TPMO-9102')?.eap, '2026-08-03');
  });

  test('customer zero date is normalised', () => {
    const cz = customerZero;
    assert.equal(cz('h2. Customer Zero Date\r\n\r\n2026-Q4\r\nh2. EAP\r\n'), '2026-Q4');
    assert.equal(cz('*Customer Zero Date*\r\n\r\n12/31/2026\r\n'), '2026-12-31');
    assert.equal(cz('h2. Customer Zero Date\r\n\r\nQ2 2027\r\n'), '2027-Q2');
    assert.equal(cz('h2. Customer Zero Date\r\n\r\nN/A\r\n'), 'N/A');
    assert.equal(cz('h2. Customer Zero Date\r\n\r\nTBD\r\n'), 'TBD');
    assert.equal(cz('h2. Customer Zero Date\r\n[Customer Zero milestone, e.g. 2026-Q2]\r\n'), null);
    assert.equal(cz('h2. Beta\r\nNo\r\n'), null);
    assert.equal(cz(null), null);
  });

  test('changelog field names can be overridden', () => {
    const issue = {
      changelog: {
        histories: [
          {
            created: '2026-11-01T10:00:00',
            items: [{ field: 'GA Target', fromString: '2026-12-01', toString: '2027-01-15' }],
          },
        ],
      },
    };
    const seen = { items: 0, matched: 0, suspect: 0 };
    assert.deepEqual(movesSince({ issue, baseline: '2026-10-26', namesIn: null, seen }), []);
    assert.deepEqual([seen.items, seen.matched], [1, 0]);
    const names = { ...DEFAULT_CHANGELOG_NAMES, ga_name: 'GA Target' };
    const moves: Move[] = movesSince({ issue, baseline: '2026-10-26', namesIn: names });
    assert.deepEqual(
      moves.map((m) => m.field),
      ['GA Target']
    );
  });

  test('jira base url comes from the issue self url', () => {
    assert.equal(
      jiraBaseUrl({ self: 'https://jira.example.com/rest/api/2/issue/1' }),
      'https://jira.example.com'
    );
    assert.equal(jiraBaseUrl({}), null);
    assert.equal(jiraBaseUrl({ self: 'not a url' }), null);
  });

  test('humanize mentions', () => {
    assert.equal(humanizeMentions('[~pete.marzullo]'), 'Pete Marzullo');
    assert.equal(humanizeMentions('[~riley.park] / Jo Lane'), 'Riley Park / Jo Lane');
    assert.equal(humanizeMentions('Sam Ortiz'), 'Sam Ortiz');
    assert.equal(humanizeMentions(null), null);
  });

  function groupedInputs(groupsSection: string, labels: Record<string, string[]>): string[] {
    const initiative = loadPayload(INITIATIVE);
    firstFields(initiative).description += groupsSection;
    const epics = loadPayload(EPICS);
    for (const r of epics.results) r.data.fields.labels = labels[r.data.key] ?? [];
    return [dumpTo('initiative.json', initiative), dumpTo('epics.json', epics)];
  }

  test('no review deck groups section means no groups', () => {
    const data = extract();
    assert.equal(data.groups, null);
    assert.ok('labels' in defined(data.capabilities[0]));
  });

  test('review deck groups come from the l1 and l2 labels', () => {
    const groupsSection =
      'h2. Review Deck Groups\n\n' +
      '* track-a | Platform work | Our teams own it.\n' +
      '* track-b | Contributing\n' +
      '* not a label | Broken line\n' +
      '* track-a | Repeated | Ignored\n' +
      '* track-c | Nobody | Empty group\n' +
      'h2. Priorities\n';
    const labels = {
      'TPMO-9101': ['track-a'],
      'TPMO-9102': ['Track-B', 'track-a'],
      'TPMO-9103': ['track-b'],
      'TPMO-9104': ['other-label'],
    };
    const result = run([...BASE, '--out', out, ...groupedInputs(groupsSection, labels)]);
    assert.equal(result.status, 0, result.stderr);
    const groups = defined(readJson(out, isExtract, 'extract.json').groups);
    assert.deepEqual(
      groups.map((g) => [g.jira_label, g.label, g.description, g.keys]),
      [
        ['track-a', 'Platform work', 'Our teams own it.', ['TPMO-9101', 'TPMO-9102']],
        ['track-b', 'Contributing', '', ['TPMO-9103']],
        ['track-c', 'Nobody', 'Empty group', []],
      ]
    );
    assert.ok(result.stderr.includes('line not read'));
    assert.ok(result.stderr.includes('lists the label track-a twice'));
    assert.ok(result.stderr.includes('TPMO-9102 carries labels for more than one group'));
    assert.ok(result.stderr.includes('no L2 carries the label track-c'));
  });

  test('review deck groups are capped and an unreadable section is ignored', () => {
    const lines = Array.from({ length: 8 }, (_, n) => `* l${n} | Group ${n}\n`).join('');
    let [groups, warnings] = reviewGroups('h2. Review Deck Groups\n' + lines, []);
    assert.equal(groups?.length, MAX_GROUPS);
    assert.ok(warnings.some((w) => w.includes('more than 6 groups')));
    [groups, warnings] = reviewGroups('h2. Review Deck Groups\n\nTBD\n', []);
    assert.equal(groups, null);
    assert.ok(warnings.some((w) => w.includes('no readable lines')));
  });

  test('review deck groups read any heading level and the panel', () => {
    const caps = [{ key: 'TPMO-1', labels: ['a'] }];
    for (const desc of [
      'h3. Review Deck Groups\n* a | Alpha\nh2. Next\n',
      '{panel:title=Review Deck Groups}\n* a | Alpha\n{panel}',
    ]) {
      const [groups, warnings] = reviewGroups(desc, caps);
      assert.deepEqual(
        groups?.map((g) => [g.label, g.keys]),
        [['Alpha', ['TPMO-1']]]
      );
      assert.deepEqual(warnings, []);
    }
    const [groups, warnings] = reviewGroups('Review Deck Groups: a | Alpha', caps);
    assert.equal(groups, null);
    assert.ok(warnings.some((w) => w.includes('not as a heading')));
  });

  test('review deck groups skip a repeated or reserved heading', () => {
    const desc = 'h2. Review Deck Groups\n* a | Adoption\n* b | adoption\n* c | Other\n';
    const [groups, warnings] = reviewGroups(desc, [{ key: 'TPMO-1', labels: ['a'] }]);
    assert.deepEqual(
      groups?.map((g) => g.jira_label),
      ['a']
    );
    assert.ok(warnings.some((w) => w.includes("heading 'adoption' twice")));
    assert.ok(warnings.some((w) => w.includes("'Other' for c is reserved")));
  });

  test('review deck group heading and description are capped', () => {
    const desc = 'h2. Review Deck Groups\n* a | ' + 'H'.repeat(50) + ' | ' + 'D'.repeat(150) + '\n';
    const [groups, warnings] = reviewGroups(desc, [{ key: 'TPMO-1', labels: ['a'] }]);
    assert.equal(groups?.[0]?.label.length, MAX_GROUP_HEADING);
    assert.equal(groups?.[0]?.description.length, MAX_GROUP_DESCRIPTION);
    assert.equal(warnings.filter((w) => w.includes('shortened')).length, 2);
  });

  test('a fetch without labels warns once', () => {
    const desc = 'h2. Review Deck Groups\n* a | Alpha\n* b | Beta\n';
    const caps = [
      { key: 'TPMO-1', labels: null },
      { key: 'TPMO-2', labels: null },
    ];
    const [groups, warnings] = reviewGroups(desc, caps);
    assert.deepEqual(
      groups?.map((g) => g.keys),
      [[], []]
    );
    assert.equal(warnings.length, 1);
    assert.ok(warnings[0]?.includes('`labels` field'));
  });
});

describe('Extract dates', () => {
  const desc = (text: string) => `h2. GA Date\n${text}\n`;

  test('a leap day is a date only in a leap year, in every description format', () => {
    for (const text of ['2028-02-29', '2/29/2028', 'Feb 29, 2028', 'February 29 2028']) {
      assert.equal(milestoneFromDescription(desc(text), 'GA Date'), '2028-02-29', text);
    }
    for (const text of ['2027-02-29', '2/29/2027', 'Feb 29, 2027']) {
      assert.equal(milestoneFromDescription(desc(text), 'GA Date'), null, text);
    }
  });

  test('the last day of each month is a date and the day after is not', () => {
    assert.equal(milestoneFromDescription(desc('Apr 30, 2026'), 'GA Date'), '2026-04-30');
    assert.equal(milestoneFromDescription(desc('Apr 31, 2026'), 'GA Date'), null);
    assert.equal(milestoneFromDescription(desc('12/31/2026'), 'GA Date'), '2026-12-31');
    assert.equal(milestoneFromDescription(desc('12/32/2026'), 'GA Date'), null);
  });

  test('the default baseline is 14 days back across a leap day and a year end', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'extract-jira-'));
    try {
      const out = join(tmp, 'extract.json');
      for (const [generated, baseline] of [
        ['2028-03-05', '2028-02-20'],
        ['2027-03-05', '2027-02-19'],
        ['2027-01-10', '2026-12-27'],
      ] as const) {
        const r = run(
          ['--initiative-key', 'TPMO-9001', '--generated', generated, '--out', out].concat([
            INITIATIVE,
            EPICS,
          ])
        );
        assert.equal(r.status, 0, r.stderr);
        const data = readJson(out, isExtract, 'extract.json');
        assert.equal(data.baseline_date, baseline, generated);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  test('a generated date that does not exist exits 2', () => {
    const r = run([
      '--initiative-key',
      'TPMO-9001',
      '--generated',
      '2027-02-29',
      INITIATIVE,
      EPICS,
    ]);
    assert.equal(r.status, 2);
  });
});
