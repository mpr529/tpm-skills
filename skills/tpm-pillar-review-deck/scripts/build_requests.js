'use strict';

const fs = require('fs');

const { resolveOutDir, writeOutputFile } = require('./slides_api.js');

const USAGE = [
  'Usage: node scripts/build_requests.js --data <review.json> --out-dir <dir>',
  '         [--deck <snapshot.json> [--keep <ref,...>] [--only <section,...>]]',
].join('\n');

const FONT = 'Inter';
const MAX_ROWS = 6;
// Milestone rows are one or two lines with no pending marker, so seven fit.
const TABLE_MAX_ROWS = { milestones: 7 };
const MAX_CAPS = 11;
const KT_COUNT = 3;
const FIXED_SLIDES = 11;
const AGENDA_TEMPLATE_ROWS = 7;

const LIMITS = {
  l2: 60,
  milestoneText: 220,
  action: 160,
  outcome: 160,
  why: 160,
  tagline: 90,
  vision: 250,
  northStar: 120,
  capName: 32,
  capStatus: 30,
  person: 80,
  l1Name: 80,
  leadership: 100,
  gate: 28,
  owner: 36,
  due: 28,
  presenter: 40,
  demoMilestone: 28,
  ready: 24,
  // 46-character titles fit one line in the first live deck.
  ktTitle: 48,
  ktHorizon: 40,
  ktOwner: 60,
  ktRelated: 70,
  ktSource: 160,
  boardUpdate: 40,
  // Board rows are two lines tall (status and next sit under), so an item may wrap once.
  boardItem: 50,
  boardSaid: 16,
  // Now and Next are one-line phrases an executive reads at a glance.
  boardNow: 36,
  boardNext: 18,
  // A use case name and the key efforts' Now and Next may wrap once.
  solution: 24,
  effort: 34,
  effortNow: 60,
  effortNext: 40,
  // Asks: the ask itself may wrap once; the asking pillar and the status share a narrow column.
  ask: 44,
  askNote: 40,
  askQuarter: 12,
  askStatus: 24,
};

// A key topic card (Where we are, Options, Ask) fits about 15 lines of 40 characters at 9 pt (the
// live deck's cards wrap near 40); the cap is lower so each card reads in a glance. Each point is a
// phrase on its own line, and a line may wrap once at most: longer is a sentence.
const CARD_LINE_CHARS = 40;
const CARD_MAX_LINES = 9;
const CARD_POINT_LINES = 2;
const KT_FIELDS = {
  KT_HORIZON: { key: 'horizon', max: LIMITS.ktHorizon },
  KT_OWNER: { key: 'owner', max: LIMITS.ktOwner },
  KT_RELATED: { key: 'related', max: LIMITS.ktRelated },
  KT_CONTEXT: { key: 'context', card: true },
  KT_OPTIONS: { key: 'options', card: true },
  KT_ASK: { key: 'ask', card: true },
};

const ACTION_STATUS = {
  Done: 'ACCENT3',
  'In progress': 'ACCENT1',
  Blocked: 'ACCENT5',
  Dropped: 'ACCENT6',
};

const HEALTH = {
  on_track: 'ACCENT1',
  at_risk: 'ACCENT2',
  delayed: 'ACCENT5',
  not_in_delivery: 'ACCENT6',
  done: 'ACCENT3',
};

const TABLES = {
  milestones: 's03_tb',
  previous_actions: 's04_tb',
  product_reviews: 's10_tb',
  demo_candidates: 'dm_tb',
};

const TEMPLATE_PAGES = [
  's01_pg',
  's02_pg',
  's03_pg',
  's04_pg',
  'kt1_pg',
  'kt2_pg',
  'kt3_pg',
  's10_pg',
  'dm_pg',
  's11_pg',
  's12_pg',
  's13_pg',
];
const L1_PAGE = 's13_pg';

// The board roadmap check is a copy of the product review slide, placed after the milestones.
const BOARD_PAGE = 'bd_pg';
const BOARD_IDS = {
  s10_pg: 'bd_pg',
  s10_eb: 'bd_eb',
  s10_ti: 'bd_ti',
  s10_su: 'bd_su',
  s10_tb: 'bd_tb',
  s10_nt: 'bd_nt',
  s10_ft: 'bd_ft',
};
const BOARD_STATUS = { 'On Track': 'ACCENT1', 'At Risk': 'ACCENT2', Critical: 'ACCENT5' };
const BOARD_CALLS = {
  'Ships this month': { color: 'ACCENT1', bold: true },
  Redirect: { color: 'ACCENT2', bold: true },
  'Move up': { color: 'ACCENT1', bold: true },
  Hold: { color: 'ACCENT5', bold: true },
  Dependency: { color: 'ACCENT5', bold: true },
  Add: { color: 'ACCENT4', bold: true },
  Shipped: { color: 'ACCENT3', bold: true },
  'On plan': { color: 'LIGHT2', bold: false },
};
// The board and key effort slides share one layout: solution, item, status, now, and call or next,
// in the same column widths (EMU, summing to the product review table's 8.8 in), so they read as a
// pair. The board's Next is a short line under the call. One header, Current representation, spans
// the board item and what the board says: together they are how the board deck shows the work today.
const BOARD_HEADER = ['Initiative/Use Case (L1)', 'Current representation', '', 'Status', 'Action'];
const BOARD_HEADER_MERGE = { column: 1, span: 2 };
// What plan.json calls each board column, since the merged header names two of them at once.
const BOARD_COLUMN_NAMES = [
  'Initiative/Use Case (L1)',
  'Board item',
  'Board says',
  'Status',
  'Action',
];
const COPY_COLUMN_WIDTHS = [1463040, 2103120, 1005840, 2194560, 1280160];
const BOARD_COLUMN_WIDTHS = COPY_COLUMN_WIDTHS;
// Seven two-line rows fit above the footer once the gray note is gone.
const BOARD_MAX_ROWS = 7;
// The border above a row: thin inside a solution, a wider gap where the next solution starts.
const ROW_GAP = 19050;
const GROUP_GAP = 57150;

// Key efforts by solution: a second copy of the product review slide, after the board slide. Rows
// group the pillar's L2s into capability-level efforts under the solution each one serves.
const SOLUTION_PAGE = 'sl_pg';
const SOLUTION_IDS = Object.fromEntries(
  Object.keys(BOARD_IDS).map((id) => [id, id.replace(/^s10_/, 'sl_')])
);
const SOLUTION_HEADER = ['Initiative/Use Case (L1)', 'Capability (L2)', 'Status', 'Now', 'Next'];
// The milestones table mirrors the pair: use case first, then the L2, over the same 8.8 in.
const MILESTONE_HEADER = [
  'Initiative/Use Case (L1)',
  'Capability (L2)',
  'Stage gate',
  'Date',
  'Remarks + Data/Metrics + Feedback',
];
const MILESTONE_COLUMN_WIDTHS = [1463040, 2103120, 1005840, 640080, 2834640];
// Key efforts read from the most urgent down: at risk, then in progress, then not started.
const HEALTH_ORDER = { delayed: 0, at_risk: 1, on_track: 2, not_in_delivery: 3, done: 4 };
const SOLUTION_COLUMN_WIDTHS = COPY_COLUMN_WIDTHS;
// One-line rows, with the note gone, fit eight.
const SOLUTION_MAX_ROWS = 8;
const HEALTH_LABELS = {
  on_track: 'On track',
  at_risk: 'At risk',
  delayed: 'Delayed',
  not_in_delivery: 'Not started',
  done: 'Shipped',
};
const COPIED_PAGES = [BOARD_PAGE, SOLUTION_PAGE];

// Asks of the pillar: a third copy of the product review slide, after key efforts. One row per
// committed ask other pillars logged with this pillar, with the cone's verdict against the need-by
// day. Rows group by the asking pillar, like key efforts group by use case.
const ASKS_PAGE = 'ak_pg';
const ASKS_IDS = Object.fromEntries(
  Object.keys(BOARD_IDS).map((id) => [id, id.replace(/^s10_/, 'ak_')])
);
const ASK_HEADER = ['Asked by', 'Ask', 'Need by', 'Forecast (cone)', 'Status'];
// Status carries the verdict and how far it is from the need-by day, so it gets the room.
const ASK_COLUMN_WIDTHS = [1188720, 2286000, 960120, 1737360, 1874520];
// One-line rows, with the note gone, fit eight.
const ASK_MAX_ROWS = 8;
const ASK_STATES = [
  'forecast',
  'delivered',
  'no_children',
  'no_history',
  'not_epic',
  'not_found',
  'no_ticket',
];
const ASK_VERDICTS = ['', 'on_track', 'at_risk', 'delivered', 'delivered_late', 'unknown'];
// Asks read from the most urgent down: out of reach, then at risk, then no ticket, then unknown.
const ASK_RANK = {
  beyond_cone: 0,
  delivered_late: 1,
  at_risk: 2,
  missing: 3,
  unknown: 4,
  on_track: 5,
  delivered: 6,
};
const ASK_HTTPS = /^https:\/\/[^\s]+$/;
const JIRA_KEY_IN_TEXT = /\b[A-Z][A-Z0-9]+-\d+\b/;

// The gray note under each table and each appendix source line are deleted; what they said, and
// every Jira key, goes in the speaker notes under this heading line. Text above the heading is
// the TPM's and is never touched.
const FOOTNOTES = ['s03_nt', 's04_nt', 's10_nt', 'dm_nt', 's11_nt'];
const NOTES_HEADING = 'Reference';

// Text shapes the builder owns outside the tables: [shape id, template text, shorter text].
// New decks swap the template text for the shorter text, page by page, before the tokens; an
// update rewrites the whole shape when its text differs. Keep in step with
// references/template_contract.md: a template edit that changes one of these strings turns its
// swap into a no-op.
const SHORT_TEXT = [
  ['s03_ti', 'Milestones Achieved since Previous Review', 'Shipped Since Last Review'],
  [
    's03_su',
    'Stage gates and releases reached since {{PREV_REVIEW_DATE}}',
    'Gates reached since {{PREV_REVIEW_DATE}}, and the evidence behind each',
  ],
  ['s04_ti', 'Action Items from Previous Review', "Last Review's Actions"],
  [
    's04_su',
    'Closing the loop on commitments from the last review.',
    'Where each commitment stands.',
  ],
  ['s10_ti', 'Product Review Rollup', 'Product Reviews'],
  [
    's10_su',
    'Product reviews since the previous review: stage gate, decision sought, and outcome.',
    'Since {{PREV_REVIEW_DATE}}: the gate, the decision, the outcome.',
  ],
  ['dm_ti', 'Demo Candidates for All P&T Product Reveals', 'Demo Candidates'],
  [
    'dm_su',
    'Recent launches and reviewed work worth showing all of P&T, with a presenter and a ready date.',
    'Worth showing at All P&T Product Reveals.',
  ],
  ['s11_ti', 'Actions & Next Steps from Current Review', "Today's Actions"],
  [
    's11_su',
    'Actions and decisions from today’s discussion, with an owner and a due date for each.',
    'An owner and a due date for each.',
  ],
];
// Kept as the template has it; an update refreshes its Jira date.
const APPENDIX_NOTE =
  'One slide per L1 initiative with its L2 capabilities, from Jira as of {{JIRA_AS_OF}}.';
// The appendix eyebrow without the L1 key, which moves to the speaker notes.
const L1_EYEBROW_KEY = '  |  {{L1_KEY}}';
const L1_EYEBROW = '{{PILLAR_UPPER}}  |  INITIATIVES';
const KT_SWAPS = [
  ['  Pillar key topic', ''],
  ['Time Horizon: ', 'When: '],
  ['Related L2: ', 'Supports: '],
];
const L1_ELEMENTS = [
  'eb',
  'ti',
  'ld',
  'ds',
  'pp',
  'al',
  'ns',
  'th',
  'h1',
  'h2',
  'h3',
  'bg',
  'fc',
  'ac',
  'sc',
  'lg',
  'src',
  'ft',
];

const DECK_TOKENS = [
  'PILLAR_UPPER',
  'PILLAR',
  'REVIEW_DATE_LONG',
  'REVIEW_DATE_SHORT',
  'SESSION_DATE',
  'PREV_REVIEW_DATE',
  'JIRA_AS_OF',
  'QUARTER',
  'PM_LEAD',
  'ENG_LEAD',
  'UX_LEAD',
  'TPM_LEAD',
  'LEADERSHIP',
  'KEY_TOPIC_LIST',
  'APPENDIX_SLIDES',
];
const KT_TOKENS = [
  'KT_TITLE',
  'KT_HORIZON',
  'KT_OWNER',
  'KT_RELATED',
  'KT_CONTEXT',
  'KT_OPTIONS',
  'KT_ASK',
];
const L1_TOKENS = [
  'L1_KEY',
  'L1_NAME',
  'L1_TAGLINE',
  'L1_VISION',
  'L1_PM',
  'L1_ENG',
  'L1_UXD',
  'L1_TPM',
  'L1_NORTH_STAR',
  'L1_ALLOC',
];

const KT_PLACEHOLDERS = {
  list: '[Key topic titles]',
  KT_HORIZON: '[Now / next quarter / next year]',
  KT_OWNER: '[Owner]',
  KT_RELATED: '[Solution or launch it supports]',
  KT_CONTEXT: '[Where we are: what changed and why it needs senior leadership now]',
  KT_OPTIONS: '[Options considered, recommended option first]',
  KT_ASK: '[The decision or support needed from senior leadership]',
};

