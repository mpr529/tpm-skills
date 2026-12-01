/**
 * tpm-heads-up-write contract: the 19-column draft row, its allowed values, the write gate, and the
 * order Heads Up resolves a draft's state.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  defined,
  fencedBlocks,
  registerPackageSmoke,
  section,
  Skill,
  tableWith,
} from './skill-smoke.ts';

type Row = Record<string, string>;

const SKILL = new Skill(import.meta.filename);
const COLUMNS = SKILL.read('references/draft_columns.md');
const AFTER = SKILL.read('references/after_writing.md');
const CONFIG = SKILL.read('references/heads_up_config.md');
const WRITING = SKILL.read('references/writing_risks.md');
const CHAT = SKILL.read('references/chat_display.md');
const DRAFT_ID = /^D-(\d{8})-[a-z0-9]{4}$/;
const PROTECTED = ['feedback', 'resolved_on', 'resolved_by', 'result'];

function headers(): string[] {
  const line = section({ text: COLUMNS, title: 'Headers' });
  const listed = line.match(/`(draft_id ·[^`]+)`/)?.[1];
  assert.ok(listed, 'Headers has no `draft_id · …` line');
  return listed.split('·').map((h) => h.replace(/^[ `]+|[ `]+$/g, ''));
}

function allowedValues(): Map<string, string[]> {
  const rows = tableWith(
    section({ text: COLUMNS, title: 'Allowed values' }),
    'Column',
    'Write exactly'
  );
  const values = new Map<string, string[]>();
  for (const row of rows) {
    const names = [...(row['Column'] ?? '').matchAll(/`(\w+)`/g)].map((m) => defined(m[1]));
    const listed = [...(row['Write exactly'] ?? '').matchAll(/`([^`]+)`/g)].map((m) =>
      defined(m[1])
    );
    for (const name of names) values.set(name, listed);
  }
  return values;
}

const CHOICE_COLUMNS = new Set([
  'impact',
  'severity',
  'likelihood',
  'status',
  'close_reason',
  'source',
]);
const CHOICES = new Map([...allowedValues()].filter(([name]) => CHOICE_COLUMNS.has(name)));
const CHANGEABLE = [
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
const NEW_RISK_REQUIRED = ['title', 'description', 'impact', 'source'];
// Emoji and the symbols that render as emoji in chat: arrows, (c), (r), TM, info, Misc Technical,
// Misc Symbols, Dingbats, the arrow and star block, CJK marks, every emoji plane, and VS16.
const EMOJI =
  /[\u00a9\u00ae\u203c\u2049\u2122\u2139\u2190-\u21ff\u2300-\u23ff\u24c2\u25a0-\u27bf\u2b00-\u2bff\u3030\u303d\u3297\u3299\u{1f000}-\u{1faff}]|\ufe0f/u;

function choices(name: string): string[] {
  const offered = CHOICES.get(name);
  assert.ok(offered, `Allowed values has no ${name} row`);
  return offered;
}

/** Length in code points, as the sheet counts characters. */
function length(text: string): number {
  return [...text].length;
}

/** Days since the epoch for a real calendar date; fails on a date such as February 30. */
function dayNumber({ year, month, day }: { year: number; month: number; day: number }): number {
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  assert.ok(
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day,
    `${year}-${month}-${day} is not a calendar date`
  );
  return time / 86_400_000;
}

function isoDay(text: string): number {
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  assert.ok(match, `${text} is not YYYY-MM-DD`);
  return dayNumber({ year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) });
}

