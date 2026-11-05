// Builds the Google Slides requests for the one-slide sprint review from slide.json.
// Schema: references/slide_json.md (sample: references/example_slide.json).
// Usage: node scripts/slides_requests.js --data <slide.json> --out-dir <dir> [--jira-base <url>]
'use strict';

const fs = require('fs');
const { createDeck } = require('./slides_api.js');

const USAGE =
  'Usage: node scripts/slides_requests.js --data <slide.json> --out-dir <dir> [--jira-base <url>]';

// Workiva brand (same tokens as the pillar decks)
const CREAM = 'FCF4E8';
const STEEL = '333333';
const INK = '232323';
const WHITE = 'FFFFFF';
const FOGGY = 'C4E2FF';
const MUTE = '666666';
const TRACK = 'ECE6DC';
const UNLINKED = 'C2410C';
const FONT = 'Roboto';
const STATUS = {
  met: { label: 'Met', fill: '66CC66', color: INK },
  partial: { label: 'Partially met', fill: 'FBAD17', color: INK },
  missed: { label: 'Not met', fill: 'C62828', color: WHITE },
};

// Layout (inches)
const SW = 13.333;
const SH = 7.5;
const PANEL_W = 4.54;
const TEXT_X = 0.72;
const TEXT_W = 3.45;
const GRID_X = 5.21;
const COL_W = 3.6;
const COL_GAP = 0.29;
const GRID_TOP = 0.62;
const GRID_BOTTOM = 6.62;
const ROW_GAP = 0.3;
const MAX_ROW_H = 2.3;
const LOGO_W = 1.5;
const LOGO_RATIO = 262 / 600;
const MIN_PT = 10;
const MAX_RESULT = 110;
const LEVELS = ['L2', 'L1', 'team'];
const JIRA_BASE_ENV = 'JIRA_BASE_URL';

// ── Pure helpers (exported for tests) ──

function isText(v) {
  return typeof v === 'string' && v.trim() !== '';
}

// Rough Roboto metrics; keeps text inside its box without measuring glyphs.
function fits(text, w, h, pt, bold = false) {
  const cpl = (w * 72) / (pt * (bold ? 0.56 : 0.5));
  const longest = Math.max(0, ...text.split(/\s+/).map((word) => word.length));
  if (longest > cpl) return false;
  const lines = text
    .split('\n')
    .reduce((sum, para) => sum + Math.max(1, Math.ceil((para.length * 1.08) / cpl)), 0);
  return lines * pt * 1.22 <= h * 72;
}

function fitPt(text, w, h, maxPt, minPt, bold = false) {
  for (let pt = maxPt; pt >= minPt; pt--) {
    if (fits(text, w, h, pt, bold)) return pt;
  }
  return minPt;
}

function isHttpsUrl(v) {
  return isHttpUrl(v) && new URL(v).protocol === 'https:';
}

function isHttpUrl(v) {
  if (!isText(v)) return false;
  try {
    return ['http:', 'https:'].includes(new URL(v).protocol);
  } catch {
    return false;
  }
}

// null when there is no base or no key: the caller then renders the key as plain text.
function browse(base, key) {
  return base && key ? `${base.replace(/\/+$/, '')}/browse/${encodeURIComponent(key)}` : null;
}

