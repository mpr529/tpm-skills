#!/usr/bin/env node
/**
 * Create a TPMO Jira task for a new pull request and prepend its key to the title.
 *
 * RMConsole / Rosie reads Jira keys from the pull request title for merge
 * requirements. When a PR is opened without a ticket in the title, this script
 * creates a TPMO Task and prepends the new key via the GitHub API. It also
 * assigns the GitHub pull request to its author and assigns the Jira task when
 * the author can be resolved in TPMO: first by the work email on the author's
 * commits in the PR, then by GitHub display name, then by GitHub login. When none
 * resolve, the job emits a warning annotation and creates the task unassigned.
 *
 * Exits 0 when no change is needed. Uses JIRA_API_TOKEN (Bearer) against
 * Jira Data Center REST v2 and the Agile sprint API. Newly created and
 * reused TPMO tickets are transitioned to In Progress when that workflow
 * transition exists, and tagged with the tpm-skills Jira component. A
 * ticket is added to the active sprint on TPMO board 25565 when this run
 * creates it, or when a reused ticket has never been on a sprint. Both
 * the component and sprint checks also run after the key is in the title,
 * so a failed first attempt is retried on the next push. A later push
 * leaves a ticket on another sprint, a newer sprint, or the backlog.
 * Network or HTTP failures during transition, sprint placement, or
 * component tagging are logged and do not block the PR title update.
 *
 * Reusable: Node built-ins only (global `fetch`), no side effects on import, and
 * every helper is exported. The CLI runs only when this file is the entry point.
 * Tests hand in a stub through `withFetch`; nothing here reads a file or a global
 * besides `process.env` and `fetch`.
 *
 * Shared with tpm-utility-apps' `.github/scripts/create-jira-pr-ticket.ts`. The
 * repository block below holds what differs between the two repos.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

// --- Repository: tpm-skills ---
/** Every ticket gets this component; tpm-skills has no `apps/` folders to map. */
export const FALLBACK_COMPONENT = 'tpm-skills';
/** `apps/<folder>/` to TPMO component. Empty, so the PR's files are never listed. */
export const APP_COMPONENTS: Readonly<Record<string, string>> = {};
// --- End repository block ---

export const JIRA_TICKET_RE = /\b([A-Z][A-Z0-9]+-\d+)\b/;
const JIRA_TICKET_RE_ALL = /\b([A-Z][A-Z0-9]+-\d+)\b/g;
export const DEFAULT_JIRA_BASE_URL = 'https://jira.atl.workiva.net';
export const GITHUB_API_BASE_URL = 'https://api.github.com';
export const TPMO_PROJECT_KEY = 'TPMO';
export const TPMO_ISSUE_TYPE = 'Task';
export const GITHUB_PR_LABEL_PREFIX = 'gh-pr-';
export const IN_PROGRESS_STATUS = 'In Progress';
export const TPMO_BOARD_ID = 25565;
const APP_PATH_RE = /^apps\/([^/]+)\//;
export const REQUEST_TIMEOUT_SECONDS = 30;
/** Commit email domains that map to a Jira account (local part = Jira username). */
export const WORK_EMAIL_DOMAINS: readonly string[] = ['workiva.com', 'webfilings.com'];

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function obj(value: unknown): JsonObject {
  return isObject(value) ? value : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** `str(value)` for JSON values, with null and missing as an empty string. */
function text(value: unknown): string {
  return value === undefined || value === null ? '' : String(value);
}

/** Python-style truthiness for JSON values. */
function truthy(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (isObject(value)) return Object.keys(value).length > 0;
  return Boolean(value);
}

function cmp(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

function clip(value: string, length: number): string {
  return Array.from(value).slice(0, length).join('');
}

function codePoints(value: string): number {
  return Array.from(value).length;
}

/** Python `repr()` of a string, for log lines that quote user-controlled names. */
export function pyRepr(value: string): string {
  const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
  let quoted = quote;
  for (const char of value) {
    if (char === '\\') quoted += '\\\\';
    else if (char === quote) quoted += `\\${char}`;
    else if (char === '\n') quoted += '\\n';
    else if (char === '\r') quoted += '\\r';
    else if (char === '\t') quoted += '\\t';
    else if (char < ' ' || char === '\x7f') {
      quoted += `\\x${char.charCodeAt(0).toString(16).padStart(2, '0')}`;
    } else quoted += char;
  }
  return quoted + quote;
}

function out(message: string): void {
  console.log(message);
}

function err(message: string): void {
  console.error(message);
}

/** A failed or unreachable HTTP request. Mirrors the Python `requests` exception tree. */
export class RequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RequestError';
  }
}

export interface ErrorResponse {
  status: number;
  reason: string;
  text: string;
}

export class HttpError extends RequestError {
  response: ErrorResponse | undefined;

  constructor(message: string, response?: ErrorResponse) {
    super(message);
    this.name = 'HTTPError';
    this.response = response;
  }
}

export class ConnectionError extends RequestError {
  constructor(message: string) {
    super(message);
    this.name = 'ConnectionError';
  }
}

export class RequestTimeout extends RequestError {
  constructor(message: string) {
    super(message);
    this.name = 'Timeout';
  }
}

/** A bad configured value (the Python `ValueError`). */
export class ValueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValueError';
  }
}

/** A lookup that found nothing to act on (the Python `RuntimeError`). */
export class RuntimeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RuntimeError';
  }
}

export function titleHasJiraKey(title: string): boolean {
  return JIRA_TICKET_RE.test(title);
}

const TICKET_KEY_RE = /^[A-Z][A-Z0-9]*-\d+$/;
const WORD_CHAR_RE = /\w/;

/** Case-insensitive whole-word search; `needle` must start and end with a word character. */
function containsWord(haystack: string, needle: string): boolean {
  const upper = haystack.toUpperCase();
  for (let at = upper.indexOf(needle); at !== -1; at = upper.indexOf(needle, at + 1)) {
    const before = upper[at - 1];
    const after = upper[at + needle.length];
    if (
      (before === undefined || !WORD_CHAR_RE.test(before)) &&
      (after === undefined || !WORD_CHAR_RE.test(after))
    ) {
      return true;
    }
  }
  return false;
}

/** Prepend a ticket key to a PR title. */
export function buildPrependedTitle(title: string, ticketKey: string): string {
  const ticket = ticketKey.toUpperCase();
  if (!TICKET_KEY_RE.test(ticket))
    throw new ValueError(`Not a Jira ticket key: ${pyRepr(ticketKey)}`);
  const stripped = title.trim();
  if (!stripped) return ticket;
  if (containsWord(stripped, ticket)) return stripped;
  return `${ticket} ${stripped}`;
}

