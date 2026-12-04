#!/usr/bin/env node
/**
 * Steps 4 and 5 of tpm-heads-up-write: from the saved `Risks` tab and `Drafts` tab, list only what
 * the target ledgers hold, so the main agent decides new or change against a few rows.
 *
 *   ledger_context.ts --risks risks.json [--risks block2.json ...] --drafts drafts.json
 *                     [--ledger TPMO-9002 ...] [--risk R-0042 ...] [--detail R-0042 ...]
 *                     [--me person@example.com] [--today YYYY-MM-DD]
 *
 * `--risk` is a bare risk ID the user named: it is looked up and its `tracker_key` becomes a
 * target ledger. `--detail` prints every filled field of one risk, untrimmed, for a change that
 * must write a field's full new value. Pending drafts are anyone's, with `resolved_on` blank,
 * `withdrawn` not TRUE and `proposed_at` within 14 days; a draft whose target is a risk ID is
 * mapped to its ledger through that risk's `tracker_key`. People are shown by name, never email.
 *
 * Exit codes: 0 listed, 2 bad input.
 */
import {
  type Row,
  InputError,
  daysBetween,
  flags,
  isoDay,
  many,
  one,
  ownerNames,
  personName,
  readTab,
  requireColumns,
  run,
  short,
  todayFrom,
} from './sheet_rows.ts';

const PROG = 'ledger_context.ts';
const USAGE =
  'usage: node scripts/ledger_context.ts --risks <risks.json> [--risks <block.json> ...] --drafts <drafts.json> [--ledger <KEY> ...] [--risk <R-ID> ...] [--detail <R-ID> ...] [--me <email>] [--today YYYY-MM-DD]';
export const PENDING_DAYS = 14;
const DESCRIPTION_CHARS = 240;
const FIELD_CHARS = 160;
const DATE_CHARS = 10;
const RISK_ID = /^R-\d+$/;
const LEDGER_KEY = /^[A-Z][A-Z0-9]*-\d+$/;
const CHANGE_FIELDS = [
  'title',
  'description',
  'impact',
  'source',
  'severity',
  'likelihood',
  'owners',
  'next_step_or_outcome',
  'status',
  'close_reason',
  'materialized',
  'raised_to_l1',
  'links',
];

export interface Context {
  lines: string[];
}

function isDeleted(risk: Row): boolean {
  return (risk['deleted_on'] ?? '').trim() !== '';
}

/** A draft is pending while nobody resolved or withdrew it and it is at most 14 days old. */
export function isPending(draft: Row, today: string): boolean {
  if ((draft['resolved_on'] ?? '').trim() !== '') return false;
  if ((draft['withdrawn'] ?? '').trim().toUpperCase() === 'TRUE') return false;
  const proposed = (draft['proposed_at'] ?? '').trim().slice(0, DATE_CHARS);
  if (isoDay(proposed) === null) return false;
  return daysBetween({ later: today, earlier: proposed }) <= PENDING_DAYS;
}

function fieldText(name: string, value: string): string {
  if (name === 'owners') return ownerNames(value).join(', ');
  return short(value, FIELD_CHARS);
}

function draftLine({ draft, ledger, me }: { draft: Row; ledger: string; me: string }): string {
  const target = (draft['target'] ?? '').trim();
  const by = (draft['proposed_by'] ?? '').trim();
  const who = me !== '' && by.toLowerCase() === me.toLowerCase() ? 'yours' : personName(by);
  const where = RISK_ID.test(target) ? `${target} (${ledger})` : target;
  const head = `${draft['draft_id'] ?? ''} · ${where} · ${who} · ${draft['proposed_at'] ?? ''}`;
  if (!RISK_ID.test(target)) {
    const description = short(draft['description'] ?? '', DESCRIPTION_CHARS);
    return `${head} · new risk: ${short(draft['title'] ?? '', FIELD_CHARS)} — ${description}`;
  }
  const changes = CHANGE_FIELDS.filter((name) => (draft[name] ?? '').trim() !== '').map(
    (name) => `${name}: ${fieldText(name, draft[name] ?? '')}`
  );
  return `${head} · change: ${changes.join('; ') || '(no field filled)'}`;
}

function riskLine(risk: Row): string {
  const description = short(risk['description'] ?? '', DESCRIPTION_CHARS);
  return `${risk['risk_id']} · ${risk['tracker_key']} · ${risk['status'] ?? ''} · ${risk['title'] ?? ''} — ${description}`;
}

function detailLines(risk: Row): string[] {
  const lines = [`Detail ${risk['risk_id']}:`];
  for (const [name, value] of Object.entries(risk)) {
    if (value.trim() !== '') lines.push(`  ${name}: ${value.replace(/\r?\n/g, '\n    ')}`);
  }
  return lines;
}

