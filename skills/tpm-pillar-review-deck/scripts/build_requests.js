// Builds the Google Slides requests that fill a copy of the Pillar Review template from review.json.
// Schema: references/review_json.md (sample: references/example_review.json).
// Template object ids and tokens: references/template_contract.md.
// Usage: node scripts/build_requests.js --data <review.json> --out-dir <dir>
'use strict';

const fs = require('fs');
const path = require('path');

const USAGE = 'Usage: node scripts/build_requests.js --data <review.json> --out-dir <dir>';

const FONT = 'Inter';
const MAX_ROWS = 6;
const MAX_CAPS = 11;
const KT_COUNT = 3;
const FIXED_SLIDES = 11;

const LIMITS = {
  l2: 60,
  milestoneText: 220,
  action: 160,
  outcome: 160,
  why: 160,
  tagline: 90,
  vision: 250,
  northStar: 120,
  // One line per L2 in the appendix list at 8 pt; longer names wrap and misalign the status column.
  capName: 40,
  capStatus: 30,
  person: 80,
  ktTitle: 42,
  ktHorizon: 40,
  ktOwner: 60,
  ktRelated: 70,
  ktSource: 160,
};

// Each key topic card (Where we are, Options, Ask) holds about 15 lines of 34 characters at 9 pt.
const CARD_LINE_CHARS = 34;
const CARD_MAX_LINES = 15;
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
const L1_ELEMENTS = [
  'eb',
  'ti',
  'ld',
  'ds',
  'pp',
  'ns',
  'th',
  'h1',
  'h2',
  'bg',
  'fc',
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
];

// Prompts for a key topic slide, or a field of one, that the TPM did not approve text for.
const KT_PLACEHOLDERS = {
  list: '[Key topic titles]',
  KT_HORIZON: '[Now / next quarter / next year]',
  KT_OWNER: '[Owner]',
  KT_RELATED: '[TPMO key and L2 name]',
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

// ── Pure helpers (exported for tests) ──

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

function or(value, fallback) {
  return isText(value) ? value.trim() : fallback;
}

// Rough wrapped-line count for a key topic card; each paragraph takes at least one line.
function cardLines(text) {
  return text
    .trim()
    .split('\n')
    .reduce((n, line) => n + Math.max(1, Math.ceil(line.trim().length / CARD_LINE_CHARS)), 0);
}

// ── Validation ──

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
      need(value.length <= MAX_ROWS, key, `at most ${MAX_ROWS} rows fit; merge or drop rows`);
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
  text(data, 'leadership', 'review');
  const inWindow = (obj, where) => {
    date(obj, 'date', where);
    const d = obj && parseDate(obj.date);
    if (d && review && previous) {
      need(
        d > previous && d <= review,
        `${where}.date`,
        'must fall after the previous review and on or before this one'
      );
    }
  };

  list('milestones').forEach((m, i) => {
    const where = `milestones[${i}]`;
    text(m, 'l2', where, LIMITS.l2);
    need(m && KEY_RE.test(m.key || ''), `${where}.key`, 'expected a Jira key such as TPMO-123');
    text(m, 'gate', where);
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
    text(a, 'owner', where);
    text(a, 'due', where);
    need(
      a && Object.hasOwn(ACTION_STATUS, a.status),
      `${where}.status`,
      `one of ${Object.keys(ACTION_STATUS).join(', ')}`
    );
  });

  list('product_reviews').forEach((r, i) => {
    const where = `product_reviews[${i}]`;
    text(r, 'l2', where, LIMITS.l2);
    text(r, 'gate', where);
    text(r, 'presenter', where);
    text(r, 'outcome', where, LIMITS.outcome);
    inWindow(r, where);
  });

  list('demo_candidates').forEach((c, i) => {
    const where = `demo_candidates[${i}]`;
    text(c, 'l2', where, LIMITS.l2);
    text(c, 'milestone', where);
    text(c, 'presenter', where);
    text(c, 'why', where, LIMITS.why);
    text(c, 'ready', where);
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
        }
      }
    }
  });

  const initiatives = data.initiatives;
  need(
    Array.isArray(initiatives) && initiatives.length > 0,
    'initiatives',
    'expected at least one L1'
  );
  (Array.isArray(initiatives) ? initiatives : []).forEach((l1, i) => {
    const where = `initiatives[${i}]`;
    need(l1 && KEY_RE.test(l1.key || ''), `${where}.key`, 'expected a Jira key such as TPMO-123');
    text(l1, 'name', where);
    optional(l1, 'tagline', where, LIMITS.tagline);
    optional(l1, 'vision', where, LIMITS.vision);
    optional(l1, 'north_star', where, LIMITS.northStar);
    for (const role of ['pm', 'eng', 'uxd', 'tpm']) optional(l1, role, where, LIMITS.person);
    need(l1 && Array.isArray(l1.capabilities), `${where}.capabilities`, 'expected a list');
    ((l1 && l1.capabilities) || []).forEach((c, j) => {
      const cw = `${where}.capabilities[${j}]`;
      need(c && KEY_RE.test(c.key || ''), `${cw}.key`, 'expected a Jira key such as TPMO-123');
      text(c, 'name', cw);
      if (c && isText(c.name)) {
        need(
          c.name.trim().length <= LIMITS.capName,
          `${cw}.name`,
          `longer than ${LIMITS.capName} characters; use the short name the team uses`
        );
      }
      text(c, 'status', cw);
      need(
        c && Object.hasOwn(HEALTH, c.health),
        `${cw}.health`,
        `one of ${Object.keys(HEALTH).join(', ')}`
      );
    });
  });

  return errors;
}