/** Stable Jira label for idempotent find-or-create per pull request. */
export function prTrackingLabel(repository: string, prNumber: string): string {
  const slug = repository.replaceAll('/', '-');
  return `${GITHUB_PR_LABEL_PREFIX}${slug}-${prNumber}`;
}

/** Short repo name for Jira labels (e.g. tpm-utility-apps). */
export function repoSlug(repository: string): string {
  return (repository.split('/').slice(1).join('/') || repository).toLowerCase();
}

/** Return a normalized Jira base URL, falling back to the Workiva default. */
export function resolveJiraBaseUrl(raw?: string): string {
  const value = (raw !== undefined ? raw : process.env['JIRA_BASE_URL'] || '').trim();
  const base = value || DEFAULT_JIRA_BASE_URL;
  const match = base.match(/^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)/);
  const scheme = match?.[1]?.toLowerCase();
  const netloc = match?.[2] ?? '';
  if (scheme !== 'https' || !netloc) {
    throw new ValueError(`Jira base URL must be https with a host: ${pyRepr(base)}`);
  }
  return `${scheme}://${netloc}`;
}

function githubHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function jiraHeaders(token: string): Record<string, string> {
  return {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

/** The slice of `fetch` this module calls. */
export type Fetch = (input: URL, init: RequestInit) => Promise<Response>;

const injectedFetch = new AsyncLocalStorage<Fetch>();

/** Run `fn` with every request it makes sent through `fetchImpl` instead of the global `fetch`. */
export function withFetch<T>(fetchImpl: Fetch, fn: () => T): T {
  return injectedFetch.run(fetchImpl, fn);
}

async function request({
  method,
  url,
  headers,
  params,
  payload,
}: {
  method: string;
  url: string;
  headers: Record<string, string>;
  params: Record<string, string> | undefined;
  payload: unknown;
}): Promise<unknown> {
  const target = new URL(url);
  for (const [key, value] of Object.entries(params ?? {})) target.searchParams.append(key, value);
  const init: RequestInit = {
    method,
    headers: { ...headers },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_SECONDS * 1000),
  };
  if (payload !== undefined && payload !== null) {
    init.body = JSON.stringify(payload);
    init.headers = { 'Content-Type': 'application/json', ...headers };
  }
  const send = injectedFetch.getStore() ?? fetch;
  let response: Response;
  try {
    response = await send(target, init);
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new RequestTimeout('Request timed out');
    }
    throw new ConnectionError('Connection failed');
  }
  if (response.status >= 400) {
    const reason = response.statusText;
    const kind = response.status < 500 ? 'Client' : 'Server';
    let body = '';
    try {
      body = await response.text();
    } catch {
      body = '';
    }
    throw new HttpError(`${response.status} ${kind} Error: ${reason} for url: ${target.href}`, {
      status: response.status,
      reason,
      text: body,
    });
  }
  const body = await response.text();
  if (!body) return null;
  try {
    const parsed: unknown = JSON.parse(body);
    return parsed;
  } catch {
    throw new RequestError('Response was not valid JSON');
  }
}

export async function githubRequest({
  method,
  path,
  token,
  payload,
  params,
}: {
  method: string;
  path: string;
  token: string;
  payload?: unknown;
  params?: Record<string, string>;
}): Promise<unknown> {
  return request({
    method,
    url: `${GITHUB_API_BASE_URL}${path}`,
    headers: githubHeaders(token),
    params,
    payload,
  });
}

export async function jiraRequest({
  method,
  path,
  token,
  jiraBaseUrl,
  options = {},
}: {
  method: string;
  path: string;
  token: string;
  jiraBaseUrl: string;
  options?: { params?: Record<string, string>; payload?: unknown };
}): Promise<unknown> {
  return request({
    method,
    url: `${jiraBaseUrl.replace(/\/+$/, '')}${path}`,
    headers: jiraHeaders(token),
    params: options.params,
    payload: options.payload,
  });
}

/**
 * A loggable summary of a failed request, without its URL.
 *
 * The message of a request error quotes the request URL, which can carry
 * Jira user-search queries (usernames and work emails) and the Jira host. The
 * status line is enough to debug from the Actions log.
 */
export function describeRequestError(error: unknown): string {
  if (error instanceof HttpError && error.response) {
    const reason = error.response.reason.trim();
    return `HTTP ${error.response.status}${reason ? ` ${reason}` : ''}`;
  }
  if (error instanceof RequestError) return error.name;
  return error instanceof Error ? error.message : String(error);
}

/** Load a GitHub user profile for display-name based Jira lookup. */
export async function fetchGithubUserProfile(token: string, login: string): Promise<unknown> {
  return githubRequest({ method: 'GET', path: `/users/${login}`, token });
}

/** Best-effort GitHub display name for Jira assignee lookup. */
export async function resolveGithubDisplayName(
  token: string,
  login: string
): Promise<string | null> {
  let profile: unknown;
  try {
    profile = await fetchGithubUserProfile(token, login);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    err(
      `Could not load GitHub profile for ${login} (${describeRequestError(error)}); continuing without display name.`
    );
    return null;
  }
  return text(obj(profile)['name']).trim() || null;
}

/**
 * Work emails on the PR author's commits, most frequent first.
 *
 * GitHub profiles often have no display name and a login like
 * `jasonerickson-wf`, neither of which finds the Jira user. The commit
 * author email (`jason.erickson@workiva.com`) does. Only commits GitHub
 * links to the PR author count, so a co-author or bot commit cannot pick
 * the assignee.
 */
