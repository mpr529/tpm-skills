// Builds the Google Slides requests for the stakeholder share-out deck from a JSON data file.
// Spec: references/deck_contract.md. Input shape: references/live_data_format.md.
// Usage: node scripts/slides_requests.js --data <data.json> --out-dir <dir>
'use strict';

const fs = require('fs');
const { createDeck } = require('./slides_api.js');

const USAGE =
  'Usage: node scripts/slides_requests.js --data <data.json> --out-dir <dir> [--assets <urls.json>]';
// The Workiva logo is optional: Slides can only fetch an image from a public https URL, so the
// user supplies it as { "<file name>": "<https URL>" } (`--assets`). Without it the slides keep the
// text wordmark. Steel on light slides, white on the colored section dividers.
const LOGO_FILES = {
  steel: 'workiva-logo-steel.png',
  white: 'workiva-logo-white.png',
};
const LOGO_ASPECT = 1697 / 743;

// ── Layout (inches) ──
const SW = 13.33;
const SH = 7.5;
const MX = 0.6;
const FONT = 'Roboto';

const C = {
  background: 'FCF4E8',
  paper: 'FFFFFF',
  text: '333333',
  muted: '6B6B6B',
  blue: '0074E8',
  purple: '8C4CBD',
  rule: 'D9E1EC',
  green: '3DAA6B',
  yellow: 'FBAD17',
  red: 'C0392B',
  grey: '6E7781',
  white: 'FFFFFF',
};

const DIVIDER_ACCENTS = [C.blue, C.purple];

const PILL = { w: 2.1, h: 0.4 };
const LAYOUT = {
  bar: { x: 0, y: 0, w: SW, h: 0.12 },
  kicker: { x: MX, y: 0.4, w: SW - 2 * MX, h: 0.3 },
  title: { x: MX, y: 0.72, w: SW - 2 * MX - PILL.w - 0.3, h: 0.66 },
  pill: { x: SW - MX - PILL.w, y: 0.85, w: PILL.w, h: PILL.h },
  subline: { x: MX, y: 1.4, w: SW - 2 * MX, h: 0.32 },
  body: { x: MX, y: 1.86, w: SW - 2 * MX, h: 4.74 },
  wordmark: { x: SW - MX - 1.3, y: 6.82, w: 1.3, h: 0.4 },
  logo: { x: SW - MX - 1.0, y: 6.8, w: 1.0, h: +(1.0 / LOGO_ASPECT).toFixed(3) },
};
LAYOUT.footer = { x: MX, y: 6.82, w: LAYOUT.wordmark.x - 0.3 - MX, h: 0.4 };

const CARD_GAP = 0.2;
const CARD_HEADER_H = 0.42;
const CARD_PAD = 0.18;
const CARD_FONT = { min: 9, max: 14 };
const PARA_GAP_PT = 4;
const VISION_W = 4.0;
const TABLE_GAP = 0.25;
const TABLE_ROW_MAX = 0.42;
// Slides pads table cells by 0.1 in at the sides and 0.05 in above and below, and the API cannot
// change it. Both are in authored inches (the page scale is 0.75), and a row never gets shorter
// than its text plus that padding.
const CELL_PAD_X = 0.1 / 0.75;
const CELL_PAD_Y = 0.05 / 0.75;
const TABLE_FONTS = [11, 10, 9, 8, 7];
const CAPABILITY_COLS = ['Capability', 'Jira status', 'Health', 'Owner'];

const PLACEHOLDERS = {
  risksEmpty: 'None recorded in Jira.',
  risksPrompt: '[Add anything the team wants leadership to hear]',
  blockersEmpty: 'None recorded.',
  blockersPrompt: '[Add a blocker here if one comes up]',
  asks: '[Add a decision or support needed from leadership]',
};

// ── Pure helpers (exported for tests) ──

function isText(v) {
  return typeof v === 'string' && v.trim() !== '';
}

// The contract treats `N/A`, `None`, and a blank section as empty.
function isEmptySection(v) {
  if (!isText(v)) return true;
  return /^(n\/a|none)\.?$/i.test(v.trim());
}

