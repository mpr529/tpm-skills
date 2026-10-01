const pptxgen = require('../references/vendor/pptxgenjs/pptxgen.cjs.js');
const fs = require('fs');

// ── PATH CONFIGURATION ──
// ASSETS_DIR: directory where Workiva brand assets live (logos, backgrounds, section slides).
//   Populated by running stage1_extract.py from the slide-deck-generator-beta skill.
//   Override via TPMO_ASSETS_DIR environment variable.
// OUTPUT_DIR: where the finished PPTX and PDF are written.
//   Override via TPMO_OUTPUT_DIR environment variable. Unset: claude.ai's
//   /mnt/user-data/outputs when it exists, else the current directory.
const path = require('path');
const ASSETS_DIR = process.env.TPMO_ASSETS_DIR || path.join(require('os').homedir(), 'assets');
const OUTPUT_DIR =
  process.env.TPMO_OUTPUT_DIR ||
  (() => {
    try {
      require('fs').accessSync('/mnt/user-data/outputs');
      return '/mnt/user-data/outputs';
    } catch {
      return '.';
    }
  })();

const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE';
pres.author = 'Workiva TPMO';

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

function assetIsReal(f, min) {
  const t = min || 10000;
  const p = `${ASSETS_DIR}/${f}`;
  return fs.existsSync(p) && fs.statSync(p).size >= t;
}
function addAssetImage(slide, file, opts, minSize) {
  if (!assetIsReal(file, minSize)) return;
  slide.addImage({ path: `${ASSETS_DIR}/${file}`, ...opts });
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

function addChrome(slide) {
  slide.addShape(pres.ShapeType.rect, {
    x: 0,
    y: 0,
    w: SW,
    h: 0.18,
    fill: { color: C.blue },
    line: { color: C.blue },
  });
  if (assetIsReal('workiva-logo-steel.png', 10000))
    slide.addImage({ path: `${ASSETS_DIR}/workiva-logo-steel.png`, ...LOGO_STD });
}
function addChromeWhite(slide) {
  if (assetIsReal('workiva-logo-white.png', 10000))
    slide.addImage({ path: `${ASSETS_DIR}/workiva-logo-white.png`, ...LOGO_STD });
}

// ── COVER ──
function buildCover(pptx) {
  const slide = pptx.addSlide();
  slide.background = { color: C.warmLight };
  addAssetImage(slide, 'cover_light_1.png', { x: -0.01, y: -0.01, w: 13.35, h: 7.52 });
  addAssetImage(slide, 'triangle-steel.png', { x: 0.4, y: 0.25, w: 0.29, h: 0.24 });
  const CX = 0.82,
    CLH = 1.0,
    CLW = +(CLH * (1697 / 743)).toFixed(3);
  if (assetIsReal('workiva-logo-steel.png'))
    slide.addImage({
      path: `${ASSETS_DIR}/workiva-logo-steel.png`,
      x: CX,
      y: 0.72,
      w: CLW,
      h: CLH,
    });
  slide.addText('TPMO Initiative Report', {
    x: CX,
    y: 2.1,
    w: 7.5,
    h: 0.72,
    fontFace: 'Adelle Sans',
    fontSize: 38,
    bold: true,
    color: C.steel,
    align: 'left',
    valign: 'middle',
  });
  slide.addText('2026 Active Initiatives — Program Status Overview', {
    x: CX,
    y: 3.1,
    w: 8.5,
    h: 0.45,
    fontFace: 'Adelle Sans',
    fontSize: 16,
    color: C.steel,
    align: 'left',
  });
  slide.addText(coverMonthYear(), {
    x: CX,
    y: 4.0,
    w: 5.0,
    h: 0.35,
    fontFace: 'Adelle Sans',
    fontSize: 12,
    color: C.steel,
    align: 'left',
  });
}

// ── SECTION SLIDE ──
function buildSection(pptx, { title, subtitle, accentColor }) {
  const slide = pptx.addSlide();
  slide.background = { color: accentColor };
  const isDark = ['0074E8', '8C4CBD', '333333', '232323'].includes(accentColor);
  const flagFile = isDark ? 'triangle-white.png' : 'triangle-steel.png';
  addAssetImage(slide, flagFile, { x: 0.4, y: 0.25, w: 0.29, h: 0.24 });
  const sectionFiles = {
    '0074E8': 'section_blue.png',
    FBAD17: 'section_orange.png',
    '8C4CBD': 'section_purple.png',
    '66CC66': 'section_green.png',
  };
  addAssetImage(slide, sectionFiles[accentColor] || 'section_blue.png', {
    x: -0.01,
    y: -0.01,
    w: 13.35,
    h: 7.52,
  });
  const txt = textOn(accentColor);
  slide.addText(title, {
    x: MX,
    y: 2.0,
    w: SW - MX * 2,
    h: 2.0,
    fontFace: 'Adelle Sans',
    fontSize: 44,
    bold: true,
    color: txt,
    align: 'left',
    valign: 'middle',
    wrap: true,
    zOrder: 5,
  });
  if (subtitle)
    slide.addText(subtitle, {
      x: MX,
      y: 4.1,
      w: SW - MX * 2,
      h: 0.5,
      fontFace: 'Adelle Sans',
      fontSize: 18,
      color: txt,
      align: 'left',
      zOrder: 5,
    });
  if (isDark) addChromeWhite(slide);
  else if (assetIsReal('workiva-logo-steel.png', 10000))
    slide.addImage({ path: `${ASSETS_DIR}/workiva-logo-steel.png`, ...LOGO_STD });
}

// ── GROUPED SUMMARY TABLE ──
function buildGroupSummaryTable(pptx, { title, initiatives, accentColor }) {
  const slide = pptx.addSlide();
  slide.background = { color: C.warmLight };
  addChrome(slide);

  slide.addShape(pptx.ShapeType.roundRect, {
    x: MX,
    y: MY + 0.06,
    w: 0.06,
    h: TITLE_H - 0.12,
    fill: { color: accentColor },
    line: { color: accentColor },
    rectRadius: 0.03,
  });
  slide.addText(title, {
    x: MX + 0.16,
    y: MY,
    w: SW - MX * 2,
    h: TITLE_H,
    fontFace: 'Adelle Sans',
    fontSize: 28,
    bold: true,
    color: C.steel,
    align: 'left',
  });

  const COL_GAP = 0.06,
    ROW_GAP = 0.06;
  const colWidths = [3.5, 5.5, 1.55, 1.85];
  const headers = ['Initiative', 'Summary', 'Status', 'Owner'];
  const headerH = 0.42;
  const availH = SAFE_BOTTOM - CONTENT_Y - headerH - ROW_GAP * initiatives.length;
  const cellH = Math.min(0.58, Math.max(0.44, availH / initiatives.length));

  headers.forEach((h, ci) => {
    const hx = MX + colWidths.slice(0, ci).reduce((a, w) => a + w + COL_GAP, 0);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: hx,
      y: CONTENT_Y,
      w: colWidths[ci],
      h: headerH,
      fill: { color: accentColor },
      line: { color: accentColor },
      rectRadius: 0.08,
    });
    slide.addText(h, {
      x: hx + 0.1,
      y: CONTENT_Y,
      w: colWidths[ci] - 0.2,
      h: headerH,
      fontFace: 'Adelle Sans',
      fontSize: 11,
      bold: true,
      color: textOn(accentColor),
      align: 'left',
      valign: 'middle',
    });
  });

  initiatives.forEach((init, ri) => {
    const ry = CONTENT_Y + headerH + ROW_GAP + ri * (cellH + ROW_GAP);
    // tableSummary: pre-written concise summary for the table, falls back to trimmed summary
    const tableText = init.tableSummary || trimWords(init.summary, 130);
    const rowData = [init.name, tableText, init.status, init.owner || 'Unassigned'];

    rowData.forEach((cell, ci) => {
      const cx = MX + colWidths.slice(0, ci).reduce((a, w) => a + w + COL_GAP, 0);
      slide.addShape(pptx.ShapeType.roundRect, {
        x: cx,
        y: ry,
        w: colWidths[ci],
        h: cellH,
        fill: { color: C.paper },
        line: { color: C.paper },
        rectRadius: 0.06,
      });
      if (ci === 2) {
        const pc = pillColor(cell);
        slide.addShape(pptx.ShapeType.roundRect, {
          x: cx + 0.08,
          y: ry + cellH / 2 - 0.13,
          w: colWidths[ci] - 0.16,
          h: 0.26,
          fill: { color: pc },
          line: { color: pc },
          rectRadius: 0.05,
        });
        slide.addText(cell, {
          x: cx + 0.08,
          y: ry + cellH / 2 - 0.13,
          w: colWidths[ci] - 0.16,
          h: 0.26,
          fontFace: 'Adelle Sans',
          fontSize: 8,
          bold: true,
          color: textOn(pc),
          align: 'center',
          valign: 'middle',
        });
      } else {
        slide.addText(cell, {
          x: cx + 0.1,
          y: ry,
          w: colWidths[ci] - 0.2,
          h: cellH,
          fontFace: 'Adelle Sans',
          fontSize: 10,
          color: C.steel,
          align: 'left',
          valign: 'middle',
          wrap: true,
        });
      }
    });
  });
}

