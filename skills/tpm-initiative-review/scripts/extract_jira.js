// Turns saved Jira batch-get results into the share-out data file that slides_requests.js reads.
// Spec: references/live_data_format.md. Fields and link: references/deck_contract.md.
// Usage: node scripts/extract_jira.js --keys TPMO-1,TPMO-2 --pulled YYYY-MM-DD
//          [--fields fields.json] --out <data.json> <result.json> [<result.json> ...]
// Each result file is a saved `jira_batch_get_issues` result ({ "results": [{ "data": issue }] }).
// Exit codes: 1 bad arguments or other failure, 2 unusable input, 3 issues missing from the inputs.
'use strict';

const fs = require('fs');
const path = require('path');
const { parseDate, splitStatusUpdate, validateData } = require('./slides_requests.js');

const USAGE =
  'Usage: node scripts/extract_jira.js --keys KEY[,KEY...] --pulled YYYY-MM-DD [--fields fields.json] --out <data.json> <result.json> [...]';

// Fallback ids from references/deck_contract.md. --fields overrides any of them by name.
const DEFAULT_FIELDS = {
  statusUpdate: 'customfield_24320',
  rag: 'customfield_37121',
  engineering: 'customfield_39720',
  product: 'customfield_39721',
  eap: 'customfield_39724',
  ga: 'customfield_39725',
  next: null,
  contentsLink: 'Contents',
};

const EMPTY_SECTION = /^(n\/?a|none|tbd|-+)\.?$/i;

// Headings this skill reads from the L1 Initiative and L2 Capability description templates. Only
// these names are read; a retired name is never an alias, it is reported (see RETIRED_HEADINGS).
const HEADINGS = {
  vision: 'Vision',
  tpmLead: 'TPM Lead',
  engineeringLead: 'Engineering Lead',
  productManager: 'Product Manager',
  uxdLead: 'UXD Lead',
  eapDate: 'EAP Date',
  gaDate: 'GA Date',
  blockers: 'Blockers',
  risks: 'Elevated Risks & Issues',
};

// Retired heading -> go-forward heading, for the headings this skill reads, by template level.
const RETIRED_HEADINGS = [
  { old: 'PMO Lead', use: HEADINGS.tpmLead, levels: ['L1', 'L2'] },
  { old: 'UX Lead', use: HEADINGS.uxdLead, levels: ['L1', 'L2'] },
  { old: 'Engineering Manager', use: HEADINGS.engineeringLead, levels: ['L1', 'L2'] },
  { old: 'EAP (yes/no)', use: HEADINGS.eapDate, levels: ['L2'] },
  { old: 'EAP', use: HEADINGS.eapDate, levels: ['L2'] },
];

class ExtractError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function isText(v) {
  return typeof v === 'string' && v.trim() !== '';
}

function textOrNull(v) {
  return isText(v) ? v.trim() : null;
}

// A user picker, option, or plain value as display text.
function display(value) {
  if (value == null) return null;
  if (typeof value === 'string') return textOrNull(value);
  if (typeof value === 'object')
    return textOrNull(value.displayName) || textOrNull(value.value) || textOrNull(value.name);
  return String(value);
}

const HEADING_LINE = /^h[1-6]\.\s*(.*)$/i;
// A panel mark on its own line: `{panel}` or `{panel:param=value|...}`.
const PANEL_MARK_LINE = /^\{panel(?::([^}]*))?\}$/i;
const PANEL_MARK = /(\{panel(?::[^}]*)?\})/gi;
// A template hint: a whole line in square brackets, such as `[Name of the solution-side PM]`.
// Not a hint: a `[text|url]` link, a `[~user]` mention, a bare `[TPMO-1234]` issue link, or a
// bare `[https://...]` URL. Jira renders those as links, so they are content.
const HINT_LINE = /^\[[^\]|~][^\]|]*\]$/;
const BRACKETED_LINK = /^\[(?:[A-Z][A-Z0-9_]*-\d+|[a-z][a-z0-9+.-]*:\/\/[^\]\s]*)\]$/;

// The `title` parameter of a panel mark, in any position (`{panel:bgColor=#fff|title=Risks}`).
function panelTitle(params) {
  const title = (params || '')
    .split('|')
    .map((p) => p.match(/^\s*title\s*=(.*)$/i))
    .find(Boolean);
  return title ? title[1].trim() : null;
}

