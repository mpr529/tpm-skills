// Builds the one-slide sprint review PPTX from slide.json.
// Schema: references/slide_json.md (sample: references/example_slide.json).
// Usage: node scripts/generate.js --data <slide.json> --out <sprint-review.pptx> [--jira-base <url>]
'use strict';

const fs = require('fs');
const path = require('path');

const USAGE =
  'Usage: node scripts/generate.js --data <slide.json> --out <sprint-review.pptx> [--jira-base <url>]';
const VENDOR_REL = 'references/vendor/pptxgenjs/pptxgen.cjs.js';
const LOGO = path.join(__dirname, '..', 'references', 'workiva_logo_steel.png');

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
  return base && key ? `${base.replace(/\/+$/, '')}/browse/${key}` : null;
}

// Where a Jira link comes from, in order: slide.json `jira_base`, `--jira-base`, then the
// JIRA_BASE_URL environment variable. No built-in default: with none of them set, keys stay
// plain text.
function resolveJiraBase(data, args = {}, env = process.env) {
  const pick = [data && data.jira_base, args.jiraBase, env[JIRA_BASE_ENV]].find(isText);
  return pick ? pick.trim() : null;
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
  if (d.jira_base !== undefined && d.jira_base !== null && !isHttpUrl(d.jira_base)) {
    errors.push('jira_base must be an http(s) URL, or omitted for plain issue keys');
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
  const out = { dataPath: null, outPath: 'sprint-review.pptx', jiraBase: null, errors: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--data' || arg === '--out' || arg === '--jira-base') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) {
        out.errors.push(`${arg} needs a value. ${USAGE}`);
        continue;
      }
      if (arg === '--data') out.dataPath = value;
      else if (arg === '--jira-base') out.jiraBase = value;
      else out.outPath = value;
    } else {
      out.errors.push(`unknown argument ${arg}. ${USAGE}`);
    }
  }
  if (!out.dataPath && out.errors.length === 0) out.errors.push(`--data is required. ${USAGE}`);
  if (!/\.pptx$/i.test(out.outPath)) out.errors.push('--out must end in .pptx');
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

// PNG width and height from the IHDR chunk, so the logo keeps its aspect ratio.
function pngSize(file) {
  const head = fs.readFileSync(file).subarray(0, 24);
  if (head.length < 24 || head.toString('latin1', 1, 4) !== 'PNG') {
    throw new Error(`${file} is not a PNG`);
  }
  return { w: head.readUInt32BE(16), h: head.readUInt32BE(20) };
}

// ── Rendering ──

function loadPptxGen() {
  try {
    return require('../references/vendor/pptxgenjs/pptxgen.cjs.js');
  } catch (err) {
    throw new Error(
      `the vendored PptxGenJS bundle is missing (${VENDOR_REL}); reinstall the skill. Do not npm install pptxgenjs or load it from a CDN.`,
      { cause: err }
    );
  }
}

function loadJSZip() {
  return require('../references/vendor/pptxgenjs/jszip.min.js');
}

// Text box with no inset. `margin` is [left, right, bottom, top] in points.
function textBox(slide, text, box, opts = {}) {
  slide.addText(text, {
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    fontFace: FONT,
    valign: 'middle',
    margin: 0,
    ...opts,
  });
}

function run(text, fontSize, color, opts = {}) {
  return { text, options: { fontSize, color, ...opts } };
}

// A hyperlink option only when there is a target; PptxGenJS would write an empty link otherwise.
function keyRun(text, fontSize, color, base, key, opts = {}) {
  const url = browse(base, key);
  if (!url) return run(text, fontSize, color, opts);
  return run(text, fontSize, color, { ...opts, underline: true, hyperlink: { url } });
}