/** Resolve the target ledgers: the given keys plus the ledger of each named risk. */
function targetLedgers({
  byId,
  ledgers,
  riskIds,
  lines,
}: {
  byId: Map<string, Row>;
  ledgers: string[];
  riskIds: string[];
  lines: string[];
}): Set<string> {
  const targets = new Set(ledgers);
  for (const id of riskIds) {
    const risk = byId.get(id);
    if (!risk) lines.push(`${id}: not on the Risks tab; Heads Up would refuse a draft for it.`);
    else if (isDeleted(risk)) lines.push(`${id}: deleted; Heads Up would refuse a draft for it.`);
    else {
      lines.push(`${id} is on ledger ${risk['tracker_key']}.`);
      targets.add(risk['tracker_key'] ?? '');
    }
  }
  return targets;
}

export function context({
  risks,
  drafts,
  options,
}: {
  risks: Row[];
  drafts: Row[];
  options: { ledgers: string[]; riskIds: string[]; details: string[]; me: string; today: string };
}): Context {
  const lines: string[] = [];
  const byId = new Map(risks.map((r) => [(r['risk_id'] ?? '').trim(), r]));
  const targets = targetLedgers({
    byId,
    ledgers: options.ledgers,
    riskIds: options.riskIds,
    lines,
  });
  targets.delete('');
  const deleted = risks.filter(isDeleted).length;
  lines.push(
    `Risks tab: ${risks.length} risk row(s), ${deleted} deleted and skipped. Target ledger(s): ${[...targets].join(', ') || 'none'}.`
  );
  const live = risks.filter((r) => !isDeleted(r) && targets.has((r['tracker_key'] ?? '').trim()));
  lines.push(`Live risks on the target ledger(s): ${live.length}`, ...live.map(riskLine));
  const pending = drafts.filter((d) => isPending(d, options.today));
  const unmapped: string[] = [];
  const onTarget: string[] = [];
  for (const draft of pending) {
    const target = (draft['target'] ?? '').trim();
    const ledger = RISK_ID.test(target) ? (byId.get(target)?.['tracker_key'] ?? '') : target;
    if (ledger === '') unmapped.push(`${draft['draft_id'] ?? ''} (${target})`);
    else if (targets.has(ledger)) onTarget.push(draftLine({ draft, ledger, me: options.me }));
  }
  lines.push(`Pending drafts on the target ledger(s), anyone's: ${onTarget.length}`, ...onTarget);
  if (unmapped.length > 0) {
    lines.push(`Pending drafts whose risk is not on the Risks tab: ${unmapped.join(', ')}`);
  }
  for (const id of options.details) {
    const risk = byId.get(id);
    lines.push(...(risk ? detailLines(risk) : [`Detail ${id}: not on the Risks tab.`]));
  }
  return { lines };
}

function checkIds(values: string[], pattern: RegExp, flag: string): string[] {
  const bad = values.filter((v) => !pattern.test(v));
  if (bad.length > 0) throw new InputError(`${flag} ${bad.join(', ')} is not a valid key`);
  return values;
}

export function main(argv: string[]): number {
  return run(PROG, () => {
    const values = flags({
      argv,
      usage: USAGE,
      options: {
        risks: { type: 'string', multiple: true },
        drafts: { type: 'string' },
        ledger: { type: 'string', multiple: true },
        risk: { type: 'string', multiple: true },
        detail: { type: 'string', multiple: true },
        me: { type: 'string' },
        today: { type: 'string' },
      },
    });
    const draftsPath = one(values, 'drafts');
    if (many(values, 'risks').length === 0 || draftsPath === undefined) {
      throw new InputError(`--risks and --drafts are required\n${USAGE}`);
    }
    const ledgers = checkIds(many(values, 'ledger'), LEDGER_KEY, '--ledger');
    const riskIds = checkIds(many(values, 'risk'), RISK_ID, '--risk');
    if (ledgers.length === 0 && riskIds.length === 0) {
      throw new InputError(`give at least one --ledger or --risk\n${USAGE}`);
    }
    const risks = readTab(many(values, 'risks'), 'the Risks tab');
    requireColumns({
      tab: risks,
      columns: ['risk_id', 'tracker_key', 'title', 'status'],
      what: 'the Risks tab',
    });
    const drafts = readTab([draftsPath], 'the Drafts tab');
    requireColumns({
      tab: drafts,
      columns: ['draft_id', 'target', 'proposed_by', 'proposed_at'],
      what: 'the Drafts tab',
    });
    const result = context({
      risks: risks.rows,
      drafts: drafts.rows,
      options: {
        ledgers,
        riskIds,
        details: checkIds(many(values, 'detail'), RISK_ID, '--detail'),
        me: one(values, 'me') ?? '',
        today: todayFrom(one(values, 'today')),
      },
    });
    process.stdout.write(`${result.lines.join('\n')}\n`);
    return 0;
  });
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