// ── DETAIL SLIDE (Option B) ──
function buildInitiativeDetail(
  pptx,
  {
    name,
    key,
    status,
    owner,
    overview,
    statusUpdate,
    epics,
    accentColor,
    epicFontSize,
    overviewFontSize,
    statusFontSize,
  }
) {
  const slide = pptx.addSlide();
  slide.background = { color: C.warmLight };
  addChrome(slide);

  const ac = accentColor || C.blue;

  // Header band
  const headerY = 0.26,
    headerH = 0.88;
  slide.addShape(pptx.ShapeType.roundRect, {
    x: MX,
    y: headerY,
    w: SW - MX * 2,
    h: headerH,
    fill: { color: ac },
    line: { color: ac },
    rectRadius: 0.12,
  });
  slide.addText(name, {
    x: MX + 0.22,
    y: headerY,
    w: SW - MX * 2 - 3.8,
    h: headerH,
    fontFace: 'Adelle Sans',
    fontSize: 20,
    bold: true,
    color: textOn(ac),
    align: 'left',
    valign: 'middle',
    wrap: false,
  });
  // Status badge in header
  const hpc = pillColor(status);
  slide.addShape(pptx.ShapeType.roundRect, {
    x: SW - MX - 2.6,
    y: headerY + 0.16,
    w: 1.9,
    h: 0.3,
    fill: { color: hpc },
    line: { color: hpc },
    rectRadius: 0.06,
  });
  slide.addText(status, {
    x: SW - MX - 2.6,
    y: headerY + 0.16,
    w: 1.9,
    h: 0.3,
    fontFace: 'Adelle Sans',
    fontSize: 10,
    bold: true,
    color: textOn(hpc),
    align: 'center',
    valign: 'middle',
  });
  slide.addText(`Owner: ${owner || 'Unassigned'}   |   ${key}`, {
    x: SW - MX - 3.9,
    y: headerY + 0.52,
    w: 3.7,
    h: 0.22,
    fontFace: 'Adelle Sans',
    fontSize: 8.5,
    color: textOn(ac),
    align: 'right',
  });

  // Body
  const bodyY = headerY + headerH + 0.13;
  const bodyH = SAFE_BOTTOM - bodyY;
  const leftW = 5.4,
    gap = 0.12;
  const rightX = MX + leftW + 0.18;
  const rightW = SW - rightX - MX;
  const labelH = 0.28;

  // Measure overview + status text to distribute space proportionally
  const overviewText = clean(overview) || 'No overview available.';
  const statusText = clean(statusUpdate) || 'No Status Update in Jira.';
  const oH_raw = calcTextHeight(overviewText, 12, leftW - 0.36);
  const sH_raw = calcTextHeight(statusText, 12, leftW - 0.36);
  const totalLeft = bodyH - gap;
  const ratio = oH_raw / (oH_raw + sH_raw);
  let oCardH = Math.max(0.6, totalLeft * ratio);
  let sCardH = Math.max(0.6, totalLeft - oCardH);
  if (oCardH + sCardH + gap > bodyH) {
    const scale = bodyH / (oCardH + sCardH + gap);
    oCardH *= scale;
    sCardH *= scale;
  }

  // Overview card
  slide.addShape(pptx.ShapeType.roundRect, {
    x: MX,
    y: bodyY,
    w: leftW,
    h: oCardH,
    fill: { color: C.paper },
    line: { color: C.paper },
    rectRadius: 0.1,
  });
  slide.addText('OVERVIEW', {
    x: MX + 0.18,
    y: bodyY + 0.1,
    w: leftW - 0.36,
    h: labelH,
    fontFace: 'Adelle Sans',
    fontSize: 9,
    bold: true,
    color: ac,
  });
  const oAvailH = oCardH - labelH - 0.3;
  const overviewFont = overviewFontSize || 9;
  slide.addText(overviewText, {
    x: MX + 0.18,
    y: bodyY + 0.1 + labelH,
    w: leftW - 0.36,
    h: oAvailH,
    fontFace: 'Adelle Sans',
    fontSize: overviewFont,
    color: C.steel,
    align: 'left',
    valign: 'top',
    wrap: true,
  });

  // Status Update card
  const suY = bodyY + oCardH + gap;
  slide.addShape(pptx.ShapeType.roundRect, {
    x: MX,
    y: suY,
    w: leftW,
    h: sCardH,
    fill: { color: C.paper },
    line: { color: C.paper },
    rectRadius: 0.1,
  });
  slide.addText('STATUS UPDATE', {
    x: MX + 0.18,
    y: suY + 0.1,
    w: leftW - 0.36,
    h: labelH,
    fontFace: 'Adelle Sans',
    fontSize: 9,
    bold: true,
    color: C.blue,
  });
  const sAvailH = sCardH - labelH - 0.3;
  const statusFont = statusFontSize || 10;
  slide.addText(statusText, {
    x: MX + 0.18,
    y: suY + 0.1 + labelH,
    w: leftW - 0.36,
    h: sAvailH,
    fontFace: 'Adelle Sans',
    fontSize: statusFont,
    color: C.steel,
    align: 'left',
    valign: 'top',
    wrap: true,
  });

  // Sort epics: Done > In Progress > Not Started
  const sortedEpics = [...epics].sort((a, b) => epicSortOrder(a.status) - epicSortOrder(b.status));

  // Epics table — use section-level consistent font size passed in
  const epicHeaderH = 0.36;
  const epicCount = epics.length;
  const epicGap = epicCount > 14 ? 0.018 : epicCount > 10 ? 0.03 : 0.05;
  const availEpicH = bodyH - epicHeaderH - epicGap * (epicCount + 1);
  const epicRowH = Math.min(0.58, Math.max(0.24, availEpicH / epicCount));
  const epicFont = epicFontSize || 9;

  slide.addShape(pptx.ShapeType.roundRect, {
    x: rightX,
    y: bodyY,
    w: rightW,
    h: epicHeaderH,
    fill: { color: C.orange },
    line: { color: C.orange },
    rectRadius: 0.08,
  });
  slide.addText(`EPICS  (${epicCount})`, {
    x: rightX + 0.14,
    y: bodyY,
    w: rightW - 0.28,
    h: epicHeaderH,
    fontFace: 'Adelle Sans',
    fontSize: 11,
    bold: true,
    color: textOn(C.orange),
    align: 'left',
    valign: 'middle',
  });

  const pillW = 1.3;
  sortedEpics.forEach((epic, i) => {
    const ey = bodyY + epicHeaderH + epicGap + i * (epicRowH + epicGap);
    const pc = pillColor(epic.status);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: rightX,
      y: ey,
      w: rightW,
      h: epicRowH,
      fill: { color: C.paper },
      line: { color: C.paper },
      rectRadius: 0.07,
    });
    slide.addText(epic.name, {
      x: rightX + 0.12,
      y: ey,
      w: rightW - pillW - 0.28,
      h: epicRowH,
      fontFace: 'Adelle Sans',
      fontSize: epicFont,
      color: C.steel,
      align: 'left',
      valign: 'middle',
      wrap: true,
    });
    const pillY = ey + Math.max(0, epicRowH / 2 - 0.13);
    slide.addShape(pptx.ShapeType.roundRect, {
      x: rightX + rightW - pillW - 0.1,
      y: pillY,
      w: pillW,
      h: 0.26,
      fill: { color: pc },
      line: { color: pc },
      rectRadius: 0.05,
    });
    slide.addText(epic.status, {
      x: rightX + rightW - pillW - 0.1,
      y: pillY,
      w: pillW,
      h: 0.26,
      fontFace: 'Adelle Sans',
      fontSize: 7.5,
      bold: true,
      color: textOn(pc),
      align: 'center',
      valign: 'middle',
    });
  });
}