// Strip Jira wiki markup but keep paragraph breaks.
function clean(text) {
  if (!isText(text)) return '';
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\{[^}]+\}/g, '')
    .replace(/^h[1-6]\.\s*/gm, '')
    .replace(/\[([^|\]]+)\|[^\]]+\]/g, '$1')
    .replace(/\[~[^\]]+\]/g, '')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/^[ \t]*[*#-]+[ \t]+/gm, '• ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const BRACKET_DATE = /^\s*\[(\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4})\]\s*/;

// Split a Status Update into the bracketed date at its start (or null) and the rest.
function splitStatusUpdate(text) {
  if (!isText(text)) return { date: null, text: '' };
  const m = text.match(BRACKET_DATE);
  if (!m) return { date: null, text: text.trim() };
  return { date: m[1], text: text.slice(m[0].length).trim() };
}

// Health pill: the stored words on a colored pill. Jira's Program Status options read
// "On Track (Green)", "At Risk (Yellow)", "Critical (Red)", "N/A (Gray)"; the color comes from the
// parenthetical, else from a bare color word. Unset → "Health not set"; N/A → "Not started".
function healthPill(rag) {
  if (!isText(rag)) return { text: 'Health not set', fill: C.grey, color: C.white };
  const value = rag.trim();
  if (/^n\/?a\b/i.test(value)) return { text: 'Not started', fill: C.grey, color: C.white };
  const paren = value.match(/\(([^()]*)\)\s*$/);
  const color = (paren ? paren[1] : value).trim();
  if (/^green\b/i.test(color)) return { text: value, fill: C.green, color: C.white };
  if (/^(yellow|amber)\b/i.test(color)) return { text: value, fill: C.yellow, color: C.text };
  if (/^red\b/i.test(color)) return { text: value, fill: C.red, color: C.white };
  return { text: value, fill: C.grey, color: C.white };
}

// Parses a date written with "/", "." or "-" between its parts as month/day/year ("10/27/2026",
// "10.27.26") or year/month/day ("2026-10-27", "2026/10/27") to a UTC Date; null otherwise.
function parseDate(text) {
  if (!isText(text)) return null;
  const t = text.trim();
  let y;
  let m;
  let d;
  let match = t.match(/^(\d{4})([/.-])(\d{1,2})\2(\d{1,2})$/);
  if (match) [, y, , m, d] = match.map(Number);
  else {
    match = t.match(/^(\d{1,2})([/.-])(\d{1,2})\2(\d{2}|\d{4})$/);
    if (!match) return null;
    [, m, , d, y] = match.map(Number);
    if (y < 100) y += 2000;
  }
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_DAYS = 14;
const CLOSED_STATUS = /^(done|closed|resolved|cancell?ed|won'?t do)$/i;

function ownerOf(initiative) {
  if (isText(initiative.assignee)) return initiative.assignee.trim();
  if (isText(initiative.tpmLead)) return initiative.tpmLead.trim();
  return 'Unassigned';
}

function l2Owner(capability) {
  return isText(capability.assignee) ? capability.assignee.trim() : 'Unassigned';
}

function sharedWith(capability) {
  return Array.isArray(capability.sharedWith) ? capability.sharedWith : [];
}

function initiativeKicker(initiative) {
  return `L1 INITIATIVE · ${initiative.key}`;
}

function capabilityKicker(initiative, capability) {
  const base = `L2 CAPABILITY · ${initiative.key} · ${capability.key}`;
  const others = sharedWith(capability);
  return others.length ? `${base} · SHARED with ${others.join(', ')}` : base;
}

function milestoneParts(capability) {
  const m = capability.milestones || {};
  const parts = [];
  if (isText(m.eap)) parts.push(`EAP ${m.eap.trim()}`);
  if (isText(m.ga)) parts.push(`GA ${m.ga.trim()}`);
  if (isText(m.next)) parts.push(`Next milestone: ${m.next.trim()}`);
  return parts;
}

// Card text per the contract. Each card is { title, lines: [{ text, placeholder }] }.
function capabilityCards(capability) {
  const status = splitStatusUpdate(capability.statusUpdate);
  const date = capability.statusUpdateDate || status.date;
  const update = clean(status.text);
  const quick = [{ text: `Jira status: ${capability.status}`, placeholder: false }];
  if (update) quick.push({ text: date ? `[${date}] ${update}` : update, placeholder: false });
  else quick.push({ text: 'No Status Update in Jira.', placeholder: false });
  const milestones = milestoneParts(capability);
  if (milestones.length) quick.push({ text: milestones.join(' · '), placeholder: false });

  const risks = isEmptySection(capability.risks)
    ? [
        { text: PLACEHOLDERS.risksEmpty, placeholder: false },
        { text: PLACEHOLDERS.risksPrompt, placeholder: true },
      ]
    : [{ text: clean(capability.risks), placeholder: false }];
  const blockers = isEmptySection(capability.blockers)
    ? [
        { text: PLACEHOLDERS.blockersEmpty, placeholder: false },
        { text: PLACEHOLDERS.blockersPrompt, placeholder: true },
      ]
    : [{ text: clean(capability.blockers), placeholder: false }];

  return [
    { title: 'Quick status', lines: quick },
    { title: 'Risks and concerns', lines: risks },
    { title: 'Blockers', lines: blockers },
    { title: 'Asks of leadership', lines: [{ text: PLACEHOLDERS.asks, placeholder: true }] },
  ];
}

function capabilityFooter(capability) {
  const leads = capability.leads || {};
  const parts = [
    `Eng lead: ${isText(leads.engineering) ? leads.engineering.trim() : 'not set'}`,
    `Product lead: ${isText(leads.product) ? leads.product.trim() : 'not set'}`,
  ];
  if (isText(leads.ux)) parts.push(`UX lead: ${leads.ux.trim()}`);
  return parts.concat(milestoneParts(capability)).join('  ·  ');
}

function tableHeight(dataRows, rowH) {
  return (dataRows + 1) * rowH;
}

function minRowHeight(fontPt) {
  return +((fontPt * 1.2) / 72 + 2 * CELL_PAD_Y).toFixed(3);
}

// Largest font (and the row height it needs) that lets `count` data rows plus the header fit in
// `height`. At the smallest font the rows take what their text needs and `overflows` says
// whether that still exceeds `height`.
function fitRows(count, height, fonts, rowMax) {
  const fit = height / (count + 1);
  for (const fontSize of fonts) {
    if (fit >= minRowHeight(fontSize)) {
      return { fontSize, rowH: +Math.min(rowMax, fit).toFixed(3), overflows: false };
    }
  }
  const fontSize = fonts[fonts.length - 1];
  const rowH = minRowHeight(fontSize);
  return { fontSize, rowH, overflows: rowH * (count + 1) > height };
}

// Capability table on the L1 overview. null when there are no L2s (no table).
function capabilityTableLayout(count) {
  if (count === 0) return null;
  const x = LAYOUT.body.x + VISION_W + TABLE_GAP;
  const w = SW - MX - x;
  const { fontSize, rowH, overflows } = fitRows(count, LAYOUT.body.h, TABLE_FONTS, TABLE_ROW_MAX);
  const h = +tableHeight(count, rowH).toFixed(3);
  const colW = [w * 0.48, w * 0.15, w * 0.19, w * 0.18].map((c) => +c.toFixed(3));
  return { x, y: LAYOUT.body.y, w, h, rowH, colW, fontSize, overflows };
}

function agendaTableLayout(count) {
  const { fontSize, rowH } = fitRows(count, LAYOUT.body.h, [13, 11, 8], 0.5);
  return {
    x: LAYOUT.body.x,
    y: LAYOUT.body.y,
    w: LAYOUT.body.w,
    h: +tableHeight(count, rowH).toFixed(3),
    rowH,
    colW: [1.8, LAYOUT.body.w - 1.8 - 1.8, 1.8],
    fontSize,
  };
}

function cardRects() {
  const { x, y, w, h } = LAYOUT.body;
  const cw = (w - CARD_GAP) / 2;
  const ch = (h - CARD_GAP) / 2;
  return [
    { x, y, w: cw, h: ch },
    { x: x + cw + CARD_GAP, y, w: cw, h: ch },
    { x, y: y + ch + CARD_GAP, w: cw, h: ch },
    { x: x + cw + CARD_GAP, y: y + ch + CARD_GAP, w: cw, h: ch },
  ];
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

// Slide order: cover, agenda, then per initiative a divider, the overview, and one slide per L2.
function slidePlan(data) {
  const plan = [{ type: 'cover' }, { type: 'agenda' }];
  data.initiatives.forEach((initiative, i) => {
    plan.push({ type: 'divider', initiative, accent: DIVIDER_ACCENTS[i % 2] });
    plan.push({ type: 'overview', initiative });
    initiative.capabilities.forEach((capability) =>
      plan.push({ type: 'capability', initiative, capability })
    );
  });
  return plan;
}

function slideLabel(entry) {
  switch (entry.type) {
    case 'cover':
      return 'Cover';
    case 'agenda':
      return 'Agenda';
    case 'divider':
      return `Section: ${entry.initiative.key} ${entry.initiative.name}`;
    case 'overview':
      return `L1 overview: ${entry.initiative.key}`;
    default:
      return `L2: ${entry.capability.key} ${entry.capability.name}${
        sharedWith(entry.capability).length ? ' (SHARED)' : ''
      }`;
  }
}

// Rough text measure: Roboto averages about half an em per character; 0.52 leaves a margin.
function linesNeeded(text, fontPt, widthIn) {
  const cpl = Math.max(1, Math.floor((widthIn * 72) / (fontPt * 0.52)));
  return String(text)
    .split('\n')
    .reduce((sum, para) => {
      let lines = 1;
      let len = 0;
      para.split(/\s+/).forEach((word) => {
        if (!word) return;
        const add = len ? word.length + 1 : word.length;
        if (len + add > cpl) {
          lines += Math.ceil(word.length / cpl);
          len = word.length % cpl;
        } else len += add;
      });
      return sum + lines;
    }, 0);
}

function textHeight(text, fontPt, widthIn) {
  return (linesNeeded(text, fontPt, widthIn) * fontPt * 1.25) / 72;
}

function trimWords(text, keep) {
  return `${String(text).split(' ').slice(0, keep).join(' ')} …`;
}

// Largest font in [minPt, maxPt] that fits; trims whole words (with " …") at minPt if needed.
function fitText(text, widthIn, heightIn, minPt, maxPt) {
  const fitted = fitLines([{ text, placeholder: false }], widthIn, heightIn, minPt, maxPt);
  return { text: fitted.lines[0].text, fontSize: fitted.fontSize, trimmed: fitted.trimmed };
}

// Same for card lines ({ text, placeholder }). Each line is a paragraph with PARA_GAP_PT after it.
// When nothing fits at minPt, only the longest line is cut, so short lines (status, dates) stay.
function fitLines(lines, widthIn, heightIn, minPt, maxPt) {
  const height = (ls, pt) =>
    ls.reduce((h, l) => h + textHeight(l.text, pt, widthIn) + PARA_GAP_PT / 72, 0);
  for (let pt = maxPt; pt >= minPt; pt--) {
    if (height(lines, pt) <= heightIn) return { lines, fontSize: pt, trimmed: false };
  }
  const longest = lines.reduce(
    (best, l, i) => (l.text.length > lines[best].text.length ? i : best),
    0
  );
  const words = lines[longest].text.split(' ').length;
  const withKeep = (keep) =>
    lines.map((l, i) => (i === longest ? { ...l, text: trimWords(l.text, keep) } : l));
  let lo = 0;
  let hi = words;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (height(withKeep(mid), minPt) <= heightIn) lo = mid;
    else hi = mid - 1;
  }
  return { lines: withKeep(lo), fontSize: minPt, trimmed: true };
}

// Trim to one line on whole words, ending in " …" when cut.
function oneLine(text, widthIn, fontPt) {
  const cpl = Math.max(4, Math.floor((widthIn * 72) / (fontPt * 0.5)));
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t.length <= cpl) return t;
  const cut = t.slice(0, cpl - 2);
  const space = cut.lastIndexOf(' ');
  return `${space > cpl / 2 ? cut.slice(0, space) : cut} …`;
}

function formatPulledAt(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

// ── Validation ──

const KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function checkNullableText(errors, obj, field, at) {
  const v = obj[field];
  if (v !== undefined && v !== null && typeof v !== 'string')
    errors.push(`${at}.${field} must be a string or null`);
}

function checkObjectOfText(errors, obj, field, keys, at) {
  const v = obj[field];
  if (v === undefined || v === null) return;
  if (typeof v !== 'object' || Array.isArray(v)) {
    errors.push(`${at}.${field} must be an object or null`);
    return;
  }
  keys.forEach((k) => checkNullableText(errors, v, k, `${at}.${field}`));
}

function validateCapability(capability, ci, initiative, at0, errors) {
  const at = `${at0}.capabilities[${ci}]${isText(capability && capability.key) ? ` (${capability.key})` : ''}`;
  if (!capability || typeof capability !== 'object' || Array.isArray(capability)) {
    errors.push(`${at} must be an object`);
    return;
  }
  ['key', 'name', 'status'].forEach((f) => {
    if (!isText(capability[f])) errors.push(`${at}.${f} must be a non-empty string`);
  });
  if (isText(capability.key) && !KEY_RE.test(capability.key))
    errors.push(`${at}.key must look like a Jira key (PROJ-123)`);
  ['assignee', 'rag', 'statusUpdate', 'statusUpdateDate', 'risks', 'blockers'].forEach((f) =>
    checkNullableText(errors, capability, f, at)
  );
  checkObjectOfText(errors, capability, 'leads', ['engineering', 'product', 'ux'], at);
  checkObjectOfText(errors, capability, 'milestones', ['eap', 'ga', 'next'], at);
  if (typeof capability.statusUpdate === 'string' || capability.statusUpdate == null) {
    const bracketed = splitStatusUpdate(capability.statusUpdate).date;
    const given = capability.statusUpdateDate;
    if (typeof given === 'string' && given !== bracketed)
      errors.push(
        bracketed
          ? `${at}.statusUpdateDate must be "${bracketed}", the bracketed date at the start of statusUpdate`
          : `${at}.statusUpdateDate must be null: statusUpdate does not start with a bracketed date`
      );
    if (given === null && bracketed)
      errors.push(
        `${at}.statusUpdateDate is null but statusUpdate starts with the date [${bracketed}]`
      );
  }
  const shared = capability.sharedWith;
  if (shared !== undefined && shared !== null) {
    if (!Array.isArray(shared)) errors.push(`${at}.sharedWith must be an array of Jira keys`);
    else
      shared.forEach((k, i) => {
        if (!isText(k) || !KEY_RE.test(k)) errors.push(`${at}.sharedWith[${i}] must be a Jira key`);
        else if (k === initiative.key)
          errors.push(`${at}.sharedWith[${i}] lists its own initiative ${k}`);
      });
  }
}

// Returns one message per problem; empty when the data is valid.
function validateData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data))
    return ['data must be a JSON object'];
  const errors = [];
  if (!isText(data.pulledAt) || !ISO_DATE.test(data.pulledAt))
    errors.push('pulledAt must be the date the data was pulled, as YYYY-MM-DD');
  if (!Array.isArray(data.initiatives) || data.initiatives.length === 0) {
    errors.push('initiatives must be a non-empty array, in the order the user named them');
    return errors;
  }
  const seen = new Set();
  data.initiatives.forEach((initiative, ii) => {
    const at = `initiatives[${ii}]${isText(initiative && initiative.key) ? ` (${initiative.key})` : ''}`;
    if (!initiative || typeof initiative !== 'object' || Array.isArray(initiative)) {
      errors.push(`${at} must be an object`);
      return;
    }
    ['key', 'name', 'status'].forEach((f) => {
      if (!isText(initiative[f])) errors.push(`${at}.${f} must be a non-empty string`);
    });
    if (isText(initiative.key)) {
      if (!KEY_RE.test(initiative.key))
        errors.push(`${at}.key must look like a Jira key (PROJ-123)`);
      if (seen.has(initiative.key)) errors.push(`${at}.key is a duplicate`);
      seen.add(initiative.key);
    }
    ['assignee', 'tpmLead', 'rag', 'vision'].forEach((f) =>
      checkNullableText(errors, initiative, f, at)
    );
    if (!Array.isArray(initiative.capabilities)) {
      errors.push(`${at}.capabilities must be an array (use [] when no L2s are linked)`);
      return;
    }
    const capKeys = new Set();
    initiative.capabilities.forEach((capability, ci) => {
      validateCapability(capability, ci, initiative, at, errors);
      if (capability && isText(capability.key)) {
        if (capKeys.has(capability.key))
          errors.push(`${at}.capabilities[${ci}].key ${capability.key} is a duplicate`);
        capKeys.add(capability.key);
      }
    });
  });
  return errors;
}