export function workEmailsFromCommits(commits: unknown, authorLogin: string): string[] {
  if (!Array.isArray(commits)) return [];
  const counts = new Map<string, number>();
  for (const commit of commits) {
    if (!isObject(commit)) continue;
    const login = text(obj(commit['author'])['login']);
    if (login.toLowerCase() !== authorLogin.toLowerCase()) continue;
    const email = text(obj(obj(commit['commit'])['author'])['email'])
      .trim()
      .toLowerCase();
    const domain = email.slice(email.lastIndexOf('@') + 1);
    if (WORK_EMAIL_DOMAINS.includes(domain)) counts.set(email, (counts.get(email) ?? 0) + 1);
  }
  return [...counts.keys()].sort(
    (a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || cmp(a, b)
  );
}

/** Best-effort work emails for the PR author from the PR's commits. */
export async function fetchAuthorWorkEmails({
  token,
  owner,
  repo,
  prNumber,
  authorLogin,
}: {
  token: string;
  owner: string;
  repo: string;
  prNumber: string;
  authorLogin: string;
}): Promise<string[]> {
  let commits: unknown;
  try {
    commits = await githubRequest({
      method: 'GET',
      path: `/repos/${owner}/${repo}/pulls/${prNumber}/commits?per_page=100`,
      token,
    });
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    err(
      `Could not load commits for PR #${prNumber} (${describeRequestError(error)}); continuing without commit emails.`
    );
    return [];
  }
  return workEmailsFromCommits(commits, authorLogin);
}

/**
 * Warn on the PR checks page that the Jira task will be unassigned.
 *
 * The annotation is public to everyone with repo access, so it says how many
 * searches ran, not what they were: the queries include commit work emails.
 */
export function reportUnresolvedAssignee({
  authorLogin,
  queries,
  outcome = 'creating the TPMO ticket unassigned',
}: {
  authorLogin: string;
  queries: string[];
  outcome?: string;
}): void {
  const emails = queries.filter((query) => query.includes('@')).length;
  let tried = `${queries.length} Jira user search${queries.length === 1 ? '' : 'es'}`;
  if (emails) tried += `, ${emails} from commit email${emails === 1 ? '' : 's'}`;
  const message =
    `Could not resolve a unique Jira assignee for GitHub user ${pyRepr(authorLogin)} ` +
    `(tried ${tried}); ${outcome}. Commit with your ` +
    '@workiva.com email or set your GitHub profile name to your Jira display name.';
  out(`::warning title=Jira assignee::${message}`);
}

/** Return a prepended PR title when needed, else null. */
export function titleUpdateForTicket(currentTitle: string, ticket: string): string | null {
  if (titleHasJiraKey(currentTitle)) return null;
  const newTitle = buildPrependedTitle(currentTitle, ticket);
  if (newTitle === currentTitle.trim()) return null;
  return newTitle;
}

/**
 * Pick a Jira username when search results uniquely match the PR author.
 *
 * A result whose username or email equals the query wins outright, so a
 * `jason.erickson` search is not ambiguous because `jason.erickson2`
 * also matched.
 */
export function pickJiraUsername(
  users: JsonObject[],
  options: { displayName: string | null; query?: string | null }
): string | null {
  if (!users.length) return null;
  if (options.query) {
    const wanted = options.query.trim().toLowerCase();
    const exact = users.filter((user) =>
      [text(user['name']).toLowerCase(), text(user['emailAddress']).toLowerCase()].includes(wanted)
    );
    if (exact.length === 1) return text(exact[0]?.['name']).trim() || null;
  }
  if (options.displayName) {
    const normalized = options.displayName.trim().toLowerCase();
    const exact = users.filter((user) => text(user['displayName']).toLowerCase() === normalized);
    if (exact.length === 1) return text(exact[0]?.['name']).trim() || null;
  }
  if (users.length === 1) return text(users[0]?.['name']).trim() || null;
  return null;
}

/**
 * Ordered Jira user-search queries for a GitHub PR author.
 *
 * Commit work emails come first (and their `first.last` local part, which
 * is the Jira username), then the GitHub display name, then the login.
 */
export function jiraAssigneeSearchQueries({
  githubLogin,
  githubDisplayName,
  workEmails = [],
}: {
  githubLogin: string;
  githubDisplayName: string | null;
  workEmails?: readonly string[];
}): string[] {
  const candidates: string[] = [];
  for (const email of workEmails) {
    candidates.push(email);
    candidates.push(email.split('@')[0] ?? '');
  }
  if (githubDisplayName) candidates.push(githubDisplayName);
  candidates.push(githubLogin);
  const queries: string[] = [];
  for (const candidate of candidates) {
    const value = candidate.trim();
    if (value && !queries.includes(value)) queries.push(value);
  }
  return queries;
}

/** Resolve a TPMO-assignable Jira username for the GitHub PR author. */
export async function findJiraAssignee({
  jiraBaseUrl,
  jiraToken,
  options,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  options: {
    githubLogin: string;
    githubDisplayName: string | null;
    workEmails?: readonly string[];
  };
}): Promise<string | null> {
  for (const query of jiraAssigneeSearchQueries({
    githubLogin: options.githubLogin,
    githubDisplayName: options.githubDisplayName,
    workEmails: options.workEmails ?? [],
  })) {
    let users: unknown;
    try {
      users = await jiraRequest({
        method: 'GET',
        path: '/rest/api/2/user/assignable/search',
        token: jiraToken,
        jiraBaseUrl,
        options: {
          params: { project: TPMO_PROJECT_KEY, username: query, maxResults: '10' },
        },
      });
    } catch (error) {
      if (error instanceof HttpError) continue;
      throw error;
    }
    if (!Array.isArray(users)) continue;
    const username = pickJiraUsername(users.filter(isObject), {
      displayName: options.githubDisplayName,
      query,
    });
    if (username) return username;
  }
  return null;
}

/** Return the Jira transition id that moves an issue to In Progress. */
export function pickInProgressTransitionId(transitions: JsonObject[]): string | null {
  let named: string | null = null;
  for (const transition of transitions) {
    const toName = text(obj(transition['to'])['name']).trim();
    const name = text(transition['name']).trim();
    const transitionId = text(transition['id']).trim();
    if (!transitionId) continue;
    if (toName.toLowerCase() === IN_PROGRESS_STATUS.toLowerCase()) return transitionId;
    if (named === null && name.toLowerCase() === IN_PROGRESS_STATUS.toLowerCase()) {
      named = transitionId;
    }
  }
  return named;
}

/** Move a TPMO issue to In Progress when it is not already there. */
export async function transitionJiraIssueToInProgress({
  jiraBaseUrl,
  jiraToken,
  issueKey,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  issueKey: string;
}): Promise<void> {
  const issue = await jiraRequest({
    method: 'GET',
    path: `/rest/api/2/issue/${issueKey}`,
    token: jiraToken,
    jiraBaseUrl,
    options: {
      params: { fields: 'status' },
    },
  });
  const statusName = text(obj(obj(obj(issue)['fields'])['status'])['name']).trim();
  if (statusName.toLowerCase() === IN_PROGRESS_STATUS.toLowerCase()) {
    out(`Jira issue ${issueKey} is already ${IN_PROGRESS_STATUS}; leaving status unchanged.`);
    return;
  }

  const payload = await jiraRequest({
    method: 'GET',
    path: `/rest/api/2/issue/${issueKey}/transitions`,
    token: jiraToken,
    jiraBaseUrl,
  });
  const transitions = list(obj(payload)['transitions']).filter(isObject);
  const transitionId = pickInProgressTransitionId(transitions);
  if (!transitionId) {
    err(`No ${IN_PROGRESS_STATUS} transition for ${issueKey}; leaving status unchanged.`);
    return;
  }

  await jiraRequest({
    method: 'POST',
    path: `/rest/api/2/issue/${issueKey}/transitions`,
    token: jiraToken,
    jiraBaseUrl,
    options: {
      payload: { transition: { id: transitionId } },
    },
  });
  out(`Transitioned Jira issue ${issueKey} to ${IN_PROGRESS_STATUS}.`);
}

/** Log a transition failure and emit a GitHub Actions warning annotation. */
export function reportTransitionFailure(issueKey: string, error: unknown): void {
  const message = `Failed to transition Jira issue ${issueKey} to ${IN_PROGRESS_STATUS}: ${describeRequestError(error)}`;
  err(`::warning::${message}`);
  err(message);
}

/** Best-effort In Progress transition; Jira HTTP/network errors are non-fatal. */
export async function tryTransitionJiraIssueToInProgress({
  jiraBaseUrl,
  jiraToken,
  issueKey,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  issueKey: string;
}): Promise<void> {
  try {
    await transitionJiraIssueToInProgress({ jiraBaseUrl, jiraToken, issueKey });
  } catch (error) {
    if (!(error instanceof RequestError)) throw error;
    reportTransitionFailure(issueKey, error);
  }
}

/** True when the Jira issue already has an assignee. */
export async function issueHasAssignee({
  jiraBaseUrl,
  jiraToken,
  issueKey,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  issueKey: string;
}): Promise<boolean> {
  const issue = await jiraRequest({
    method: 'GET',
    path: `/rest/api/2/issue/${issueKey}`,
    token: jiraToken,
    jiraBaseUrl,
    options: {
      params: { fields: 'assignee' },
    },
  });
  return truthy(obj(obj(issue)['fields'])['assignee']);
}

/** The first TPMO key in a PR title, or null. Other projects' keys are left alone. */
export function tpmoKeyInTitle(title: string): string | null {
  for (const match of title.matchAll(JIRA_TICKET_RE_ALL)) {
    const key = match[1] ?? '';
    if (key.startsWith(`${TPMO_PROJECT_KEY}-`)) return key;
  }
  return null;
}

/** Assign a Jira issue when it has no assignee yet. */
export async function assignJiraIssue({
  jiraBaseUrl,
  jiraToken,
  issueKey,
  jiraUsername,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  issueKey: string;
  jiraUsername: string;
}): Promise<void> {
  if (await issueHasAssignee({ jiraBaseUrl, jiraToken, issueKey })) {
    out(`Jira issue ${issueKey} already has an assignee; leaving unchanged.`);
    return;
  }
  await jiraRequest({
    method: 'PUT',
    path: `/rest/api/2/issue/${issueKey}/assignee`,
    token: jiraToken,
    jiraBaseUrl,
    options: {
      payload: { name: jiraUsername },
    },
  });
  out(`Assigned Jira issue ${issueKey} to ${jiraUsername}.`);
}

/** Board id for the active-sprint lookup. JIRA_BOARD_ID overrides the default. */
export function resolveBoardId(raw?: string): number {
  const value = (raw !== undefined ? raw : process.env['JIRA_BOARD_ID'] || '').trim();
  if (!value) return TPMO_BOARD_ID;
  if (!/^[+-]?\d+$/.test(value)) {
    throw new ValueError(`JIRA_BOARD_ID must be an integer: ${pyRepr(value)}`);
  }
  const boardId = Number.parseInt(value, 10);
  if (boardId < 1) {
    throw new ValueError(`JIRA_BOARD_ID must be a positive integer: ${pyRepr(value)}`);
  }
  return boardId;
}

/** Choose the active sprint with the latest start date. */
export function pickActiveSprint(sprints: JsonObject[]): JsonObject | null {
  let best: JsonObject | null = null;
  let bestKey: [string, number] = ['', 0];
  for (const sprint of sprints) {
    const start = text(truthy(sprint['startDate']) ? sprint['startDate'] : '');
    const parsed = Number.parseInt(text(truthy(sprint['id']) ? sprint['id'] : 0), 10);
    const key: [string, number] = [start, Number.isNaN(parsed) ? 0 : parsed];
    if (
      best === null ||
      cmp(key[0], bestKey[0]) > 0 ||
      (key[0] === bestKey[0] && key[1] > bestKey[1])
    ) {
      best = sprint;
      bestKey = key;
    }
  }
  return best;
}

/** Every sprint in state=active on the board. */
export async function listActiveSprints({
  jiraBaseUrl,
  jiraToken,
  boardId,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  boardId: number;
}): Promise<JsonObject[]> {
  let startAt = 0;
  const sprints: JsonObject[] = [];
  for (;;) {
    const payload = obj(
      await jiraRequest({
        method: 'GET',
        path: `/rest/agile/1.0/board/${boardId}/sprint`,
        token: jiraToken,
        jiraBaseUrl,
        options: {
          params: { state: 'active', startAt: String(startAt), maxResults: '50' },
        },
      })
    );
    const values = payload['values'];
    if (!Array.isArray(values) || values.length === 0) break;
    sprints.push(...values.filter(isObject));
    if ('isLast' in payload ? truthy(payload['isLast']) : true) break;
    startAt += values.length;
  }
  return sprints;
}

/** True when Jira rejected the move because the issue is already in the sprint. */
export function issueAlreadyInSprint(error: HttpError): boolean {
  const response = error.response;
  if (!response || response.status !== 400) return false;
  return (response.text || '').toLowerCase().includes('already');
}

/** Log a sprint-placement failure without failing the ticket job. */
export function reportSprintWarning(issueKey: string, detail: unknown): void {
  const message = `Failed to add Jira issue ${issueKey} to the active TPMO sprint: ${describeRequestError(detail)}`;
  err(`::warning::${message}`);
  err(message);
}

/** Move an issue onto the board's active sprint. */
export async function addIssueToActiveSprint({
  jiraBaseUrl,
  jiraToken,
  issueKey,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  issueKey: string;
}): Promise<void> {
  const boardId = resolveBoardId();
  const chosen = pickActiveSprint(await listActiveSprints({ jiraBaseUrl, jiraToken, boardId }));
  if (!chosen || chosen['id'] === undefined || chosen['id'] === null || chosen['id'] === '') {
    throw new RuntimeError(`no active sprint on board ${boardId}`);
  }
  const sprintId = text(chosen['id']);
  try {
    await jiraRequest({
      method: 'POST',
      path: `/rest/agile/1.0/sprint/${sprintId}/issue`,
      token: jiraToken,
      jiraBaseUrl,
      options: {
        payload: { issues: [issueKey] },
      },
    });
  } catch (error) {
    if (error instanceof HttpError && issueAlreadyInSprint(error)) {
      out(`Jira issue ${issueKey} is already in sprint ${sprintId}.`);
      return;
    }
    throw error;
  }
  const label = truthy(chosen['name']) ? text(chosen['name']) : sprintId;
  out(`Added Jira issue ${issueKey} to sprint ${label} (${sprintId}).`);
}

/** Best-effort sprint placement; HTTP and lookup errors are non-fatal. */
export async function tryAddIssueToActiveSprint({
  jiraBaseUrl,
  jiraToken,
  issueKey,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  issueKey: string;
}): Promise<void> {
  try {
    await addIssueToActiveSprint({ jiraBaseUrl, jiraToken, issueKey });
  } catch (error) {
    if (
      !(
        error instanceof RequestError ||
        error instanceof RuntimeError ||
        error instanceof ValueError
      )
    ) {
      throw error;
    }
    reportSprintWarning(issueKey, error);
  }
}

/** Return a Jira key safe to interpolate into JQL and REST paths. */
function issueKeyOf(issueKey: string): string {
  const key = issueKey.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]+-\d+$/.test(key)) {
    throw new ValueError(`invalid Jira issue key: ${pyRepr(issueKey)}`);
  }
  return key;
}