/** Check one draft row against references/draft_columns.md. */
function rowProblems(row: Row): string[] {
  const get = (name: string): string => row[name] ?? '';
  const problems: string[] = [];
  if (JSON.stringify(Object.keys(row)) !== JSON.stringify(headers())) {
    return ['columns are not the 19 headers in order'];
  }
  if (Object.values(row).some((cell) => cell.startsWith('=') || cell.startsWith('+'))) {
    problems.push('a cell starts with = or +');
  }
  if (!DRAFT_ID.test(get('draft_id'))) problems.push('draft_id format');
  for (const [name, offered] of CHOICES) {
    // The doc: capitals and extra spaces do not matter for choice values.
    const value = get(name);
    const allowed = new Set(offered.map((o) => o.toLowerCase()));
    if (value && !allowed.has(value.trim().toLowerCase())) problems.push(`${name} not allowed`);
  }
  for (const name of ['proposed_by', 'proposed_at']) {
    if (!get(name)) problems.push(`${name} is required`);
  }
  if (get('target').startsWith('R-')) {
    if (!CHANGEABLE.some((name) => get(name))) problems.push('a change fills no field');
  } else {
    for (const name of NEW_RISK_REQUIRED) {
      if (!get(name)) problems.push(`a new risk needs ${name}`);
    }
  }
  for (const line of get('links').split(/\r\n|\n|\r/)) {
    if (!line.trim()) continue;
    const bar = line.indexOf('|');
    const display = (bar === -1 ? line : line.slice(0, bar)).trim();
    const url = bar === -1 ? '' : line.slice(bar + 1).trim();
    if (!display || !url.startsWith('https://') || length(display) > 40) {
      problems.push('a link is display text of at most 40 characters | https URL');
    }
  }
  if (get('materialized') === 'TRUE' && !['', 'Almost certain'].includes(get('likelihood'))) {
    problems.push('a materialized risk locks likelihood at Almost certain');
  }
  if (get('status') === 'Closed' && [get('raised_to_l1'), get('materialized')].includes('TRUE')) {
    problems.push('a closed risk has to be reopened before it is raised or materialized');
  }
  for (const name of ['materialized', 'raised_to_l1']) {
    if (!['', 'TRUE', 'FALSE'].includes(get(name))) problems.push(`${name} must be TRUE or FALSE`);
  }
  if (length(get('title')) > 80) problems.push('title over 80 characters');
  if (length(get('reason')) > 300) problems.push('reason over 300 characters');
  if (length(get('description')) > 2000 || length(get('next_step_or_outcome')) > 2000) {
    problems.push('text over 2000 characters');
  }
  if (get('status') === 'Closed' && !(get('close_reason') && get('next_step_or_outcome'))) {
    problems.push('Closed needs close_reason and an outcome');
  }
  if (get('withdrawn')) problems.push('withdrawn must be blank on a new draft');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(get('proposed_at'))) {
    problems.push('proposed_at must be YYYY-MM-DD');
  }
  return problems;
}

function newRisk(changes: Row = {}): Row {
  return {
    ...Object.fromEntries(headers().map((name) => [name, ''])),
    draft_id: 'D-20261030-k7q2',
    target: 'TPMO-9002',
    title: 'Custom roles may not survive the migration',
    description: 'Because the schema changes, roles may be dropped.',
    impact: 'Timeline',
    source: 'Technical',
    proposed_by: 'jordan.avery@example.com',
    proposed_at: '2026-10-30',
    reason: 'Wed sync notes',
    ...changes,
  };
}

/** The order in references/after_writing.md: the first that applies wins. */
function draftState(row: Row, today: number): string {
  if (row['resolved_on'] && row['result']) return 'accepted';
  if (row['resolved_on']) return 'rejected';
  if (row['withdrawn'] === 'TRUE') return 'withdrawn';
  if (today - isoDay(row['proposed_at'] ?? '') > 14) return 'expired';
  return 'pending';
}

registerPackageSmoke(SKILL);

describe('headers', () => {
  test('there are nineteen headers matching columns a to s', () => {
    assert.equal(headers().length, 19);
    assert.equal(new Set(headers()).size, 19);
    assert.ok(COLUMNS.includes('`Drafts!A1:W1`'));
    assert.equal('S'.charCodeAt(0) - 'A'.charCodeAt(0) + 1, headers().length);
  });

  test('headers start with the id and end with withdrawn', () => {
    assert.equal(headers()[0], 'draft_id');
    assert.equal(headers().at(-1), 'withdrawn');
  });

  test('protected columns are never part of a draft', () => {
    for (const name of PROTECTED) {
      assert.ok(!headers().includes(name), name);
      assert.ok(COLUMNS.includes(`\`${name}\``), name);
    }
    assert.ok(COLUMNS.includes('Never write them'));
  });

  test('the column table describes every header', () => {
    const rows = tableWith(
      section({ text: COLUMNS, title: 'The 19 columns' }),
      'Column',
      'New risk'
    );
    const described = new Set(
      rows.flatMap((row) =>
        [...(row['Column'] ?? '').matchAll(/`(\w+)`/g)].map((m) => defined(m[1]))
      )
    );
    assert.deepEqual(described, new Set(headers()));
  });

  test('skill and reference agree on the row width', () => {
    const body = SKILL.read();
    assert.ok(body.includes('exactly 19'));
    assert.ok(body.includes('Drafts!A1:W1'));
  });
});