const EMPTY_ROW = {
  milestones: 'No stage gates reached since the previous review',
  previous_actions: 'No open actions from the previous review',
  product_reviews: 'No product reviews since the previous review',
  demo_candidates: 'No demo candidates this review',
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const KEY_RE = /^[A-Z][A-Z0-9]+-\d+$/;

function isText(v) {
  return typeof v === 'string' && v.trim() !== '';
}

function parseDate(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date;
}

function formatDate(iso, form) {
  const date = parseDate(iso);
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  const d = date.getUTCDate();
  const mon = MONTHS[m].slice(0, 3);
  switch (form) {
    case 'long':
      return `${WEEKDAYS[date.getUTCDay()]}, ${MONTHS[m]} ${d}, ${y}`;
    case 'short':
      return `${mon} ${d}, ${y}`;
    case 'day':
      return `${mon} ${d}`;
    case 'title':
      return `${m + 1}-${d}-${String(y).slice(2)}`;
    default:
      return iso;
  }
}

function gateStyle(gate) {
  const g = gate.trim().toLowerCase();
  if (g === 'ga') return { color: 'ACCENT1', bold: true };
  if (['c0', 'customer zero', 'eap', 'beta'].includes(g)) return { color: 'ACCENT4', bold: true };
  return { color: 'LIGHT2', bold: false };
}

function truncate(text, max) {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

function normalizeInlineText(text) {
  return text.trim().replace(/\s+/g, ' ');
}

function or(value, fallback) {
  return isText(value) ? value.trim() : fallback;
}

// Wrapped-line count for a key topic card. Slides wraps at spaces, so words fill each line up to
// CARD_LINE_CHARS; a word longer than a line breaks across lines. Each paragraph takes one line.
function wrappedLines(line, width) {
  let lines = 1;
  let used = 0;
  for (const word of line.trim().split(/\s+/).filter(Boolean)) {
    if (used && used + 1 + word.length > width) {
      lines += 1;
      used = 0;
    }
    if (word.length > width) {
      lines += Math.ceil(word.length / width) - (used ? 0 : 1);
      used = word.length % width || width;
      continue;
    }
    used += (used ? 1 : 0) + word.length;
  }
  return lines;
}

function cardLines(text) {
  return text
    .trim()
    .split('\n')
    .reduce((n, line) => n + wrappedLines(line, CARD_LINE_CHARS), 0);
}

// ── Validation ──

// Rows of one solution sit together, so the slide can name each solution once.
function checkGrouped(rows, where, need) {
  const seen = new Set();
  let previous = null;
  rows.forEach((r, i) => {
    if (!r || !isText(r.solution)) return;
    const name = r.solution.trim();
    need(
      name === previous || !seen.has(name),
      `${where}[${i}].solution`,
      "keep a solution's rows together"
    );
    seen.add(name);
    previous = name;
  });
}

// Every L2 a board row covers: its key, plus any others the row names.
function boardKeys(it) {
  return [
    ...(it && isText(it.key) ? [it.key] : []),
    ...(it && Array.isArray(it.l2s) ? it.l2s : []),
  ];
}

function checkNoKeys(r, keys, where, need) {
  for (const key of keys) {
    if (r && isText(r[key])) {
      need(!JIRA_KEY_IN_TEXT.test(r[key]), `${where}.${key}`, 'no Jira keys on the slide');
    }
  }
}

// The committed asks of the pillar and the asks logged but not committed (outlined in a line).
function validateAsks(asks, { need, text, optional }) {
  need(
    asks && typeof asks === 'object' && !Array.isArray(asks),
    'asks',
    'expected an object with items (leave it out when there is nothing)'
  );
  const items = asks && Array.isArray(asks.items) ? asks.items : [];
  need(
    items.length > 0,
    'asks.items',
    'expected at least one committed ask (with none, leave `asks` out; the logged, not committed asks go in a key topic or the speaker notes by hand)'
  );
  need(
    items.length <= ASK_MAX_ROWS,
    'asks.items',
    `at most ${ASK_MAX_ROWS} rows fit; merge the asks of one pillar into one row`
  );
  const day = (obj, key, where) => {
    need(
      obj && (obj[key] == null || obj[key] === '' || parseDate(obj[key])),
      `${where}.${key}`,
      'expected a YYYY-MM-DD date, or ""'
    );
  };
  items.forEach((it, i) => {
    const where = `asks.items[${i}]`;
    text(it, 'ask', where, LIMITS.ask);
    text(it, 'from', where, LIMITS.solution);
    optional(it, 'note', where, LIMITS.askNote);
    checkNoKeys(it, ['ask', 'from', 'note'], where, need);
    need(it && KEY_RE.test(it.l2 || ''), `${where}.l2`, 'expected the Jira key of the asking L2');
    need(
      it && (it.ticket == null || it.ticket === '' || KEY_RE.test(it.ticket)),
      `${where}.ticket`,
      'expected the dependency ticket key, or "" when the ask has none yet'
    );
    need(it && ASK_STATES.includes(it.state), `${where}.state`, `one of ${ASK_STATES.join(', ')}`);
    need(
      it && ASK_VERDICTS.includes(it.verdict == null ? '' : it.verdict),
      `${where}.verdict`,
      `one of ${ASK_VERDICTS.filter(Boolean).join(', ')}, or "" with no need_by`
    );
    day(it, 'need_by', where);
    day(it, 'due', where);
    day(it, 'delivered_on', where);
    if (it && it.state === 'no_ticket') {
      need(!it.ticket, `${where}.ticket`, 'must be "" when state is no_ticket');
    }
    if (it && it.state !== 'no_ticket' && it.state !== 'not_found') {
      need(!!it.ticket, `${where}.ticket`, 'required unless state is no_ticket or not_found');
    }
    // A verdict is a comparison with the need-by day, so each needs the other.
    if (it && ASK_VERDICTS.includes(it.verdict == null ? '' : it.verdict)) {
      const verdict = it.verdict || '';
      need(
        !(parseDate(it.need_by) && verdict === ''),
        `${where}.verdict`,
        'required when need_by is set: judge the ask against it'
      );
      need(
        !(!parseDate(it.need_by) && verdict !== ''),
        `${where}.verdict`,
        'must be "" when need_by is empty'
      );
    }
    if (it && it.forecast != null) {
      need(
        typeof it.forecast === 'object' && !Array.isArray(it.forecast),
        `${where}.forecast`,
        'expected earliest, average, and latest days'
      );
      for (const k of ['earliest', 'average', 'latest']) day(it.forecast, k, `${where}.forecast`);
    }
    if (it && (it.verdict === 'on_track' || it.verdict === 'at_risk') && it.state === 'forecast') {
      need(
        it.forecast && parseDate(it.forecast.average),
        `${where}.forecast.average`,
        'required: the verdict compares it with need_by'
      );
    }
    for (const flag of ['needs_optimistic', 'beyond_cone', 'overdue']) {
      need(
        it && (it[flag] == null || typeof it[flag] === 'boolean'),
        `${where}.${flag}`,
        'expected true or false'
      );
    }
    need(
      it && (it.cone_url == null || it.cone_url === '' || ASK_HTTPS.test(it.cone_url)),
      `${where}.cone_url`,
      'expected an https link to the cone, or ""'
    );
  });
  if (asks && asks.not_committed != null) {
    need(Array.isArray(asks.not_committed), 'asks.not_committed', 'expected a list');
    (Array.isArray(asks.not_committed) ? asks.not_committed : []).forEach((n, i) => {
      const where = `asks.not_committed[${i}]`;
      text(n, 'ask', where, LIMITS.ask);
      text(n, 'from', where, LIMITS.solution);
      checkNoKeys(n, ['ask', 'from'], where, need);
      optional(n, 'quarter', where, LIMITS.askQuarter);
      optional(n, 'status', where, LIMITS.askStatus);
    });
  }
}

function validate(data) {
  const errors = [];
  const need = (cond, where, msg) => {
    if (!cond) errors.push(`${where}: ${msg}`);
  };
  const text = (obj, key, where, max) => {
    need(obj && isText(obj[key]), `${where}.${key}`, 'required');
    if (obj && isText(obj[key]) && max) {
      need(obj[key].trim().length <= max, `${where}.${key}`, `longer than ${max} characters`);
    }
  };
  const optional = (obj, key, where, max) => {
    if (obj && obj[key] != null) {
      need(typeof obj[key] === 'string', `${where}.${key}`, 'must be a string');
      if (isText(obj[key])) {
        need(obj[key].trim().length <= max, `${where}.${key}`, `longer than ${max} characters`);
      }
    }
  };
  const date = (obj, key, where) => {
    need(obj && parseDate(obj[key]), `${where}.${key}`, 'expected a YYYY-MM-DD date');
  };
  const list = (key) => {
    const value = data[key];
    need(Array.isArray(value), key, 'expected a list (use [] when there is nothing)');
    if (Array.isArray(value)) {
      const max = TABLE_MAX_ROWS[key] || MAX_ROWS;
      need(value.length <= max, key, `at most ${max} rows fit; merge or drop rows`);
    }
    return Array.isArray(value) ? value : [];
  };

  if (!data || typeof data !== 'object') return ['review.json: expected a JSON object'];

  text(data, 'pillar', 'review');
  text(data, 'quarter', 'review');
  date(data, 'review_date', 'review');
  date(data, 'previous_review_date', 'review');
  date(data, 'jira_as_of', 'review');
  const review = parseDate(data.review_date);
  const previous = parseDate(data.previous_review_date);
  if (review && previous) {
    need(previous < review, 'review.previous_review_date', 'must be before review_date');
  }
  need(data.leads && typeof data.leads === 'object', 'review.leads', 'required');
  for (const role of ['pm', 'eng', 'ux', 'tpm']) {
    text(data.leads, role, 'review.leads', LIMITS.person);
  }
  text(data, 'leadership', 'review', LIMITS.leadership);
  const inWindow = (obj, where) => {
    date(obj, 'date', where);
    const d = obj && parseDate(obj.date);
    if (d && review && previous) {
      need(
        d >= previous && d <= review,
        `${where}.date`,
        'must fall on or after the previous review and on or before this one'
      );
    }
  };

  list('milestones').forEach((m, i) => {
    const where = `milestones[${i}]`;
    text(m, 'l2', where, LIMITS.l2);
    optional(m, 'solution', where, LIMITS.solution);
    checkNoKeys(m, ['solution'], where, need);
    need(m && KEY_RE.test(m.key || ''), `${where}.key`, 'expected a Jira key such as TPMO-123');
    text(m, 'gate', where, LIMITS.gate);
    inWindow(m, where);
    need(m && typeof m.remarks === 'string', `${where}.remarks`, 'required (may be "")');
    need(
      m && typeof m.evidence === 'string',
      `${where}.evidence`,
      'required (use "" when pending)'
    );
    if (m && typeof m.remarks === 'string' && typeof m.evidence === 'string') {
      need(isText(m.remarks) || isText(m.evidence), where, 'needs remarks or evidence');
      const len = m.remarks.trim().length + m.evidence.trim().length;
      need(
        len <= LIMITS.milestoneText,
        where,
        `remarks + evidence longer than ${LIMITS.milestoneText} characters`
      );
    }
  });

  list('previous_actions').forEach((a, i) => {
    const where = `previous_actions[${i}]`;
    text(a, 'action', where, LIMITS.action);
    text(a, 'owner', where, LIMITS.owner);
    text(a, 'due', where, LIMITS.due);
    need(
      a && Object.hasOwn(ACTION_STATUS, a.status),
      `${where}.status`,
      `one of ${Object.keys(ACTION_STATUS).join(', ')}`
    );
  });

  list('product_reviews').forEach((r, i) => {
    const where = `product_reviews[${i}]`;
    text(r, 'l2', where, LIMITS.l2);
    text(r, 'gate', where, LIMITS.gate);
    text(r, 'presenter', where, LIMITS.presenter);
    text(r, 'outcome', where, LIMITS.outcome);
    inWindow(r, where);
  });

  list('demo_candidates').forEach((c, i) => {
    const where = `demo_candidates[${i}]`;
    text(c, 'l2', where, LIMITS.l2);
    text(c, 'milestone', where, LIMITS.demoMilestone);
    text(c, 'presenter', where, LIMITS.presenter);
    text(c, 'why', where, LIMITS.why);
    text(c, 'ready', where, LIMITS.ready);
  });

  if (data.key_topics != null) {
    need(
      Array.isArray(data.key_topics),
      'key_topics',
      'expected a list (use [] when there is nothing)'
    );
  }
  const topics = Array.isArray(data.key_topics) ? data.key_topics : [];
  need(topics.length <= KT_COUNT, 'key_topics', `at most ${KT_COUNT} key topic slides; drop one`);
  topics.forEach((t, i) => {
    const where = `key_topics[${i}]`;
    text(t, 'title', where, LIMITS.ktTitle);
    if (t && isText(t.related)) {
      need(
        !JIRA_KEY_IN_TEXT.test(t.related),
        `${where}.related`,
        'name the solution or launch it supports, without a Jira key'
      );
    }
    text(t, 'source', where, LIMITS.ktSource);
    for (const field of Object.values(KT_FIELDS)) {
      if (field.max) {
        optional(t, field.key, where, field.max);
      } else if (t && t[field.key] != null) {
        need(typeof t[field.key] === 'string', `${where}.${field.key}`, 'must be a string');
        if (isText(t[field.key])) {
          need(
            cardLines(t[field.key]) <= CARD_MAX_LINES,
            `${where}.${field.key}`,
            `about ${CARD_MAX_LINES} lines of ${CARD_LINE_CHARS} characters fit; shorten it`
          );
          need(
            t[field.key].split('\n').every((line) => cardLines(line) <= CARD_POINT_LINES),
            `${where}.${field.key}`,
            `a point runs past ${CARD_POINT_LINES} lines; write a phrase, one point per line`
          );
        }
      }
    }
  });

  if (data.board != null) {
    const b = data.board;
    need(
      typeof b === 'object' && !Array.isArray(b),
      'board',
      'expected an object with update and items (leave it out when there is nothing)'
    );
    text(b, 'update', 'board', LIMITS.boardUpdate);
    const items = b && Array.isArray(b.items) ? b.items : [];
    need(
      b && Array.isArray(b.items) && items.length > 0,
      'board.items',
      'expected at least one item'
    );
    need(
      items.length <= BOARD_MAX_ROWS,
      'board.items',
      `at most ${BOARD_MAX_ROWS} rows fit; combine tiles of one L2 into one row`
    );
    items.forEach((it, i) => {
      const where = `board.items[${i}]`;
      text(it, 'solution', where, LIMITS.solution);
      text(it, 'item', where, LIMITS.boardItem);
      checkNoKeys(it, ['solution', 'item', 'now', 'next'], where, need);
      need(
        it && (it.key == null || it.key === '' || KEY_RE.test(it.key)),
        `${where}.key`,
        'expected a Jira key such as TPMO-123, or ""'
      );
      need(
        it && (it.l2s == null || (Array.isArray(it.l2s) && it.l2s.every((k) => KEY_RE.test(k)))),
        `${where}.l2s`,
        'expected the Jira keys of the other L2s in this row'
      );
      // An Add row has nothing on the board deck; its cell stays empty.
      if (it && it.call === 'Add') optional(it, 'said', where, LIMITS.boardSaid);
      else text(it, 'said', where, LIMITS.boardSaid);
      need(
        it && (it.status == null || it.status === '' || Object.hasOwn(BOARD_STATUS, it.status)),
        `${where}.status`,
        `one of ${Object.keys(BOARD_STATUS).join(', ')}, or ""`
      );
      text(it, 'now', where, LIMITS.boardNow);
      text(it, 'next', where, LIMITS.boardNext);
      need(
        it && Object.hasOwn(BOARD_CALLS, it.call),
        `${where}.call`,
        `one of ${Object.keys(BOARD_CALLS).join(', ')}`
      );
    });
    checkGrouped(items, 'board.items', need);
  }

  if (data.solutions != null) {
    const rows = Array.isArray(data.solutions) ? data.solutions : [];
    need(
      rows.length > 0,
      'solutions',
      'expected a list of key efforts (leave it out when there is nothing)'
    );
    need(
      rows.length <= SOLUTION_MAX_ROWS,
      'solutions',
      `at most ${SOLUTION_MAX_ROWS} rows fit; group L2s into fewer efforts`
    );
    // The board slide already shows its items; this slide is for everything else.
    const onBoardSlide = new Set(
      (data.board && Array.isArray(data.board.items) ? data.board.items : []).flatMap(boardKeys)
    );
    rows.forEach((r, i) => {
      const where = `solutions[${i}]`;
      text(r, 'solution', where, LIMITS.solution);
      text(r, 'effort', where, LIMITS.effort);
      text(r, 'now', where, LIMITS.effortNow);
      optional(r, 'next', where, LIMITS.effortNext);
      need(
        r && Array.isArray(r.l2s) && r.l2s.length > 0 && r.l2s.every((k) => KEY_RE.test(k)),
        `${where}.l2s`,
        'expected the Jira keys of the L2s in this effort'
      );
      const onBoard = r && Array.isArray(r.l2s) ? r.l2s.filter((k) => onBoardSlide.has(k)) : [];
      need(
        onBoard.length === 0,
        `${where}.l2s`,
        `${onBoard.join(', ')} is on the board slide already; list only work the board deck does not show`
      );
      need(
        r && Object.hasOwn(HEALTH, r.health),
        `${where}.health`,
        `one of ${Object.keys(HEALTH).join(', ')}`
      );
      checkNoKeys(r, ['solution', 'effort', 'now', 'next'], where, need);
    });
  }

  if (data.asks != null) validateAsks(data.asks, { need, text, optional });

  // Groups name what the work drives, in one order for both slides, and hold every L2 and ask.
  if (data.groups != null) {
    const groups = Array.isArray(data.groups) ? data.groups : [];
    need(groups.length > 0, 'groups', 'expected a list (leave it out when there is nothing)');
    const at = new Map();
    const home = new Map();
    groups.forEach((g, i) => {
      const where = `groups[${i}]`;
      text(g, 'name', where, LIMITS.solution);
      checkNoKeys(g, ['name'], where, need);
      if (g && isText(g.name)) {
        need(!at.has(g.name.trim()), `${where}.name`, 'used by another group');
        at.set(g.name.trim(), i);
      }
      const keys = g && Array.isArray(g.l2s) ? g.l2s : [];
      need(
        keys.length > 0 && keys.every((k) => KEY_RE.test(k)),
        `${where}.l2s`,
        'expected the Jira keys of the L2s and asks in this group'
      );
      for (const k of keys) {
        need(!home.has(k), `${where}.l2s`, `${k} is in another group too`);
        if (!home.has(k)) home.set(k, i);
      }
    });
    const follow = (rows, where, keysOf, ordered) => {
      let last = -1;
      rows.forEach((r, i) => {
        if (!r || !isText(r.solution)) return;
        const g = at.get(r.solution.trim());
        need(g !== undefined, `${where}[${i}].solution`, 'expected the name of a group');
        if (g === undefined) return;
        if (ordered) need(g >= last, `${where}[${i}].solution`, 'list rows in the order of groups');
        last = Math.max(last, g);
        for (const k of keysOf(r)) {
          need(
            home.get(k) === g,
            `${where}[${i}]`,
            home.has(k) ? `${k} is in group ${groups[home.get(k)].name}` : `${k} is in no group`
          );
        }
      });
    };
    if (data.board && Array.isArray(data.board.items)) {
      follow(data.board.items, 'board.items', boardKeys, true);
    }
    if (Array.isArray(data.solutions)) {
      follow(data.solutions, 'solutions', (r) => (Array.isArray(r.l2s) ? r.l2s : []), false);
    }
  }

  const initiatives = data.initiatives;
  need(
    Array.isArray(initiatives) && initiatives.length > 0,
    'initiatives',
    'expected at least one L1'
  );
  (Array.isArray(initiatives) ? initiatives : []).forEach((l1, i) => {
    const where = `initiatives[${i}]`;
    need(l1 && KEY_RE.test(l1.key || ''), `${where}.key`, 'expected a Jira key such as TPMO-123');
    text(l1, 'name', where, LIMITS.l1Name);
    optional(l1, 'tagline', where, LIMITS.tagline);
    optional(l1, 'vision', where, LIMITS.vision);
    optional(l1, 'north_star', where, LIMITS.northStar);
    for (const role of ['pm', 'eng', 'uxd', 'tpm']) optional(l1, role, where, LIMITS.person);
    need(l1 && Array.isArray(l1.capabilities), `${where}.capabilities`, 'expected a list');
    // L2s Jira links to the L1 that another pillar's teams own: off the slides, named in the notes.
    if (l1 && l1.excluded != null) {
      need(Array.isArray(l1.excluded), `${where}.excluded`, 'expected a list');
      (Array.isArray(l1.excluded) ? l1.excluded : []).forEach((x, j) => {
        const xw = `${where}.excluded[${j}]`;
        need(x && KEY_RE.test(x.key || ''), `${xw}.key`, 'expected a Jira key such as TPMO-123');
        text(x, 'name', xw, LIMITS.capName);
        text(x, 'owner', xw, LIMITS.person);
      });
    }
    (Array.isArray(l1 && l1.capabilities) ? l1.capabilities : []).forEach((c, j) => {
      const cw = `${where}.capabilities[${j}]`;
      need(c && KEY_RE.test(c.key || ''), `${cw}.key`, 'expected a Jira key such as TPMO-123');
      text(c, 'name', cw);
      if (c && isText(c.name)) {
        need(
          normalizeInlineText(c.name).length <= LIMITS.capName,
          `${cw}.name`,
          `longer than ${LIMITS.capName} characters; use the short name the team uses`
        );
      }
      text(c, 'status', cw, LIMITS.capStatus);
      need(
        c && Object.hasOwn(HEALTH, c.health),
        `${cw}.health`,
        `one of ${Object.keys(HEALTH).join(', ')}`
      );
    });
  });

  return errors;
}

function color(themeColor) {
  return { opaqueColor: { themeColor } };
}

function styleReq(target, start, end, span) {
  const style = {
    fontFamily: FONT,
    bold: span.bold,
    italic: false,
    foregroundColor: color(span.color),
    fontSize: { magnitude: span.size, unit: 'PT' },
  };
  let fields = 'fontFamily,bold,italic,foregroundColor,fontSize';
  // A linked run keeps its colour; the link opens the cone for that ask.
  if (span.link) {
    style.link = { url: span.link };
    fields += ',link';
  }
  return {
    updateTextStyle: {
      ...target,
      textRange: { type: 'FIXED_RANGE', startIndex: start, endIndex: end },
      style,
      fields,
    },
  };
}

// Writes styled runs into a shape or table cell. `clear` deletes the existing text first;
// a cell added by insertTableRows is empty and must not be cleared.
function writeRuns(target, runs, clear) {
  const reqs = [];
  if (clear) reqs.push({ deleteText: { ...target, textRange: { type: 'ALL' } } });
  const full = runs.map((r) => r.text).join('');
  if (full === '') return reqs;
  reqs.push({ insertText: { ...target, insertionIndex: 0, text: full } });
  let i = 0;
  for (const span of runs) {
    const j = i + span.text.length;
    if (j > i) reqs.push(styleReq(target, i, j, span));
    i = j;
  }
  return reqs;
}

// Re-sets only the link on each linked run. The deck read carries text, not links, so a cell whose
// text is unchanged cannot show that its cone link moved; writing the same link again is harmless.
function relinkRequests(target, runs) {
  const reqs = [];
  let i = 0;
  for (const span of runs) {
    const j = i + span.text.length;
    if (span.link && j > i) {
      reqs.push({
        updateTextStyle: {
          ...target,
          textRange: { type: 'FIXED_RANGE', startIndex: i, endIndex: j },
          style: { link: { url: span.link } },
          fields: 'link',
        },
      });
    }
    i = j;
  }
  return reqs;
}

function replace(token, value, pageObjectIds) {
  const req = {
    replaceAllText: {
      containsText: { text: `{{${token}}}`, matchCase: true },
      replaceText: value,
    },
  };
  if (pageObjectIds) req.replaceAllText.pageObjectIds = pageObjectIds;
  return req;
}

function run(text, colorName, bold, size, link) {
  return link
    ? { text, color: colorName, bold, size, link }
    : { text, color: colorName, bold, size };
}

function milestoneRow(m, i, items) {
  const gate = gateStyle(m.gate);
  const body = [];
  if (isText(m.remarks)) body.push(run(m.remarks.trim(), 'DARK2', false, 8));
  const sep = body.length ? '\n' : '';
  if (isText(m.evidence)) body.push(run(sep + m.evidence.trim(), 'DARK2', false, 8));
  return [
    solutionCell(items, i, 8),
    [run(m.l2.trim(), 'DARK2', true, 8)],
    [run(m.gate.trim(), gate.color, gate.bold, 8)],
    [run(formatDate(m.date, 'day'), 'DARK2', true, 8)],
    body,
  ];
}

function actionRow(a) {
  return [
    [run(a.action.trim(), 'DARK2', false, 8)],
    [run(a.owner.trim(), 'DARK2', false, 8)],
    [run(a.due.trim(), 'DARK2', false, 8)],
    [run(a.status, ACTION_STATUS[a.status], true, 8)],
  ];
}

function reviewRow(r) {
  return [
    [run(r.l2.trim(), 'DARK2', true, 8.5)],
    [run(r.gate.trim(), 'DARK2', false, 8.5)],
    [run(r.presenter.trim(), 'DARK2', false, 8.5)],
    [run(r.outcome.trim(), 'DARK2', false, 8.5)],
    [run(formatDate(r.date, 'day'), 'DARK2', false, 8.5)],
  ];
}

function demoRow(c) {
  const gate = gateStyle(c.milestone);
  return [
    [run(c.l2.trim(), 'DARK2', true, 8.5)],
    [run(c.milestone.trim(), gate.color, gate.bold, 8.5)],
    [run(c.presenter.trim(), 'DARK2', false, 8.5)],
    [run(c.why.trim(), 'DARK2', false, 8.5)],
    [run(c.ready.trim(), 'DARK2', false, 8.5)],
  ];
}

// Key effort rows by urgency: each use case's rows stay together, use cases ordered by their most
// urgent row (ties keep the order of `groups`, then of review.json), and rows within one the same way.
function orderEfforts(rows, groups) {
  const names = (groups || []).map((g) => g.name.trim());
  const blocks = new Map();
  for (const r of rows) {
    const name = r.solution.trim();
    if (!blocks.has(name)) blocks.set(name, []);
    blocks.get(name).push(r);
  }
  const rank = (r) => HEALTH_ORDER[r.health];
  return [...blocks]
    .map(([name, list], i) => ({
      at: names.includes(name) ? names.indexOf(name) : names.length + i,
      top: Math.min(...list.map(rank)),
      rows: [...list].sort((a, b) => rank(a) - rank(b)),
    }))
    .sort((a, b) => a.top - b.top || a.at - b.at)
    .flatMap((b) => b.rows);
}

// A solution is named on its first row only, so its rows read as one group.
function startsGroup(items, i) {
  return i === 0 || items[i - 1].solution.trim() !== items[i].solution.trim();
}

function solutionCell(items, i, size = 8.5) {
  const name = items[i].solution.trim();
  return startsGroup(items, i) && name ? [run(name, 'DARK2', true, size)] : [];
}

// Each milestone's use case (its own `solution`, else its key's group, else the pillar L1 it is
// under), with use cases in the order of `groups` and each one's launches newest first.
function orderMilestones(data) {
  const home = new Map();
  for (const l1 of data.initiatives) {
    for (const c of l1.capabilities) if (!home.has(c.key)) home.set(c.key, l1.name.trim());
  }
  for (const g of data.groups || []) for (const k of g.l2s) home.set(k, g.name.trim());
  const names = (data.groups || []).map((g) => g.name.trim());
  const rows = data.milestones.map((m, at) => ({
    ...m,
    solution: isText(m.solution) ? m.solution.trim() : home.get(m.key) || '',
    at,
  }));
  const first = new Map();
  for (const r of rows) if (!first.has(r.solution)) first.set(r.solution, first.size);
  const rank = (name) =>
    names.includes(name) ? names.indexOf(name) : names.length + first.get(name);
  return rows.sort(
    (a, b) => rank(a.solution) - rank(b.solution) || b.date.localeCompare(a.date) || a.at - b.at
  );
}

function milestoneRequests(rows) {
  const target = (r, c) => ({ objectId: 's03_tb', cellLocation: { rowIndex: r, columnIndex: c } });
  const reqs = widthRequests('s03_tb', MILESTONE_COLUMN_WIDTHS);
  // The use case column is inserted empty, so only the template's own cells are cleared.
  headerRuns(MILESTONE_HEADER).forEach((runs, c) =>
    reqs.push(...writeRuns(target(0, c), runs, c > 0))
  );
  rows.forEach((cells, r) => {
    cells.forEach((runs, c) => reqs.push(...writeRuns(target(r + 1, c), runs, r === 0 && c > 0)));
  });
  return reqs;
}

// The Jira key stays in review.json for the mapping; executives read the board's name only.
function boardRows(items) {
  return items.map((it, i) => {
    const call = BOARD_CALLS[it.call];
    const said = isText(it.said) ? [run(it.said.trim(), 'DARK2', false, 8.5)] : [];
    if (isText(it.status)) {
      const nl = said.length ? '\n' : '';
      said.push(run(`${nl}${it.status}`, BOARD_STATUS[it.status], true, 8.5));
    }
    return [
      solutionCell(items, i),
      [run(it.item.trim(), 'DARK2', false, 8.5)],
      said,
      [run(it.now.trim(), 'DARK2', false, 8.5)],
      [run(it.call, call.color, call.bold, 8.5), run(`\n${it.next.trim()}`, 'DARK2', false, 8.5)],
    ];
  });
}

function solutionRows(items) {
  return items.map((it, i) => [
    solutionCell(items, i),
    [run(it.effort.trim(), 'DARK2', false, 8.5)],
    [run(HEALTH_LABELS[it.health], HEALTH[it.health], true, 8.5)],
    [run(it.now.trim(), 'DARK2', false, 8.5)],
    isText(it.next) ? [run(it.next.trim(), 'DARK2', false, 8.5)] : [],
  ]);
}

// Status text, colour, and the forecast cell for an ask. The forecast always names the average day
// and, when it has one, the optimistic day, because the verdict is the average against the need-by.
// Delivered, on time or late: the cone's verdict, or a delivered ticket with no verdict.
function askDelivered(it) {
  const verdict = it.verdict || '';
  return (
    verdict === 'delivered' ||
    verdict === 'delivered_late' ||
    (it.state === 'delivered' && !verdict)
  );
}

// The need-by day has passed and the ask is not delivered. The cone sets `overdue` whatever the
// verdict, so an epic with no child tickets past its day is Overdue too, not Unknown.
function askOverdue(it) {
  return it.overdue === true && !askDelivered(it) && Boolean(parseDate(it.need_by));
}

function askStatus(it) {
  const verdict = it.verdict || '';
  if (it.state === 'no_ticket') return ['Ticket missing', 'ACCENT5'];
  if (it.state === 'not_found') return ['Ticket not found', 'ACCENT5'];
  if (verdict === 'delivered' || (it.state === 'delivered' && !verdict)) {
    return ['Delivered', 'ACCENT3'];
  }
  if (verdict === 'delivered_late') return ['Delivered late', 'ACCENT5'];
  if (askOverdue(it)) return ['Overdue', 'ACCENT5'];
  if (verdict === 'on_track') return ['On track', 'ACCENT1'];
  if (verdict === 'at_risk') {
    if (it.beyond_cone) return ['At risk · beyond cone', 'ACCENT5'];
    if (it.needs_optimistic) return ['At risk · needs optimistic', 'ACCENT2'];
    return ['At risk', 'ACCENT2'];
  }
  if (it.state === 'no_children') return ['No child tickets', 'ACCENT6'];
  if (it.state === 'no_history') return ['No velocity yet', 'ACCENT6'];
  return [parseDate(it.need_by) ? 'Unknown' : 'No need-by date', 'ACCENT6'];
}

function askForecast(it) {
  if (isText(it.note)) return it.note.trim();
  const f = it.forecast || {};
  // A delivered ask shows its done day whatever state the cone reported.
  if (it.state === 'delivered' || askDelivered(it)) {
    return parseDate(it.delivered_on) ? `Done ${formatDate(it.delivered_on, 'day')}` : 'Done';
  }
  if (it.state === 'forecast' && parseDate(f.average)) {
    const opt = parseDate(f.earliest) ? ` · Opt ${formatDate(f.earliest, 'day')}` : '';
    return `Avg ${formatDate(f.average, 'day')}${opt}`;
  }
  if (it.state === 'not_epic') {
    return parseDate(it.due) ? `Due ${formatDate(it.due, 'day')}` : 'No due date';
  }
  if (it.state === 'no_children') return 'No child tickets yet';
  if (it.state === 'no_history') return 'No done tickets yet';
  if (it.state === 'no_ticket') return 'No ticket yet';
  if (it.state === 'not_found') return 'Jira did not return it';
  return '—';
}

// The urgency of an ask: out of reach even optimistically, then at risk, then no ticket to forecast
// from, then unknown, then on track, then delivered.
function askRank(it) {
  if (it.state === 'no_ticket' || it.state === 'not_found') return ASK_RANK.missing;
  if (askOverdue(it)) return ASK_RANK.beyond_cone;
  if (it.verdict === 'at_risk') return it.beyond_cone ? ASK_RANK.beyond_cone : ASK_RANK.at_risk;
  if (it.verdict === 'delivered_late') return ASK_RANK.delivered_late;
  if (it.verdict === 'on_track') return ASK_RANK.on_track;
  if (it.verdict === 'delivered' || it.state === 'delivered') return ASK_RANK.delivered;
  return ASK_RANK.unknown;
}

// Asks grouped by the pillar that asked, the most urgent pillar first and each pillar's asks by
// urgency and then need-by day; ties keep the order of review.json. Each row's `solution` is its
// asking pillar, so the first column and the group borders work as on the key efforts slide.
function orderAsks(items) {
  const blocks = new Map();
  items.forEach((it, at) => {
    const name = it.from.trim();
    if (!blocks.has(name)) blocks.set(name, []);
    blocks.get(name).push({ ...it, solution: name, at });
  });
  const byDay = (a, b) => (a.need_by || '9999').localeCompare(b.need_by || '9999');
  return [...blocks.values()]
    .map((rows, i) => {
      const sorted = [...rows].sort(
        (a, b) => askRank(a) - askRank(b) || byDay(a, b) || a.at - b.at
      );
      return { i, top: askRank(sorted[0]), rows: sorted };
    })
    .sort((a, b) => a.top - b.top || a.i - b.i)
    .flatMap((b) => b.rows);
}

// The need-by day stands out in amber when the average day is after it (only the optimistic day
// reaches it), and in red when even that day misses it.
function askNeedBy(it) {
  if (!parseDate(it.need_by)) return [run('—', 'LIGHT2', false, 8.5)];
  const overdue = askOverdue(it);
  const late = overdue || it.verdict === 'at_risk' || it.verdict === 'delivered_late';
  const tone = it.beyond_cone || overdue || it.verdict === 'delivered_late' ? 'ACCENT5' : 'ACCENT2';
  return [run(formatDate(it.need_by, 'day'), late ? tone : 'DARK2', late, 8.5)];
}

function askRows(items) {
  return items.map((it, i) => {
    const [label, tone] = askStatus(it);
    const link = isText(it.cone_url) ? it.cone_url.trim() : '';
    return [
      solutionCell(items, i),
      [run(it.ask.trim(), 'DARK2', false, 8.5)],
      askNeedBy(it),
      [run(askForecast(it), 'DARK2', false, 8.5)],
      [run(label, tone, true, 8.5, link)],
    ];
  });
}

// A wider gap above the first row of each solution after the first, so groups stand apart.
function groupBorderRequests(tableId, items) {
  return items.slice(1).map((it, j) => ({
    updateTableBorderProperties: {
      objectId: tableId,
      tableRange: { location: { rowIndex: j + 2, columnIndex: 0 }, rowSpan: 1, columnSpan: 5 },
      borderPosition: 'TOP',
      tableBorderProperties: {
        weight: { magnitude: startsGroup(items, j + 1) ? GROUP_GAP : ROW_GAP, unit: 'EMU' },
      },
      fields: 'weight',
    },
  }));
}

function widthRequests(tableId, widths) {
  return widths.map((magnitude, c) => ({
    updateTableColumnProperties: {
      objectId: tableId,
      columnIndices: [c],
      tableColumnProperties: { columnWidth: { magnitude, unit: 'EMU' } },
      fields: 'columnWidth',
    },
  }));
}

function headerRuns(labels) {
  return labels.map((label) => (label ? [run(label, 'DARK2', true, 8.5)] : []));
}

function mergeHeaderRequest(tableId, merge) {
  return {
    mergeTableCells: {
      objectId: tableId,
      tableRange: {
        location: { rowIndex: 0, columnIndex: merge.column },
        rowSpan: 1,
        columnSpan: merge.span,
      },
    },
  };
}

// A table on a copy of the product review slide: new widths, a new header, then the rows. A merged
// header cell's neighbours are emptied first, because merging keeps the text of every cell.
function copiedTableRequests(tableId, header, widths, body, merge) {
  const reqs = widthRequests(tableId, widths);
  headerRuns(header).forEach((runs, c) => {
    const target = { objectId: tableId, cellLocation: { rowIndex: 0, columnIndex: c } };
    reqs.push(...writeRuns(target, runs, true));
  });
  if (merge) reqs.push(mergeHeaderRequest(tableId, merge));
  body.forEach((cells, r) => {
    cells.forEach((runs, c) => {
      const target = { objectId: tableId, cellLocation: { rowIndex: r + 1, columnIndex: c } };
      reqs.push(...writeRuns(target, runs, r === 0));
    });
  });
  return reqs;
}

function boardRequests(items) {
  return copiedTableRequests(
    'bd_tb',
    BOARD_HEADER,
    BOARD_COLUMN_WIDTHS,
    boardRows(items),
    BOARD_HEADER_MERGE
  );
}

// The agenda is rewritten from the slide list, so numbering stays right when the board slide is in.
function agendaCells(rows) {
  return rows.map(([label, time, slides], r) => [
    [run(String(r + 1), 'ACCENT1', true, 11)],
    [run(label, 'DARK2', true, 11)],
    [run(time, 'DARK2', false, 11)],
    [run(slides, 'DARK2', false, 11)],
  ]);
}

function agendaRequests(rows, templateRows) {
  const reqs = [];
  agendaCells(rows).forEach((cells, r) => {
    cells.forEach((runs, c) => {
      const target = { objectId: 's02_tb', cellLocation: { rowIndex: r + 1, columnIndex: c } };
      reqs.push(...writeRuns(target, runs, r < templateRows));
    });
  });
  return reqs;
}

// Agenda rows from the slide list: short name, time, and slide numbers.
function agendaRows(slides, keyTopicCount, pillar = '') {
  const at = (page) => {
    const slide = slides.find((sl) => sl.objectId === page);
    return slide ? slide.number : null;
  };
  const span = (list) => {
    const a = list[0].number;
    const b = list.at(-1).number;
    return a === b ? String(a) : `${a}–${b}`;
  };
  const kts = slides.filter((sl) => /^kt\d_pg$/.test(sl.objectId));
  const appendix = slides.filter(
    (sl) => sl.objectId === 's12_pg' || /^l1_\d{2}_pg$/.test(sl.objectId)
  );
  const rows = [['Shipped since last review', '~10 min', String(at('s03_pg'))]];
  // The agenda table fits eight rows, so the copied slides (board, key efforts, asks) share one
  // row whenever two or more are present; one alone keeps its own row.
  const copies = slides.filter((sl) => [...COPIED_PAGES, ASKS_PAGE].includes(sl.objectId));
  const asksName = pillar ? `asks of ${pillar}` : 'asks';
  if (copies.length >= 2) {
    const has = (page) => copies.some((sl) => sl.objectId === page);
    const parts = [
      has(BOARD_PAGE) ? 'board roadmap' : '',
      has(SOLUTION_PAGE) ? 'key efforts' : '',
      has(ASKS_PAGE) ? asksName : '',
    ].filter(Boolean);
    const label = `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
    rows.push([label.charAt(0).toUpperCase() + label.slice(1), '~10 min', span(copies)]);
  } else if (at(BOARD_PAGE)) rows.push(['Board roadmap check', '~10 min', String(at(BOARD_PAGE))]);
  else if (at(SOLUTION_PAGE)) {
    rows.push(['Key efforts by solution', '~5 min', String(at(SOLUTION_PAGE))]);
  } else if (at(ASKS_PAGE)) {
    rows.push([pillar ? `Asks of ${pillar}` : 'Asks', '~5 min', String(at(ASKS_PAGE))]);
  }
  rows.push(["Last review's actions", '~5 min', String(at('s04_pg'))]);
  if (kts.length) {
    const label = keyTopicCount ? `Key topics (${keyTopicCount})` : 'Key topics';
    rows.push([label, '~30 min', span(kts)]);
  }
  rows.push(
    ['Product reviews', '~5 min', String(at('s10_pg'))],
    ['Demo candidates', '~5 min', String(at('dm_pg'))],
    ["Today's actions", '~5 min', String(at('s11_pg'))],
    ['Appendix: L1/L2 hierarchy', 'Reference', span(appendix)]
  );
  return rows;
}

function pageOf(shapeId) {
  return `${shapeId.slice(0, shapeId.lastIndexOf('_'))}_pg`;
}

// Every owned text shape with its template text and the text the builder writes there.
function ownedText(data, hasBoard, hasSolutions, hasAsks, l1Pages) {
  const list = SHORT_TEXT.map(([id, template, short]) => ({ id, template, short }));
  const from = Object.fromEntries(SHORT_TEXT.map(([id, template]) => [id, template]));
  if (hasBoard) {
    list.push(
      { id: 'bd_ti', template: from.s10_ti, short: 'Board Roadmap Check' },
      {
        id: 'bd_su',
        template: from.s10_su,
        short: `Pillar work represented on the ${data.board.update.trim()}.`,
      }
    );
  }
  if (hasSolutions) {
    list.push(
      { id: 'sl_ti', template: from.s10_ti, short: 'Key Efforts by Solution' },
      {
        id: 'sl_su',
        template: from.s10_su,
        short: `Pillar work the ${data.board ? data.board.update.trim() : 'board deck'} doesn't show.`,
      }
    );
  }
  if (hasAsks) {
    const more = (data.asks.not_committed || []).length;
    list.push(
      { id: 'ak_ti', template: from.s10_ti, short: `Asks of ${data.pillar.trim()}` },
      {
        id: 'ak_su',
        template: from.s10_su,
        short: `Committed asks from other pillars, against their need-by dates.${
          more ? ` ${more} more logged, not committed.` : ''
        }`,
      }
    );
  }
  list.push({ id: 's12_su', template: APPENDIX_NOTE, short: APPENDIX_NOTE });
  for (const page of l1Pages) {
    list.push({ id: page.replace(/_pg$/, '_eb'), template: L1_EYEBROW, short: L1_EYEBROW });
  }
  return list.map((t) => ({ ...t, page: pageOf(t.id) }));
}