// ══════════════════════════════════════════════════════════════
// DATA
// Curated (groups, initiative keys, names, owners, overview, tableSummary):
//   references/initiatives.json — edit that file, not this script.
// Live Jira data (status, statusUpdate, epics): a JSON file passed as
//   `--data <file>`; shape documented in references/live_data_format.md.
// ══════════════════════════════════════════════════════════════
const CURATED_PATH = path.join(__dirname, '../references/initiatives.json');
const USAGE = 'Usage: node scripts/generate.js --data <live-data.json>';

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

function parseArgs(argv) {
  const i = argv.indexOf('--data');
  if (i === -1 || !argv[i + 1] || argv[i + 1].startsWith('--'))
    throw new Error(
      `missing --data <file>. ${USAGE}\n` +
        'Since skill version 2.2.0 the generator reads live Jira data from a JSON file instead of ' +
        'inline edits; see references/live_data_format.md for the shape.'
    );
  return { dataPath: argv[i + 1] };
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
  const SW2 = 13.33,
    SAFE_BOTTOM2 = 6.71,
    MX2 = 0.54;
  const headerY2 = 0.26,
    headerH2 = 0.88;
  const bodyY2 = headerY2 + headerH2 + 0.13,
    bodyH2 = SAFE_BOTTOM2 - bodyY2;
  const leftW2 = 5.4,
    rightX2 = MX2 + leftW2 + 0.18,
    rightW2 = SW2 - rightX2 - MX2;
  const epicHeaderH2 = 0.36;
  let minFont = 15;
  group.initiatives.forEach((init) => {
    const count = init.epics.length;
    const epicGap2 = count > 14 ? 0.018 : count > 10 ? 0.03 : 0.05;
    const availEpicH2 = bodyH2 - epicHeaderH2 - epicGap2 * (count + 1);
    const epicRowH2 = Math.min(0.58, Math.max(0.24, availEpicH2 / count));
    const epicNameColW2 = rightW2 - 1.3 - 0.28;
    const sampleName = longestEpicName(init.epics);
    const eFont = fitFontSize(sampleName, epicNameColW2, epicRowH2 - 0.06, 7, 15);
    if (eFont < minFont) minFont = eFont;
  });
  return minFont;
}