describe('draft id', () => {
  test('documented example matches the format', () => {
    const example = COLUMNS.match(/for example `(D-[^`]+)`/)?.[1];
    assert.ok(example, 'draft_columns.md has no "for example `D-…`"');
    const date = example.match(DRAFT_ID)?.[1];
    assert.ok(date, `${example} does not match the draft_id format`);
    dayNumber({
      year: Number(date.slice(0, 4)),
      month: Number(date.slice(4, 6)),
      day: Number(date.slice(6, 8)),
    });
  });
});

describe('allowed values', () => {
  test('choice columns offer the documented vocabulary', () => {
    assert.deepEqual(choices('severity'), ['Minor', 'Moderate', 'Major', 'Critical']);
    assert.deepEqual(choices('likelihood'), ['Unlikely', 'Possible', 'Likely', 'Almost certain']);
    assert.deepEqual(choices('status'), ['Open', 'Responding', 'Monitoring', 'Closed']);
    assert.deepEqual(choices('impact'), ['Timeline', 'Customer', 'Cost']);
    assert.deepEqual(choices('source'), [
      'Technical',
      'People & Capacity',
      'Dependency',
      'Security & Compliance',
      'Decisions & Alignment',
      'Customer & Market',
    ]);
    assert.deepEqual(choices('close_reason'), [
      'Mitigated',
      'Avoided',
      'Expired',
      'Resolved',
      'Transferred or escalated',
      'Impact accepted (re-baselined)',
      'No longer relevant or duplicate',
    ]);
  });

  test('a new risk needs its four fields and the doc says so', () => {
    const rows = tableWith(
      section({ text: COLUMNS, title: 'The 19 columns' }),
      'Column',
      'New risk'
    );
    const four = rows.find((r) => (r['Column'] ?? '').includes('`title`'));
    assert.ok(four, 'The 19 columns has no `title` row');
    assert.ok((four['New risk'] ?? '').includes('all four required'));
    for (const name of NEW_RISK_REQUIRED) {
      assert.ok((four['Column'] ?? '').includes(`\`${name}\``), name);
      assert.ok(rowProblems(newRisk({ [name]: '' })).length, `blank ${name}`);
    }
  });

  test('a change must fill at least one field', () => {
    assert.ok(COLUMNS.includes('Every change needs at least one field filled'));
    const blank = newRisk({ target: 'R-0042', title: '', description: '', impact: '', source: '' });
    assert.ok(rowProblems(blank).length);
    const note = newRisk({
      target: 'R-0042',
      title: '',
      description: '',
      impact: '',
      source: '',
      next_step_or_outcome: 'Chris to confirm TSO capacity by Nov 15',
    });
    assert.deepEqual(rowProblems(note), []);
  });

  test('a materialized risk is almost certain', () => {
    assert.ok(COLUMNS.includes('locks Likelihood at Almost certain'));
    assert.ok(rowProblems(newRisk({ materialized: 'TRUE', likelihood: 'Possible' })).length);
    assert.deepEqual(
      rowProblems(newRisk({ materialized: 'TRUE', likelihood: 'Almost certain' })),
      []
    );
    assert.deepEqual(rowProblems(newRisk({ materialized: 'TRUE' })), []);
  });

  test('a closed risk must be reopened before it is raised or materialized', () => {
    assert.ok(COLUMNS.includes('Closing turns off Materialized and Raise to L1'));
    assert.ok(COLUMNS.includes('has to be reopened'));
    const closed = {
      status: 'Closed',
      close_reason: 'Resolved',
      next_step_or_outcome: 'Chris confirmed the fix on Nov 12',
    };
    assert.ok(rowProblems(newRisk({ raised_to_l1: 'TRUE', ...closed })).length);
    assert.ok(rowProblems(newRisk({ materialized: 'TRUE', ...closed })).length);
    assert.deepEqual(rowProblems(newRisk({ raised_to_l1: 'FALSE', ...closed })), []);
  });

  test('links are display text and an https url', () => {
    assert.ok(COLUMNS.includes('https://…'));
    assert.deepEqual(
      rowProblems(newRisk({ links: 'Roadmap | https://docs.example.com/roadmap' })),
      []
    );
    assert.ok(rowProblems(newRisk({ links: 'Roadmap | docs.example.com' })).length);
    assert.ok(rowProblems(newRisk({ links: 'Roadmap' })).length);
    assert.ok(rowProblems(newRisk({ links: ' | https://docs.example.com' })).length);
    assert.ok(
      rowProblems(newRisk({ links: `${'x'.repeat(41)} | https://docs.example.com` })).length
    );
  });

  test('choice values ignore capitals and extra spaces', () => {
    assert.ok(COLUMNS.includes('Capitals and extra spaces do not matter'));
    assert.deepEqual(rowProblems(newRisk({ severity: 'major', impact: ' timeline ' })), []);
    assert.ok(rowProblems(newRisk({ severity: 'Huge' })).length);
  });

  test('emoji pattern catches symbols that render as emoji', () => {
    for (const char of ['\u23f3', '\u{1f534}', '\u21a9', '\u00a9', '\u2705', '\ufe0f']) {
      assert.match(char, EMOJI, `U+${defined(char.codePointAt(0)).toString(16)}`);
    }
    assert.doesNotMatch('Roadmap | https://docs.example.com/roadmap \u00b7 \u2026', EMOJI);
  });

  test('a conforming new risk has no problems', () => {
    assert.deepEqual(rowProblems(newRisk()), []);
  });

  test('each documented rule catches a violation', () => {
    const cases: Record<string, Row> = {
      formula: newRisk({ description: '=SUM(A1)' }),
      plus: newRisk({ next_step_or_outcome: '+1 owner' }),
      severity: newRisk({ severity: 'Severe' }),
      impact: newRisk({ impact: 'Timeline & Delivery' }),
      flag: newRisk({ raised_to_l1: 'yes' }),
      title: newRisk({ title: 'x'.repeat(81) }),
      reason: newRisk({ reason: 'x'.repeat(301) }),
      closed: newRisk({ status: 'Closed' }),
      withdrawn: newRisk({ withdrawn: 'TRUE' }),
      date: newRisk({ proposed_at: '10/30/2026' }),
      id: newRisk({ draft_id: 'D-2026-k7q2' }),
    };
    for (const [rule, row] of Object.entries(cases)) {
      assert.ok(rowProblems(row).length, rule);
    }
  });

  test('the limits the checker uses are the ones written down', () => {
    for (const phrase of [
      'at most 80 characters',
      'at most 300 characters',
      'at most 2,000 characters',
      'at most 40 characters',
      'cell that **starts with `=` or `+`**',
    ]) {
      assert.ok(COLUMNS.includes(phrase), phrase);
    }
  });
});