// The Jira base URL behind an issue's `self` value, e.g.
// https://host/rest/api/2/issue/10042 -> https://host (a context path before /rest/ is kept).
// null when the value is not an http(s) REST URL.
function baseFromSelf(self) {
  if (!isHttpUrl(self)) return null;
  const m = String(self)
    .trim()
    .match(/^(https?:\/\/[^/?#]+(?:\/[^?#]*?)?)\/rest\/(?:api|agile)\//i);
  return m ? m[1] : null;
}

// Where a Jira link comes from, in order: the `self` URL of an issue Jira returned
// (slide.json `jira_self`), slide.json `jira_base`, `--jira-base`, then the JIRA_BASE_URL
// environment variable. No built-in default and no prompt: with none of them, keys stay plain
// text.
function resolveJiraBase(data, args = {}, env = process.env) {
  const derived = baseFromSelf(data && data.jira_self);
  if (derived) return derived;
  const pick = [data && data.jira_base, args.jiraBase, env[JIRA_BASE_ENV]].find(isText);
  return pick ? pick.trim() : null;
}

// Returns a copy of `data` with `jira_base` resolved (a blank value counts as unset, and a
// missing base is null). main() runs this before validateData; a caller that uses buildDeck or
// buildPlan directly must run it too, or CLI and environment bases never reach the links.
function prepareData(data, args = {}, env = process.env) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  return { ...data, jira_base: resolveJiraBase(data, args, env) };
}

// Plain text, not a link: the theme link colour is white for the dark panel, and these chips
// sit on white cards.
function chipText(goal, level) {
  const { l2, l1 } = goal;
  if (!l2) return { label: 'Not linked to an L2', color: UNLINKED };
  let label = `${l2.key}  ·  ${l2.name}`;
  if (level === 'team' && l1) label = `${l1.name}  ›  ${label}`;
  return { label, color: MUTE };
}

function rowLayout(count) {
  const rowH = Math.min(MAX_ROW_H, (GRID_BOTTOM - GRID_TOP - ROW_GAP * (count - 1)) / count);
  const block = rowH * count + ROW_GAP * (count - 1);
  return { rowH, top: GRID_TOP + (GRID_BOTTOM - GRID_TOP - block) / 2 };
}

function cardPadding(goal, level) {
  return {
    goalTop: level === 'L1' || level === 'team' ? 0.42 : 0.18,
    resultBottom: goal.total ? 0.5 : 0.2,
  };
}

// One size for every card so the rows read as a set. `errors` names each text that cannot
// fit its card at MIN_PT.
function cardFontSize(goals, rowH, level, scale) {
  const maxPt = Math.round(16 * scale);
  const w = COL_W - 0.44;
  const sizes = [];
  const errors = [];
  goals.forEach((g, i) => {
    const pad = cardPadding(g, level);
    const boxes = [
      ['goal', `Sprint Goal: ${g.goal}`, rowH - pad.goalTop - 0.22],
      ['result', `Result: ${g.result}`, rowH - 0.42 - pad.resultBottom],
    ];
    for (const [name, text, h] of boxes) {
      if (!fits(text, w, h, MIN_PT)) {
        errors.push(`goal ${i + 1}'s ${name} does not fit its card at ${MIN_PT}pt; shorten it`);
      } else {
        sizes.push(fitPt(text, w, h, maxPt, MIN_PT));
      }
    }
  });
  return { pt: sizes.length ? Math.min(...sizes) : MIN_PT, errors };
}

function validateData(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) {
    return ['slide data must be a JSON object (see references/slide_json.md)'];
  }
  const errors = [];
  const need = (value, name) => {
    if (!isText(value)) errors.push(`${name} is required (see references/slide_json.md)`);
  };
  // Optional {key, name} blocks: absent or null is fine, but one that is there needs both, or
  // the slide would print "undefined".
  const ref = (value, name) => {
    if (value === undefined || value === null) return;
    if (typeof value !== 'object' || Array.isArray(value)) {
      errors.push(`${name} must be an object with key and name (see references/slide_json.md)`);
      return;
    }
    need(value.key, `${name}.key`);
    need(value.name, `${name}.name`);
  };
  need(d.team, 'team');
  if (d.jira_self !== undefined && d.jira_self !== null && !baseFromSelf(d.jira_self)) {
    errors.push(
      'jira_self must be the `self` URL of a Jira issue (https://<host>/rest/api/2/issue/<id>), or omitted'
    );
  }
  if (d.jira_base !== undefined && d.jira_base !== null && !isHttpUrl(d.jira_base)) {
    errors.push('jira_base must be an http(s) URL, or omitted for plain issue keys');
  }
  if (d.logo_url !== undefined && d.logo_url !== null && !isHttpsUrl(d.logo_url)) {
    errors.push('logo_url must be a public https image URL, or omitted for a text wordmark');
  }
  const sprint = d.sprint || {};
  const anchor = d.anchor || {};
  const goals = Array.isArray(d.goals) ? d.goals : [];
  need(sprint.name, 'sprint.name');
  need(anchor.title, 'anchor.title');
  ref(anchor.parent, 'anchor.parent');
  const level = anchor.level === undefined ? 'L2' : anchor.level;
  if (!LEVELS.includes(level)) {
    errors.push(`anchor.level must be one of ${LEVELS.join(', ')} (got ${JSON.stringify(level)})`);
  }
  if (goals.length < 1 || goals.length > 4) {
    errors.push(`need 1-4 goals, got ${goals.length}`);
    return errors;
  }
  goals.forEach((g, i) => {
    const at = `goals[${i + 1}]`;
    need(g && g.goal, `${at}.goal`);
    need(g && g.result, `${at}.result`);
    if (!g) return;
    ref(g.l2, `${at}.l2`);
    ref(g.l1, `${at}.l1`);
    if (isText(g.result) && g.result.length > MAX_RESULT) {
      errors.push(`${at}.result is ${g.result.length} characters; keep it to ${MAX_RESULT}`);
    }
    const status = g.status === undefined ? 'partial' : g.status;
    if (!Object.hasOwn(STATUS, status)) {
      errors.push(
        `${at}.status must be one of ${Object.keys(STATUS).join(', ')} (got ${JSON.stringify(status)})`
      );
    }
    for (const field of ['done', 'total']) {
      const v = g[field];
      if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v < 0)) {
        errors.push(`${at}.${field} must be a number of 0 or more`);
      }
    }
  });
  if (errors.length === 0) {
    const { rowH } = rowLayout(goals.length);
    errors.push(...cardFontSize(goals, rowH, level, goals.length === 4 ? 0.9 : 1).errors);
  }
  return errors;
}