function addLeftPanel(pres, slide, d, base) {
  slide.addShape(pres.ShapeType.roundRect, {
    x: -0.7,
    y: 0,
    w: PANEL_W + 0.7,
    h: SH,
    fill: { color: STEEL },
    line: { type: 'none' },
    rectRadius: 0.55,
  });
  const { sprint, anchor: a } = d;

  textBox(
    slide,
    [
      run(`SPRINT REVIEW  ·  ${d.team.toUpperCase()}`, 10.5, FOGGY, {
        bold: true,
        charSpacing: 1.2,
        breakLine: true,
      }),
      run(sprint.dates || sprint.name, 10.5, FOGGY),
    ],
    { x: TEXT_X, y: 0.5, w: TEXT_W, h: 0.5 },
    { valign: 'top' }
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
  textBox(slide, runs, { x: TEXT_X, y: 1.25, w: TEXT_W, h: 5.6 });
}

function addCard(pres, slide, x, y, h) {
  slide.addShape(pres.ShapeType.roundRect, {
    x,
    y,
    w: COL_W,
    h,
    fill: { color: WHITE },
    line: { type: 'none' },
    rectRadius: 0.22,
  });
}

// Inches to points, for text margins.
const pts = (inches) => inches * 72;

function addGoalRow(pres, slide, goal, y, h, level, pt) {
  const pad = cardPadding(goal, level);
  const inner = 0.22;

  addCard(pres, slide, GRID_X, y, h);
  textBox(
    slide,
    [run('Sprint Goal: ', pt, INK, { bold: true }), run(goal.goal, pt, INK)],
    { x: GRID_X, y, w: COL_W, h },
    { align: 'center', margin: [pts(inner), pts(inner), pts(0.22), pts(pad.goalTop)] }
  );
  if (level === 'L1' || level === 'team') {
    const chip = chipText(goal, level);
    textBox(
      slide,
      chip.label,
      { x: GRID_X + 0.2, y: y + 0.12, w: COL_W - 0.4, h: 0.26 },
      { fontSize: 9, bold: true, color: chip.color, valign: 'top' }
    );
  }

  const rx = GRID_X + COL_W + COL_GAP;
  addCard(pres, slide, rx, y, h);
  const status = STATUS[goal.status || 'partial'];
  const pillW = 0.24 + status.label.length * 0.075;
  const pill = { x: rx + 0.2, y: y + 0.14, w: pillW, h: 0.24 };
  slide.addShape(pres.ShapeType.roundRect, {
    ...pill,
    fill: { color: status.fill },
    line: { type: 'none' },
    rectRadius: 0.12,
  });
  textBox(slide, status.label.toUpperCase(), pill, {
    fontSize: 8,
    bold: true,
    color: status.color,
    align: 'center',
    charSpacing: 0.6,
  });

  const hasBar = Boolean(goal.total);
  textBox(
    slide,
    [run('Result: ', pt, INK, { bold: true }), run(goal.result, pt, INK)],
    { x: rx, y, w: COL_W, h },
    {
      align: 'center',
      margin: [pts(inner), pts(inner), pts(pad.resultBottom), pts(0.42)],
    }
  );

  if (hasBar) {
    const done = goal.done || 0;
    const barX = rx + inner;
    const barW = COL_W - 0.44 - 1.25;
    const barY = y + h - 0.27;
    slide.addShape(pres.ShapeType.roundRect, {
      x: barX,
      y: barY,
      w: barW,
      h: 0.09,
      fill: { color: TRACK },
      line: { type: 'none' },
      rectRadius: 0.045,
    });
    const frac = Math.max(0, Math.min(1, done / goal.total));
    if (frac > 0) {
      slide.addShape(pres.ShapeType.roundRect, {
        x: barX,
        y: barY,
        w: Math.max(0.09, barW * frac),
        h: 0.09,
        fill: { color: status.fill },
        line: { type: 'none' },
        rectRadius: 0.045,
      });
    }
    textBox(
      slide,
      `${done} of ${goal.total} tickets done`,
      { x: barX + barW + 0.1, y: barY - 0.09, w: 1.15, h: 0.27 },
      { fontSize: 8.5, color: MUTE, align: 'right' }
    );
  }
}

function buildSlide(d, PptxGen, options = {}) {
  const logo = options.logo === undefined ? LOGO : options.logo;
  const warnings = [];
  const base = d.jira_base || null;
  const level = d.anchor.level || 'L2';

  const pres = new PptxGen();
  pres.defineLayout({ name: 'SPRINT_REVIEW', width: SW, height: SH });
  pres.layout = 'SPRINT_REVIEW';
  pres.title = `${d.team} sprint review`;
  const slide = pres.addSlide();
  slide.background = { color: CREAM };

  addLeftPanel(pres, slide, d, base);

  const n = d.goals.length;
  const { rowH, top } = rowLayout(n);
  const { pt } = cardFontSize(d.goals, rowH, level, n === 4 ? 0.9 : 1);
  d.goals.forEach((g, i) =>
    addGoalRow(pres, slide, g, top + i * (rowH + ROW_GAP), rowH, level, pt)
  );

  const bits = [d.sprint.name];
  if (d.sprint.board_id) bits.push(`Board ${d.sprint.board_id}`);
  bits.push(`Source: Jira${d.generated ? `, ${d.generated}` : ''}`);
  textBox(
    slide,
    bits.join('  ·  '),
    { x: GRID_X, y: 6.92, w: 6.3, h: 0.3 },
    { fontSize: 8.5, color: MUTE }
  );

  if (logo && fs.existsSync(logo)) {
    const size = pngSize(logo);
    slide.addImage({
      path: logo,
      x: SW - 0.4 - LOGO_W,
      y: SH - 0.78,
      w: LOGO_W,
      h: (LOGO_W * size.h) / size.w,
      altText: 'Workiva',
    });
  } else {
    warnings.push(`logo not found at ${logo}; building without it`);
  }

  if (d.notes) slide.addNotes(d.notes);
  return { pres, warnings };
}

// PptxGenJS writes a paragraph-properties element for every run, so a paragraph of two runs
// carries two. The schema allows one, first in the paragraph; keep the first.
function dedupeParagraphProps(xml) {
  const pPr = /<a:pPr\b[^>]*?(?:\/>|>[\s\S]*?<\/a:pPr>)/g;
  return xml.replace(/<a:p>[\s\S]*?<\/a:p>/g, (para) => {
    let seen = false;
    return para.replace(pPr, (m) => {
      if (seen) return '';
      seen = true;
      return m;
    });
  });
}

// Google Slides ignores a link run's colour and uses the theme's hyperlink colour, so set the
// theme to the dark panel's link colour (links only appear there).
async function finalizePackage(buffer, linkHex, JSZip) {
  const zip = await JSZip.loadAsync(buffer);
  for (const name of Object.keys(zip.files)) {
    if (/^ppt\/slides\/slide\d+\.xml$/.test(name)) {
      zip.file(name, dedupeParagraphProps(await zip.file(name).async('string')));
    } else if (/^ppt\/theme\/theme\d+\.xml$/.test(name)) {
      const xml = (await zip.file(name).async('string'))
        .replace(/<a:hlink>[\s\S]*?<\/a:hlink>/, `<a:hlink><a:srgbClr val="${linkHex}"/></a:hlink>`)
        .replace(
          /<a:folHlink>[\s\S]*?<\/a:folHlink>/,
          `<a:folHlink><a:srgbClr val="${linkHex}"/></a:folHlink>`
        );
      zip.file(name, xml);
    }
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function writeSlide(data, outPath, PptxGen, options = {}) {
  const errors = validateData(data);
  if (errors.length) throw Object.assign(new Error('invalid data'), { errors });
  const { pres, warnings } = buildSlide(data, PptxGen, options);
  const raw = await pres.write({ outputType: 'nodebuffer' });
  const buffer = await finalizePackage(raw, WHITE, loadJSZip());
  // outPath is the CLI caller's own --out file (checked to end in .pptx); a relative path is
  // relative to the working directory, and realpath reports where the slide landed.
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, buffer);
  return { outPath: fs.realpathSync(outPath), warnings };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const fail = (lines) => {
    lines.forEach((l) => console.error(`generate: ${l}`));
    process.exitCode = 1;
  };
  if (args.errors.length) return fail(args.errors);
  let data;
  try {
    data = readData(args.dataPath);
  } catch (err) {
    return fail([err.message]);
  }
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const base = resolveJiraBase(data, args);
    if (base) data.jira_base = base;
  }
  const errors = validateData(data);
  if (errors.length) {
    return fail(errors.concat('see references/slide_json.md; no slide was written'));
  }
  let PptxGen;
  try {
    PptxGen = loadPptxGen();
  } catch (err) {
    return fail([err.message]);
  }
  try {
    const result = await writeSlide(data, args.outPath, PptxGen);
    result.warnings.forEach((w) => console.warn(`generate: warning — ${w}`));
    console.log(result.outPath);
  } catch (err) {
    fail([err.message]);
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
  resolveJiraBase,
  chipText,
  rowLayout,
  cardFontSize,
  validateData,
  parseArgs,
  readData,
  pngSize,
  buildSlide,
  dedupeParagraphProps,
  finalizePackage,
  writeSlide,
};