/** True when a changelog page records a Sprint field change. */
export function changelogMentionsSprint(histories: unknown): boolean {
  if (!Array.isArray(histories)) return false;
  for (const history of histories) {
    if (!isObject(history)) continue;
    const items = history['items'] ?? [];
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      if (isObject(item) && text(item['field']).toLowerCase() === 'sprint') return true;
    }
  }
  return false;
}

/** True when the issue's sprint field is set, including a closed sprint. */
export async function issueIsInASprint({
  jiraBaseUrl,
  jiraToken,
  issueKey,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  issueKey: string;
}): Promise<boolean> {
  const key = issueKeyOf(issueKey);
  const result = await jiraRequest({
    method: 'GET',
    path: '/rest/api/2/search',
    token: jiraToken,
    jiraBaseUrl,
    options: {
      params: { jql: `key = ${key} AND sprint is not EMPTY`, maxResults: '1', fields: 'key' },
    },
  });
  return truthy(obj(result)['issues']);
}

/**
 * True when Sprint appears in the issue history.
 *
 * Moving a ticket to the backlog clears the open sprint, so an empty
 * sprint field does not mean the ticket was never planned. Jira Data
 * Center has no /issue/{key}/changelog route; the history comes from the
 * issue itself with expand=changelog. A history Jira did not return in
 * full counts as planned, so a later push does not move a ticket whose
 * sprint change sits past what we read.
 */