function swapReq(page, from, to) {
  return {
    replaceAllText: {
      containsText: { text: from, matchCase: true },
      replaceText: to,
      pageObjectIds: [page],
    },
  };
}

function conciseRequests(data, hasBoard, hasSolutions, hasAsks, l1Pages) {
  const reqs = [];
  for (const t of ownedText(data, hasBoard, hasSolutions, hasAsks, [])) {
    if (t.template !== t.short) reqs.push(swapReq(t.page, t.template, t.short));
  }
  for (const page of l1Pages) reqs.push(swapReq(page, L1_EYEBROW_KEY, ''));
  for (let n = 1; n <= KT_COUNT; n++) {
    for (const [from, to] of KT_SWAPS) reqs.push(swapReq(`kt${n}_pg`, from, to));
  }
  return reqs;
}

// The speaker notes block for each slide: the sources the gray notes used to name, then every
// Jira key behind the slide, one "name: key" line each.
function notesBlocks(data, pageIds) {
  const values = tokenValues(data);
  const asOf = values.JIRA_AS_OF;
  const lines = (...rows) => [NOTES_HEADING, ...rows.filter(isText)].join('\n');
  const keyed = (name, keys) => `${name.trim()}: ${keys.join(', ')}`;
  const shipped = orderMilestones(data);
  const owed = shipped.filter((m) => !isText(m.evidence)).map((m) => m.l2.trim());
  const blocks = new Map();
  blocks.set(
    's03_pg',
    lines(
      `Dates from Jira, ${asOf}.`,
      owed.length ? `No data or customer feedback yet: ${owed.join(', ')}.` : '',
      ...shipped.map((m) => keyed(m.l2, [m.key]))
    )
  );
  if (data.board) {
    blocks.set(
      BOARD_PAGE,
      lines(
        `Current representation from the ${data.board.update.trim()}; Status from Jira and the prep meetings; Action is the call and the line for the next board update.`,
        ...data.board.items.map((it) =>
          boardKeys(it).length
            ? keyed(it.item, boardKeys(it))
            : `${it.item.trim()}: another team's item, no pillar L2`
        )
      )
    );
  }
  if (data.solutions) {
    const shown = new Set([
      ...data.solutions.flatMap((r) => r.l2s),
      ...(data.board ? data.board.items.flatMap(boardKeys) : []),
    ]);
    const hidden = (data.groups || [])
      .map((g) => ({ name: g.name, keys: g.l2s.filter((k) => !shown.has(k)) }))
      .filter((g) => g.keys.length);
    blocks.set(
      SOLUTION_PAGE,
      lines(
        `Status from Jira, ${asOf}.`,
        ...orderEfforts(data.solutions, data.groups).map((r) => keyed(r.effort, r.l2s)),
        hidden.length ? 'Not on the board or key efforts slides:' : '',
        ...hidden.map((g) => keyed(g.name, g.keys))
      )
    );
  }
  if (data.asks) {
    const items = orderAsks(data.asks.items);
    const missing = items.filter((r) => r.state === 'no_ticket').map((r) => r.ask.trim());
    blocks.set(
      ASKS_PAGE,
      lines(
        `Asks from the P&T Pillar to Pillar Asks List; need-by days from that sheet, dates and status from Jira (${asOf}), forecast from the Cone of Probability. On track means the cone's average day is on or before the need-by day.`,
        ...items.map((r) =>
          keyed(`${r.ask} (${r.from.trim()})`, [r.l2, ...(r.ticket ? [r.ticket] : [])])
        ),
        missing.length ? `No dependency ticket yet: ${missing.join(', ')}.` : '',
        ...(data.asks.not_committed || []).map((n) =>
          [
            `Logged, not committed: ${n.ask.trim()} (${n.from.trim()}`,
            isText(n.quarter) ? `, ${n.quarter.trim()}` : '',
            isText(n.status) ? `, ${n.status.trim()}` : '',
            ')',
          ].join('')
        )
      )
    );
  }
  if (data.previous_actions.length) {
    blocks.set('s04_pg', lines(`From the ${values.PREV_REVIEW_DATE} review's actions slide.`));
  }
  blocks.set('s10_pg', lines('From the Product Review Sign-Up Sheet, all tabs.'));
  blocks.set('dm_pg', lines('Leads confirm each candidate and presenter.'));
  blocks.set(
    's11_pg',
    lines(
      `The next review starts from this list. Session ID: ${values.PILLAR} ${values.SESSION_DATE}.`
    )
  );
  data.initiatives.forEach((l1, i) => {
    blocks.set(
      l1Ids(i).page,
      lines(
        `Health and C0/EAP/GA dates from Jira (${asOf}). C0 = Customer Zero, EAP = early access, GA = general availability.`,
        keyed(l1.name, [l1.key]),
        ...l1.capabilities.map((c) => keyed(c.name, [c.key])),
        (l1.excluded || []).length ? 'Linked to this L1 in Jira but owned by another pillar:' : '',
        ...(l1.excluded || []).map((x) => `${keyed(x.name, [x.key])} (${x.owner.trim()})`)
      )
    );
  });
  return new Map([...blocks].filter(([id]) => pageIds.includes(id)));
}

