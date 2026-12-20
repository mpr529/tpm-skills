import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  hasFields,
  isArrayOf,
  isNumber,
  isString,
  isUnknown,
  readJson,
} from '../../../scripts/test-json.ts';
import { buildDeck } from '../scripts/build_new.ts';
import { main } from '../scripts/build_requests.ts';
import { type Ask, ASK_STATUS_LABELS } from '../scripts/review_schema.ts';
import type { GoldenRun } from './asks.test.ts';
import {
  at,
  captureConsole,
  example,
  EXAMPLE,
  GOLDEN,
  insertedText,
  must,
  readPlan,
  requests,
  SCRIPT,
  SKILL,
  tmpDir,
} from './build_fixtures.ts';
import { asksData, built, findTable, snapshotOf, tokenValues } from './deck_model.ts';

test('CLI writes plan.json and batch files, and exits 1 with readable errors on bad data', (t) => {
  const dir = tmpDir(t);
  const out = captureConsole(t);
  assert.equal(main(['--data', EXAMPLE, '--out-dir', dir]), 0);
  const plan = readPlan(dir);
  assert.equal(plan.batches.length, 12);
  for (const b of plan.batches) {
    const reqs = readJson(join(dir, b.file), isArrayOf(isUnknown), b.file);
    assert.equal(reqs.length, b.requests);
  }
  const bad = join(dir, 'bad.json');
  writeFileSync(bad, JSON.stringify({ ...example(), initiatives: [] }));
  out.length = 0;
  assert.equal(main(['--data', bad, '--out-dir', dir]), 1);
  assert.match(out.join('\n'), /^build_requests: initiatives: expected at least one L1/m);
  assert.equal(main(['--data', EXAMPLE]), 2);
  out.length = 0;
  assert.equal(main(['--data', EXAMPLE, '--out-dir', 'bad\0dir']), 1);
  assert.match(out.join('\n'), /^build_requests: --out-dir must be a non-empty directory path/m);
});

test('CLI update writes only batches with requests and the change list', (t) => {
  const dir = tmpDir(t, 'pillar-review-update-');
  const out = captureConsole(t);
  const model = built(example());
  at(findTable(model, 'bd_tb').rows, 2)[2] = 'Edited by hand.';
  const snap = join(dir, 'deck.json');
  writeFileSync(snap, JSON.stringify(snapshotOf(model, 'rev-9')));
  const args = ['--data', EXAMPLE, '--deck', snap, '--out-dir', dir];
  assert.equal(main(args), 0);
  let plan = readPlan(dir);
  assert.equal(plan.mode, 'update');
  assert.equal(plan.requiredRevisionId, 'rev-9');
  assert.deepEqual(
    plan.changes.map((c) => c.ref),
    ['bd_tb:2:2']
  );
  assert.deepEqual(
    plan.batches.map((b) => b.label),
    ['board roadmap table', 'row groups']
  );
  assert.equal(main([...args, '--keep', 'bd_tb:2:2,s03_tb:1:1']), 0);
  plan = readPlan(dir);
  assert.deepEqual(plan.batches, []);
  assert.match(out.join('\n'), /--keep s03_tb:1:1 matched nothing that differs/);
  assert.equal(main(['--data', EXAMPLE, '--keep', 'x', '--out-dir', dir]), 2);
  assert.equal(main([...args, '--keep', 'not a ref']), 2);
  assert.equal(main([...args, '--keep', 'bd_tb:2:2,bd_tb:9']), 0, 'a removed row ref');
});