export async function issueChangelogMentionsSprint({
  jiraBaseUrl,
  jiraToken,
  issueKey,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  issueKey: string;
}): Promise<boolean> {
  const key = issueKeyOf(issueKey);
  const issue = obj(
    await jiraRequest({
      method: 'GET',
      path: `/rest/api/2/issue/${key}`,
      token: jiraToken,
      jiraBaseUrl,
      options: {
        params: { expand: 'changelog', fields: 'summary' },
      },
    })
  );
  const changelog = issue['changelog'];
  if (!isObject(changelog)) return true;
  const histories = changelog['histories'];
  if (!Array.isArray(histories)) return true;
  if (changelogMentionsSprint(histories)) return true;
  const rawTotal = changelog['total'];
  const total =
    typeof rawTotal === 'number' ||
    (typeof rawTotal === 'string' && /^\s*[+-]?\d+\s*$/.test(rawTotal))
      ? Number.parseInt(String(rawTotal), 10)
      : Number.NaN;
  if (Number.isNaN(total)) return true;
  return total > histories.length;
}

/** True when the issue is on a sprint or was removed from one. */
export async function issueHasBeenInASprint({
  jiraBaseUrl,
  jiraToken,
  issueKey,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  issueKey: string;
}): Promise<boolean> {
  if (await issueIsInASprint({ jiraBaseUrl, jiraToken, issueKey })) return true;
  return issueChangelogMentionsSprint({ jiraBaseUrl, jiraToken, issueKey });
}

/**
 * Add a new ticket to the active sprint.
 *
 * The ticket job also runs on every push. A reused ticket is added only
 * when it has never been on a sprint, so a later push cannot put it back
 * on the latest active sprint after someone moved it.
 */
export async function placeIssueOnActiveSprint({
  jiraBaseUrl,
  jiraToken,
  issueKey,
  options,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  issueKey: string;
  options: { created: boolean };
}): Promise<void> {
  if (!options.created) {
    let planned: boolean;
    try {
      planned = await issueHasBeenInASprint({ jiraBaseUrl, jiraToken, issueKey });
    } catch (error) {
      if (!(error instanceof RequestError || error instanceof ValueError)) throw error;
      reportSprintWarning(issueKey, error);
      return;
    }
    if (planned) {
      out(
        `Jira issue ${issueKey} is already on a sprint or was moved off one; ` +
          'leaving sprint unchanged.'
      );
      return;
    }
  }
  await tryAddIssueToActiveSprint({ jiraBaseUrl, jiraToken, issueKey });
}

/** Log a component-tagging problem without failing the ticket job. */
export function reportComponentWarning(detail: string): void {
  const message = `Jira components: ${detail}`;
  err(`::warning::${message}`);
  err(message);
}

/** Filenames changed by the pull request, across GitHub pages. */
export async function listPullRequestFilePaths({
  token,
  owner,
  repo,
  prNumber,
}: {
  token: string;
  owner: string;
  repo: string;
  prNumber: string;
}): Promise<string[]> {
  const paths: string[] = [];
  let page = 1;
  for (;;) {
    const batch = await githubRequest({
      method: 'GET',
      path: `/repos/${owner}/${repo}/pulls/${prNumber}/files`,
      token,
      payload: undefined,
      params: { per_page: '100', page: String(page) },
    });
    if (!Array.isArray(batch) || batch.length === 0) break;
    for (const item of batch) {
      const filename = text(obj(item)['filename']);
      if (filename) paths.push(filename);
    }
    if (batch.length < 100) break;
    page += 1;
  }
  return paths;
}

/** Component names that exist on the TPMO project. */
export async function listProjectComponentNames(
  jiraBaseUrl: string,
  jiraToken: string
): Promise<Set<string>> {
  const payload = await jiraRequest({
    method: 'GET',
    path: `/rest/api/2/project/${TPMO_PROJECT_KEY}/components`,
    token: jiraToken,
    jiraBaseUrl,
  });
  if (!Array.isArray(payload)) return new Set();
  return new Set(
    payload
      .filter((item) => isObject(item) && truthy(item['name']))
      .map((item) => text(obj(item)['name']))
  );
}