describe('draft state', () => {
  const TODAY = dayNumber({ year: 2026, month: 11, day: 16 });
  const row = (changes: Row = {}): Row => newRisk({ proposed_at: '2026-11-10', ...changes });

  test('order matches the documented precedence', () => {
    const both = row({ resolved_on: '2026-11-11', result: 'R-0042', withdrawn: 'TRUE' });
    assert.equal(draftState(both, TODAY), 'accepted');
    assert.equal(draftState(row({ resolved_on: '2026-11-11' }), TODAY), 'rejected');
    assert.equal(draftState(row({ withdrawn: 'TRUE' }), TODAY), 'withdrawn');
    assert.equal(draftState(newRisk({ proposed_at: '2026-10-01' }), TODAY), 'expired');
    assert.equal(draftState(row(), TODAY), 'pending');
  });

  test('fourteen days is not yet expired', () => {
    assert.equal(draftState(newRisk({ proposed_at: '2026-11-02' }), TODAY), 'pending');
    assert.equal(draftState(newRisk({ proposed_at: '2026-11-01' }), TODAY), 'expired');
  });

  test('reference lists the states in that order', () => {
    const body = section({ text: AFTER, title: 'Check the result' });
    const positions = ['accepted', 'rejected', 'withdrawn', 'expired', 'pending'].map((w) => {
      const at = body.indexOf(w);
      assert.ok(at >= 0, `Check the result does not name ${w}`);
      return at;
    });
    assert.deepEqual(
      positions,
      [...positions].sort((a, b) => a - b)
    );
    assert.ok(body.includes('14 days'));
  });
});

