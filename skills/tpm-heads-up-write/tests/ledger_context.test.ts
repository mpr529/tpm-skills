import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { section, Skill } from '../../../scripts/skill-smoke.ts';
import { PENDING_DAYS, context, isPending } from '../scripts/ledger_context.ts';
import { readTab } from '../scripts/sheet_rows.ts';

const SKILL = new Skill(import.meta.filename);
const HERE = import.meta.dirname;
const SCRIPT = join(HERE, '..', 'scripts', 'ledger_context.ts');
const RISKS = join(HERE, 'fixtures', 'risks.json');
const BLOCK2 = join(HERE, 'fixtures', 'risks_block2.json');
const DRAFTS = join(HERE, 'fixtures', 'drafts.json');
const ME = 'jordan.avery@example.com';
const TODAY = '2026-12-04';

function run(...args: string[]): { code: number | null; out: string; err: string } {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

function lines(...args: string[]): string[] {
  const result = run(
    '--risks',
    RISKS,
    '--risks',
    BLOCK2,
    '--drafts',
    DRAFTS,
    '--me',
    ME,
    '--today',
    TODAY,
    ...args
  );
  assert.equal(result.code, 0, result.err);
  return result.out.trimEnd().split('\n');
}

describe('ledger context', () => {
  test('lists only live risks on the target ledger, across blocks', () => {
    const out = lines('--ledger', 'TPMO-9002');
    const risks = out.filter((l) => /^R-\d+ · /.test(l)).map((l) => l.split(' · ')[0]);
    assert.deepEqual(risks, ['R-0042', 'R-0043', 'R-1001']);
    assert.ok(out.includes('Live risks on the target ledger(s): 3'));
    assert.ok(out.some((l) => l.includes('1 deleted and skipped')));
  });

  test('a bare risk id is mapped to its ledger through tracker_key', () => {
    const out = lines('--risk', 'R-0050');
    assert.ok(out.includes('R-0050 is on ledger TPMO-9003.'));
    assert.deepEqual(
      out.filter((l) => /^R-\d+ · /.test(l)).map((l) => l.split(' · ')[0]),
      ['R-0050']
    );
    assert.ok(out.some((l) => l.startsWith('D-20261203-k1l2 · R-0050 (TPMO-9003)')));
  });

  test('a deleted or unknown risk id is reported, not targeted', () => {
    const out = lines('--risk', 'R-0044', '--risk', 'R-0404');
    assert.ok(out.some((l) => l.startsWith('R-0044: deleted')));
    assert.ok(out.some((l) => l.startsWith('R-0404: not on the Risks tab')));
    assert.ok(out.some((l) => l.includes('Target ledger(s): none')));
  });

  test('pending drafts are anyone’s, mapped through tracker_key, shown by name', () => {
    const out = lines('--ledger', 'TPMO-9002');
    const pending = out.filter((l) => l.startsWith('D-'));
    assert.deepEqual(
      pending.map((l) => l.split(' · ')[0]),
      ['D-20261201-a1b2', 'D-20261202-c3d4']
    );
    assert.ok(pending[0]?.includes('Kaylen Williams-Henry'));
    assert.ok(pending[1]?.includes('R-0042 (TPMO-9002) · yours'));
    assert.ok(pending[1]?.includes('owners: Sam Rivera'));
    assert.doesNotMatch(pending.join('\n'), /@/);
    assert.ok(out.some((l) => l.includes('D-20261203-m3n4 (R-9999)')));
  });

  test('detail prints every filled field of one risk, untrimmed', () => {
    const out = lines('--ledger', 'TPMO-9002', '--detail', 'R-0042');
    const at = out.indexOf('Detail R-0042:');
    assert.ok(at >= 0);
    assert.ok(out.slice(at).includes('  next_step_or_outcome: Ask Platform for a date'));
  });

  test('bad input exits 2 with the usage', () => {
    assert.equal(run('--drafts', DRAFTS, '--ledger', 'TPMO-9002').code, 2);
    assert.equal(run('--risks', RISKS, '--drafts', DRAFTS).code, 2);
    assert.equal(run('--risks', RISKS, '--drafts', DRAFTS, '--ledger', 'tpmo 1').code, 2);
    assert.equal(run('--risks', DRAFTS, '--drafts', DRAFTS, '--ledger', 'TPMO-1').code, 2);
  });
});

describe('pending rule', () => {
  const drafts = readTab([DRAFTS], 'drafts').rows;
  const byId = (id: string) => drafts.find((d) => d['draft_id'] === id) ?? {};

  test('resolved, withdrawn and expired drafts are not pending', () => {
    assert.equal(isPending(byId('D-20261203-i9j0'), TODAY), false);
    assert.equal(isPending(byId('D-20261203-g7h8'), TODAY), false);
    assert.equal(isPending(byId('D-20261110-e5f6'), TODAY), false);
    assert.equal(isPending(byId('D-20261201-a1b2'), TODAY), true);
  });

  test('fourteen days old is still pending, fifteen is not', () => {
    const draft = { ...byId('D-20261201-a1b2'), proposed_at: '2026-11-20' };
    assert.equal(isPending(draft, TODAY), true);
    assert.equal(isPending({ ...draft, proposed_at: '2026-11-19' }, TODAY), false);
  });

  test('the window is the one the skill documents', () => {
    assert.equal(PENDING_DAYS, 14);
    const step5 = section({ text: SKILL.read('references/step_details.md'), title: 'Step 5' });
    assert.ok(step5.includes('within 14 days'));
    assert.ok(step5.includes('`tracker_key`'));
  });

  test('context returns the same lines the command prints', () => {
    const risks = readTab([RISKS, BLOCK2], 'risks').rows;
    const result = context({
      risks,
      drafts,
      options: { ledgers: ['TPMO-9002'], riskIds: [], details: [], me: ME, today: TODAY },
    });
    assert.deepEqual(result.lines, lines('--ledger', 'TPMO-9002'));
  });
});