// Review signals for the delivery note, measured from pulledAt:
// stale — an In Progress L2 whose Status Update is dated more than STALE_DAYS days earlier;
// unreadable — the Status Update date text of an In Progress L2 that parseDate cannot read, so
//   its age was not checked;
// passed — an L2 that is not done or closed with an EAP or GA date before pulledAt.
function capabilitySignals(capability, pulledAt) {
  const today = parseDate(pulledAt);
  const signals = { stale: null, unreadable: null, passed: [] };
  if (!today) return signals;
  const dateText = capability.statusUpdateDate || splitStatusUpdate(capability.statusUpdate).date;
  if (/^in progress$/i.test(capability.status.trim()) && isText(dateText)) {
    const updated = parseDate(dateText);
    if (!updated) signals.unreadable = dateText.trim();
    else {
      const age = Math.round((today - updated) / DAY_MS);
      if (age > STALE_DAYS) signals.stale = age;
    }
  }
  if (!CLOSED_STATUS.test(capability.status.trim())) {
    const m = capability.milestones || {};
    [
      ['EAP', m.eap],
      ['GA', m.ga],
    ].forEach(([label, value]) => {
      const when = parseDate(value);
      if (when && when < today) signals.passed.push(`${label} ${value.trim()}`);
    });
  }
  return signals;
}

