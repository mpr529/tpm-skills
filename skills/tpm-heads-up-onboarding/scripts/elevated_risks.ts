#!/usr/bin/env node
/**
 * Step 4 of tpm-heads-up-onboarding: read the Elevated Risks & Issues section out of each saved
 * Jira ticket, so the full descriptions never enter the main agent's context.
 *
 *   elevated_risks.ts --app-url APP_URL --issues result.json [--issues more.json ...]
 *
 * Each file is a saved `jira_batch_get_issues` result (`{"results": [{"data": issue}]}`, an
 * `issues` list, or a list of issues), fetched with `summary` and `description`. The rules are the
 * ones in references/moving_a_raid_log.md (Elevated risks in Jira): the section starts at a heading
 * line (`h1.` to `h6.`, or a Markdown `#` heading) whose text starts with "Elevated Risks", or at a
 * `{panel:title=Elevated Risks…}` line, and runs to the next heading, `{panel` or the end. Each
 * bullet is one item and a wrapped line joins the bullet above; with no bullets, each non-blank
 * line is one item. Jira markup is dropped, `[~user]` becomes a name, empty markers mean no
 * risks, lines with a link to `APP_URL?risk=` (sent by Heads Up) and link-only items are set
 * apart; a `?risk=` link to any other site stays an item. A description that is not text (such as
 * an Atlassian Document Format object) is reported under `unreadable`, never as "no section".
 * The ticket link comes from the issue's `self` URL, else `JIRA_BASE_URL`, else none.
 *
 * Prints one JSON object. Exit codes: 0 printed, 2 bad input.
 */
import { InputError, flags, many, nameFromEmail, one, readJsonFile, run } from './sheet_rows.ts';

const PROG = 'elevated_risks.ts';
const USAGE =
  'usage: node scripts/elevated_risks.ts --app-url <APP_URL> --issues <result.json> [--issues <more.json> ...]';
