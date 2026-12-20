// extract_live_data.ts turns saved Jira batch-get results into the live data file, so the agent
// never retypes Jira data. The fixtures are the sample live data written back out as the two
// shapes a saved result comes in (a batch-get result, and MCP text blocks holding one), with
// links the epics rule must skip: an outward Contents link, a Story, and a Relates link.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import type { TestContext } from 'node:test';

import { isRecord, readJson } from '../../../scripts/test-json.ts';
import * as ex from '../scripts/extract_live_data.ts';
import * as generate from '../scripts/slides_requests.ts';
import type { Curated, LiveData } from '../scripts/slides_requests.ts';

const SKILL = join(import.meta.dirname, '..');
const SCRIPT = join(SKILL, 'scripts/extract_live_data.ts');
const FIXTURES = join(import.meta.dirname, 'fixtures');
const PARTS = ['jira_batch_part1.json', 'jira_batch_part2.json'].map((f) => join(FIXTURES, f));

const curated = (): Curated => generate.readJson(generate.CURATED_PATH, 'curated') as Curated;
const sample = (): LiveData =>
  generate.readJson(join(FIXTURES, 'live_data_sample.json'), 'sample') as LiveData;

function tmp(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'extract-live-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const run = (args: string[]) =>
  spawnSync(process.execPath, [SCRIPT, ...args], { cwd: SKILL, encoding: 'utf8' });

const epicLink = (type: string, side: 'inwardIssue' | 'outwardIssue', issuetype: string) => ({
  type: { name: type },
  [side]: {
    key: 'EX-1',
    fields: {
      summary: `${type} ${side} ${issuetype}`,
      status: { name: 'Open' },
      issuetype: { name: issuetype },
    },
  },
});

describe('extract_live_data on the sample results', () => {
  test('--list-keys prints every detailsKey and epicsKey (else key) in assets/initiatives.json', () => {
    const out = run(['--list-keys']);
    assert.equal(out.status, 0, out.stderr);
    const keys = out.stdout.trim().split(',');
    const expected = curated().groups.flatMap((g) =>
      g.initiatives.flatMap((i) => [i.detailsKey || i.key, i.epicsKey || i.key])
    );
    assert.deepEqual(keys, [...new Set(expected)]);
    assert.ok(keys.includes('PRG-165') && keys.includes('TPMO-47'), 'BYOF reads two keys');
  });

  test('the file it writes builds the same deck data as the sample live data', (t) => {
    const out = join(tmp(t), 'live.json');
    const res = run(['--out', out, ...PARTS]);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /^extract_live_data: wrote .*live\.json: 22 issues, \d+ epics\n$/);
    const live = readJson(out, isRecord, 'live.json');
    assert.deepEqual(generate.validateLiveData(live, curated()), []);
    assert.deepEqual(
      generate.buildGroups(curated(), live as unknown as LiveData),
      generate.buildGroups(curated(), sample())
    );
  });

  test('each issue keeps its raw Status Update, or null when the field is empty', () => {
    const results = PARTS.map((p) => JSON.parse(readFileSync(p, 'utf8')) as unknown);
    const { issues, missing } = ex.extract({ results, keys: ['TPMO-40', 'TPMO-161'] });
    assert.deepEqual(missing, []);
    assert.equal(issues['TPMO-40']?.statusUpdate, sample().issues['TPMO-40']?.statusUpdate);
    assert.equal(issues['TPMO-161']?.statusUpdate, null);
  });
});

describe('extract_live_data epics rule', () => {
  test('only Contents links whose inwardIssue is an Epic are epics', () => {
    const fields = {
      issuelinks: [
        epicLink('Contents', 'inwardIssue', 'Epic'),
        epicLink('Contents', 'outwardIssue', 'Epic'),
        epicLink('Contents', 'inwardIssue', 'Story'),
        epicLink('Relates', 'inwardIssue', 'Epic'),
      ],
    };
    assert.deepEqual(ex.epicsOf(fields, 'Contents'), [
      { name: 'Contents inwardIssue Epic', status: 'Open' },
    ]);
    assert.deepEqual(ex.epicsOf(fields, 'Relates'), [
      { name: 'Relates inwardIssue Epic', status: 'Open' },
    ]);
  });

  test('--status-field and --link-type pick another site’s field and link names', (t) => {
    const dir = tmp(t);
    const issue = {
      key: 'TPMO-161',
      fields: {
        status: { name: 'In Progress' },
        customfield_1: 'Update from another field',
        issuelinks: [epicLink('Composition', 'inwardIssue', 'Epic')],
      },
    };
    const keys = ex.curatedKeys(curated());
    const results = [{ results: keys.map((key) => ({ data: { ...issue, key } })) }];
    writeFileSync(join(dir, 'r.json'), JSON.stringify(results));
    const res = run([
      '--status-field',
      'customfield_1',
      '--link-type',
      'Composition',
      '--out',
      join(dir, 'live.json'),
      join(dir, 'r.json'),
    ]);
    assert.equal(res.status, 0, res.stderr);
    const live = readJson(join(dir, 'live.json'), isRecord, 'live.json') as unknown as LiveData;
    assert.equal(live.issues['TPMO-161']?.statusUpdate, 'Update from another field');
    assert.equal(live.issues['TPMO-161']?.epics?.length, 1);
  });
});

describe('extract_live_data failures', () => {
  test('exit 3 lists the keys missing from the inputs and writes nothing', (t) => {
    const out = join(tmp(t), 'live.json');
    const res = run(['--out', out, PARTS[0] ?? '']);
    assert.equal(res.status, 3);
    assert.match(
      res.stderr,
      /^extract_live_data: 11 keys are not in the inputs; .*: [A-Z]+-\d+(,[A-Z]+-\d+)*\n$/
    );
    assert.ok(res.stderr.includes('PRG-165'));
    assert.throws(() => readFileSync(out));
  });

  test('exit 2 for a Status Update field that is not text, no issuelinks, or no arguments', (t) => {
    const dir = tmp(t);
    let n = 0;
    const write = (fields: object): string => {
      const file = join(dir, `r${++n}.json`);
      const results = ex.curatedKeys(curated()).map((key) => ({ data: { key, fields } }));
      writeFileSync(file, JSON.stringify({ results }));
      return file;
    };
    const notText = run([
      '--out',
      join(dir, 'a.json'),
      write({ status: { name: 'Open' }, issuelinks: [], customfield_24320: { value: 'x' } }),
    ]);
    assert.equal(notText.status, 2);
    assert.match(notText.stderr, /is not text; check the Status Update field id/);
    const noLinks = run(['--out', join(dir, 'b.json'), write({ status: { name: 'Open' } })]);
    assert.equal(noLinks.status, 2);
    assert.match(noLinks.stderr, /has no issuelinks/);
    assert.equal(run([]).status, 2);
    assert.equal(run(['--out']).status, 2);
  });
});