function parseArgs(argv) {
  const out = { dataPath: null, outDir: null, jiraBase: null, errors: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--data' || arg === '--out-dir' || arg === '--jira-base') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) {
        out.errors.push(`${arg} needs a value. ${USAGE}`);
        continue;
      }
      if (arg === '--data') out.dataPath = value;
      else if (arg === '--jira-base') out.jiraBase = value;
      else out.outDir = value;
    } else {
      out.errors.push(`unknown argument ${arg}. ${USAGE}`);
    }
  }
  if (!out.dataPath && out.errors.length === 0) out.errors.push(`--data is required. ${USAGE}`);
  if (!out.outDir && out.errors.length === 0) out.errors.push(`--out-dir is required. ${USAGE}`);
  return out;
}

function readData(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new Error(`cannot read data file ${file}: ${err.message}`, { cause: err });
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`data file ${file} is not valid JSON: ${err.message}`, { cause: err });
  }
}

// ── Rendering ──
// Sizes are authored on a 13.333 x 7.5 inch canvas; slides_api.js scales them onto the Slides page.

const run = (text, fontSize, color, opts = {}) => ({ text, options: { fontSize, color, ...opts } });

// A link run only when there is a target. Slides draws links in its theme link colour.
function keyRun(text, fontSize, color, base, key, opts = {}) {
  const url = browse(base, key);
  if (!url) return run(text, fontSize, color, opts);
  return run(text, fontSize, color, { ...opts, underline: true, hyperlink: { url } });
}