// Where the builder's block starts in a slide's notes, or -1.
function notesStart(text) {
  let at = 0;
  for (const line of text.split('\n')) {
    if (line === NOTES_HEADING) return at;
    at += line.length + 1;
  }
  return -1;
}

const ROW_BUILDERS = {
  milestones: { build: milestoneRow, cols: 5, size: 8, emptyCol: 1 },
  previous_actions: { build: actionRow, cols: 4, size: 8 },
  product_reviews: { build: reviewRow, cols: 5, size: 8.5 },
  demo_candidates: { build: demoRow, cols: 5, size: 8.5 },
};

function tableRows(key, items) {
  const { build, cols, size, emptyCol = 0 } = ROW_BUILDERS[key];
  if (items.length === 0) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      if (c < emptyCol) row.push([]);
      else row.push([run(c === emptyCol ? EMPTY_ROW[key] : '—', 'LIGHT2', false, size)]);
    }
    return [row];
  }
  return items.map((it, i) => build(it, i, items));
}

function tableRequests(key, items) {
  const tableObjectId = TABLES[key];
  const reqs = [];
  tableRows(key, items).forEach((cells, r) => {
    cells.forEach((runs, c) => {
      const target = { objectId: tableObjectId, cellLocation: { rowIndex: r + 1, columnIndex: c } };
      reqs.push(...writeRuns(target, runs, r === 0));
    });
  });
  return reqs;
}