export const EMPTY_MARKERS = [
  '-',
  'None',
  'N/A',
  'NA',
  'TBD',
  'None at this time',
  'None recorded',
] as const;
const WIKI_HEADING = /^\s*h[1-6]\.\s*(.*)$/i;
const MD_HEADING = /^\s*#{1,6}\s+(.*)$/;
const PANEL = /^\s*\{panel(?::([^}]*))?\}/i;
const BULLET = /^\s*([*#-]+)\s+(.*)$/;
const SECTION_TITLE = /^elevated risks/i;
const SELF = /^(https:\/\/[^/\s]+)\/rest\/api\//;

export interface Ticket {
  key: string;
  summary: string;
  link: string | null;
  has_section: boolean;
  unreadable: boolean;
  items: string[];
  sent_by_heads_up: string[];
  link_only: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The issues in a saved batch result, in order. */
export function issuesOf(data: unknown): Record<string, unknown>[] {
  let list: unknown = data;
  if (isRecord(data)) list = data['results'] ?? data['issues'] ?? [];
  if (!Array.isArray(list)) return [];
  return list
    .map((entry) => (isRecord(entry) && isRecord(entry['data']) ? entry['data'] : entry))
    .filter(
      (issue): issue is Record<string, unknown> =>
        isRecord(issue) && typeof issue['key'] === 'string'
    );
}

type Mode = 'wiki' | 'markdown' | 'panel';

function startOf(line: string): Mode | null {
  const wiki = line.match(WIKI_HEADING);
  if (wiki && SECTION_TITLE.test((wiki[1] ?? '').trim())) return 'wiki';
  const md = line.match(MD_HEADING);
  if (md && SECTION_TITLE.test((md[1] ?? '').replace(/\*/g, '').trim())) return 'markdown';
  const panel = line.match(PANEL);
  const title = (panel?.[1] ?? '').match(/title=([^|}]*)/)?.[1] ?? '';
  return panel && SECTION_TITLE.test(title.trim()) ? 'panel' : null;
}

function endsSection(line: string, mode: Mode): boolean {
  if (WIKI_HEADING.test(line) || PANEL.test(line)) return true;
  return mode === 'markdown' && MD_HEADING.test(line);
}

/** The section's lines, or null when the description has no Elevated Risks heading. */
export function sectionLines(description: string): string[] | null {
  const lines = description.split(/\r\n|\n|\r/);
  const start = lines.findIndex((line) => startOf(line) !== null);
  if (start === -1) return null;
  const mode = startOf(lines[start] ?? '') ?? 'wiki';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => endsSection(line, mode));
  return end === -1 ? rest : rest.slice(0, end);
}

/** One item's words: Jira markup dropped, `[~user]` as a name. */
export function plainText(text: string): string {
  return text
    .replace(/\[~accountid:[^\]]*\]/g, 'a Jira user')
    .replace(/\[~([^\]]+)\]/g, (_m, user: string) => nameFromEmail(user))
    .replace(/\{color(?::[^}]*)?\}/g, '')
    .replace(/(^|[\s(])[*_+](\S(?:.*?\S)?)[*_+](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function isEmptyMarker(text: string): boolean {
  const bare = text.replace(/\.$/, '').trim().toLowerCase();
  return bare === '' || EMPTY_MARKERS.some((m) => m.toLowerCase() === bare);
}

function isLinkOnly(text: string): boolean {
  return /^\[[^\]]*\]$/.test(text) || /^https?:\/\/\S+$/.test(text);
}

/** Bullets, with wrapped lines joined to the bullet above; with no bullets, each non-blank line. */
export function rawItems(lines: string[]): string[] {
  const hasBullets = lines.some((l) => BULLET.test(l));
  const items: string[] = [];
  let open = false;
  for (const line of lines) {
    if (line.trim() === '') {
      open = false;
      continue;
    }
    const bullet = line.match(BULLET);
    if (bullet) {
      items.push(bullet[2] ?? '');
      open = true;
    } else if (hasBullets && open && items.length > 0) {
      items[items.length - 1] = `${items.at(-1) ?? ''} ${line.trim()}`;
    } else {
      items.push(line.trim());
    }
  }
  return items;
}

export function ticketLink(
  issue: Record<string, unknown>,
  base: string | undefined
): string | null {
  const self = typeof issue['self'] === 'string' ? issue['self'] : '';
  const host = self.match(SELF)?.[1] ?? (base ?? '').replace(/\/+$/, '');
  return /^https:\/\/\S+$/.test(host) ? `${host}/browse/${String(issue['key'])}` : null;
}

const LINK_IN_TEXT = /https?:\/\/[^\s|\]()<>]+/g;
const RISK_ID = /^R-\d+/;

function appBase(appUrl: string): string | null {
  try {
    const url = new URL(appUrl);
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

/**
 * The first link in `text` to the Heads Up app's `?risk=`, compared by origin and path rather
 * than a pattern built from `appUrl`. `riskId` is the Risk ID when the link shows one.
 */
export function sentLink(text: string, appUrl: string): { riskId: string | null } | null {
  const base = appBase(appUrl);
  if (base === null) return null;
  for (const found of text.match(LINK_IN_TEXT) ?? []) {
    let link: URL;
    try {
      link = new URL(found);
    } catch {
      continue;
    }
    const risk = link.searchParams.get('risk');
    if (risk === null || appBase(found) !== base) continue;
    return { riskId: risk.match(RISK_ID)?.[0] ?? null };
  }
  return null;
}

export function readTicket(
  issue: Record<string, unknown>,
  { base, appUrl }: { base: string | undefined; appUrl: string }
): Ticket {
  const fields = isRecord(issue['fields']) ? issue['fields'] : {};
  const value = fields['description'];
  const description = typeof value === 'string' ? value : '';
  const lines = sectionLines(description);
  const ticket: Ticket = {
    key: String(issue['key']),
    summary: typeof fields['summary'] === 'string' ? fields['summary'] : '',
    link: ticketLink(issue, base),
    has_section: lines !== null,
    unreadable: value !== undefined && value !== null && typeof value !== 'string',
    items: [],
    sent_by_heads_up: [],
    link_only: [],
  };
  for (const raw of rawItems(lines ?? [])) {
    const sent = sentLink(raw, appUrl);
    const text = plainText(raw);
    if (sent) ticket.sent_by_heads_up.push(sent.riskId ?? '(no risk ID in the link)');
    else if (isEmptyMarker(text)) continue;
    else if (isLinkOnly(text)) ticket.link_only.push(text);
    else ticket.items.push(text);
  }
  return ticket;
}

export function main(argv: string[]): number {
  return run(PROG, () => {
    const values = flags({
      argv,
      usage: USAGE,
      options: { issues: { type: 'string', multiple: true }, 'app-url': { type: 'string' } },
    });
    const paths = many(values, 'issues');
    const appUrl = one(values, 'app-url') ?? '';
    if (paths.length === 0) throw new InputError(`--issues is required\n${USAGE}`);
    if (!/^https:\/\/[^\s?#]+$/.test(appUrl)) {
      throw new InputError(`--app-url must be the https APP_URL, without a query string\n${USAGE}`);
    }
    const issues = paths.flatMap((path) => issuesOf(readJsonFile(path, 'the Jira result')));
    if (issues.length === 0) {
      throw new InputError(
        'no issues in the inputs; save the jira_batch_get_issues result unchanged'
      );
    }
    const base = process.env['JIRA_BASE_URL'];
    const tickets = issues.map((issue) => readTicket(issue, { base, appUrl }));
    const total = tickets.reduce((n, t) => n + t.items.length, 0);
    const holding = tickets.filter((t) => t.items.length > 0).map((t) => t.key);
    const unreadable = tickets.filter((t) => t.unreadable).map((t) => t.key);
    const head = { total_items: total, tickets_with_items: holding, unreadable };
    const body = tickets.map((t) => `  ${JSON.stringify(t)}`).join(',\n');
    process.stdout.write(
      `{\n "summary": ${JSON.stringify(head)},\n "tickets": [\n${body}\n ]\n}\n`
    );
    return 0;
  });
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