/** Components for changed app folders, or the repo fallback. */
export function componentNamesForPaths(
  paths: readonly string[],
  knownNames: ReadonlySet<string> | null = null
): string[] {
  let selected: string[] = [];
  const seen = new Set<string>();
  const unknown: string[] = [];
  for (const path of paths) {
    const folder = path.match(APP_PATH_RE)?.[1];
    if (folder === undefined) continue;
    if (folder === 'TEMPLATE') continue;
    const name = Object.hasOwn(APP_COMPONENTS, folder) ? APP_COMPONENTS[folder] : undefined;
    if (!name) {
      if (!unknown.includes(folder)) unknown.push(folder);
      continue;
    }
    if (!seen.has(name)) {
      seen.add(name);
      selected.push(name);
    }
  }
  for (const folder of unknown) {
    reportComponentWarning(
      `no component mapped for apps/${folder}/. ` +
        'Add a TPMO component in Jira and an APP_COMPONENTS entry.'
    );
  }
  if (knownNames !== null) {
    for (const name of selected.filter((candidate) => !knownNames.has(candidate))) {
      reportComponentWarning(`${pyRepr(name)} is not a TPMO component; skipping it.`);
    }
    selected = selected.filter((name) => knownNames.has(name));
  }
  if (selected.length) return selected;
  if (knownNames !== null && !knownNames.has(FALLBACK_COMPONENT)) {
    reportComponentWarning(
      `${pyRepr(FALLBACK_COMPONENT)} is not a TPMO component; leaving components unset.`
    );
    return [];
  }
  return [FALLBACK_COMPONENT];
}

/** Components to set on the TPMO task for this pull request. */
export async function resolveIssueComponents(options: {
  githubToken: string;
  owner: string;
  repo: string;
  prNumber: string;
  jiraBaseUrl: string;
  jiraToken: string;
}): Promise<string[]> {
  let paths: string[] = [];
  if (Object.keys(APP_COMPONENTS).length) {
    try {
      paths = await listPullRequestFilePaths({
        token: options.githubToken,
        owner: options.owner,
        repo: options.repo,
        prNumber: options.prNumber,
      });
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      reportComponentWarning(
        `could not list pull request files (${describeRequestError(error)}); using ${FALLBACK_COMPONENT}.`
      );
      return [FALLBACK_COMPONENT];
    }
  }
  let knownNames: Set<string> | null = null;
  try {
    knownNames = await listProjectComponentNames(options.jiraBaseUrl, options.jiraToken);
  } catch (error) {
    if (!(error instanceof RequestError)) throw error;
    reportComponentWarning(
      `could not list TPMO components (${describeRequestError(error)}); using mapped names.`
    );
  }
  return componentNamesForPaths(paths, knownNames);
}

/** Jira create/update payload for a list of component names. */
export function componentField(names: readonly string[]): { name: string }[] {
  return names.map((name) => ({ name }));
}

/** Set components when the issue has none. */
export async function setIssueComponentsIfEmpty({
  jiraBaseUrl,
  jiraToken,
  issueKey,
  componentNames,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  issueKey: string;
  componentNames: readonly string[];
}): Promise<void> {
  if (!componentNames.length) {
    out(`No Jira components to set on ${issueKey}.`);
    return;
  }
  const issue = await jiraRequest({
    method: 'GET',
    path: `/rest/api/2/issue/${issueKey}`,
    token: jiraToken,
    jiraBaseUrl,
    options: {
      params: { fields: 'components' },
    },
  });
  if (truthy(obj(obj(issue)['fields'])['components'])) {
    out(`Jira issue ${issueKey} already has components; leaving unchanged.`);
    return;
  }
  await jiraRequest({
    method: 'PUT',
    path: `/rest/api/2/issue/${issueKey}`,
    token: jiraToken,
    jiraBaseUrl,
    options: {
      payload: { fields: { components: componentField(componentNames) } },
    },
  });
  out(`Set Jira components on ${issueKey}: ${componentNames.join(', ')}.`);
}

/** Best-effort component update; HTTP errors are non-fatal. */
export async function trySetIssueComponentsIfEmpty({
  jiraBaseUrl,
  jiraToken,
  issueKey,
  componentNames,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  issueKey: string;
  componentNames: readonly string[];
}): Promise<void> {
  try {
    await setIssueComponentsIfEmpty({ jiraBaseUrl, jiraToken, issueKey, componentNames });
  } catch (error) {
    if (!(error instanceof RequestError)) throw error;
    reportComponentWarning(
      `failed to set components on ${issueKey}: ${describeRequestError(error)}`
    );
  }
}

interface TicketSetupOptions {
  githubToken: string;
  owner: string;
  repo: string;
  prNumber: string;
  jiraBaseUrl: string;
  jiraToken: string;
  label: string;
}

/**
 * Finish component and sprint setup after this PR's key is in the title.
 *
 * Once the title has a key, later runs skip ticket creation. Without this
 * step, a component update or sprint add that failed on the first run, or
 * a sprint add that ran before a sprint was active, would never be tried
 * again. Components are set only when the ticket has none, and a ticket
 * that has been on a sprint is left where it is.
 *
 * The In Progress transition is not retried. By the time the title has a
 * key the ticket may have moved on (to review, or done), and moving it back
 * to In Progress would undo that. A failed transition stays a warning on
 * the run that tried it.
 */
export async function retryTicketSetup(options: TicketSetupOptions): Promise<void> {
  let ticket: string | null;
  try {
    ticket = await findExistingTicket({
      jiraBaseUrl: options.jiraBaseUrl,
      jiraToken: options.jiraToken,
      label: options.label,
    });
  } catch (error) {
    if (!(error instanceof RequestError)) throw error;
    const message = `Failed to look up the Jira issue tagged ${options.label}: ${describeRequestError(error)}`;
    err(`::warning::${message}`);
    err(message);
    return;
  }
  if (!ticket) return;
  const componentNames = await resolveIssueComponents(options);
  await trySetIssueComponentsIfEmpty({
    jiraBaseUrl: options.jiraBaseUrl,
    jiraToken: options.jiraToken,
    issueKey: ticket,
    componentNames,
  });
  await placeIssueOnActiveSprint({
    jiraBaseUrl: options.jiraBaseUrl,
    jiraToken: options.jiraToken,
    issueKey: ticket,
    options: {
      created: false,
    },
  });
}