function l1Ids(index) {
  const prefix = `l1_${String(index + 1).padStart(2, '0')}`;
  const ids = { [L1_PAGE]: `${prefix}_pg` };
  for (const el of L1_ELEMENTS) ids[`s13_${el}`] = `${prefix}_${el}`;
  return { prefix, page: `${prefix}_pg`, ids };
}

function capabilityLists(caps) {
  if (caps.length === 0) {
    return {
      fc: [run('No L2 capabilities linked in Jira', 'LIGHT2', false, 8)],
      sc: [run('—', 'LIGHT2', false, 8)],
      ac: [run('—', 'LIGHT2', false, 8)],
    };
  }
  const shown = caps.length > MAX_CAPS ? caps.slice(0, MAX_CAPS - 1) : caps;
  const fc = [];
  const sc = [];
  const ac = [];
  shown.forEach((c, i) => {
    const nl = i ? '\n' : '';
    fc.push(run(`${nl}${normalizeInlineText(c.name)}`, 'DARK2', false, 8));
    sc.push(run(`${nl}● `, HEALTH[c.health], false, 8));
    sc.push(run(truncate(c.status.trim(), LIMITS.capStatus), 'DARK2', false, 8));
    ac.push(run(`${nl}—%`, 'DARK2', false, 8));
  });
  if (caps.length > shown.length) {
    fc.push(run(`\n+${caps.length - shown.length} more L2s in Jira`, 'LIGHT2', false, 8));
    sc.push(run('\n ', 'LIGHT2', false, 8));
    ac.push(run('\n ', 'LIGHT2', false, 8));
  }
  return { fc, sc, ac };
}

// The allocation the deck shows beside each L2 name. A name listed twice, or a column whose
// line count differs from the name list, cannot be paired and carries nothing.
function typedAllocations(names, allocations) {
  const nameLines = names.split('\n');
  const allocLines = allocations.split('\n');
  const typed = new Map();
  if (nameLines.length !== allocLines.length) return typed;
  const repeated = new Set(nameLines.filter((n, i) => nameLines.indexOf(n) !== i));
  nameLines.forEach((n, i) => {
    if (!repeated.has(n)) typed.set(n, allocLines[i]);
  });
  return typed;
}

// The allocation column for a name list: each name keeps the text typed beside it, and a
// name new to the list gets the builder's placeholder.
function allocationRuns(names, typed, builtNames, builtRuns) {
  const lines = runLines(builtRuns);
  return names.map((n, i) => {
    const built = lines[builtNames.indexOf(n)];
    const text = typed.has(n) ? typed.get(n) : built ? built.text : '—%';
    return run(`${i ? '\n' : ''}${text}`, built ? built.color : 'DARK2', false, 8);
  });
}

// One entry per line of a one-run-per-line list, without the leading line break.
function runLines(runs) {
  return runs.map((r) => ({ ...r, text: r.text.replace(/^\n/, '') }));
}

// Each group with its rows on the board and key efforts slides, and the keys neither shows.
function groupPlan(data) {
  return (data.groups || []).map((g) => {
    const name = g.name.trim();
    const board = data.board ? data.board.items.filter((it) => it.solution.trim() === name) : [];
    const efforts = (data.solutions || []).filter((r) => r.solution.trim() === name);
    const shown = new Set([...board.flatMap(boardKeys), ...efforts.flatMap((r) => r.l2s)]);
    return {
      name,
      board: board.map((it) => it.item.trim()),
      keyEfforts: efforts.map((r) => r.effort.trim()),
      notShown: g.l2s.filter((k) => !shown.has(k)),
    };
  });
}

function keyTopicPlan(topics) {
  return topics.map((t, i) => ({
    slide: `kt${i + 1}_pg`,
    title: t.title.trim(),
    source: t.source.trim(),
    prompts: Object.entries(KT_FIELDS)
      .filter(([, field]) => !isText(t[field.key]))
      .map(([, field]) => field.key),
  }));
}

function tokenValues(data) {
  return {
    PILLAR_UPPER: data.pillar.trim().toUpperCase(),
    PILLAR: data.pillar.trim(),
    REVIEW_DATE_LONG: formatDate(data.review_date, 'long'),
    REVIEW_DATE_SHORT: formatDate(data.review_date, 'short'),
    SESSION_DATE: data.review_date,
    PREV_REVIEW_DATE: formatDate(data.previous_review_date, 'short'),
    JIRA_AS_OF: formatDate(data.jira_as_of, 'short'),
    QUARTER: data.quarter.trim(),
    PM_LEAD: data.leads.pm.trim(),
    ENG_LEAD: data.leads.eng.trim(),
    UX_LEAD: data.leads.ux.trim(),
    TPM_LEAD: data.leads.tpm.trim(),
    LEADERSHIP: data.leadership.trim(),
  };
}

function fillTokens(text, values) {
  return text.replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, name) => (name in values ? values[name] : m));
}

function invalid(errors) {
  const err = new Error(errors.join('\n'));
  err.errors = errors;
  return err;
}

// What the report and the pre-read message need to say about the asks slide: where each verdict
// landed, which asks need the TPM's attention, and which have no dependency ticket yet.
function askPlan(rows, notCommitted) {
  const byStatus = {};
  for (const r of rows) {
    const [label] = askStatus(r);
    byStatus[label] = (byStatus[label] || 0) + 1;
  }
  const brief = (r) => ({ ask: r.ask.trim(), from: r.from.trim(), needBy: r.need_by || '' });
  return {
    committed: rows.length,
    byStatus,
    needAttention: rows
      .filter((r) => askOverdue(r) || r.verdict === 'at_risk' || r.verdict === 'delivered_late')
      .map((r) => ({
        ...brief(r),
        verdict: r.verdict,
        needsOptimistic: Boolean(r.needs_optimistic),
        beyondCone: Boolean(r.beyond_cone),
        overdue: askOverdue(r),
      })),
    missingTickets: rows.filter((r) => r.state === 'no_ticket').map(brief),
    notCommitted: notCommitted.map((n) => ({
      ask: n.ask.trim(),
      from: n.from.trim(),
      quarter: isText(n.quarter) ? n.quarter.trim() : '',
      status: isText(n.status) ? n.status.trim() : '',
    })),
  };
}

// The pre-read is the deck itself, sent the business day before the review (weekends only; the
// builder does not know the company holidays).
function preReadPlan(reviewDate) {
  const day = parseDate(reviewDate);
  do {
    day.setUTCDate(day.getUTCDate() - 1);
  } while (day.getUTCDay() === 0 || day.getUTCDay() === 6);
  const sendBy = day.toISOString().slice(0, 10);
  return { sendBy, sendByLabel: formatDate(sendBy, 'long') };
}