function addLeftPanel(slide, d, base) {
  slide.shape({
    type: 'round',
    x: -0.7,
    y: 0,
    w: PANEL_W + 0.7,
    h: SH,
    fill: STEEL,
    radius: 0.55,
    bleed: true,
  });
  const { sprint, anchor: a } = d;

  slide.text(
    [
      run(`SPRINT REVIEW  ·  ${d.team.toUpperCase()}`, 10.5, FOGGY, {
        bold: true,
        breakLine: true,
      }),
      run(sprint.dates || sprint.name, 10.5, FOGGY),
    ],
    { x: TEXT_X, y: 0.5, w: TEXT_W, h: 0.5, fontSize: 10.5, color: FOGGY }
  );

  const runs = [];
  // Every run in a paragraph carries the paragraph's spacing; breakLine ends the paragraph.
  const para = (parts, spaceBefore, lineSpacingMultiple) => {
    parts.forEach((p, i) => {
      p.options.paraSpaceBefore = spaceBefore;
      p.options.lineSpacingMultiple = lineSpacingMultiple;
      p.options.breakLine = i === parts.length - 1;
      runs.push(p);
    });
  };

  const parent = a.parent;
  if (parent) {
    para(
      [
        run(`${parent.level || 'L1'}  ·  ${parent.name}  `, 11, FOGGY, { bold: true }),
        keyRun(parent.key, 11, FOGGY, base, parent.key, { bold: true }),
      ],
      0,
      0.95
    );
  }
  const titlePt = fitPt(a.title, TEXT_W, 2.0, 40, 22, true);
  para([run(a.title, titlePt, WHITE, { bold: true })], parent ? 8 : 0, 0.95);
  if (a.key) {
    para(
      [keyRun(a.key, Math.max(16, Math.round(titlePt * 0.55)), WHITE, base, a.key, { bold: true })],
      2,
      0.95
    );
  }
  const paras = (a.description || '')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  if (paras.length) {
    const descPt = fitPt(paras.join('\n'), TEXT_W, 3.2, 18, 11);
    paras.forEach((text, i) => para([run(text, descPt, WHITE)], i === 0 ? 18 : 10, 1.0));
  }
  if (runs.length) runs[runs.length - 1].options.breakLine = false;
  slide.text(runs, { x: TEXT_X, y: 1.25, w: TEXT_W, h: 5.6, fontSize: 12, color: WHITE });
}

// Inches to points, for text margins.
const pts = (inches) => inches * 72;

function addGoalRow(slide, goal, y, h, level, pt) {
  const pad = cardPadding(goal, level);
  const inner = 0.22;

  slide.shape({ type: 'round', x: GRID_X, y, w: COL_W, h, fill: WHITE, radius: 0.22 });
  slide.text([run('Sprint Goal: ', pt, INK, { bold: true }), run(goal.goal, pt, INK)], {
    x: GRID_X,
    y,
    w: COL_W,
    h,
    fontSize: pt,
    color: INK,
    align: 'center',
    valign: 'middle',
    margin: [pts(inner), pts(inner), pts(0.22), pts(pad.goalTop)],
  });
  if (level === 'L1' || level === 'team') {
    const chip = chipText(goal, level);
    slide.text(chip.label, {
      x: GRID_X + 0.2,
      y: y + 0.12,
      w: COL_W - 0.4,
      h: 0.26,
      fontSize: 9,
      bold: true,
      color: chip.color,
    });
  }

  const rx = GRID_X + COL_W + COL_GAP;
  slide.shape({ type: 'round', x: rx, y, w: COL_W, h, fill: WHITE, radius: 0.22 });
  const status = STATUS[goal.status || 'partial'];
  const pillW = 0.24 + status.label.length * 0.075;
  const pill = { x: rx + 0.2, y: y + 0.14, w: pillW, h: 0.24 };
  slide.shape({ type: 'pill', ...pill, fill: status.fill });
  slide.text(status.label.toUpperCase(), {
    ...pill,
    fontSize: 8,
    bold: true,
    color: status.color,
    align: 'center',
    valign: 'middle',
  });

  const hasBar = Boolean(goal.total);
  slide.text([run('Result: ', pt, INK, { bold: true }), run(goal.result, pt, INK)], {
    x: rx,
    y,
    w: COL_W,
    h,
    fontSize: pt,
    color: INK,
    align: 'center',
    valign: 'middle',
    margin: [pts(inner), pts(inner), pts(pad.resultBottom), pts(0.42)],
  });

  if (hasBar) {
    const done = goal.done || 0;
    const barX = rx + inner;
    const barW = COL_W - 0.44 - 1.25;
    const barY = y + h - 0.27;
    slide.shape({ type: 'pill', x: barX, y: barY, w: barW, h: 0.09, fill: TRACK });
    const frac = Math.max(0, Math.min(1, done / goal.total));
    if (frac > 0) {
      slide.shape({
        type: 'pill',
        x: barX,
        y: barY,
        w: Math.max(0.09, barW * frac),
        h: 0.09,
        fill: status.fill,
      });
    }
    slide.text(`${done} of ${goal.total} tickets done`, {
      x: barX + barW + 0.1,
      y: barY - 0.09,
      w: 1.15,
      h: 0.27,
      fontSize: 8.5,
      color: MUTE,
      align: 'right',
      valign: 'middle',
    });
  }
}

