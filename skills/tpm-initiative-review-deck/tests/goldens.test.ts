// Replays the outputs the Python and JavaScript scripts gave on the fixtures before they were
// ported, so the TypeScript scripts keep the same stdout, stderr, exit codes and files.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { pyJson } from '../scripts/cli.ts';
import * as dates from '../scripts/dates.ts';
import * as asks from '../scripts/extract_asks.ts';
import * as jira from '../scripts/extract_jira.ts';
import * as finalize from '../scripts/finalize_deck.ts';
import * as headsUp from '../scripts/heads_up.ts';

const SKILL = dirname(dirname(fileURLToPath(import.meta.url)));
const GOLDEN = join(SKILL, 'tests', 'fixtures', 'golden');

interface Case {
  name: string;
  args: string[];
  cwd?: string;
  status: number;
  stdout: string;
  stderr: string;
  files: Record<string, string>;
}

function golden(name: string): unknown {
  return JSON.parse(readFileSync(join(GOLDEN, name), 'utf8')) as unknown;
}

/** The recorded messages name the old `.py` and `.js` scripts; the ports name themselves `.ts`. */
function renamed(text: string): string {
  return text.replace(/\b(\w+)\.(?:py|js)\b/g, '$1.ts');
}

function replay(script: string, record: Case): void {
  const out = mkdtempSync(join(tmpdir(), 'review-deck-golden-'));
  try {
    const args = record.args.map((a) => a.replaceAll('<out>', out).replaceAll('<skill>', SKILL));
    // The runs were recorded with no JIRA_BASE_URL. A TPM who sets it for the Jira skills would
    // otherwise get linked keys in slides_requests.ts output and fail these locally.
    const { JIRA_BASE_URL: _unset, ...env } = process.env;
    const run = spawnSync(process.execPath, [join(SKILL, 'scripts', script), ...args], {
      cwd: record.cwd ? out : SKILL,
      encoding: 'utf8',
      env,
    });
    const masked = (text: string) => text.replaceAll(out, '<out>').replaceAll(SKILL, '<skill>');
    assert.equal(masked(run.stderr), renamed(record.stderr), 'stderr');
    assert.equal(masked(run.stdout), renamed(record.stdout), 'stdout');
    assert.equal(run.status, record.status, 'exit code');
    const files: Record<string, string> = {};
    for (const name of readdirSync(out).sort()) {
      files[name] = readFileSync(join(out, name), 'utf8');
    }
    assert.deepEqual(files, record.files);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

const CLI: [string, string][] = [
  ['extract_jira.ts', 'extract_jira_cli.json'],
  ['extract_asks.ts', 'extract_asks_cli.json'],
  ['heads_up.ts', 'heads_up_cli.json'],
  ['finalize_deck.ts', 'finalize_deck_cli.json'],
  ['prior_review.ts', 'prior_review_cli.json'],
  ['slides_requests.ts', 'slides_requests_cli.json'],
];

for (const [script, file] of CLI) {
  describe(`${script} matches its recorded runs`, () => {
    for (const record of golden(file) as Case[]) {
      test(record.name, () => replay(script, record));
    }
  });
}

function attempt(fn: () => unknown): unknown {
  try {
    return fn();
  } catch (err) {
    return { error: err instanceof Error ? err.name : 'Error' };
  }
}

type Row = unknown[];
const asText = (v: unknown) => v as string;

const FUNCTIONS: Record<string, (row: Row) => unknown> = {
  'extract_jira.date_from_text': ([t]) => jira.dateFromText(asText(t)),
  'extract_jira.parse_changelog_date': ([t]) => jira.parseChangelogDate(t),
  'extract_jira.status_update_date': ([t]) => jira.statusUpdateDate(asText(t ?? '')),
  'extract_jira.parse_iso': ([t]) => jira.parseIso(t),
  'extract_jira.date_field': ([v]) => jira.dateField({ f: v }, 'f'),
  'extract_jira.quarter': ([t]) => jira.quarter(t as string | null),
  'extract_jira.customer_zero': ([t]) => jira.customerZero(t),
  'extract_jira.milestone_from_description': ([d, h]) =>
    jira.milestoneFromDescription(d, asText(h)),
  'extract_jira.section': ([d, s]) => jira.section(d, asText(s)),
  'extract_jira.person_section': ([d, p]) => jira.personSection(d, asText(p)),
  'extract_jira.person_names': ([d, p]) => jira.personNames(d, asText(p)),
  'extract_jira.humanize_mentions': ([t]) => jira.humanizeMentions(t),
  'extract_jira.clean_section': ([t]) => jira.cleanSection(asText(t)),
  'extract_jira.review_groups': ([d, caps]) =>
    jira.reviewGroups(d, caps as Parameters<typeof jira.reviewGroups>[1]),
  'extract_jira.jira_base_url': ([v]) => jira.jiraBaseUrl(v),
  'extract_asks.parse_date': ([t]) => asks.parseDate(t),
  'extract_asks.need_by_warning': ([t]) => asks.needByWarning(t, asks.parseDate(t)),
  'extract_asks.ticket_key': ([t]) => asks.ticketKey(t),
  'heads_up.priority_of': ([severity, likelihood]) =>
    headsUp.priorityOf(
      new Map([
        ['severity', severity],
        ['likelihood', likelihood],
      ])
    ),
  'heads_up.trim': ([t, n]) => headsUp.trim(t, n as number),
  'heads_up.chicago_date': ([t]) => headsUp.chicagoDate(t),
  'finalize_deck.is_todo_fill': ([f]) => finalize.isTodoFill(f),
  'finalize_deck.snippet': ([t]) => finalize.snippet(asText(t)),
  'dates.date_fromisoformat': ([t]) => dates.fromIsoDate(asText(t)) ?? { error: 'ValueError' },
  'dates.plus_days': ([iso, n]) => dates.addDays(asText(iso), n as number),
};

describe('Functions match their recorded Python results', () => {
  const recorded = golden('functions.json') as Record<string, Row[]>;
  test('every recorded function has a port', () => {
    assert.deepEqual(Object.keys(recorded).sort(), Object.keys(FUNCTIONS).sort());
  });
  for (const [name, rows] of Object.entries(recorded)) {
    test(name, () => {
      const fn = FUNCTIONS[name];
      assert.ok(fn, name);
      for (const row of rows) {
        const want = row.at(-1);
        const got = attempt(() => fn(row.slice(0, -1)));
        assert.equal(pyJson(got), pyJson(want), `${name}(${pyJson(row.slice(0, -1))})`);
      }
    });
  }
});