function buildDeck(data) {
  const errors = validate(data);
  if (errors.length) throw invalid(errors);

  const l1s = data.initiatives.map((l1, i) => ({ ...l1, ...l1Ids(i) }));
  const topics = data.key_topics || [];
  const board = data.board ? data.board.items : null;
  const solutions = data.solutions ? orderEfforts(data.solutions, data.groups) : null;
  const asks = data.asks ? orderAsks(data.asks.items) : null;
  const milestones = orderMilestones(data);
  const fixedSlides = FIXED_SLIDES + (board ? 1 : 0) + (solutions ? 1 : 0) + (asks ? 1 : 0);
  const lastSlide = fixedSlides + l1s.length;
  // Batch 1: structure. Duplicates land right after the original, so add them last-first.
  // The board and key effort slides are copied before any row goes into the product review
  // table they copy, then moved after the milestones in that order.
  const structure = [];
  const copies = [
    [board, BOARD_PAGE, BOARD_IDS, 'bd_tb'],
    [solutions, SOLUTION_PAGE, SOLUTION_IDS, 'sl_tb'],
    [asks, ASKS_PAGE, ASKS_IDS, 'ak_tb'],
  ].filter(([rows]) => rows);
  copies.forEach(([rows, pageId, objectIds, tableObjectId], i) => {
    structure.push({ duplicateObject: { objectId: 's10_pg', objectIds } });
    structure.push({ updateSlidesPosition: { slideObjectIds: [pageId], insertionIndex: 3 + i } });
    if (rows.length > 1) {
      structure.push({
        insertTableRows: {
          tableObjectId,
          cellLocation: { rowIndex: 1, columnIndex: 0 },
          insertBelow: true,
          number: rows.length - 1,
        },
      });
    }
  });
  // The board, key efforts, and asks slides share one agenda row when two or more are present.
  const agendaExtra = board || solutions || asks ? 1 : 0;
  if (agendaExtra) {
    structure.push({
      insertTableRows: {
        tableObjectId: 's02_tb',
        cellLocation: { rowIndex: AGENDA_TEMPLATE_ROWS, columnIndex: 0 },
        insertBelow: true,
        number: agendaExtra,
      },
    });
  }
  structure.push({
    insertTableColumns: {
      tableObjectId: 's03_tb',
      cellLocation: { rowIndex: 0, columnIndex: 0 },
      insertRight: false,
      number: 1,
    },
  });
  for (const [key, tableObjectId] of Object.entries(TABLES)) {
    const n = Math.max(1, data[key].length);
    if (n > 1) {
      structure.push({
        insertTableRows: {
          tableObjectId,
          cellLocation: { rowIndex: 1, columnIndex: 0 },
          insertBelow: true,
          number: n - 1,
        },
      });
    }
  }
  for (const l1 of [...l1s].reverse()) {
    structure.push({ duplicateObject: { objectId: L1_PAGE, objectIds: l1.ids } });
  }
  structure.push({ deleteObject: { objectId: L1_PAGE } });
  // The gray notes go after the copies are made, so every copy loses its note too.
  const footnotes = [
    ...FOOTNOTES,
    ...copies.map(([, , objectIds]) => objectIds.s10_nt),
    ...l1s.map((l1) => `${l1.prefix}_src`),
  ];
  for (const objectId of footnotes) structure.push({ deleteObject: { objectId } });

  const deck = {
    ...tokenValues(data),
    KEY_TOPIC_LIST: topics.length
      ? topics.map((t) => t.title.trim()).join('; ')
      : KT_PLACEHOLDERS.list,
    APPENDIX_SLIDES: `${fixedSlides}–${lastSlide}`,
  };
  const tokens = DECK_TOKENS.map((t) => replace(t, deck[t]));
  for (let n = 1; n <= KT_COUNT; n++) {
    const topic = topics[n - 1];
    const values = { ...KT_PLACEHOLDERS, KT_TITLE: `[Key topic ${n}]` };
    if (topic) {
      values.KT_TITLE = topic.title.trim();
      for (const [token, field] of Object.entries(KT_FIELDS)) {
        values[token] = or(topic[field.key], KT_PLACEHOLDERS[token]);
      }
    }
    for (const token of KT_TOKENS) tokens.push(replace(token, values[token], [`kt${n}_pg`]));
  }
  for (const l1 of l1s) {
    const values = {
      L1_KEY: l1.key,
      L1_NAME: truncate(l1.name.trim(), LIMITS.l1Name),
      L1_TAGLINE: truncate(or(l1.tagline, ''), LIMITS.tagline),
      L1_VISION: truncate(or(l1.vision, 'Vision not documented in Jira.'), LIMITS.vision),
      L1_PM: or(l1.pm, '—'),
      L1_ENG: or(l1.eng, '—'),
      L1_UXD: or(l1.uxd, '—'),
      L1_TPM: or(l1.tpm, '—'),
      L1_NORTH_STAR: truncate(or(l1.north_star, 'Not documented in Jira.'), LIMITS.northStar),
      L1_ALLOC: '—%',
    };
    for (const token of L1_TOKENS) tokens.push(replace(token, values[token], [l1.page]));
  }

  const appendix = [];
  for (const l1 of l1s) {
    const lists = capabilityLists(l1.capabilities);
    appendix.push(...writeRuns({ objectId: `${l1.prefix}_fc` }, lists.fc, true));
    appendix.push(...writeRuns({ objectId: `${l1.prefix}_ac` }, lists.ac, true));
    appendix.push(...writeRuns({ objectId: `${l1.prefix}_sc` }, lists.sc, true));
  }

  const slides = [
    ['s01_pg', 'Title'],
    ['s02_pg', 'Agenda'],
    ['s03_pg', 'Shipped since last review'],
    ...(board ? [[BOARD_PAGE, 'Board roadmap check']] : []),
    ...(solutions ? [[SOLUTION_PAGE, 'Key efforts by solution']] : []),
    ...(asks ? [[ASKS_PAGE, `Asks of ${data.pillar.trim()}`]] : []),
    ['s04_pg', "Last review's actions"],
    ...Array.from({ length: KT_COUNT }, (_, i) => i + 1).map((n) => [
      `kt${n}_pg`,
      topics[n - 1]
        ? `Key topic ${n}: ${topics[n - 1].title.trim()}`
        : `Key topic ${n} (placeholder for the TPM)`,
    ]),
    ['s10_pg', 'Product reviews'],
    ['dm_pg', 'Demo candidates'],
    ['s11_pg', "Today's actions"],
    ['s12_pg', 'Appendix divider'],
    ...l1s.map((l1) => [l1.page, `Appendix: ${l1.key} ${l1.name.trim()}`]),
  ].map(([objectId, label], i) => ({ number: i + 1, objectId, label }));

  const agenda = agendaRows(slides, topics.length, data.pillar.trim());

  const batches = [
    { label: 'structure: table rows and appendix slides', pages: [], requests: structure },
    {
      label: 'shorter slide text',
      pages: [],
      requests: conciseRequests(
        data,
        Boolean(board),
        Boolean(solutions),
        Boolean(asks),
        l1s.map((l1) => l1.page)
      ),
    },
    { label: 'tokens on every slide', pages: [], requests: tokens },
    {
      label: 'agenda',
      pages: ['s02_pg'],
      requests: agendaRequests(agenda, AGENDA_TEMPLATE_ROWS),
    },
    {
      label: 'milestones table',
      pages: ['s03_pg'],
      requests: milestoneRequests(tableRows('milestones', milestones)),
    },
    ...(board
      ? [{ label: 'board roadmap table', pages: [BOARD_PAGE], requests: boardRequests(board) }]
      : []),
    ...(solutions
      ? [
          {
            label: 'key efforts table',
            pages: [SOLUTION_PAGE],
            requests: copiedTableRequests(
              'sl_tb',
              SOLUTION_HEADER,
              SOLUTION_COLUMN_WIDTHS,
              solutionRows(solutions)
            ),
          },
        ]
      : []),
    ...(asks
      ? [
          {
            label: 'asks table',
            pages: [ASKS_PAGE],
            requests: copiedTableRequests('ak_tb', ASK_HEADER, ASK_COLUMN_WIDTHS, askRows(asks)),
          },
        ]
      : []),
    {
      label: 'previous actions table',
      pages: ['s04_pg'],
      requests: tableRequests('previous_actions', data.previous_actions),
    },
    {
      label: 'product review table',
      pages: ['s10_pg'],
      requests: tableRequests('product_reviews', data.product_reviews),
    },
    {
      label: 'demo candidates table',
      pages: ['dm_pg'],
      requests: tableRequests('demo_candidates', data.demo_candidates),
    },
    { label: 'appendix L2 lists', pages: l1s.map((l1) => l1.page), requests: appendix },
  ];
  // Border weights go last, in their own batch, so text never waits on them.
  const groups = [
    ...groupBorderRequests('s03_tb', milestones),
    ...(board ? groupBorderRequests('bd_tb', board) : []),
    ...(solutions ? groupBorderRequests('sl_tb', solutions) : []),
    ...(asks ? groupBorderRequests('ak_tb', asks) : []),
  ];
  if (groups.length) {
    batches.push({
      label: 'row groups',
      pages: [
        's03_pg',
        ...(board ? [BOARD_PAGE] : []),
        ...(solutions ? [SOLUTION_PAGE] : []),
        ...(asks ? [ASKS_PAGE] : []),
      ],
      requests: groups,
    });
  }

  return {
    title: `${data.pillar.trim()} Pillar Review ${formatDate(data.review_date, 'title')}`,
    templatePages: TEMPLATE_PAGES,
    slides,
    keyTopics: keyTopicPlan(topics),
    groups: groupPlan(data),
    asks: asks ? askPlan(asks, data.asks.not_committed || []) : null,
    preRead: preReadPlan(data.review_date),
    followUp:
      'Read the deck and run update mode with --only notes to fill the speaker notes: a new deck has no notes ids until it exists.',
    batches,
  };
}

// ── Update mode: refresh a deck the skill already built, in place ──
//
// The agent reads the deck with read_presentation and saves the result as the snapshot. The
// builder compares the snapshot's text with review.json and writes only what differs, so the
// TPM's other edits stay. Every overwrite is listed in plan.json `changes` for the TPM to approve;
// refs passed in `keep` are left as they are. Text is compared, not styles.

const UPDATE_SECTIONS = [
  'text',
  'agenda',
  'milestones',
  'board',
  'solutions',
  'asks',
  'previous_actions',
  'key_topics',
  'product_reviews',
  'demo_candidates',
  'appendix',
  'notes',
];
const UPDATE_PAGES = ['s02_pg', 's03_pg', 's04_pg', 's10_pg', 'dm_pg', 's11_pg', 's12_pg'];
const SLIDE_LABELS = {
  s01_pg: 'Title',
  s02_pg: 'Agenda',
  s03_pg: 'Shipped since last review',
  [BOARD_PAGE]: 'Board roadmap check',
  [SOLUTION_PAGE]: 'Key efforts by solution',
  [ASKS_PAGE]: 'Asks of the pillar',
  s04_pg: "Last review's actions",
  s10_pg: 'Product reviews',
  dm_pg: 'Demo candidates',
  s11_pg: "Today's actions",
  s12_pg: 'Appendix divider',
};
const SHAPE_NAMES = {
  eb: 'eyebrow',
  ti: 'title',
  su: 'subtitle',
  nt: 'note',
  src: 'source line',
  fc: 'L2 list',
  sc: 'status list',
};
// Column widths come back from the API rounded, so a few EMU either way is a match.
const WIDTH_TOLERANCE = 1000;

function textOf(text) {
  const els = (text && text.textElements) || [];
  const all = els
    .map((e) => (e.textRun ? e.textRun.content : e.autoText ? e.autoText.content : ''))
    .join('');
  return all.endsWith('\n') ? all.slice(0, -1) : all;
}

function cellText(runs) {
  return runs.map((r) => r.text).join('');
}

function readSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.slides)) {
    throw invalid(['deck: expected the read_presentation result, with slides']);
  }
  if (!isText(snapshot.revisionId)) {
    throw invalid(['deck: revisionId is missing; read the deck with the fields in slides_flow.md']);
  }
  const pages = snapshot.slides.map((slide) => {
    const shapes = new Map();
    const tables = new Map();
    for (const el of slide.pageElements || []) {
      if (el.table) {
        // A merged cell hides the cells it covers: the API leaves them out of the row, so each
        // cell goes to its own column and the covered ones are recorded, empty.
        const covered = new Set();
        const rows = (el.table.tableRows || []).map((row, r) => {
          const cells = row.tableCells || [];
          if (!cells.every((cell) => cell.location)) return cells.map((cell) => textOf(cell.text));
          const out = new Array(el.table.columns || cells.length).fill('');
          for (const cell of cells) {
            const c = cell.location.columnIndex || 0;
            out[c] = textOf(cell.text);
            for (let k = 1; k < (cell.columnSpan || 1); k++) covered.add(`${r}:${c + k}`);
          }
          return out;
        });
        tables.set(el.objectId, {
          rows,
          covered,
          widths: (el.table.tableColumns || []).map((c) => (c.columnWidth || {}).magnitude || 0),
        });
      } else if (el.shape) {
        shapes.set(el.objectId, textOf(el.shape.text));
      }
    }
    // Speaker notes: null text means the read left them out, so they are not written.
    const np = slide.slideProperties && slide.slideProperties.notesPage;
    const notesId = np && np.notesProperties && np.notesProperties.speakerNotesObjectId;
    let notes = null;
    if (notesId) {
      const el = Array.isArray(np.pageElements)
        ? np.pageElements.find((e) => e.objectId === notesId)
        : null;
      notes = { id: notesId, text: el ? textOf(el.shape && el.shape.text) : null };
    }
    return { id: slide.objectId, shapes, tables, notes };
  });
  return {
    title: isText(snapshot.title) ? snapshot.title : null,
    presentationId: isText(snapshot.presentationId) ? snapshot.presentationId : null,
    revisionId: snapshot.revisionId,
    pages,
  };
}

function pageStrings(page) {
  return [...page.shapes.values(), ...[...page.tables.values()].flatMap((t) => t.rows.flat())];
}

function count(haystack, needle) {
  return haystack.split(needle).length - 1;
}

// Mirrors a replaceAllText on the page so later steps compare against what the deck will hold.
function applySwap(page, from, to) {
  for (const [id, text] of page.shapes) page.shapes.set(id, text.split(from).join(to));
  for (const table of page.tables.values()) {
    table.rows = table.rows.map((row) => row.map((text) => text.split(from).join(to)));
  }
}