function main() {
  let groups;
  try {
    groups = loadGroups(parseArgs(process.argv.slice(2)).dataPath);
  } catch (err) {
    console.error(`generate: ${err.message}`);
    process.exitCode = 1;
    return;
  }
  groups.forEach((g) =>
    g.initiatives.forEach((init) => {
      if (!clean(init.statusUpdate))
        console.warn(`generate: warning — ${init.key} has no Status Update in the live data`);
    })
  );

  buildCover(pres);
  groups.forEach((g) =>
    buildGroupSummaryTable(pres, {
      title: g.name + ' — ' + g.subtitle,
      initiatives: g.initiatives,
      accentColor: g.accentColor,
    })
  );
  groups.forEach((g) => {
    const sectionEpicFont = computeSectionEpicFont(g);
    buildSection(pres, { title: g.name, subtitle: g.subtitle, accentColor: g.accentColor });
    g.initiatives.forEach((init) =>
      buildInitiativeDetail(pres, {
        ...init,
        summary: init.tableSummary,
        accentColor: g.accentColor,
        epicFontSize: sectionEpicFont,
        overviewFontSize: GLOBAL_OVERVIEW_FONT,
        statusFontSize: GLOBAL_STATUS_FONT,
      })
    );
  });

  pres
    .writeFile({ fileName: `${OUTPUT_DIR}/TPMO_Initiative_Report.pptx` })
    .then(() => console.log('✅ Done'))
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
}

if (require.main === module) main();

module.exports = {
  clean,
  trimWords,
  pillColor,
  epicSortOrder,
  fitFontSize,
  longestEpicName,
  computeSectionEpicFont,
  textOn,
  coverMonthYear,
  calcTextHeight,
  readJson,
  validateCurated,
  validateLiveData,
  buildGroups,
  parseArgs,
  CURATED_PATH,
};