/** Assign the pull request to its author when not already assigned. */
export async function assignGithubPullRequest({
  token,
  owner,
  repo,
  prNumber,
  authorLogin,
  existingAssignees,
}: {
  token: string;
  owner: string;
  repo: string;
  prNumber: string;
  authorLogin: string;
  existingAssignees: readonly string[];
}): Promise<void> {
  if (existingAssignees.includes(authorLogin)) {
    out(`PR #${prNumber} already assigned to ${authorLogin}.`);
    return;
  }
  await githubRequest({
    method: 'POST',
    path: `/repos/${owner}/${repo}/issues/${prNumber}/assignees`,
    token,
    payload: {
      assignees: [authorLogin],
    },
  });
  out(`Assigned PR #${prNumber} to ${authorLogin}.`);
}

/** Return an existing TPMO issue key tagged for this PR, if any. */
export async function findExistingTicket({
  jiraBaseUrl,
  jiraToken,
  label,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  label: string;
}): Promise<string | null> {
  const jql = `project = ${TPMO_PROJECT_KEY} AND labels = "${label}" ORDER BY created DESC`;
  const result = await jiraRequest({
    method: 'GET',
    path: '/rest/api/2/search',
    token: jiraToken,
    jiraBaseUrl,
    options: {
      params: { jql, maxResults: '1', fields: 'key' },
    },
  });
  const issues = list(obj(result)['issues']);
  if (!issues.length) return null;
  return text(obj(issues[0])['key']).toUpperCase() || null;
}

/**
 * Create a TPMO Task and return its issue key.
 *
 * Components are applied afterward so a rejected component field does not
 * fail issue creation or the pull-request title update.
 */
export async function createTpmoTask({
  jiraBaseUrl,
  jiraToken,
  options,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  options: {
    summary: string;
    description: string;
    label: string;
    repository: string;
    assigneeName?: string | null;
  };
}): Promise<string> {
  const fields: JsonObject = {
    project: { key: TPMO_PROJECT_KEY },
    issuetype: { name: TPMO_ISSUE_TYPE },
    summary: clip(options.summary, 255),
    description: options.description,
    labels: [options.label, 'github-pr', repoSlug(options.repository)],
  };
  if (options.assigneeName) fields['assignee'] = { name: options.assigneeName };
  const result = await jiraRequest({
    method: 'POST',
    path: '/rest/api/2/issue',
    token: jiraToken,
    jiraBaseUrl,
    options: {
      payload: { fields },
    },
  });
  const key = text(obj(result)['key']).toUpperCase();
  if (!key) throw new RuntimeError('Jira create response did not include an issue key.');
  return key;
}

/** Jira summary from PR metadata. */
export function buildIssueSummary({
  prTitle,
  prNumber,
  repository,
}: {
  prTitle: string;
  prNumber: string;
  repository: string;
}): string {
  let title = prTitle.trim() || `Pull request #${prNumber}`;
  const prefix = `${repository}#${prNumber}: `;
  const maxLen = 255 - codePoints(prefix);
  if (codePoints(title) > maxLen) title = `${clip(title, maxLen - 1).trimEnd()}…`;
  return `${prefix}${title}`;
}

/** Plain-text Jira description with PR context. */
export function buildIssueDescription(options: {
  repository: string;
  prNumber: string;
  prTitle: string;
  prUrl: string;
  author: string;
}): string {
  return [
    'Auto-created when this pull request was opened.',
    '',
    `Repository: ${options.repository}`,
    `Pull request: #${options.prNumber}`,
    `Title: ${options.prTitle}`,
    `Author: ${options.author}`,
    `URL: ${options.prUrl}`,
  ].join('\n');
}

/**
 * Assign the TPMO ticket already in the PR title when it has no assignee.
 *
 * The author is looked up only when the ticket is unassigned, so a later push
 * costs one Jira read. Failures are logged and never fail the job.
 */
export async function assignTitledTicketIfUnassigned({
  jiraBaseUrl,
  jiraToken,
  issueKey,
  resolveAssignee,
}: {
  jiraBaseUrl: string;
  jiraToken: string;
  issueKey: string | null;
  resolveAssignee: () => string | null | Promise<string | null>;
}): Promise<void> {
  if (!issueKey) return;
  try {
    if (await issueHasAssignee({ jiraBaseUrl, jiraToken, issueKey })) {
      out(`Jira issue ${issueKey} already has an assignee; leaving unchanged.`);
      return;
    }
    const jiraAssignee = await resolveAssignee();
    if (!jiraAssignee) return;
    await jiraRequest({
      method: 'PUT',
      path: `/rest/api/2/issue/${issueKey}/assignee`,
      token: jiraToken,
      jiraBaseUrl,
      options: {
        payload: { name: jiraAssignee },
      },
    });
    out(`Assigned Jira issue ${issueKey} to ${jiraAssignee}.`);
  } catch (error) {
    if (!(error instanceof RequestError)) throw error;
    err(`::warning::Could not assign Jira issue ${issueKey}: ${describeRequestError(error)}`);
  }
}

/** True when an environment variable is a common truthy string. */
export function envFlag(name: string, env: NodeJS.ProcessEnv = process.env): boolean {
  return ['1', 'true', 'yes'].includes((env[name] ?? '').trim().toLowerCase());
}

/** Load the current pull request title from GitHub. */
export async function fetchPullRequestTitle({
  token,
  owner,
  repo,
  prNumber,
}: {
  token: string;
  owner: string;
  repo: string;
  prNumber: string;
}): Promise<string> {
  const pr = await githubRequest({
    method: 'GET',
    path: `/repos/${owner}/${repo}/pulls/${prNumber}`,
    token,
  });
  return text(obj(pr)['title']);
}

