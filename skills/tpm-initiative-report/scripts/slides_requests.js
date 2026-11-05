// Builds the Google Slides requests for the TPMO initiative report from curated data
// (references/initiatives.json) plus live Jira data (`--data`, references/live_data_format.md).
// Usage: node scripts/slides_requests.js --data <live-data.json> --out-dir <dir> [--assets <urls.json>]
'use strict';

const fs = require('fs');
const path = require('path');
const { createDeck } = require('./slides_api.js');

const FONT = 'Roboto';
// Brand images are optional. Slides can only fetch an image from a public https URL, so the user
// supplies them as { "<file name>": "<https URL>" } (`--assets`); any name left out is skipped.
const ASSET_FILES = [
  'cover_light_1.png',
  'triangle-steel.png',
  'triangle-white.png',
  'section_blue.png',
  'section_orange.png',
  'section_purple.png',
  'section_green.png',
  'workiva-logo-steel.png',
  'workiva-logo-white.png',
];
const SW = 13.33,
  SH = 7.5;
const MX = 0.54;
const MY = 0.6;
const TITLE_H = 0.55;
const SAFE_BOTTOM = 6.71;
const LOGO_H = 0.42;
const LOGO_W = +(LOGO_H * (1697 / 743)).toFixed(3);
const LOGO_STD = { x: SW - LOGO_W - 0.35, y: SH - 0.6, w: LOGO_W, h: LOGO_H };
const CONTENT_Y = 1.41;

// Slides pads table cells by 0.1 in at the sides and 0.05 in above and below, and the API cannot
// change it. Both are in authored inches (the page scale is 0.75).
const CELL_PAD_X = 0.1 / 0.75;
const CELL_PAD_Y = 0.05 / 0.75;
const CELL_PAD = 2 * CELL_PAD_X;

// Detail slide geometry (shared by the layout and the font pre-computation)
const HEADER_Y = 0.26;
const HEADER_H = 0.88;
const BODY_Y = HEADER_Y + HEADER_H + 0.13;
const BODY_H = SAFE_BOTTOM - BODY_Y;
const LEFT_W = 5.4;
const RIGHT_X = MX + LEFT_W + 0.18;
const RIGHT_W = SW - RIGHT_X - MX;
const EPIC_HEADER_H = 0.36;
const EPIC_PILL_W = 1.5;
const EPIC_NAME_W = RIGHT_W - EPIC_PILL_W;

const C = {
  warmLight: 'FCF4E8',
  paper: 'FFFFFF',
  steel: '333333',
  darkMatter: '232323',
  zesty: '66CC66',
  blue: '0074E8',
  orange: 'FBAD17',
  purple: '8C4CBD',
  pillGrey: '999999', // not-started / open
  pillGreen: '3DAA6B', // done / closed / complete
  pillOrange: 'E8961A', // in progress / at risk
};

function textOn(bg) {
  const dark = ['0074E8', '8C4CBD', '333333', '232323', '0E0E0E', '3DAA6B', 'E8961A', '999999'];
  return dark.includes(bg.replace('#', '')) ? 'FFFFFF' : '333333';
}

// ── Status pill color logic ──
// Green = Done/Closed/Complete
// Orange = In Progress/At Risk/Scoping
// Grey = Open/Not Yet Started/New/Backlog
function pillColor(status) {
  const s = (status || '').toLowerCase();
  if (['done', 'closed', 'complete', 'completed'].some((k) => s.includes(k))) return C.pillGreen;
  if (['in progress', 'at risk', 'scoping', 'discovery'].some((k) => s.includes(k)))
    return C.pillOrange;
  return C.pillGrey; // open, not yet started, new, backlog, etc.
}

function coverMonthYear() {
  return new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' });
}
function calcTextHeight(text, fontSize, boxWidthIn) {
  const cpl = Math.floor(boxWidthIn * (72 / fontSize) * 1.55);
  const words = (text || '').split(' ');
  let lines = 1,
    len = 0;
  words.forEach((w) => {
    if (len + w.length + 1 > cpl) {
      lines++;
      len = w.length;
    } else {
      len += w.length + 1;
    }
  });
  return Math.max(0.4, lines * ((fontSize * 1.45) / 72) + 0.16);
}