// Every heading (h1.–h6.) and titled panel in a description, as { title, body }, in order.
// - A titled panel is its own block. Headings inside it are blocks too and end at the panel's
//   close; after the close, text belongs to the heading above the panel again.
// - An untitled panel is only a wrapper: its marks go and its text stays where it sits.
// - Jira wiki markup does not nest panels, so a bare `{panel}` closes the open panel. A titled
//   panel opened inside an untitled wrapper is still its own block.
function descriptionBlocks(desc) {
  const headings = [];
  const panels = [];
  let outer = null; // the heading outside any titled panel
  let panel = null; // the open panel: { title (null when untitled), lines }
  let inner = null; // a heading inside the open titled panel
  const closePanel = () => {
    if (panel && panel.title !== null)
      panels.push({ title: panel.title, body: panel.lines.join('\n') });
    panel = null;
    inner = null;
  };
  // A panel mark becomes its own line; the text beside it on that line stays, and no blank
  // lines are added.
  const lines = desc.split('\n').flatMap((raw) => {
    const parts = raw.split(PANEL_MARK);
    return parts.length === 1 ? [raw] : parts.filter((part) => part.trim() !== '');
  });
  lines.forEach((line) => {
    const mark = line.trim().match(PANEL_MARK_LINE);
    if (mark) {
      if (panel && mark[1] === undefined) closePanel();
      else if (!panel || (panel.title === null && panelTitle(mark[1]) !== null))
        panel = { title: panelTitle(mark[1]), lines: [] };
      return;
    }
    const heading = line.match(HEADING_LINE);
    if (panel && panel.title !== null) {
      panel.lines.push(line);
      if (heading) {
        inner = { title: heading[1].trim(), lines: [] };
        headings.push(inner);
      } else if (inner) inner.lines.push(line);
      return;
    }
    if (heading) {
      outer = { title: heading[1].trim(), lines: [] };
      headings.push(outer);
    } else if (outer) outer.lines.push(line);
  });
  closePanel();
  return {
    headings: headings.map((h) => ({ title: h.title, body: h.lines.join('\n') })),
    panels,
  };
}

// One description is read by several lookups in a row (risks, blockers, leads, dates, vision),
// so the last parse is kept.
let lastBlocks = { description: null, blocks: null };
function blocksFor(description) {
  if (lastBlocks.description !== description) {
    lastBlocks = {
      description,
      blocks: descriptionBlocks(description.replace(/\r\n/g, '\n')),
    };
  }
  return lastBlocks.blocks;
}

function isHintLine(line) {
  const text = line.trim();
  return HINT_LINE.test(text) && !BRACKETED_LINK.test(text);
}

// A block's text without template hint lines, trimmed.
function blockText(body) {
  return body
    .split('\n')
    .filter((line) => !isHintLine(line))
    .join('\n')
    .trim();
}

// The text under the first heading or panel whose title is one of `names` (tried in order,
// ignoring case) and that has any text. A blank block falls through to the next same-named
// one; a placeholder such as `None` is the answer, so it returns null without falling through.
function section(description, names) {
  if (!isText(description)) return null;
  const { headings, panels } = blocksFor(description);
  for (const name of names) {
    const wanted = name.toLowerCase();
    const starts = (block) => block.title.toLowerCase() === wanted;
    const blocks = headings.filter(starts).concat(panels.filter(starts));
    if (!blocks.length) continue;
    const text = blocks.map((b) => blockText(b.body)).find(Boolean);
    return text && !EMPTY_SECTION.test(text) ? text : null;
  }
  return null;
}