/** Returns the process exit code. */
export async function main(env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const githubToken = env['GITHUB_TOKEN'];
  const repository = env['GITHUB_REPOSITORY'];
  const prNumber = env['PR_NUMBER'];
  const jiraToken = env['JIRA_API_TOKEN'];

  const missing = (
    [
      ['GITHUB_TOKEN', githubToken],
      ['GITHUB_REPOSITORY', repository],
      ['PR_NUMBER', prNumber],
      ['JIRA_API_TOKEN', jiraToken],
    ] as const
  )
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length || !githubToken || !repository || !prNumber || !jiraToken) {
    err(`Missing required env var(s): ${missing.join(', ')}`);
    return 1;
  }

  let jiraBaseUrl: string;
  try {
    jiraBaseUrl = resolveJiraBaseUrl(env['JIRA_BASE_URL'] ?? '');
  } catch (error) {
    if (!(error instanceof ValueError)) throw error;
    err(error.message);
    return 1;
  }

  const slash = repository.indexOf('/');
  const owner = slash < 0 ? repository : repository.slice(0, slash);
  const repo = slash < 0 ? '' : repository.slice(slash + 1);
  const prPath = `/repos/${owner}/${repo}/pulls/${prNumber}`;
  let pr: JsonObject;
  try {
    pr = obj(await githubRequest({ method: 'GET', path: prPath, token: githubToken }));
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    err(`Failed to load pull request #${prNumber}: ${describeRequestError(error)}`);
    return 1;
  }

  let title = text(pr['title']);
  const prUrl = text(pr['html_url']);
  const author =
    isObject(pr['user']) && 'login' in pr['user'] ? text(pr['user']['login']) : 'unknown';
  const authorDisplayName = await resolveGithubDisplayName(githubToken, author);
  const existingAssignees = list(pr['assignees'])
    .filter((assignee) => truthy(obj(assignee)['login']))
    .map((assignee) => text(obj(assignee)['login']));

  try {
    await assignGithubPullRequest({
      token: githubToken,
      owner,
      repo,
      prNumber,
      authorLogin: author,
      existingAssignees,
    });
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    err(`Failed to assign PR #${prNumber} to ${author}: ${describeRequestError(error)}`);
  }

  if (envFlag('PR_IS_DRAFT', env)) {
    out('Draft pull request; assigned on GitHub and skipping Jira ticket creation.');
    return 0;
  }

  const resolveAssignee = async (
    unresolvedOutcome = 'creating the TPMO ticket unassigned'
  ): Promise<string | null> => {
    const workEmails = await fetchAuthorWorkEmails({
      token: githubToken,
      owner,
      repo,
      prNumber,
      authorLogin: author,
    });
    const found = await findJiraAssignee({
      jiraBaseUrl,
      jiraToken,
      options: {
        githubLogin: author,
        githubDisplayName: authorDisplayName,
        workEmails,
      },
    });
    if (found) {
      out(`Resolved Jira assignee ${pyRepr(found)} for GitHub user ${pyRepr(author)}.`);
    } else {
      reportUnresolvedAssignee({
        authorLogin: author,
        queries: jiraAssigneeSearchQueries({
          githubLogin: author,
          githubDisplayName: authorDisplayName,
          workEmails,
        }),
        outcome: unresolvedOutcome,
      });
    }
    return found;
  };

  const setup: TicketSetupOptions = {
    githubToken,
    owner,
    repo,
    prNumber,
    jiraBaseUrl,
    jiraToken,
    label: prTrackingLabel(repository, prNumber),
  };
  const { label } = setup;
  if (titleHasJiraKey(title)) {
    out('PR title already includes a Jira key; leaving title unchanged.');
    const titledKey = tpmoKeyInTitle(title);
    await assignTitledTicketIfUnassigned({
      jiraBaseUrl,
      jiraToken,
      issueKey: titledKey,
      resolveAssignee: () => resolveAssignee(`leaving ${titledKey} unassigned`),
    });
    await retryTicketSetup(setup);
    return 0;
  }

  const jiraAssignee = await resolveAssignee();

  const componentNames = await resolveIssueComponents(setup);

  let ticket = await findExistingTicket({ jiraBaseUrl, jiraToken, label });
  const created = ticket === null;
  if (ticket) {
    out(`Reusing existing Jira issue ${ticket} for label ${pyRepr(label)}.`);
    if (jiraAssignee) {
      try {
        await assignJiraIssue({
          jiraBaseUrl,
          jiraToken,
          issueKey: ticket,
          jiraUsername: jiraAssignee,
        });
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        err(`Failed to assign Jira issue ${ticket}: ${describeRequestError(error)}`);
      }
    }
    await tryTransitionJiraIssueToInProgress({ jiraBaseUrl, jiraToken, issueKey: ticket });
    await trySetIssueComponentsIfEmpty({
      jiraBaseUrl,
      jiraToken,
      issueKey: ticket,
      componentNames,
    });
  } else {
    try {
      title = await fetchPullRequestTitle({ token: githubToken, owner, repo, prNumber });
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      err(
        `Failed to reload PR #${prNumber} title before Jira create: ${describeRequestError(error)}`
      );
      return 1;
    }
    if (titleHasJiraKey(title)) {
      // Another run added the key while this one was resolving the assignee and
      // components. Finish its setup the same way a run that starts with a keyed
      // title does.
      out('PR title now includes a Jira key; skipping ticket creation.');
      await retryTicketSetup(setup);
      return 0;
    }
    try {
      ticket = await createTpmoTask({
        jiraBaseUrl,
        jiraToken,
        options: {
          summary: buildIssueSummary({ prTitle: title, prNumber, repository }),
          description: buildIssueDescription({
            repository,
            prNumber,
            prTitle: title,
            prUrl,
            author,
          }),
          label,
          repository,
          assigneeName: jiraAssignee,
        },
      });
    } catch (error) {
      if (error instanceof HttpError) {
        err(`Failed to create Jira issue: ${describeRequestError(error)}`);
        return 1;
      }
      if (error instanceof RuntimeError) {
        err(error.message);
        return 1;
      }
      throw error;
    }
    const assigneeNote = jiraAssignee ? ` (assignee: ${jiraAssignee})` : ' (unassigned)';
    out(`Created Jira issue ${ticket}${assigneeNote}.`);
    await tryTransitionJiraIssueToInProgress({ jiraBaseUrl, jiraToken, issueKey: ticket });
    await trySetIssueComponentsIfEmpty({
      jiraBaseUrl,
      jiraToken,
      issueKey: ticket,
      componentNames,
    });
  }

  await placeIssueOnActiveSprint({
    jiraBaseUrl,
    jiraToken,
    issueKey: ticket,
    options: { created },
  });

  let currentTitle: string;
  try {
    currentTitle = await fetchPullRequestTitle({ token: githubToken, owner, repo, prNumber });
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    err(
      `Created ${ticket} but failed to reload PR #${prNumber} title: ${describeRequestError(error)}`
    );
    return 1;
  }

  const newTitle = titleUpdateForTicket(currentTitle, ticket);
  if (!newTitle) {
    out('PR title already includes a Jira key or ticket prefix; leaving unchanged.');
    return 0;
  }

  try {
    await githubRequest({
      method: 'PATCH',
      path: prPath,
      token: githubToken,
      payload: { title: newTitle },
    });
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    err(`Created ${ticket} but failed to update PR title: ${describeRequestError(error)}`);
    return 1;
  }

  out(`Updated PR #${prNumber} title to: ${newTitle}`);
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main();
}