function addFooter(slide, d) {
  const bits = [d.sprint.name];
  if (d.sprint.board_id) bits.push(`Board ${d.sprint.board_id}`);
  bits.push(`Source: Jira${d.generated ? `, ${d.generated}` : ''}`);
  slide.text(bits.join('  ·  '), {
    x: GRID_X,
    y: 6.92,
    w: 6.15,
    h: 0.3,
    fontSize: 8.5,
    color: MUTE,
    valign: 'middle',
  });
  const box = { x: SW - 0.4 - LOGO_W, y: SH - 0.78, w: LOGO_W, h: LOGO_W * LOGO_RATIO };
  if (d.logo_url) slide.image({ url: d.logo_url, ...box, alt: 'Workiva' });
  else {
    slide.text('workiva', {
      ...box,
      fontSize: 18,
      bold: true,
      color: STEEL,
      align: 'right',
      valign: 'middle',
    });
  }
}

// Builds the deck in memory: { deck, plan fields }. `data` must already pass validateData.
function buildDeck(d) {
  const base = d.jira_base || null;
  const level = d.anchor.level || 'L2';
  const deck = createDeck({ authorWidth: SW, fontFamily: FONT, idPrefix: 'sprint' });
  const slide = deck.addSlide({ label: `${d.team} sprint review`, background: CREAM });

  addLeftPanel(slide, d, base);
  const n = d.goals.length;
  const { rowH, top } = rowLayout(n);
  const { pt } = cardFontSize(d.goals, rowH, level, n === 4 ? 0.9 : 1);
  d.goals.forEach((g, i) => addGoalRow(slide, g, top + i * (rowH + ROW_GAP), rowH, level, pt));
  addFooter(slide, d);
  if (d.notes) slide.setNotes(d.notes);
  return deck;
}

function buildPlan(data, outDir) {
  const errors = validateData(data);
  if (errors.length) throw Object.assign(new Error('invalid data'), { errors });
  const deck = buildDeck(data);
  const { errors: lintErrors, warnings } = deck.lint();
  if (lintErrors.length) {
    throw Object.assign(new Error('the builder produced an invalid slide'), { errors: lintErrors });
  }
  const plan = deck.writeBatches(outDir, {
    title: `${data.team} sprint review`,
    extra: { warnings },
  });
  return plan;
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
    data = prepareData(readData(args.dataPath), args);
  } catch (err) {
    return fail([err.message]);
  }
  const errors = validateData(data);
  if (errors.length) {
    return fail(errors.concat('see references/slide_json.md; no batch was written'));
  }
  try {
    const plan = buildPlan(data, args.outDir);
    plan.warnings.forEach((w) => console.warn(`slides_requests: warning — ${w}`));
    console.log(`wrote ${plan.slideCount} batch file(s) and plan.json to ${args.outDir}`);
    plan.slides.forEach((s) =>
      console.log(`  ${s.batch}  ${s.objectId}  ${s.requests} requests, ${s.bytes} bytes`)
    );
  } catch (err) {
    fail([err.message, ...(err.errors || [])]);
  }
}

if (require.main === module) main();

module.exports = {
  STATUS,
  MAX_RESULT,
  fits,
  fitPt,
  browse,
  isHttpUrl,
  baseFromSelf,
  resolveJiraBase,
  prepareData,
  chipText,
  rowLayout,
  cardFontSize,
  validateData,
  parseArgs,
  readData,
  buildDeck,
  buildPlan,
};