// Sort epics: Done/Closed first, then In Progress, then Open/Not Yet Started/New
function epicSortOrder(status) {
  const s = (status || '').toLowerCase();
  if (['done', 'closed', 'complete', 'completed'].some((k) => s.includes(k))) return 0;
  if (['in progress', 'at risk', 'scoping', 'discovery'].some((k) => s.includes(k))) return 1;
  return 2;
}

// Binary search: find largest integer font size (between min and max) where
// text fits within availH at boxW. Returns that font size.
function fitFontSize(text, boxW, availH, minPt, maxPt) {
  let lo = minPt,
    hi = maxPt,
    best = minPt;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (calcTextHeight(text, mid, boxW) <= availH) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}
function clean(text) {
  if (!text) return '';
  return text
    .replace(/\{[^}]+\}/g, '')
    .replace(/h[1-4]\.\s*/g, '')
    .replace(/\[([^|\]]+)\|[^\]]+\]/g, '$1')
    .replace(/\[([^\]]+)\]/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\r\n/g, ' ')
    .replace(/\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
// Truncate to whole words only — no mid-word cuts, no ellipsis
function trimWords(text, maxChars) {
  const t = clean(text);
  if (t.length <= maxChars) return t;
  const sub = t.substring(0, maxChars);
  const lastSpace = sub.lastIndexOf(' ');
  return lastSpace > 20 ? sub.substring(0, lastSpace) : sub;
}

// ══════════════════════════════════════════════════════════════
// DATA
// Curated (groups, initiative keys, names, owners, overview, tableSummary):
//   references/initiatives.json — edit that file, not this script.
// Live Jira data (status, statusUpdate, epics): a JSON file passed as
//   `--data <file>`; shape documented in references/live_data_format.md.
// ══════════════════════════════════════════════════════════════
const CURATED_PATH = path.join(__dirname, '../references/initiatives.json');
const USAGE =
  'Usage: node scripts/slides_requests.js --data <live-data.json> --out-dir <dir> [--assets <urls.json>]';

function readJson(file, label) {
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

function isText(v) {
  return typeof v === 'string' && v.trim() !== '';
}

// Jira keys an initiative reads from: BYOF takes status + statusUpdate from
// PRG-165 and epics from TPMO-47; every other initiative uses its own key.
function detailsKeyOf(init) {
  return init.detailsKey || init.key;
}
function epicsKeyOf(init) {
  return init.epicsKey || init.key;
}

function validateCurated(curated) {
  const errors = [];
  const groups = curated && curated.groups;
  if (!Array.isArray(groups) || !groups.length) return ['"groups" must be a non-empty array'];
  const seen = new Set();
  groups.forEach((g, gi) => {
    ['name', 'subtitle', 'accentColor'].forEach((f) => {
      if (!isText(g[f])) errors.push(`groups[${gi}].${f} must be a non-empty string`);
    });
    if (!Array.isArray(g.initiatives) || !g.initiatives.length) {
      errors.push(`groups[${gi}].initiatives must be a non-empty array`);
      return;
    }
    g.initiatives.forEach((init, ii) => {
      const at = `groups[${gi}].initiatives[${ii}]${isText(init.key) ? ` (${init.key})` : ''}`;
      ['key', 'name', 'owner', 'tableSummary', 'overview'].forEach((f) => {
        if (!isText(init[f])) errors.push(`${at}.${f} must be a non-empty string`);
      });
      if (seen.has(init.key)) errors.push(`${at}: duplicate key`);
      seen.add(init.key);
    });
  });
  return errors;
}

function validateLiveData(live, curated) {
  const issues = live && live.issues;
  if (!issues || typeof issues !== 'object' || Array.isArray(issues))
    return ['"issues" must be an object keyed by Jira issue key'];
  const errors = [];
  curated.groups.forEach((g) =>
    g.initiatives.forEach((init) => {
      const dk = detailsKeyOf(init);
      const d = issues[dk];
      if (!d) errors.push(`issues["${dk}"] is missing (${init.name})`);
      else {
        if (!isText(d.status)) errors.push(`issues["${dk}"].status must be a non-empty string`);
        if (d.statusUpdate !== null && typeof d.statusUpdate !== 'string')
          errors.push(`issues["${dk}"].statusUpdate must be a string or null`);
      }
      const ek = epicsKeyOf(init);
      const e = issues[ek];
      if (!e) {
        if (ek !== dk) errors.push(`issues["${ek}"] is missing (${init.name} epics)`);
      } else if (!Array.isArray(e.epics)) {
        errors.push(`issues["${ek}"].epics must be an array`);
      } else {
        e.epics.forEach((epic, i) => {
          if (!epic || !isText(epic.name) || !isText(epic.status))
            errors.push(`issues["${ek}"].epics[${i}] needs non-empty "name" and "status"`);
        });
      }
    })
  );
  return errors;
}

function buildGroups(curated, live) {
  return curated.groups.map((g) => ({
    name: g.name,
    subtitle: g.subtitle,
    accentColor: g.accentColor,
    initiatives: g.initiatives.map((init) => {
      const details = live.issues[detailsKeyOf(init)];
      return {
        key: init.key,
        name: init.name,
        status: details.status,
        owner: init.owner,
        tableSummary: init.tableSummary,
        overview: init.overview,
        statusUpdate: details.statusUpdate,
        epics: live.issues[epicsKeyOf(init)].epics,
      };
    }),
  }));
}

// ── PRE-COMPUTE consistent font sizes ──
// Global: overview = 10pt, status = 10pt (constrained by most content-heavy slides)
const GLOBAL_OVERVIEW_FONT = 10;
const GLOBAL_STATUS_FONT = 10;

function longestEpicName(epics) {
  if (!epics || !epics.length) return 'Epic';
  return epics.reduce((longest, e) => {
    const name = (e && e.name) || '';
    return name.length > longest.length ? name : longest;
  }, '');
}

// Epic font: per-section minimum so slides within a section are consistent
function computeSectionEpicFont(group) {
  let minFont = 15;
  group.initiatives.forEach((init) => {
    const { rowH } = epicTableLayout(init.epics.length);
    const sampleName = longestEpicName(init.epics);
    const eFont = fitFontSize(sampleName, EPIC_NAME_W - CELL_PAD, rowH - 2 * CELL_PAD_Y, 7, 15);
    if (eFont < minFont) minFont = eFont;
  });
  return minFont;
}

// Row height for `lines` lines of `fontPt` text, including Slides' fixed cell padding.
function rowNeed(lines, fontPt) {
  return +((lines * fontPt * 1.2) / 72 + 2 * CELL_PAD_Y).toFixed(3);
}

// Rough line count: Roboto averages about half an em per character.
function linesFor(text, fontPt, widthIn) {
  const cpl = Math.max(1, Math.floor((widthIn * 72) / (fontPt * 0.52)));
  return String(text || '')
    .split('\n')
    .reduce((n, para) => n + Math.max(1, Math.ceil(para.length / cpl)), 0);
}

// Row height and font for the epics table on a detail slide; rows never drop below one line.
function epicTableLayout(count) {
  const gap = count > 14 ? 0.018 : count > 10 ? 0.03 : 0.05;
  const avail = BODY_H - EPIC_HEADER_H - gap * (count + 1);
  const rowH = Math.min(0.58, Math.max(0.24, avail / Math.max(1, count)));
  return { gap, rowH: +rowH.toFixed(3) };
}

// ── Rendering ──
// Sizes are authored on a 13.33 x 7.5 inch canvas; slides_api.js scales them onto the Slides page.

const BORDER = { color: C.warmLight, pt: 3 };
const assetUrl = (assets, file) => (assets && assets[file]) || null;

function addAsset(slide, assets, file, box, bleed = false) {
  const url = assetUrl(assets, file);
  if (url) slide.image({ url, ...box, alt: file.replace(/\.png$/, ''), bleed });
}

function addChrome(slide, assets) {
  slide.shape({ type: 'rect', x: 0, y: 0, w: SW, h: 0.18, fill: C.blue });
  addAsset(slide, assets, 'workiva-logo-steel.png', LOGO_STD);
}

// ── COVER ──
function buildCover(deck, assets) {
  const slide = deck.addSlide({ label: 'Cover', background: C.warmLight });
  addAsset(slide, assets, 'cover_light_1.png', { x: -0.01, y: -0.01, w: 13.35, h: 7.52 }, true);
  addAsset(slide, assets, 'triangle-steel.png', { x: 0.4, y: 0.25, w: 0.29, h: 0.24 });
  const CX = 0.82;
  const CLH = 1.0;
  const CLW = +(CLH * (1697 / 743)).toFixed(3);
  addAsset(slide, assets, 'workiva-logo-steel.png', { x: CX, y: 0.72, w: CLW, h: CLH });
  slide.text('TPMO Initiative Report', {
    x: CX,
    y: 2.1,
    w: 7.5,
    h: 0.72,
    fontSize: 38,
    bold: true,
    color: C.steel,
    valign: 'middle',
  });
  slide.text('2026 Active Initiatives — Program Status Overview', {
    x: CX,
    y: 3.1,
    w: 8.5,
    h: 0.45,
    fontSize: 16,
    color: C.steel,
  });
  slide.text(coverMonthYear(), { x: CX, y: 4.0, w: 5.0, h: 0.35, fontSize: 12, color: C.steel });
}

// ── SECTION SLIDE ──
function buildSection(deck, assets, { title, subtitle, accentColor }) {
  const slide = deck.addSlide({ label: `Section: ${title}`, background: accentColor });
  const isDark = ['0074E8', '8C4CBD', '333333', '232323'].includes(accentColor);
  addAsset(slide, assets, isDark ? 'triangle-white.png' : 'triangle-steel.png', {
    x: 0.4,
    y: 0.25,
    w: 0.29,
    h: 0.24,
  });
  const sectionFiles = {
    '0074E8': 'section_blue.png',
    FBAD17: 'section_orange.png',
    '8C4CBD': 'section_purple.png',
    '66CC66': 'section_green.png',
  };
  addAsset(
    slide,
    assets,
    sectionFiles[accentColor] || 'section_blue.png',
    { x: -0.01, y: -0.01, w: 13.35, h: 7.52 },
    true
  );
  const txt = textOn(accentColor);
  slide.text(title, {
    x: MX,
    y: 2.0,
    w: SW - MX * 2,
    h: 2.0,
    fontSize: 44,
    bold: true,
    color: txt,
    valign: 'middle',
  });
  if (subtitle)
    slide.text(subtitle, { x: MX, y: 4.1, w: SW - MX * 2, h: 0.5, fontSize: 18, color: txt });
  addAsset(slide, assets, isDark ? 'workiva-logo-white.png' : 'workiva-logo-steel.png', LOGO_STD);
}

// ── GROUPED SUMMARY TABLE ──
function buildGroupSummaryTable(deck, assets, warnings, { title, initiatives, accentColor }) {
  const slide = deck.addSlide({ label: `Summary: ${title}`, background: C.warmLight });
  addChrome(slide, assets);
  slide.shape({
    type: 'rect',
    x: MX,
    y: MY + 0.06,
    w: 0.06,
    h: TITLE_H - 0.12,
    fill: accentColor,
  });
  slide.text(title, {
    x: MX + 0.16,
    y: MY,
    w: SW - MX * 2,
    h: TITLE_H,
    fontSize: 28,
    bold: true,
    color: C.steel,
  });

  const colW = [3.5, 5.5, 1.55, 1.85];
  const headerH = 0.42;
  const availH = SAFE_BOTTOM - CONTENT_Y - headerH;
  const base = Math.min(0.58, Math.max(0.44, availH / initiatives.length));
  const bodyFont = 10;
  const rowH = [headerH];
  const rows = [
    ['Initiative', 'Summary', 'Status', 'Owner'].map((text) => ({
      text,
      bold: true,
      color: textOn(accentColor),
      fill: accentColor,
      fontSize: 11,
    })),
  ];
  initiatives.forEach((init) => {
    // tableSummary: pre-written concise summary for the table, falls back to trimmed summary
    const summary = init.tableSummary || trimWords(init.summary, 130);
    const pc = pillColor(init.status);
    const cells = [init.name, summary, init.status, init.owner || 'Unassigned'];
    rows.push(
      cells.map((text, ci) =>
        ci === 2
          ? { text, bold: true, color: textOn(pc), fill: pc, align: 'center', fontSize: 8 }
          : { text, color: C.steel }
      )
    );
    const lines = Math.max(
      linesFor(cells[0], bodyFont, colW[0] - CELL_PAD),
      linesFor(cells[1], bodyFont, colW[1] - CELL_PAD),
      linesFor(cells[3], bodyFont, colW[3] - CELL_PAD)
    );
    rowH.push(Math.max(base, rowNeed(lines, bodyFont)));
  });
  const total = rowH.reduce((a, b) => a + b, 0);
  if (CONTENT_Y + total > SAFE_BOTTOM + 0.05) {
    warnings.push(`the summary table for ${title} runs past the bottom margin`);
  }
  slide.table({
    x: MX,
    y: CONTENT_Y,
    colW,
    rowH,
    rows,
    fontSize: bodyFont,
    color: C.steel,
    fill: C.paper,
    border: BORDER,
  });
}

// ── DETAIL SLIDE ──
function buildInitiativeDetail(
  deck,
  assets,
  warnings,
  { name, key, status, owner, overview, statusUpdate, epics, accentColor, epicFontSize }
) {
  const slide = deck.addSlide({ label: `Detail: ${name}`, background: C.warmLight });
  addChrome(slide, assets);
  const ac = accentColor || C.blue;

  slide.shape({
    type: 'round',
    x: MX,
    y: HEADER_Y,
    w: SW - MX * 2,
    h: HEADER_H,
    fill: ac,
    radius: 0.12,
  });
  slide.text(name, {
    x: MX + 0.22,
    y: HEADER_Y,
    w: SW - MX - 3.9 - 0.1 - (MX + 0.22),
    h: HEADER_H,
    fontSize: 20,
    bold: true,
    color: textOn(ac),
    valign: 'middle',
  });
  const hpc = pillColor(status);
  const badge = { x: SW - MX - 2.6, y: HEADER_Y + 0.16, w: 1.9, h: 0.3 };
  slide.shape({ type: 'round', ...badge, fill: hpc, radius: 0.06 });
  slide.text(status, {
    ...badge,
    fontSize: 10,
    bold: true,
    color: textOn(hpc),
    align: 'center',
    valign: 'middle',
  });
  slide.text(`Owner: ${owner || 'Unassigned'}   |   ${key}`, {
    x: SW - MX - 3.9,
    y: HEADER_Y + 0.52,
    w: 3.7,
    h: 0.22,
    fontSize: 8.5,
    color: textOn(ac),
    align: 'right',
  });

  const gap = 0.12;
  const labelH = 0.28;

  // Measure overview + status text to distribute space proportionally
  const overviewText = clean(overview) || 'No overview available.';
  const statusText = clean(statusUpdate) || 'No Status Update in Jira.';
  const oRaw = calcTextHeight(overviewText, 12, LEFT_W - 0.36);
  const sRaw = calcTextHeight(statusText, 12, LEFT_W - 0.36);
  const totalLeft = BODY_H - gap;
  const ratio = oRaw / (oRaw + sRaw);
  let oCardH = Math.max(0.6, totalLeft * ratio);
  let sCardH = Math.max(0.6, totalLeft - oCardH);
  if (oCardH + sCardH + gap > BODY_H) {
    const scale = BODY_H / (oCardH + sCardH + gap);
    oCardH *= scale;
    sCardH *= scale;
  }

  const card = (y, h, label, labelColor, text, font) => {
    slide.shape({ type: 'round', x: MX, y, w: LEFT_W, h, fill: C.paper, radius: 0.1 });
    slide.text(label, {
      x: MX + 0.18,
      y: y + 0.1,
      w: LEFT_W - 0.36,
      h: labelH,
      fontSize: 9,
      bold: true,
      color: labelColor,
    });
    slide.text(text, {
      x: MX + 0.18,
      y: y + 0.1 + labelH,
      w: LEFT_W - 0.36,
      h: h - labelH - 0.3,
      fontSize: font,
      color: C.steel,
      valign: 'top',
    });
  };
  card(BODY_Y, oCardH, 'OVERVIEW', ac, overviewText, GLOBAL_OVERVIEW_FONT);
  card(BODY_Y + oCardH + gap, sCardH, 'STATUS UPDATE', C.blue, statusText, GLOBAL_STATUS_FONT);

  // Epics: Done > In Progress > Not Started
  const sortedEpics = [...epics].sort((a, b) => epicSortOrder(a.status) - epicSortOrder(b.status));
  const epicCount = epics.length;
  const epicFont = epicFontSize || 9;
  const header = { x: RIGHT_X, y: BODY_Y, w: RIGHT_W, h: EPIC_HEADER_H };
  slide.shape({ type: 'round', ...header, fill: C.orange, radius: 0.08 });
  slide.text(`EPICS  (${epicCount})`, {
    x: RIGHT_X + 0.14,
    y: BODY_Y,
    w: RIGHT_W - 0.28,
    h: EPIC_HEADER_H,
    fontSize: 11,
    bold: true,
    color: textOn(C.orange),
    valign: 'middle',
  });
  if (!epicCount) return;
  const { gap: epicGap, rowH } = epicTableLayout(epicCount);
  const rowHeights = sortedEpics.map((epic) =>
    Math.max(rowH, rowNeed(linesFor(epic.name, epicFont, EPIC_NAME_W - CELL_PAD), epicFont))
  );
  const tableY = BODY_Y + EPIC_HEADER_H + epicGap;
  if (tableY + rowHeights.reduce((a, b) => a + b, 0) > SAFE_BOTTOM + 0.05) {
    warnings.push(`the epics table for ${name} (${epicCount} epics) runs past the bottom margin`);
  }
  slide.table({
    x: RIGHT_X,
    y: tableY,
    colW: [EPIC_NAME_W, EPIC_PILL_W],
    rowH: rowHeights,
    rows: sortedEpics.map((epic) => {
      const pc = pillColor(epic.status);
      return [
        { text: epic.name, color: C.steel, fontSize: epicFont },
        {
          text: epic.status,
          bold: true,
          color: textOn(pc),
          fill: pc,
          align: 'center',
          fontSize: 7.5,
        },
      ];
    }),
    fontSize: epicFont,
    color: C.steel,
    fill: C.paper,
    border: BORDER,
  });
}

function validateAssets(assets) {
  if (!assets || typeof assets !== 'object' || Array.isArray(assets)) {
    return ['assets must be a JSON object of { "<file name>": "<https URL>" }'];
  }
  const errors = [];
  Object.entries(assets).forEach(([file, url]) => {
    if (!ASSET_FILES.includes(file)) {
      errors.push(`assets["${file}"] is not a known image (use: ${ASSET_FILES.join(', ')})`);
    }
    if (typeof url !== 'string' || !/^https:\/\/\S+$/.test(url)) {
      errors.push(`assets["${file}"] must be a public https URL`);
    }
  });
  return errors;
}

function deckTitle() {
  return `TPMO Initiative Report (${coverMonthYear()})`;
}

// Builds the deck in memory: { deck, warnings }. `groups` come from buildGroups().
function buildDeck(groups, assets = {}) {
  const deck = createDeck({ authorWidth: SW, fontFamily: FONT, idPrefix: 'report' });
  const warnings = [];
  buildCover(deck, assets);
  groups.forEach((g) =>
    buildGroupSummaryTable(deck, assets, warnings, {
      title: `${g.name} — ${g.subtitle}`,
      initiatives: g.initiatives,
      accentColor: g.accentColor,
    })
  );
  groups.forEach((g) => {
    const epicFontSize = computeSectionEpicFont(g);
    buildSection(deck, assets, {
      title: g.name,
      subtitle: g.subtitle,
      accentColor: g.accentColor,
    });
    g.initiatives.forEach((init) =>
      buildInitiativeDetail(deck, assets, warnings, {
        ...init,
        accentColor: g.accentColor,
        epicFontSize,
      })
    );
  });
  return { deck, warnings };
}

function writeBatches(groups, outDir, assets = {}) {
  const { deck, warnings: layoutWarnings } = buildDeck(groups, assets);
  const lint = deck.lint();
  if (lint.errors.length) {
    throw Object.assign(new Error('the builder produced an invalid deck'), { errors: lint.errors });
  }
  const warnings = [...layoutWarnings, ...lint.warnings];
  return deck.writeBatches(outDir, { title: deckTitle(), extra: { warnings } });
}

function parseArgs(argv) {
  const value = (flag) => {
    const i = argv.indexOf(flag);
    if (i === -1) return null;
    if (!argv[i + 1] || argv[i + 1].startsWith('--')) {
      throw new Error(`${flag} needs a value. ${USAGE}`);
    }
    return argv[i + 1];
  };
  const dataPath = value('--data');
  const outDir = value('--out-dir');
  const assetsPath = value('--assets');
  if (!dataPath) {
    throw new Error(
      `missing --data <file>. ${USAGE}\n` +
        'The builder reads live Jira data from a JSON file; see references/live_data_format.md for the shape.'
    );
  }
  if (!outDir) throw new Error(`missing --out-dir <dir>. ${USAGE}`);
  return { dataPath, outDir, assetsPath };
}

function loadGroups(dataPath) {
  const curated = readJson(CURATED_PATH, 'curated data');
  const curatedErrors = validateCurated(curated);
  if (curatedErrors.length)
    throw new Error(`references/initiatives.json is invalid:\n  ${curatedErrors.join('\n  ')}`);
  const live = readJson(dataPath, 'live data');
  const liveErrors = validateLiveData(live, curated);
  if (liveErrors.length)
    throw new Error(
      `live data ${dataPath} is invalid (see references/live_data_format.md):\n  ${liveErrors.join('\n  ')}`
    );
  return buildGroups(curated, live);
}

function loadAssets(assetsPath) {
  if (!assetsPath) return {};
  const assets = readJson(assetsPath, 'assets file');
  const errors = validateAssets(assets);
  if (errors.length)
    throw new Error(`assets file ${assetsPath} is invalid:\n  ${errors.join('\n  ')}`);
  return assets;
}

function main() {
  let result;
  try {
    const args = parseArgs(process.argv.slice(2));
    const groups = loadGroups(args.dataPath);
    const assets = loadAssets(args.assetsPath);
    groups.forEach((g) =>
      g.initiatives.forEach((init) => {
        if (!clean(init.statusUpdate))
          console.warn(
            `slides_requests: warning — ${init.key} has no Status Update in the live data`
          );
      })
    );
    if (!args.assetsPath) {
      console.warn('slides_requests: warning — no --assets file, so the deck has no logos or art');
    }
    result = writeBatches(groups, args.outDir, assets);
  } catch (err) {
    console.error(`slides_requests: ${[err.message, ...(err.errors || [])].join('\n  ')}`);
    process.exitCode = 1;
    return;
  }
  result.warnings.forEach((w) => console.warn(`slides_requests: warning — ${w}`));
  console.log(`wrote ${result.slideCount} batch files and plan.json`);
  result.slides.forEach((s) =>
    console.log(`  ${s.n}. ${s.label}  (${s.batch}, ${s.requests} requests, ${s.bytes} bytes)`)
  );
}

if (require.main === module) main();

module.exports = {
  ASSET_FILES,
  clean,
  trimWords,
  pillColor,
  epicSortOrder,
  fitFontSize,
  longestEpicName,
  computeSectionEpicFont,
  epicTableLayout,
  rowNeed,
  linesFor,
  textOn,
  coverMonthYear,
  calcTextHeight,
  readJson,
  validateCurated,
  validateLiveData,
  validateAssets,
  buildGroups,
  buildDeck,
  writeBatches,
  parseArgs,
  deckTitle,
  CURATED_PATH,
};