// A person heading holds the name on its first non-empty line.
function personSection(description, names) {
  const text = section(description, names);
  if (!text) return null;
  const line = text
    .split('\n')
    .map((l) =>
      l
        .replace(/^[\s*#-]+/, '')
        .replace(/\*/g, '')
        .trim()
    )
    .find(Boolean);
  return line || null;
}

// A milestone date from a description section: the first line when it is a date the generator
// reads (2026-11-16 or 11/16/2026), else null. The EAP Date section also holds a plain yes or no.
function dateSection(description, names) {
  const line = personSection(description, names);
  return line && parseDate(line) ? line : null;
}

// The retired headings from RETIRED_HEADINGS that a description at `level` still uses.
function retiredHeadings(description, level) {
  if (!isText(description)) return [];
  const { headings, panels } = blocksFor(description);
  const titles = headings.concat(panels).map((b) => b.title.toLowerCase());
  return RETIRED_HEADINGS.filter(
    (r) => r.levels.includes(level) && titles.includes(r.old.toLowerCase())
  );
}

function warnRetired(issue, level, warn) {
  retiredHeadings(issue.fields.description, level).forEach((r) =>
    warn(`${issue.key} uses the retired heading "${r.old}"; rename it to "${r.use}"`)
  );
}

function loadIssues(files) {
  const issues = new Map();
  const failed = [];
  files.forEach((file) => {
    let payload;
    try {
      payload = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      throw new ExtractError(2, `cannot read ${file}: ${err.message}`);
    }
    const results = Array.isArray(payload && payload.results) ? payload.results : null;
    if (!results)
      throw new ExtractError(2, `${file} has no "results" array from jira_batch_get_issues`);
    results.forEach((result) => {
      const data = result && result.data;
      if (data && isText(data.key) && data.fields) issues.set(data.key, data);
      else if (result && isText(result.item_id)) failed.push(result.item_id);
    });
  });
  return { issues, failed };
}

function linkName(link) {
  return link && link.type ? link.type.name : null;
}

// L2s: inward Contents links whose issue is an Epic, in Jira link order. A linked issue in a batch
// response often has no issuetype, so the type comes from the link, else from the fetched issue.
// A key whose type is still unknown stays in the list, so extract() reports it as missing and the
// agent fetches it with the other L2s.
function l2Keys(initiative, ids, issues = new Map()) {
  const keys = [];
  (initiative.fields.issuelinks || []).forEach((link) => {
    if (linkName(link) !== ids.contentsLink || !link.inwardIssue) return;
    const key = link.inwardIssue.key;
    const fetched = issues.get(key);
    const type =
      ((link.inwardIssue.fields || {}).issuetype || {}).name ||
      (fetched && (fetched.fields.issuetype || {}).name);
    if ((!type || type === 'Epic') && !keys.includes(key)) keys.push(key);
  });
  return keys;
}

// Other initiatives an L2 partly makes up (outward Contents links to Initiatives), not counting
// its own. A Program or other parent type on the same link is not SHARED. A link with no issuetype
// takes it from the fetched issue when the inputs hold it; otherwise it is not counted and a
// warning names it, since the deck would show the L2 as belonging to one initiative.
function sharedWith(issue, ownKey, ids, issues, warn) {
  const keys = [];
  (issue.fields.issuelinks || []).forEach((link) => {
    if (linkName(link) !== ids.contentsLink || !link.outwardIssue) return;
    const key = link.outwardIssue.key;
    const fetched = issues.get(key);
    const type =
      ((link.outwardIssue.fields || {}).issuetype || {}).name ||
      (fetched && (fetched.fields.issuetype || {}).name);
    if (!type && key !== ownKey)
      warn(
        `${issue.key} links out to ${key} with no issue type, so it is not marked SHARED; include ${key} in the fetch to check`
      );
    if (type === 'Initiative' && key !== ownKey && !keys.includes(key)) keys.push(key);
  });
  return keys;
}

function buildCapability(issue, initiativeKey, ids, issues, warn) {
  const f = issue.fields;
  const desc = f.description;
  const statusUpdate = textOrNull(display(f[ids.statusUpdate]));
  return {
    key: issue.key,
    name: f.summary.trim(),
    status: f.status.name,
    assignee: display(f.assignee),
    rag: display(f[ids.rag]),
    statusUpdate,
    statusUpdateDate: splitStatusUpdate(statusUpdate).date,
    risks: section(desc, [HEADINGS.risks]),
    blockers: section(desc, [HEADINGS.blockers]),
    leads: {
      engineering: display(f[ids.engineering]) || personSection(desc, [HEADINGS.engineeringLead]),
      product: display(f[ids.product]) || personSection(desc, [HEADINGS.productManager]),
      ux: personSection(desc, [HEADINGS.uxdLead]),
    },
    milestones: {
      eap: display(f[ids.eap]) || dateSection(desc, [HEADINGS.eapDate]),
      ga: display(f[ids.ga]) || dateSection(desc, [HEADINGS.gaDate]),
      next: ids.next ? display(f[ids.next]) : null,
    },
    sharedWith: sharedWith(issue, initiativeKey, ids, issues, warn),
  };
}

function buildInitiative(issue, issues, ids, warn) {
  const f = issue.fields;
  const desc = f.description;
  return {
    key: issue.key,
    name: f.summary.trim(),
    status: f.status.name,
    assignee: display(f.assignee),
    tpmLead: personSection(desc, [HEADINGS.tpmLead]),
    rag: display(f[ids.rag]),
    vision: section(desc, [HEADINGS.vision]),
    capabilities: l2Keys(issue, ids, issues).map((k) =>
      buildCapability(issues.get(k), issue.key, ids, issues, warn)
    ),
  };
}

// Returns the data file object, or throws an ExtractError.
function extract({ keys, pulledAt, files, fields, onWarning = () => {} }) {
  const ids = { ...DEFAULT_FIELDS, ...fields };
  const { issues, failed } = loadIssues(files);
  const missingL1 = keys.filter((k) => !issues.has(k));
  if (missingL1.length)
    throw new ExtractError(
      3,
      `initiatives missing from the inputs; fetch them with jira_batch_get_issues: ${missingL1.join(' ')}`
    );
  keys.forEach((k) => {
    const type = (issues.get(k).fields.issuetype || {}).name;
    if (type !== 'Initiative')
      throw new ExtractError(2, `${k} is a ${type || 'issue'}, not an Initiative`);
  });
  const missingL2 = [];
  keys.forEach((k) =>
    l2Keys(issues.get(k), ids, issues).forEach((l2) => {
      if (!issues.has(l2) && !missingL2.includes(l2)) missingL2.push(l2);
    })
  );
  if (missingL2.length)
    throw new ExtractError(
      3,
      `L2 epics missing from the inputs${failed.length ? ' (some came back as errors)' : ''}; fetch them with jira_batch_get_issues: ${missingL2.join(' ')}`
    );
  const data = {
    pulledAt,
    initiatives: keys.map((k) => buildInitiative(issues.get(k), issues, ids, onWarning)),
  };
  data.initiatives.forEach((initiative) => {
    warnRetired(issues.get(initiative.key), 'L1', onWarning);
    initiative.capabilities.forEach((c) => warnRetired(issues.get(c.key), 'L2', onWarning));
  });
  const errors = validateData(data);
  if (errors.length)
    throw new ExtractError(2, `the extracted data is not valid: ${errors.join('; ')}`);
  return data;
}

function parseArgs(argv) {
  const errors = [];
  const opts = { files: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (['--keys', '--pulled', '--fields', '--out'].includes(a)) {
      const v = argv[i + 1];
      if (!v || v.startsWith('--')) errors.push(`missing value for ${a}`);
      else opts[a.slice(2)] = v;
      i++;
    } else if (a.startsWith('--')) errors.push(`unknown option ${a}`);
    else opts.files.push(a);
  }
  const keys = (opts.keys || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  if (!keys.length) errors.push('--keys needs the initiative keys the user named, comma separated');
  if (new Set(keys).size !== keys.length) errors.push('--keys lists a key twice');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.pulled || '')) errors.push('--pulled must be YYYY-MM-DD');
  if (!opts.out) errors.push('missing --out <data.json>');
  if (!opts.files.length) errors.push('give at least one saved jira_batch_get_issues result file');
  return {
    keys,
    pulledAt: opts.pulled,
    fieldsPath: opts.fields,
    out: opts.out,
    files: opts.files,
    errors,
  };
}

function readFields(file) {
  if (!file) return {};
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new ExtractError(2, `cannot read --fields ${file}: ${err.message}`);
  }
  const unknown = Object.keys(value).filter((k) => !(k in DEFAULT_FIELDS));
  if (unknown.length)
    throw new ExtractError(
      2,
      `--fields has unknown names ${unknown.join(', ')}; use ${Object.keys(DEFAULT_FIELDS).join(', ')}`
    );
  return value;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.errors.length) {
    args.errors.concat(USAGE).forEach((e) => console.error(`extract_jira: ${e}`));
    process.exitCode = 1;
    return;
  }
  try {
    const data = extract({
      keys: args.keys,
      pulledAt: args.pulledAt,
      files: args.files,
      fields: readFields(args.fieldsPath),
      onWarning: (message) => console.error(`extract_jira: warning: ${message}`),
    });
    fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
    fs.writeFileSync(args.out, `${JSON.stringify(data, null, 2)}\n`);
    const l2 = data.initiatives.reduce((n, i) => n + i.capabilities.length, 0);
    console.log(
      `extract_jira: wrote ${args.out} (${data.initiatives.length} initiatives, ${l2} capabilities)`
    );
  } catch (err) {
    console.error(`extract_jira: ${err.message}`);
    process.exitCode = err instanceof ExtractError ? err.code : 1;
  }
}

if (require.main === module) main();

module.exports = {
  DEFAULT_FIELDS,
  ExtractError,
  display,
  section,
  personSection,
  dateSection,
  retiredHeadings,
  l2Keys,
  extract,
  parseArgs,
};