describe('write gate', () => {
  test('only the inbox drafts tab is written', () => {
    const gate = section({ text: SKILL.read(), title: 'Write gate' });
    assert.ok(gate.includes('`Drafts` tab'));
    assert.ok(gate.includes('never writes to the Heads Up ledger'));
    assert.ok(gate.includes('explicit yes'));
  });

  test('sheet tools named are read append and update only', () => {
    const tools = new Set(
      [...SKILL.read().matchAll(/`((?:get|append|update|batch|insert|copy)_[a-z_]+)`/g)].map((m) =>
        defined(m[1])
      )
    );
    assert.deepEqual(
      tools,
      new Set(['get_spreadsheet', 'get_values', 'append_values', 'update_values'])
    );
  });

  test('rules protect other tabs other people and the ledger', () => {
    const body = SKILL.read();
    assert.ok(
      section({ text: body, title: 'Limitations' }).includes('never writes to the Heads Up ledger')
    );
    const rules = section({ text: body, title: 'Rules' });
    for (const phrase of [
      'columns A to S',
      'Never write to columns T to W',
      'Do not delete rows or clear cells',
      "Never fix or withdraw someone else's draft",
    ]) {
      assert.ok(rules.includes(phrase), phrase);
    }
  });

  test('batches are offered by ledger', () => {
    assert.ok(
      section({ text: SKILL.read(), title: 'Write gate' }).includes(
        'offer batches by ledger only when the drafts go to several ledgers'
      )
    );
  });

  test('an unset inbox is a documented stop', () => {
    assert.ok(SKILL.read().includes('`PASTE_…`'));
    const id = CONFIG.match(/`INBOX_SPREADSHEET_ID`[^|]*\|\s*`([^`]+)`/)?.[1];
    assert.ok(id, 'heads_up_config.md has no INBOX_SPREADSHEET_ID value');
    assert.match(id, /^[A-Za-z0-9_-]{30,}$/);
  });

  test('chat emojis never reach the sheet', () => {
    // What reaches the sheet: the example rows in code blocks and the allowed values.
    const values = tableWith(COLUMNS, 'Column', 'Write exactly').map(
      (r) => r['Write exactly'] ?? ''
    );
    for (const text of [...fencedBlocks(COLUMNS), ...values]) {
      assert.doesNotMatch(text, EMOJI);
    }
    assert.ok(
      section({ text: SKILL.read(), title: 'Quality rules' }).includes(
        'inbox rows use plain stored values only'
      )
    );
  });

  test('drafts expire after fourteen days in the write gate', () => {
    assert.ok(section({ text: SKILL.read(), title: 'Write gate' }).includes('14 days'));
  });
});

describe('cross-file', () => {
  test('writing guide lists the same impacts and sources as the columns', () => {
    const bullets = (title: string): string[] =>
      [...section({ text: WRITING, title }).matchAll(/^- `([^`]+)`:/gm)].map((m) => defined(m[1]));
    assert.deepEqual(bullets('Impact'), choices('impact'));
    assert.deepEqual(bullets('Source'), choices('source'));
  });

  test('writing guide likelihood words match the columns', () => {
    const line = WRITING.match(/\*\*Likelihood:\*\* (.+)/)?.[1];
    assert.ok(line, 'writing_risks.md has no **Likelihood:** line');
    const words = line
      .replace(/\.+$/, '')
      .split(' · ')
      .map((part) => part.replace(/ \(.*/, '').trim());
    assert.deepEqual(words, choices('likelihood'));
  });

  test('writing guide severity table matches the columns', () => {
    const rows = tableWith(
      section({ text: WRITING, title: 'Severity and likelihood' }),
      'Severity',
      'Timeline'
    );
    assert.deepEqual(
      rows.map((row) => row['Severity']),
      choices('severity')
    );
  });

  test('chat labels cover exactly the stored values', () => {
    const sources = tableWith(CHAT, 'Source (stored)', 'In chat');
    assert.deepEqual(
      sources.map((row) => row['Source (stored)']),
      choices('source')
    );
    const impacts = tableWith(CHAT, 'Impact (stored)', 'In chat (default)');
    assert.deepEqual(
      impacts.map((row) => row['Impact (stored)']),
      choices('impact')
    );
  });

  test('config builds the three link forms from the app url', () => {
    const links = section({ text: CONFIG, title: 'Links' });
    for (const query of ['?l2=', '?l1=', '?risk=']) {
      assert.ok(links.includes(`APP_URL${query}`), query);
    }
  });
});