function moveSlide(pages, slide, insertionIndex) {
  const from = pages.indexOf(slide);
  pages.splice(from, 1);
  pages.splice(from < insertionIndex ? insertionIndex - 1 : insertionIndex, 0, slide);
}

function copyPage(page, ids) {
  const id = (old) => ids[old] || old;
  return {
    id: id(page.id),
    notes: null,
    shapes: new Map([...page.shapes].map(([k, v]) => [id(k), v])),
    tables: new Map(
      [...page.tables].map(([k, t]) => [
        id(k),
        { rows: t.rows.map((r) => [...r]), widths: [...t.widths] },
      ])
    ),
  };
}

function buildUpdate(data, snapshot, options = {}) {
  const errors = validate(data);
  if (errors.length) throw invalid(errors);
  const only = options.only || UPDATE_SECTIONS;
  const unknown = only.filter((s) => !UPDATE_SECTIONS.includes(s));
  if (unknown.length) throw invalid([`only: unknown section ${unknown.join(', ')}`]);
  const want = (section) => only.includes(section);
  const keep = new Set(options.keep || []);
  const used = new Set();
  const deck = readSnapshot(snapshot);
  const page = (id) => deck.pages.find((p) => p.id === id);

  const problems = [];
  for (const id of UPDATE_PAGES) {
    if (!page(id)) problems.push(`deck: slide ${id} is missing; update a deck this skill built`);
  }
  const l1Pages = deck.pages.filter((p) => /^l1_\d{2}_pg$/.test(p.id));
  if (l1Pages.length !== data.initiatives.length) {
    problems.push(
      `deck: the appendix has ${l1Pages.length} L1 slides and review.json has ${data.initiatives.length}; build a new deck to change the L1 list`
    );
  } else {
    data.initiatives.forEach((l1, i) => {
      const p = l1Pages[i];
      const eyebrow = p.shapes.get(p.id.replace(/_pg$/, '_eb')) || '';
      const title = p.shapes.get(p.id.replace(/_pg$/, '_ti')) || '';
      if (p.id !== l1Ids(i).page || !(eyebrow.includes(l1.key) || title === l1.name.trim())) {
        problems.push(`deck: appendix slide ${i + 1} is not ${l1.key}; keep the deck's L1 order`);
      }
    });
  }
  if (problems.length) throw invalid(problems);

  const changes = [];
  const kept = [];
  const skipped = [];
  const structure = [];
  const out = Object.fromEntries(UPDATE_SECTIONS.map((s) => [s, []]));
  const topics = data.key_topics || [];
  const board = data.board && want('board') ? data.board.items : null;
  const solutions =
    data.solutions && want('solutions') ? orderEfforts(data.solutions, data.groups) : null;
  const asks = data.asks && want('asks') ? orderAsks(data.asks.items) : null;

  // A missing board, key efforts, or asks slide is copied from the product review slide and moved
  // after the milestones (and the slides before it, for the later ones).
  const ensureCopy = (rows, pageId, objectIds, name, after, section) => {
    if (rows && !page(pageId)) {
      const source = page('s10_pg');
      objectIds = Object.fromEntries(
        Object.entries(objectIds).filter(
          ([old]) => old === 's10_pg' || source.shapes.has(old) || source.tables.has(old)
        )
      );
      const copy = copyPage(source, objectIds);
      deck.pages.splice(deck.pages.indexOf(source) + 1, 0, copy);
      const anchor = after.map(page).find(Boolean);
      const at = deck.pages.indexOf(anchor) + 1;
      structure.push({ duplicateObject: { objectId: 's10_pg', objectIds } });
      structure.push({ updateSlidesPosition: { slideObjectIds: [pageId], insertionIndex: at } });
      moveSlide(deck.pages, copy, at);
      changes.push({
        ref: pageId,
        slide: deck.pages.indexOf(copy) + 1,
        where: name,
        before: '',
        after: `New slide after ${SLIDE_LABELS[anchor.id]}`,
      });
    } else if (!rows && page(pageId) && want(section)) {
      skipped.push({
        ref: pageId,
        where: name,
        reason: 'review.json has nothing for this slide; it is left as it is',
      });
    }
  };
  ensureCopy(board, BOARD_PAGE, BOARD_IDS, 'Board roadmap check', ['s03_pg'], 'board');
  ensureCopy(
    solutions,
    SOLUTION_PAGE,
    SOLUTION_IDS,
    'Key efforts by solution',
    [BOARD_PAGE, 's03_pg'],
    'solutions'
  );
  ensureCopy(
    asks,
    ASKS_PAGE,
    ASKS_IDS,
    `Asks of ${data.pillar.trim()}`,
    [SOLUTION_PAGE, BOARD_PAGE, 's03_pg'],
    'asks'
  );

  const number = (id) => deck.pages.findIndex((p) => p.id === id) + 1;
  const label = (id) => {
    if (SLIDE_LABELS[id]) return SLIDE_LABELS[id];
    const kt = /^kt(\d)_pg$/.exec(id);
    if (kt) return `Key topic ${kt[1]}`;
    const l1 = /^l1_(\d{2})_pg$/.exec(id);
    if (l1) return `Appendix: ${data.initiatives[Number(l1[1]) - 1].key}`;
    return `Slide added in the deck (${id})`;
  };
  const shapeWhere = (pageId, id) => {
    const suffix = id.slice(id.lastIndexOf('_') + 1);
    return `${label(pageId)}, ${SHAPE_NAMES[suffix] || id}`;
  };
  const isKept = (ref, entry) => {
    if (!keep.has(ref)) return false;
    used.add(ref);
    kept.push({ ref, ...entry });
    return true;
  };

  // A whole text shape, rewritten through replaceAllText so it keeps its style.
  const syncText = (section, pageId, id, expected) => {
    const p = page(pageId);
    if (!p) return;
    const where = shapeWhere(pageId, id);
    if (!p.shapes.has(id)) {
      skipped.push({ ref: id, slide: number(pageId), where, reason: 'not on the slide' });
      return;
    }
    const before = p.shapes.get(id);
    const current = before;
    const reqs = [];
    if (current !== expected) {
      if (current === '' || current.includes('\n')) {
        skipped.push({
          ref: id,
          slide: number(pageId),
          where,
          reason: 'the deck text is empty or has several paragraphs; edit it in the deck',
        });
        return;
      }
      if (count(pageStrings(p).join('\u0000'), current) > 1) {
        skipped.push({
          ref: id,
          slide: number(pageId),
          where,
          reason: 'the same text appears elsewhere on the slide; edit it in the deck',
        });
        return;
      }
      reqs.push(swapReq(pageId, current, expected));
    }
    if (!reqs.length) return;
    if (isKept(id, { slide: number(pageId), where, deck: before, review: expected })) return;
    changes.push({ ref: id, slide: number(pageId), where, before, after: expected });
    for (const r of reqs) {
      out[section].push(r);
      applySwap(p, r.replaceAllText.containsText.text, r.replaceAllText.replaceText);
    }
  };

  // A styled shape (the appendix L2 lists), cleared and rewritten.
  const syncRuns = (section, pageId, id, runs) => {
    const p = page(pageId);
    const current = p.shapes.get(id);
    const next = cellText(runs);
    const where = shapeWhere(pageId, id);
    if (current === undefined) {
      skipped.push({ ref: id, slide: number(pageId), where, reason: 'not on the slide' });
      return;
    }
    if (current === next) return;
    if (isKept(id, { slide: number(pageId), where, deck: current, review: next })) return;
    changes.push({ ref: id, slide: number(pageId), where, before: current, after: next });
    out[section].push(...writeRuns({ objectId: id }, runs, current !== ''));
    p.shapes.set(id, next);
  };

  // A table: rows added or removed at the bottom, then each cell that differs rewritten.
  const syncTable = (section, pageId, tableId, body, opts = {}) => {
    const p = page(pageId);
    const table = p && p.tables.get(tableId);
    if (!table) {
      problems.push(`deck: table ${tableId} is missing from ${pageId}`);
      return;
    }
    const cols = body[0].length;
    if (table.rows[0].length !== cols) {
      problems.push(`deck: ${tableId} has ${table.rows[0].length} columns; expected ${cols}`);
      return;
    }
    const slide = number(pageId);
    const names = opts.names || (opts.header ? opts.header.map(cellText) : table.rows[0]);
    const have = table.rows.length - 1;
    if (body.length > have) {
      structure.push({
        insertTableRows: {
          tableObjectId: tableId,
          cellLocation: { rowIndex: have, columnIndex: 0 },
          insertBelow: true,
          number: body.length - have,
        },
      });
      for (let r = have; r < body.length; r++) table.rows.push(new Array(cols).fill(''));
    }
    for (let r = have; r > body.length; r--) {
      const ref = `${tableId}:${r}`;
      const where = `${label(pageId)}, row ${r} removed`;
      const before = table.rows[r].filter(Boolean).join(' | ');
      if (isKept(ref, { slide, where, deck: before, review: '' })) continue;
      structure.push({
        deleteTableRow: { tableObjectId: tableId, cellLocation: { rowIndex: r, columnIndex: 0 } },
      });
      changes.push({ ref, slide, where, before, after: '' });
      table.rows.splice(r, 1);
    }
    if (opts.widths) {
      const off = opts.widths.some(
        (w, c) => Math.abs((table.widths[c] || 0) - w) > WIDTH_TOLERANCE
      );
      const ref = `${tableId}:widths`;
      const entry = { slide, where: `${label(pageId)}, column widths` };
      if (off && !isKept(ref, { ...entry, deck: table.widths.join(', ') })) {
        changes.push({
          ref,
          ...entry,
          before: table.widths.join(', '),
          after: opts.widths.join(', '),
        });
        opts.widths.forEach((magnitude, c) => {
          out[section].push({
            updateTableColumnProperties: {
              objectId: tableId,
              columnIndices: [c],
              tableColumnProperties: { columnWidth: { magnitude, unit: 'EMU' } },
              fields: 'columnWidth',
            },
          });
        });
        table.widths = [...opts.widths];
      }
    }
    const write = (r, c, runs) => {
      if (table.covered && table.covered.has(`${r}:${c}`)) return;
      const current = table.rows[r][c];
      const next = cellText(runs);
      if (current === next) {
        out[section].push(
          ...relinkRequests(
            { objectId: tableId, cellLocation: { rowIndex: r, columnIndex: c } },
            runs
          )
        );
        return;
      }
      const ref = `${tableId}:${r}:${c}`;
      const where = `${label(pageId)}, ${r ? `row ${r}` : 'header'}, ${names[c]}`;
      if (isKept(ref, { slide, where, deck: current, review: next })) return;
      changes.push({ ref, slide, where, before: current, after: next });
      const target = { objectId: tableId, cellLocation: { rowIndex: r, columnIndex: c } };
      out[section].push(...writeRuns(target, runs, current !== ''));
      table.rows[r][c] = next;
    };
    if (opts.header) opts.header.forEach((runs, c) => write(0, c, runs));
    const m = opts.merge;
    if (m && !(table.covered && table.covered.has(`0:${m.column + 1}`))) {
      const ref = `${tableId}:merge`;
      const entry = {
        slide,
        where: `${label(pageId)}, header, ${names[m.column]} spans ${m.span}`,
      };
      if (!isKept(ref, { ...entry, deck: 'separate cells' })) {
        changes.push({ ref, ...entry, before: 'separate cells', after: 'one merged cell' });
        out[section].push(mergeHeaderRequest(tableId, m));
        table.covered = table.covered || new Set();
        for (let k = 1; k < m.span; k++) table.covered.add(`0:${m.column + k}`);
      }
    }
    body.forEach((cells, i) => cells.forEach((runs, c) => write(i + 1, c, runs)));
  };

  const values = tokenValues(data);
  const hasBoard = Boolean(data.board && page(BOARD_PAGE));
  const hasSolutions = Boolean(data.solutions && page(SOLUTION_PAGE));
  const hasAsks = Boolean(data.asks && page(ASKS_PAGE));
  // The gray notes and appendix source lines are deleted; their text is in the speaker notes.
  const footnotes = [
    ...FOOTNOTES,
    BOARD_IDS.s10_nt,
    SOLUTION_IDS.s10_nt,
    ASKS_IDS.s10_nt,
    ...l1Pages.map((p) => p.id.replace(/_pg$/, '_src')),
  ];
  for (const id of footnotes) {
    const section = id.startsWith('l1_') ? 'appendix' : 'text';
    const p = page(pageOf(id));
    if (!want(section) || !p || !p.shapes.has(id)) continue;
    const slide = number(p.id);
    const where = shapeWhere(p.id, id);
    const before = p.shapes.get(id);
    if (isKept(id, { slide, where, deck: before, review: '' })) continue;
    changes.push({ ref: id, slide, where, before, after: '' });
    out[section].push({ deleteObject: { objectId: id } });
    p.shapes.delete(id);
  }
  for (const t of ownedText(
    data,
    hasBoard,
    hasSolutions,
    hasAsks,
    l1Pages.map((p) => p.id)
  )) {
    const section = t.id === 's12_su' || t.id.startsWith('l1_') ? 'appendix' : 'text';
    if (!want(section)) continue;
    syncText(section, t.page, t.id, fillTokens(t.short, values));
  }

  for (let n = 1; n <= KT_COUNT; n++) {
    const pageId = `kt${n}_pg`;
    const p = page(pageId);
    const topic = topics[n - 1];
    if (p && want('text')) {
      for (const [from, to] of KT_SWAPS) {
        if (!pageStrings(p).some((t) => t.includes(from))) continue;
        out.text.push(swapReq(pageId, from, to));
        applySwap(p, from, to);
        changes.push({
          ref: pageId,
          slide: number(pageId),
          where: `Key topic ${n}, label`,
          before: from,
          after: to,
        });
      }
    }
    if (!topic || !want('key_topics')) continue;
    if (!p) {
      skipped.push({ ref: pageId, where: `Key topic ${n}`, reason: 'the slide was deleted' });
      continue;
    }
    const slide = number(pageId);
    // The title and the When, Owner, and Supports lines are the builder's: a prompt is filled and
    // other text that differs from review.json is listed as a change. The three cards are the
    // TPM's: only a prompt is filled there.
    const lines = {
      title: () => p.shapes.get(`kt${n}_ti`),
      horizon: () =>
        (/^(?:When|Time Horizon): (.*)$/.exec(p.shapes.get(`kt${n}_su`) || '') || [])[1],
      owner: () =>
        (
          /^Owner: (.*?) {2,}(?:Related L2|Supports): /.exec(p.shapes.get(`kt${n}_own`) || '') || []
        )[1],
      related: () =>
        (/ {2,}(?:Related L2|Supports): (.*)$/.exec(p.shapes.get(`kt${n}_own`) || '') || [])[1],
    };
    const fields = [
      ['title', `[Key topic ${n}]`, topic.title],
      ...Object.entries(KT_FIELDS).map(([token, f]) => [
        f.key,
        KT_PLACEHOLDERS[token],
        topic[f.key],
      ]),
    ];
    for (const [key, prompt, value] of fields) {
      if (!isText(value)) continue;
      const ref = `${pageId}:${key}`;
      const where = `Key topic ${n}, ${key}`;
      const text = value.trim();
      const strings = pageStrings(p);
      const current = lines[key] ? lines[key]() : null;
      let from = null;
      if (strings.some((t) => t.includes(prompt))) from = prompt;
      else if (lines[key] && isText(current) && current !== text) {
        if (current.includes('\n') || count(strings.join('\u0000'), current) > 1) {
          skipped.push({
            ref,
            slide,
            where,
            reason: 'the deck text has several paragraphs or appears twice; edit it in the deck',
          });
          continue;
        }
        from = current;
      } else if (!lines[key] && !strings.some((t) => t.includes(text))) {
        skipped.push({
          ref,
          slide,
          where,
          reason: 'the card already has other text; edit it in the deck',
        });
      }
      if (!from) continue;
      if (isKept(ref, { slide, where, deck: from, review: text })) continue;
      changes.push({ ref, slide, where, before: from, after: text });
      out.key_topics.push(swapReq(pageId, from, text));
      applySwap(p, from, text);
    }
  }

  const slides = deck.pages.map((p, i) => ({ number: i + 1, objectId: p.id, label: label(p.id) }));
  if (want('agenda')) {
    // A slide the TPM added between key topics is a key topic too.
    const kts = slides.filter((sl) => /^kt\d_pg$/.test(sl.objectId));
    const span = kts.length ? slides.slice(kts[0].number - 1, kts.at(-1).number) : [];
    const filled = span.filter((sl) => {
      const kt = /^kt(\d)_pg$/.exec(sl.objectId);
      if (!kt) return true;
      const title = page(sl.objectId).shapes.get(`kt${kt[1]}_ti`);
      return isText(title) && !title.startsWith('[Key topic');
    }).length;
    syncTable(
      'agenda',
      's02_pg',
      's02_tb',
      agendaCells(agendaRows(slides, filled, data.pillar.trim()))
    );
  }
  for (const key of Object.keys(TABLES)) {
    const pageId = pageOf(TABLES[key]);
    if (key !== 'milestones' && want(key)) {
      syncTable(key, pageId, TABLES[key], tableRows(key, data[key]));
    }
  }
  // Row group borders are rewritten whenever a table's text or rows change.
  const groups = [];
  const syncGrouped = (
    section,
    pageId,
    tableId,
    rows,
    items,
    header,
    widths = COPY_COLUMN_WIDTHS,
    merge = null,
    names = null
  ) => {
    const before = changes.length;
    syncTable(section, pageId, tableId, rows, { header: headerRuns(header), widths, merge, names });
    const touched = changes
      .slice(before)
      .some((c) => c.ref.startsWith(`${tableId}:`) && !c.ref.endsWith(':widths'));
    if (touched) groups.push(...groupBorderRequests(tableId, items));
  };
  if (want('milestones')) {
    // A deck built before the use case column gets it, inserted on the left.
    const table = page('s03_pg').tables.get('s03_tb');
    if (table && table.rows[0].length === MILESTONE_HEADER.length - 1) {
      structure.push({
        insertTableColumns: {
          tableObjectId: 's03_tb',
          cellLocation: { rowIndex: 0, columnIndex: 0 },
          insertRight: false,
          number: 1,
        },
      });
      for (const row of table.rows) row.unshift('');
      table.widths.unshift(0);
      changes.push({
        ref: 's03_tb:column',
        slide: number('s03_pg'),
        where: `${label('s03_pg')}, new first column`,
        before: '',
        after: MILESTONE_HEADER[0],
      });
    }
    const milestones = orderMilestones(data);
    syncGrouped(
      'milestones',
      's03_pg',
      's03_tb',
      tableRows('milestones', milestones),
      milestones,
      MILESTONE_HEADER,
      MILESTONE_COLUMN_WIDTHS
    );
  }
  if (board) {
    syncGrouped(
      'board',
      BOARD_PAGE,
      'bd_tb',
      boardRows(board),
      board,
      BOARD_HEADER,
      BOARD_COLUMN_WIDTHS,
      BOARD_HEADER_MERGE,
      BOARD_COLUMN_NAMES
    );
  }
  if (solutions) {
    syncGrouped(
      'solutions',
      SOLUTION_PAGE,
      'sl_tb',
      solutionRows(solutions),
      solutions,
      SOLUTION_HEADER
    );
  }
  if (asks) {
    syncGrouped('asks', ASKS_PAGE, 'ak_tb', askRows(asks), asks, ASK_HEADER, ASK_COLUMN_WIDTHS);
  }
  if (want('appendix')) {
    data.initiatives.forEach((l1, i) => {
      const { prefix, page: pageId } = l1Ids(i);
      const lists = capabilityLists(l1.capabilities);
      const shapes = page(pageId).shapes;
      const namesBefore = shapes.get(`${prefix}_fc`);
      syncRuns('appendix', pageId, `${prefix}_fc`, lists.fc);
      syncRuns('appendix', pageId, `${prefix}_sc`, lists.sc);
      const alloc = shapes.get(`${prefix}_ac`);
      if (alloc !== undefined && namesBefore !== undefined) {
        const typed = typedAllocations(namesBefore, alloc);
        const namesNow = shapes.get(`${prefix}_fc`).split('\n');
        syncRuns(
          'appendix',
          pageId,
          `${prefix}_ac`,
          allocationRuns(namesNow, typed, cellText(lists.fc).split('\n'), lists.ac)
        );
      }
    });
  }
  // Speaker notes: the builder's block runs from its heading line to the end; text above is kept.
  if (want('notes')) {
    for (const [pageId, block] of notesBlocks(
      data,
      deck.pages.map((p) => p.id)
    )) {
      const p = page(pageId);
      const ref = `${pageId}:notes`;
      const slide = number(pageId);
      const where = `${label(pageId)}, speaker notes`;
      if (!p.notes || p.notes.text === null) {
        const reason = p.notes
          ? 'the read left out the speaker notes; read the deck with the fields in slides_flow.md'
          : 'the slide is new; run the update again after this one to fill its notes';
        skipped.push({ ref, slide, where, reason });
        continue;
      }
      const text = p.notes.text;
      const start = notesStart(text);
      const before = start < 0 ? '' : text.slice(start);
      if (before === block) continue;
      if (isKept(ref, { slide, where, deck: before, review: block })) continue;
      changes.push({ ref, slide, where, before, after: block });
      const objectId = p.notes.id;
      if (start >= 0) {
        out.notes.push({
          deleteText: {
            objectId,
            textRange: { type: 'FIXED_RANGE', startIndex: start, endIndex: text.length },
          },
        });
        out.notes.push({ insertText: { objectId, insertionIndex: start, text: block } });
        p.notes.text = text.slice(0, start) + block;
      } else {
        const add = text ? `\n${block}` : block;
        out.notes.push({ insertText: { objectId, insertionIndex: text.length, text: add } });
        p.notes.text = text + add;
      }
    }
  }
  if (problems.length) throw invalid(problems);

  const batches = [
    { label: 'structure: board and key effort slides, table rows', pages: [], requests: structure },
    { label: 'shorter slide text', pages: [], requests: out.text },
    { label: 'agenda', pages: ['s02_pg'], requests: out.agenda },
    { label: 'milestones table', pages: ['s03_pg'], requests: out.milestones },
    { label: 'board roadmap table', pages: [BOARD_PAGE], requests: out.board },
    { label: 'key efforts table', pages: [SOLUTION_PAGE], requests: out.solutions },
    { label: 'asks table', pages: [ASKS_PAGE], requests: out.asks },
    { label: 'previous actions table', pages: ['s04_pg'], requests: out.previous_actions },
    { label: 'key topic prompts', pages: [], requests: out.key_topics },
    { label: 'product review table', pages: ['s10_pg'], requests: out.product_reviews },
    { label: 'demo candidates table', pages: ['dm_pg'], requests: out.demo_candidates },
    { label: 'appendix', pages: l1Pages.map((p) => p.id), requests: out.appendix },
    { label: 'speaker notes', pages: [], requests: out.notes },
    {
      label: 'row groups',
      pages: ['s03_pg', BOARD_PAGE, SOLUTION_PAGE, ASKS_PAGE],
      requests: groups,
    },
  ].filter((b) => b.requests.length);

  return {
    mode: 'update',
    title:
      deck.title || `${data.pillar.trim()} Pillar Review ${formatDate(data.review_date, 'title')}`,
    presentationId: deck.presentationId,
    requiredRevisionId: deck.revisionId,
    slides,
    keyTopics: keyTopicPlan(topics),
    groups: groupPlan(data),
    asks: asks ? askPlan(asks, data.asks.not_committed || []) : null,
    changes,
    kept,
    skipped,
    unusedKeep: [...keep].filter((ref) => !used.has(ref)),
    batches,
  };
}