// Non-fatal notes for the delivery note.
function dataWarnings(data) {
  const warnings = [];
  data.initiatives.forEach((initiative) => {
    const layout = capabilityTableLayout(initiative.capabilities.length);
    if (layout && layout.overflows)
      warnings.push(
        `${initiative.key} has ${initiative.capabilities.length} capabilities; the overview table runs past the body area`
      );
    initiative.capabilities.forEach((capability) => {
      if (!clean(splitStatusUpdate(capability.statusUpdate).text))
        warnings.push(`${capability.key} has no Status Update in the data`);
      const signals = capabilitySignals(capability, data.pulledAt);
      if (signals.stale !== null)
        warnings.push(
          `${capability.key} is In Progress and its Status Update is ${signals.stale} days old`
        );
      if (signals.unreadable !== null)
        warnings.push(
          `${capability.key} is In Progress and its Status Update date [${signals.unreadable}] could not be read, so its age was not checked`
        );
      if (signals.passed.length)
        warnings.push(
          `${capability.key} is ${capability.status.trim()} with a passed milestone date: ${signals.passed.join(', ')}`
        );
    });
  });
  return warnings;
}

function parseArgs(argv) {
  const out = { dataPath: null, outDir: null, assetsPath: null, errors: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--data' || arg === '--out-dir' || arg === '--assets') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) {
        out.errors.push(`${arg} needs a value. ${USAGE}`);
        continue;
      }
      if (arg === '--data') out.dataPath = value;
      else if (arg === '--assets') out.assetsPath = value;
      else out.outDir = value;
    } else {
      out.errors.push(`unknown argument ${arg}. ${USAGE}`);
    }
  }
  if (out.errors.length === 0) {
    if (!out.dataPath) out.errors.push(`--data is required. ${USAGE}`);
    else if (!out.outDir) out.errors.push(`--out-dir is required. ${USAGE}`);
  }
  return out;
}