test('CLI writes the asks summary and the pre-read day into plan.json', (t) => {
  const dir = tmpDir(t, 'pillar-review-asks-');
  t.mock.method(process.stdout, 'write', () => true);
  const data = join(dir, 'review.json');
  writeFileSync(data, JSON.stringify(asksData()));
  assert.equal(main(['--data', data, '--out-dir', join(dir, 'new')]), 0);
  const plan = readPlan(join(dir, 'new'));
  const asks = must(plan.asks, 'asks plan');
  assert.equal(asks.committed, 6);
  assert.equal(at(asks.missingTickets, 0).ask, 'Projects-aware DPE/APE');
  assert.equal(plan.preRead.sendBy, '2026-11-03');
  const plain = join(dir, 'plain.json');
  writeFileSync(plain, JSON.stringify(example()));
  assert.equal(main(['--data', plain, '--out-dir', join(dir, 'plain')]), 0);
  assert.equal(readPlan(join(dir, 'plain')).asks, null);
  const model = built(asksData());
  const snap = join(dir, 'deck.json');
  writeFileSync(snap, JSON.stringify(snapshotOf(model, 'rev-3')));
  assert.equal(main(['--data', data, '--deck', snap, '--out-dir', join(dir, 'up')]), 0);
  assert.equal(must(readPlan(join(dir, 'up')).asks, 'asks plan').committed, 6);
});

test('the CLI reproduces every recorded run byte for byte', (t) => {
  const runs = readJson(
    join(GOLDEN, 'cli.json'),
    isArrayOf(
      hasFields<GoldenRun>({
        name: isString,
        args: isArrayOf(isString),
        status: isNumber,
        stdout: isString,
        stderr: isString,
      })
    ),
    'cli.json'
  );
  assert.equal(runs.length, 25);
  for (const run of runs) {
    const out = join(tmpDir(t, 'pillar-golden-'), 'out');
    const args = run.args.map((a) => (a === '<out>' ? out : a));
    const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: SKILL, encoding: 'utf8' });
    const scrub = (s: string) => s.split(out).join('<out>');
    assert.equal(result.status, run.status, run.name);
    assert.equal(scrub(result.stdout), run.stdout, run.name);
    assert.equal(scrub(result.stderr), run.stderr, run.name);
    const want = join(GOLDEN, run.name);
    if (!existsSync(want)) {
      assert.equal(existsSync(out), false, `${run.name} writes no output`);
      continue;
    }
    const files = readdirSync(want).sort();
    assert.deepEqual(readdirSync(out).sort(), files, run.name);
    for (const file of files) {
      assert.equal(
        readFileSync(join(out, file), 'utf8'),
        readFileSync(join(want, file), 'utf8'),
        `${run.name}/${file}`
      );
    }
  }
});