// ── Request builders ──

function color(themeColor) {
  return { opaqueColor: { themeColor } };
}

function styleReq(target, start, end, span) {
  return {
    updateTextStyle: {
      ...target,
      textRange: { type: 'FIXED_RANGE', startIndex: start, endIndex: end },
      style: {
        fontFamily: FONT,
        bold: span.bold,
        italic: false,
        foregroundColor: color(span.color),
        fontSize: { magnitude: span.size, unit: 'PT' },
      },
      fields: 'fontFamily,bold,italic,foregroundColor,fontSize',
    },
  };
}

// Writes styled runs into a shape or table cell. `clear` deletes the existing text first;
// a cell added by insertTableRows is empty and must not be cleared.
function writeRuns(target, runs, clear) {
  const reqs = [];
  if (clear) reqs.push({ deleteText: { ...target, textRange: { type: 'ALL' } } });
  const full = runs.map((r) => r.text).join('');
  reqs.push({ insertText: { ...target, insertionIndex: 0, text: full } });
  let i = 0;
  for (const span of runs) {
    const j = i + span.text.length;
    if (j > i) reqs.push(styleReq(target, i, j, span));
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

function run(text, colorName, bold, size) {
  return { text, color: colorName, bold, size };
}

function milestoneRow(m) {
  const gate = gateStyle(m.gate);
  const body = [];
  if (isText(m.remarks)) body.push(run(m.remarks.trim(), 'DARK2', false, 8));
  const sep = body.length ? '\n' : '';
  if (isText(m.evidence)) body.push(run(sep + m.evidence.trim(), 'DARK2', false, 8));
  else body.push(run(`${sep}Data/feedback pending`, 'ACCENT2', true, 8));
  return [
    [run(m.l2.trim(), 'DARK2', true, 8), run(`\n${m.key}`, 'ACCENT1', true, 7)],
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

const ROW_BUILDERS = {
  milestones: { build: milestoneRow, cols: 4, size: 8 },
  previous_actions: { build: actionRow, cols: 4, size: 8 },
  product_reviews: { build: reviewRow, cols: 5, size: 8.5 },
  demo_candidates: { build: demoRow, cols: 5, size: 8.5 },
};

function tableRows(key, items) {
  const { build, cols, size } = ROW_BUILDERS[key];
  if (items.length === 0) {
    const row = [[run(EMPTY_ROW[key], 'LIGHT2', false, size)]];
    for (let c = 1; c < cols; c++) row.push([run('—', 'LIGHT2', false, size)]);
    return [row];
  }
  return items.map(build);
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
    };
  }
  const shown = caps.length > MAX_CAPS ? caps.slice(0, MAX_CAPS - 1) : caps;
  const fc = [];
  const sc = [];
  shown.forEach((c, i) => {
    const nl = i ? '\n' : '';
    fc.push(run(`${nl}${c.key}  `, 'ACCENT1', true, 8));
    fc.push(run(truncate(c.name.trim(), LIMITS.capName), 'DARK2', false, 8));
    sc.push(run(`${nl}● `, HEALTH[c.health], false, 8));
    sc.push(run(truncate(c.status.trim(), LIMITS.capStatus), 'DARK2', false, 8));
  });
  if (caps.length > shown.length) {
    fc.push(run(`\n+${caps.length - shown.length} more L2s in Jira`, 'LIGHT2', false, 8));
    sc.push(run('\n ', 'LIGHT2', false, 8));
  }
  return { fc, sc };
}

function buildDeck(data) {
  const errors = validate(data);
  if (errors.length) {
    const err = new Error(errors.join('\n'));
    err.errors = errors;
    throw err;
  }

  const l1s = data.initiatives.map((l1, i) => ({ ...l1, ...l1Ids(i) }));
  const topics = data.key_topics || [];
  const lastSlide = FIXED_SLIDES + l1s.length;
  // Batch 1: structure. Duplicates land right after the original, so add them last-first.
  const structure = [];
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

  // Batch 2: tokens. Deck-wide tokens go first so typed text that happens to contain a
  // token is never replaced a second time.
  const deck = {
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
    KEY_TOPIC_LIST: topics.length
      ? topics.map((t) => t.title.trim()).join('; ')
      : KT_PLACEHOLDERS.list,
    APPENDIX_SLIDES: `${FIXED_SLIDES}–${lastSlide}`,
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
      L1_NAME: l1.name.trim(),
      L1_TAGLINE: or(l1.tagline, ''),
      L1_VISION: or(l1.vision, 'Vision not documented in Jira.'),
      L1_PM: or(l1.pm, '—'),
      L1_ENG: or(l1.eng, '—'),
      L1_UXD: or(l1.uxd, '—'),
      L1_TPM: or(l1.tpm, '—'),
      L1_NORTH_STAR: or(l1.north_star, 'Not documented in Jira.'),
    };
    for (const token of L1_TOKENS) tokens.push(replace(token, values[token], [l1.page]));
  }

  // Batches 3+: tables, then the appendix capability lists.
  const appendix = [];
  for (const l1 of l1s) {
    const lists = capabilityLists(l1.capabilities);
    appendix.push(...writeRuns({ objectId: `${l1.prefix}_fc` }, lists.fc, true));
    appendix.push(...writeRuns({ objectId: `${l1.prefix}_sc` }, lists.sc, true));
  }

  const batches = [
    { label: 'structure: table rows and appendix slides', pages: [], requests: structure },
    { label: 'tokens on every slide', pages: [], requests: tokens },
    {
      label: 'milestones table',
      pages: ['s03_pg'],
      requests: tableRequests('milestones', data.milestones),
    },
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

  const slides = [
    ['s01_pg', 'Title'],
    ['s02_pg', 'Agenda'],
    ['s03_pg', 'Milestones achieved since previous review'],
    ['s04_pg', 'Action items from previous review'],
    ...[1, 2, 3].map((n) => [
      `kt${n}_pg`,
      topics[n - 1]
        ? `Key topic ${n}: ${topics[n - 1].title.trim()}`
        : `Key topic ${n} (placeholder for the TPM)`,
    ]),
    ['s10_pg', 'Product review rollup'],
    ['dm_pg', 'Demo candidates for All P&T Product Reveals'],
    ['s11_pg', 'Actions from current review'],
    ['s12_pg', 'Appendix divider'],
    ...l1s.map((l1) => [l1.page, `Appendix: ${l1.key} ${l1.name.trim()}`]),
  ].map(([objectId, label], i) => ({ number: i + 1, objectId, label }));

  return {
    title: `${data.pillar.trim()} Pillar Review ${formatDate(data.review_date, 'title')}`,
    templatePages: TEMPLATE_PAGES,
    slides,
    keyTopics: topics.map((t, i) => ({
      slide: `kt${i + 1}_pg`,
      title: t.title.trim(),
      source: t.source.trim(),
      prompts: Object.entries(KT_FIELDS)
        .filter(([, field]) => !isText(t[field.key]))
        .map(([, field]) => field.key),
    })),
    batches,
  };
}

// --out-dir comes from whoever runs the CLI and may live anywhere; what must not happen is a
// write outside it. Only names the builder generates are written, directly inside that folder.
function writeOutputFile(root, name, body) {
  if (!/^[a-z0-9-]+\.json$/.test(name)) {
    throw new Error(`refusing to write unexpected file name: ${name}`);
  }
  // `name` passed the pattern above and the dirname check below confines the write to `root`.
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal
  const target = path.resolve(root, name);
  if (path.dirname(target) !== root) {
    throw new Error(`refusing to write outside the output directory: ${name}`);
  }
  fs.writeFileSync(target, body);
}

function writeOutput(deck, outDir) {
  if (typeof outDir !== 'string' || outDir.trim() === '' || outDir.includes('\0')) {
    throw new Error('--out-dir must be a non-empty directory path');
  }
  // The operator chooses --out-dir on the command line; any directory they name is allowed.
  // nosemgrep: javascript.lang.security.audit.path-traversal.path-join-resolve-traversal.path-join-resolve-traversal
  const root = path.resolve(outDir);
  fs.mkdirSync(root, { recursive: true });
  const files = deck.batches.map((b, i) => {
    const file = `batch-${String(i + 1).padStart(2, '0')}.json`;
    writeOutputFile(root, file, JSON.stringify(b.requests));
    return { file, label: b.label, pages: b.pages, requests: b.requests.length };
  });
  const plan = {
    title: deck.title,
    templatePages: deck.templatePages,
    slides: deck.slides,
    keyTopics: deck.keyTopics,
    batches: files,
  };
  writeOutputFile(root, 'plan.json', `${JSON.stringify(plan, null, 2)}\n`);
  return plan;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--data') args.data = argv[++i];
    else if (argv[i] === '--out-dir') args.outDir = argv[++i];
    else if (argv[i] === '--help' || argv[i] === '-h') args.help = true;
    else throw new Error(`unknown argument: ${argv[i]}`);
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
  let deck;
  try {
    deck = buildDeck(data);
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
  console.log(
    `${plan.title}: ${plan.slides.length} slides, ${plan.batches.length} batches in ${args.outDir}`
  );
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = {
  ACTION_STATUS,
  DECK_TOKENS,
  HEALTH,
  KT_COUNT,
  KT_TOKENS,
  L1_TOKENS,
  MAX_CAPS,
  MAX_ROWS,
  TEMPLATE_PAGES,
  buildDeck,
  cardLines,
  formatDate,
  gateStyle,
  main,
  parseDate,
  validate,
};