function readData(file, label = 'data file') {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`cannot read ${label} ${file}: ${err.message}`, { cause: err });
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${label} ${file} is not valid JSON: ${err.message}`, { cause: err });
  }
}

function validateAssets(assets) {
  if (!assets || typeof assets !== 'object' || Array.isArray(assets)) {
    return ['assets must be a JSON object of { "<file name>": "<https URL>" }'];
  }
  const known = Object.values(LOGO_FILES);
  const errors = [];
  Object.entries(assets).forEach(([file, url]) => {
    if (!known.includes(file)) {
      errors.push(`assets["${file}"] is not a known image (use: ${known.join(', ')})`);
    }
    if (typeof url !== 'string' || !/^https:\/\/\S+$/.test(url)) {
      errors.push(`assets["${file}"] must be a public https URL`);
    }
  });
  return errors;
}

function loadAssets(assetsPath) {
  if (!assetsPath) return {};
  const assets = readData(assetsPath, 'assets file');
  const errors = validateAssets(assets);
  if (errors.length) {
    throw new Error(`assets file ${assetsPath} is invalid:\n  ${errors.join('\n  ')}`);
  }
  return assets;
}

// ── Rendering ──
// Sizes are authored on a 13.33 x 7.5 inch canvas; slides_api.js scales them onto the Slides page.

const CELL_PAD = 2 * CELL_PAD_X;

function addWordmark(slide, color) {
  slide.text('workiva', {
    ...LAYOUT.wordmark,
    fontSize: 18,
    bold: true,
    color,
    align: 'right',
    valign: 'middle',
  });
}

function addLogo(deck, slide, variant) {
  const url = deck.brand && deck.brand[LOGO_FILES[variant]];
  if (url) slide.image({ url, ...LAYOUT.logo, alt: 'Workiva' });
  else addWordmark(slide, variant === 'white' ? C.white : C.text);
}

function contentSlide(deck, label) {
  const slide = deck.addSlide({ label, background: C.background });
  slide.shape({ type: 'rect', ...LAYOUT.bar, fill: C.blue });
  addLogo(deck, slide, 'steel');
  return slide;
}

function addHeader(slide, { kicker, title, rag, subline }) {
  slide.text(oneLine(kicker, LAYOUT.kicker.w, 12), {
    ...LAYOUT.kicker,
    fontSize: 12,
    bold: true,
    color: C.blue,
  });
  const fitted = fitText(title, LAYOUT.title.w, LAYOUT.title.h, 16, 26);
  slide.text(fitted.text, {
    ...LAYOUT.title,
    fontSize: fitted.fontSize,
    bold: true,
    color: C.text,
    valign: 'middle',
  });
  const pill = healthPill(rag);
  slide.shape({ type: 'pill', ...LAYOUT.pill, fill: pill.fill });
  slide.text(oneLine(pill.text, LAYOUT.pill.w - 0.2, 12), {
    ...LAYOUT.pill,
    fontSize: 12,
    bold: true,
    color: pill.color,
    align: 'center',
    valign: 'middle',
  });
  slide.text(oneLine(subline, LAYOUT.subline.w, 13), {
    ...LAYOUT.subline,
    fontSize: 13,
    color: C.muted,
  });
}

function cardBody(rect) {
  return { w: rect.w - 2 * CARD_PAD, h: rect.h - CARD_HEADER_H - CARD_PAD };
}

// Draws a card. `fitted` comes from fitLines() for this card's body size.
function addCard(slide, rect, title, fitted) {
  slide.shape({
    type: 'round',
    ...rect,
    fill: C.paper,
    line: { color: C.rule, width: 1 },
    radius: 0.08,
  });
  slide.text(title, {
    x: rect.x + CARD_PAD,
    y: rect.y + 0.08,
    w: rect.w - 2 * CARD_PAD,
    h: CARD_HEADER_H - 0.08,
    fontSize: 14,
    bold: true,
    color: C.blue,
    valign: 'middle',
  });
  const body = cardBody(rect);
  const runs = fitted.lines.map((l, i) => ({
    text: l.text,
    options: {
      breakLine: i < fitted.lines.length - 1,
      italic: l.placeholder,
      color: l.placeholder ? C.muted : C.text,
    },
  }));
  slide.text(runs, {
    x: rect.x + CARD_PAD,
    y: rect.y + CARD_HEADER_H,
    w: body.w,
    h: body.h,
    fontSize: fitted.fontSize,
    color: C.text,
    valign: 'top',
    paraSpaceAfter: PARA_GAP_PT,
  });
}

function fitCard(rect, lines, maxPt) {
  const body = cardBody(rect);
  return fitLines(lines, body.w, body.h, CARD_FONT.min, maxPt || CARD_FONT.max);
}

const headerCell = (text) => ({ text, bold: true, color: C.white, fill: C.blue });
const bodyCell = (text, extra) => ({ text, color: C.text, fill: C.paper, ...extra });

function addTable(slide, rows, layout) {
  slide.table({
    x: layout.x,
    y: layout.y,
    colW: layout.colW,
    rowH: layout.rowH,
    rows,
    fontSize: layout.fontSize,
    color: C.text,
    fill: C.paper,
    border: { color: C.rule, pt: 0.75 },
  });
}

function renderCover(deck, data) {
  const slide = deck.addSlide({ label: slideLabel({ type: 'cover' }), background: C.background });
  slide.shape({ type: 'rect', x: 0, y: 0, w: 0.25, h: SH, fill: C.blue });
  const capCount = data.initiatives.reduce((n, i) => n + i.capabilities.length, 0);
  slide.text('STAKEHOLDER SHARE-OUT', {
    x: 1.0,
    y: 1.5,
    w: 11,
    h: 0.4,
    fontSize: 14,
    bold: true,
    color: C.blue,
  });
  const title = data.initiatives.map((i) => i.name).join(' · ');
  const fitted = fitText(title, 11, 2.2, 24, 40);
  slide.text(fitted.text, {
    x: 1.0,
    y: 2.0,
    w: 11,
    h: 2.2,
    fontSize: fitted.fontSize,
    bold: true,
    color: C.text,
    valign: 'top',
  });
  const l1 = data.initiatives.length;
  slide.text(
    [
      {
        text: `Data pulled from Jira on ${formatPulledAt(data.pulledAt)}`,
        options: { breakLine: true },
      },
      {
        text: `${l1} initiative${l1 === 1 ? '' : 's'} · ${capCount} capabilit${capCount === 1 ? 'y' : 'ies'}`,
      },
    ],
    { x: 1.0, y: 4.5, w: 11, h: 0.8, fontSize: 16, color: C.muted, valign: 'top' }
  );
  addLogo(deck, slide, 'steel');
}

function renderAgenda(deck, data) {
  const slide = contentSlide(deck, slideLabel({ type: 'agenda' }));
  slide.text('Agenda', {
    ...LAYOUT.title,
    w: SW - 2 * MX,
    fontSize: 26,
    bold: true,
    color: C.text,
    valign: 'middle',
  });
  const layout = agendaTableLayout(data.initiatives.length);
  const fs2 = layout.fontSize;
  const rows = [
    ['Key', 'Initiative', 'Capabilities'].map(headerCell),
    ...data.initiatives.map((i) => [
      bodyCell(i.key, { bold: true }),
      bodyCell(oneLine(i.name, layout.colW[1] - CELL_PAD, fs2)),
      bodyCell(String(i.capabilities.length), { align: 'center' }),
    ]),
  ];
  addTable(slide, rows, layout);
}

function renderDivider(deck, initiative, accent) {
  const slide = deck.addSlide({
    label: slideLabel({ type: 'divider', initiative }),
    background: accent,
  });
  slide.text(initiativeKicker(initiative), {
    x: MX,
    y: 2.3,
    w: SW - 2 * MX,
    h: 0.4,
    fontSize: 16,
    bold: true,
    color: C.white,
  });
  const fitted = fitText(initiative.name, SW - 2 * MX, 1.6, 28, 44);
  slide.text(fitted.text, {
    x: MX,
    y: 2.8,
    w: SW - 2 * MX,
    h: 1.6,
    fontSize: fitted.fontSize,
    bold: true,
    color: C.white,
    valign: 'top',
  });
  const n = initiative.capabilities.length;
  slide.text(n ? `${n} capabilit${n === 1 ? 'y' : 'ies'}` : 'No capabilities linked', {
    x: MX,
    y: 4.55,
    w: SW - 2 * MX,
    h: 0.45,
    fontSize: 18,
    color: C.white,
  });
  addLogo(deck, slide, 'white');
}

function renderOverview(deck, initiative) {
  const slide = contentSlide(deck, slideLabel({ type: 'overview', initiative }));
  addHeader(slide, {
    kicker: initiativeKicker(initiative),
    title: initiative.name,
    rag: initiative.rag,
    subline: `Owner: ${ownerOf(initiative)}  ·  Jira status: ${initiative.status}`,
  });
  const visionRect = { x: LAYOUT.body.x, y: LAYOUT.body.y, w: VISION_W, h: LAYOUT.body.h };
  const vision = isEmptySection(initiative.vision)
    ? [{ text: 'This ticket has no Vision section.', placeholder: true }]
    : [{ text: clean(initiative.vision), placeholder: false }];
  const visionFit = fitCard(visionRect, vision);
  addCard(slide, visionRect, 'Vision', visionFit);

  const n = initiative.capabilities.length;
  const layout = capabilityTableLayout(n);
  if (!layout) {
    const x = LAYOUT.body.x + VISION_W + TABLE_GAP;
    const rect = { x, y: LAYOUT.body.y, w: SW - MX - x, h: 1.4 };
    const lines = [
      { text: 'No L2 capabilities are linked to this initiative in Jira.', placeholder: false },
    ];
    addCard(slide, rect, 'Capabilities', fitCard(rect, lines));
    return visionFit.trimmed;
  }
  const fs2 = layout.fontSize;
  const rows = [
    CAPABILITY_COLS.map(headerCell),
    ...initiative.capabilities.map((cap) => {
      const pill = healthPill(cap.rag);
      const shared = sharedWith(cap).length ? ' · SHARED' : '';
      const nameW = layout.colW[0] - CELL_PAD - (shared ? (shared.length * fs2 * 0.5) / 72 : 0);
      return [
        bodyCell(`${oneLine(`${cap.key} ${cap.name}`, nameW, fs2)}${shared}`),
        bodyCell(oneLine(cap.status, layout.colW[1] - CELL_PAD, fs2)),
        {
          text: oneLine(pill.text, layout.colW[2] - CELL_PAD, fs2),
          bold: true,
          color: pill.color,
          fill: pill.fill,
          align: 'center',
        },
        bodyCell(oneLine(l2Owner(cap), layout.colW[3] - CELL_PAD, fs2)),
      ];
    }),
  ];
  addTable(slide, rows, layout);
  return visionFit.trimmed;
}

function renderCapability(deck, initiative, capability) {
  const slide = contentSlide(deck, slideLabel({ type: 'capability', initiative, capability }));
  addHeader(slide, {
    kicker: capabilityKicker(initiative, capability),
    title: capability.name,
    rag: capability.rag,
    subline: `Owner: ${l2Owner(capability)}  ·  ${initiative.key} ${initiative.name}`,
  });
  // One font size for all four cards: the smallest that any card needs.
  const rects = cardRects();
  const cards = capabilityCards(capability);
  const fontSize = Math.min(...cards.map((card, i) => fitCard(rects[i], card.lines).fontSize));
  let trimmed = false;
  cards.forEach((card, i) => {
    const fitted = fitCard(rects[i], card.lines, fontSize);
    trimmed = trimmed || fitted.trimmed;
    addCard(slide, rects[i], card.title, fitted);
  });
  slide.text(oneLine(capabilityFooter(capability), LAYOUT.footer.w, 11), {
    ...LAYOUT.footer,
    fontSize: 11,
    color: C.muted,
    valign: 'middle',
  });
  return trimmed;
}

function deckTitle(data) {
  return `Stakeholder share-out: ${data.initiatives.map((i) => i.key).join(', ')} (${data.pulledAt})`;
}

// Builds the deck in memory. Returns { deck, plan, trimmed }; `trimmed` lists slide labels with cut text.
// `assets` maps brand image names to public https URLs (see LOGO_FILES).
function buildDeck(data, assets = {}) {
  const deck = createDeck({ authorWidth: SW, fontFamily: FONT, idPrefix: 'review' });
  deck.brand = assets;
  const plan = slidePlan(data);
  const trimmed = [];
  plan.forEach((entry) => {
    let cut = false;
    if (entry.type === 'cover') renderCover(deck, data);
    else if (entry.type === 'agenda') renderAgenda(deck, data);
    else if (entry.type === 'divider') renderDivider(deck, entry.initiative, entry.accent);
    else if (entry.type === 'overview') cut = renderOverview(deck, entry.initiative);
    else cut = renderCapability(deck, entry.initiative, entry.capability);
    if (cut) trimmed.push(slideLabel(entry));
  });
  return { deck, plan, trimmed };
}

// Validates, builds, lints, and writes plan.json plus one batch-NN.json per slide.
function writeBatches(data, outDir, assets = {}) {
  const errors = validateData(data);
  if (errors.length) throw Object.assign(new Error('invalid data'), { errors });
  const { deck, plan, trimmed } = buildDeck(data, assets);
  const lint = deck.lint();
  if (lint.errors.length) {
    throw Object.assign(new Error('the builder produced an invalid deck'), { errors: lint.errors });
  }
  const warnings = [
    ...dataWarnings(data),
    ...trimmed.map((t) => `text trimmed to fit on ${t}`),
    ...lint.warnings,
  ];
  const written = deck.writeBatches(outDir, { title: deckTitle(data), extra: { warnings } });
  return { plan: written, entries: plan, warnings };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const fail = (lines) => {
    lines.forEach((l) => console.error(`slides_requests: ${l}`));
    process.exitCode = 1;
  };
  if (args.errors.length) return fail(args.errors);
  let data;
  try {
    data = readData(args.dataPath);
  } catch (err) {
    return fail([err.message]);
  }
  const errors = validateData(data);
  if (errors.length) {
    return fail(errors.concat('see references/live_data_format.md; no batch was written'));
  }
  try {
    const { plan, warnings } = writeBatches(data, args.outDir, loadAssets(args.assetsPath));
    warnings.forEach((w) => console.warn(`slides_requests: warning — ${w}`));
    console.log(`wrote ${plan.slideCount} batch files and plan.json to ${args.outDir}`);
    plan.slides.forEach((s) =>
      console.log(`  ${s.n}. ${s.label}  (${s.batch}, ${s.requests} requests, ${s.bytes} bytes)`)
    );
  } catch (err) {
    fail([err.message, ...(err.errors || [])]);
  }
}

if (require.main === module) main();

module.exports = {
  C,
  LAYOUT,
  LOGO_FILES,
  validateAssets,
  PLACEHOLDERS,
  CAPABILITY_COLS,
  isEmptySection,
  clean,
  splitStatusUpdate,
  healthPill,
  parseDate,
  capabilitySignals,
  ownerOf,
  initiativeKicker,
  capabilityKicker,
  capabilityCards,
  capabilityFooter,
  tableHeight,
  minRowHeight,
  capabilityTableLayout,
  agendaTableLayout,
  cardRects,
  rectsOverlap,
  slidePlan,
  slideLabel,
  fitText,
  fitLines,
  formatPulledAt,
  validateData,
  dataWarnings,
  parseArgs,
  readData,
  buildDeck,
  writeBatches,
  deckTitle,
};