test('the usage text names the TypeScript script', () => {
  const result = spawnSync(process.execPath, [SCRIPT, '--help'], { cwd: SKILL, encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /node scripts\/build_requests\.ts --data/);
  assert.doesNotMatch(result.stdout, /build_requests\.js/);

  function reviewJsonDoc(): string {
    return readFileSync(join(SKILL, 'references', 'review_json.md'), 'utf8');
  }

  test('the asks status list in review_json.md matches every status the slide can show', () => {
    const sentence = reviewJsonDoc().match(/and the status as (.+?)\. Each `not_committed/);
    assert.ok(sentence, 'review_json.md has no "the status as ..." list for asks');
    const documented = must(sentence[1]).split(/, or |, /);
    const base = at(asksData().asks.items, 0);
    const forecast = { earliest: '2026-11-01', average: '2026-11-10', latest: '2026-11-15' };
    const cases: Ask[] = [
      { ...base, state: 'no_ticket', ticket: '', verdict: 'unknown' },
      { ...base, state: 'not_found', ticket: '', verdict: 'unknown' },
      { ...base, state: 'cancelled', verdict: '' },
      { ...base, state: 'delivered', verdict: 'delivered_late', delivered_on: '2026-11-25' },
      { ...base, state: 'forecast', verdict: 'on_track', forecast },
      { ...base, state: 'forecast', verdict: 'at_risk', forecast },
      { ...base, state: 'forecast', verdict: 'at_risk', forecast, needs_optimistic: true },
      { ...base, state: 'forecast', verdict: 'at_risk', forecast, beyond_cone: true },
      { ...base, state: 'forecast', verdict: 'at_risk', forecast, overdue: true },
      { ...base, state: 'delivered', verdict: 'delivered', delivered_on: '2026-11-10' },
      { ...base, state: 'no_children', verdict: 'unknown' },
      { ...base, state: 'no_history', verdict: 'unknown' },
      { ...base, state: 'not_epic', verdict: 'unknown' },
      { ...base, state: 'forecast', need_by: '', verdict: '' },
    ];
    const labels = cases.map((item) => {
      const data = asksData();
      data.asks.items = [item];
      const reqs = requests(buildDeck(data), 'asks table');
      return must(insertedText({ reqs, objectId: 'ak_tb', row: 1 }).at(-1));
    });
    assert.equal(new Set(labels).size, cases.length, `each case shows its own label: ${labels}`);
    const sorted = (list: readonly string[]) => [...new Set(list)].sort();
    assert.deepEqual(sorted(labels), sorted(ASK_STATUS_LABELS), 'a case per askStatus label');
    assert.deepEqual(sorted(documented), sorted(labels), 'review_json.md lists each label once');
    assert.equal(documented.length, labels.length, 'review_json.md lists each label once');
  });

  test('askStatus takes every label from an ASK_STATUS entry, so ASK_STATUS_LABELS stays the whole list', () => {
    const source = readFileSync(join(SKILL, 'scripts', 'table_rows.ts'), 'utf8');
    const start = source.indexOf('function askStatus(it: Ask)');
    const end = source.indexOf('function askForecast(', start);
    assert.ok(start > 0 && end > start, 'askStatus is no longer found in table_rows.ts');
    const body = source.slice(start, end);
    const returns = body.match(/return \[[^\n]*\];/g) ?? [];
    assert.ok(returns.length > 0, 'askStatus has no return [label, colour]');
    for (const line of returns) {
      const label = line.slice('return ['.length).replace(/, '[A-Z0-9]+'\];$/, '');
      assert.match(
        label,
        /^(ASK_STATUS\.\w+|parseDate\(it\.need_by\) \? ASK_STATUS\.\w+ : ASK_STATUS\.\w+)$/,
        `askStatus returns a label that is not an ASK_STATUS entry: ${line}`
      );
    }
    const literals: string[] = body.match(/'[^'\n]*'|"[^"\n]*"/g) ?? [];
    for (const label of ASK_STATUS_LABELS) {
      assert.ok(!literals.includes(`'${label}'`), `askStatus holds the bare label '${label}'`);
    }
    const used = new Set(body.match(/ASK_STATUS\.\w+/g));
    assert.equal(used.size, ASK_STATUS_LABELS.length, 'every ASK_STATUS entry is used once');
  });

  test('an L1 with no vision, leads, or tagline prints the placeholders review_json.md names', () => {
    const doc = reviewJsonDoc();
    const vision = doc.match(/`vision` \(≤ \d+; empty prints "([^"]+)"\)/);
    const leads = doc.match(/`tpm` \(each ≤ \d+; empty prints `([^`]+)`\)/);
    const tagline = doc.match(/`tagline` \(≤ \d+; `""` leaves it blank\)/);
    assert.ok(vision && leads && tagline, 'review_json.md no longer names the L1 placeholders');
    const data = example();
    Object.assign(at(data.initiatives, 0), {
      vision: '',
      pm: '',
      eng: '',
      uxd: '',
      tpm: '',
      tagline: '',
    });
    const tokens = tokenValues(data);
    assert.equal(tokens.on('l1_01_pg', 'L1_VISION'), vision[1]);
    for (const token of ['L1_PM', 'L1_ENG', 'L1_UXD', 'L1_TPM']) {
      assert.equal(tokens.on('l1_01_pg', token), leads[1], token);
    }
    assert.equal(tokens.on('l1_01_pg', 'L1_TAGLINE'), '');
  });
});