function writeOutput(deck, outDir) {
  const root = resolveOutDir(outDir);
  fs.mkdirSync(root, { recursive: true });
  const files = deck.batches.map((b, i) => {
    const file = `batch-${String(i + 1).padStart(2, '0')}.json`;
    writeOutputFile(root, file, JSON.stringify(b.requests));
    return { file, label: b.label, pages: b.pages, requests: b.requests.length };
  });
  const plan =
    deck.mode === 'update'
      ? {
          mode: 'update',
          title: deck.title,
          presentationId: deck.presentationId,
          requiredRevisionId: deck.requiredRevisionId,
          slides: deck.slides,
          keyTopics: deck.keyTopics,
          groups: deck.groups,
          asks: deck.asks,
          changes: deck.changes,
          kept: deck.kept,
          skipped: deck.skipped,
          unusedKeep: deck.unusedKeep,
          batches: files,
        }
      : {
          title: deck.title,
          templatePages: deck.templatePages,
          slides: deck.slides,
          keyTopics: deck.keyTopics,
          groups: deck.groups,
          asks: deck.asks,
          preRead: deck.preRead,
          followUp: deck.followUp,
          batches: files,
        };
  writeOutputFile(root, 'plan.json', `${JSON.stringify(plan, null, 2)}\n`);
  return plan;
}

const KEEP_REF = /^[a-z0-9_]+(:\d+(:\d+)?|:widths|:[a-z]+)?$/;

function splitList(value, flag) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${flag} needs a value`);
  return value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

function parseArgs(argv) {
  const args = { keep: [], only: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--data') args.data = argv[++i];
    else if (argv[i] === '--out-dir') args.outDir = argv[++i];
    else if (argv[i] === '--deck') args.deck = argv[++i];
    else if (argv[i] === '--keep') args.keep.push(...splitList(argv[++i], '--keep'));
    else if (argv[i] === '--only')
      args.only = [...(args.only || []), ...splitList(argv[++i], '--only')];
    else if (argv[i] === '--help' || argv[i] === '-h') args.help = true;
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  const bad = args.keep.filter((ref) => !KEEP_REF.test(ref));
  if (bad.length) throw new Error(`--keep: not a ref from plan.json changes: ${bad.join(', ')}`);
  if (!args.deck && (args.keep.length || args.only)) {
    throw new Error('--keep and --only need --deck');
  }
  return args;
}

function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    console.error(`build_requests: ${err.message}\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  if (!args.data || !args.outDir) {
    console.error(USAGE);
    return 2;
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(args.data, 'utf8'));
  } catch (err) {
    console.error(`build_requests: cannot read ${args.data}: ${err.message}`);
    return 1;
  }
  let snapshot;
  if (args.deck) {
    try {
      snapshot = JSON.parse(fs.readFileSync(args.deck, 'utf8'));
    } catch (err) {
      console.error(`build_requests: cannot read ${args.deck}: ${err.message}`);
      return 1;
    }
  }
  let deck;
  try {
    deck = snapshot
      ? buildUpdate(data, snapshot, { keep: args.keep, only: args.only })
      : buildDeck(data);
  } catch (err) {
    for (const line of err.errors || [err.message]) console.error(`build_requests: ${line}`);
    return 1;
  }
  let plan;
  try {
    plan = writeOutput(deck, args.outDir);
  } catch (err) {
    console.error(`build_requests: ${err.message}`);
    return 1;
  }
  if (plan.mode === 'update') {
    console.log(
      `${plan.title}: ${plan.changes.length} changes, ${plan.kept.length} kept, ${plan.skipped.length} skipped, ${plan.batches.length} batches in ${args.outDir}`
    );
    for (const ref of plan.unusedKeep) {
      console.log(`build_requests: --keep ${ref} matched nothing that differs`);
    }
    return 0;
  }
  console.log(
    `${plan.title}: ${plan.slides.length} slides, ${plan.batches.length} batches in ${args.outDir}`
  );
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = {
  ACTION_STATUS,
  ASK_MAX_ROWS,
  BOARD_CALLS,
  DECK_TOKENS,
  HEALTH,
  KT_COUNT,
  KT_TOKENS,
  L1_TOKENS,
  MAX_CAPS,
  MAX_ROWS,
  TEMPLATE_PAGES,
  UPDATE_SECTIONS,
  buildDeck,
  buildUpdate,
  cardLines,
  formatDate,
  gateStyle,
  main,
  orderAsks,
  parseDate,
  validate,
};
