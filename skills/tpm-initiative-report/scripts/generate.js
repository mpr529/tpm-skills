const pptxgen = require('../references/vendor/pptxgenjs/pptxgen.cjs.js');
const fs = require('fs');

// ── PATH CONFIGURATION ──
// ASSETS_DIR: directory where Workiva brand assets live (logos, backgrounds, section slides).
//   Populated by running stage1_extract.py from the slide-deck-generator-beta skill.
//   Override via TPMO_ASSETS_DIR environment variable.
// OUTPUT_DIR: where the finished PPTX and PDF are written.
//   Override via TPMO_OUTPUT_DIR environment variable.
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
  const statusText =
    clean(statusUpdate) || 'Pending Jira refresh — update statusUpdate from customfield_24320.';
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
// DATA — committed snapshot; refresh statusUpdate + epics from Jira before publishing.
// `statusUpdate: null` renders "Pending Jira refresh" until Step 3 in SKILL.md is applied.
// Each initiative has:
//   summary      — used on DETAIL slide overview (concise paragraph)
//   tableSummary — used on GROUP SUMMARY table (single informative sentence)
//   overview     — alias for summary on detail slide (can differ from tableSummary)
// ══════════════════════════════════════════════════════════════
const groups = [
  {
    name: 'GRC',
    subtitle: 'Governance, Risk & Compliance',
    accentColor: '0074E8',
    initiatives: [
      {
        key: 'TPMO-161',
        name: 'GRC Core',
        status: 'In Progress',
        owner: 'Shannon Harder',
        tableSummary:
          'Foundational GRC platform enhancements covering audit readiness, controls testing, process documentation, and core architecture across CM and AM.',
        overview:
          'Foundational platform investment across GRC capabilities including audit readiness, controls testing, assurance workflows, flowchart tooling, and core architecture improvements for Controls Management and Audit Management.',
        statusUpdate: null,
        epics: [
          { name: 'Audit Readiness - Evidence Analyzer for Population (CM/AM)', status: 'Open' },
          { name: 'Assurance Testing (CM/AM)', status: 'Open' },
          { name: 'Audit Readiness (CM/AM)', status: 'Open' },
          { name: 'Review Testing - Quality Assurance Review (CM/AM)', status: 'Open' },
          { name: 'Flowchart Creator v2 (All)', status: 'Open' },
          { name: 'Walkthroughs - Video File Processing (CM/AM)', status: 'Open' },
          { name: 'Remediation (CM/AM)', status: 'Open' },
          { name: 'Insight / Oversight (All)', status: 'Open' },
          { name: 'Excel Testing Add-In (CM/AM)', status: 'Open' },
          { name: 'Standardized Project Methodology (CM/AM)', status: 'Open' },
          { name: 'Digital Auditor & Reviewer (CM/AM)', status: 'Open' },
          { name: 'Integrated Reporting & Analysis (CM/AM)', status: 'Open' },
          { name: 'Process Documentation (Narratives & Flowcharts)', status: 'Open' },
          { name: 'Rollforward', status: 'Open' },
          { name: 'Core Platform/Architecture', status: 'Open' },
          { name: 'Assessments (CM/AM)', status: 'Open' },
          { name: 'GRC Onboarding', status: 'Open' },
          { name: 'Business-Aligned Universe (CM/AM)', status: 'In Progress' },
        ],
      },
      {
        key: 'TPMO-205',
        name: 'GRC MCP',
        status: 'In Progress',
        owner: 'Shannon Harder',
        tableSummary:
          'Connects GRC data products to Claude via Model Context Protocol, enabling AI-powered GRC workflows for external customers and internal developers.',
        overview:
          'Connects GRC data products to Claude via Model Context Protocol (MCP), enabling AI-powered GRC workflows. Covers external MCP support, the MCP framework, agentic developer enablement, and GA production readiness.',
        statusUpdate: null,
        epics: [
          { name: 'External MCP Support', status: 'Not Yet Started' },
          { name: 'MCP-Framework', status: 'New' },
          { name: 'Agentic Developer Enablement (ADE) - MVP', status: 'New' },
          { name: 'MCP-Framework GA Production Readiness', status: 'New' },
        ],
      },
      {
        key: 'TPMO-192',
        name: 'Graph GRC',
        status: 'In Progress',
        owner: 'Shannon Harder',
        tableSummary:
          'Graph-based data architecture for GRC, improving relationship modeling and traversal across compliance and risk entities.',
        overview:
          'Graph-based data architecture initiative for GRC that enhances relationship modeling and traversal across GRC entities, enabling more complex compliance and risk workflows.',
        statusUpdate: null,
        epics: [{ name: 'Graph Maintenance', status: 'Open' }],
      },
      {
        key: 'TPMO-40',
        name: 'Next Gen Migration',
        status: 'In Progress',
        owner: 'Michelle Bernardon',
        tableSummary:
          'Guides customers through upgrading to the GRC Next Gen platform, targeting 8–10 customer migrations in 2026.',
        overview:
          'GRC Next Gen platform upgrade and customer migration initiative. Targets 8–10 customer upgrades in 2026 with dedicated migration tooling for audit templates, business hierarchy, and cohort management.',
        statusUpdate:
          'We had one customer successfully migrate to Next Gen! At-Risk Stable due to: 1) Short Cohort 1 Roll Forward window — most customers expect to RF by March 31. No customers have elected to upgrade yet. 11 customers are scheduling overview calls & 26 opt-outs. 2) CPX staffing concerns with managing upgrades and non-upgrade customer RF at the same time. Path to Green: 1) CPX creating plans to focus on 5 off-calendar customers for 2026 upgrades and 2) CPX escalating staffing concerns to CPX leadership in CPX Steerco for awareness.',
        epics: [
          { name: 'Migration Tooling: Audit Templates (Q2)', status: 'Open' },
          { name: 'Migration Tooling: Parent / Child Controls (Q4)', status: 'Open' },
          { name: 'Migration Tooling: Business Hierarchy (Q4)', status: 'Open' },
          { name: 'Migration tooling: Cohort 1 tools', status: 'Open' },
        ],
      },
      {
        key: 'TPMO-39',
        name: 'Risk Management',
        status: 'In Progress',
        owner: 'Roshan Mehta',
        tableSummary:
          "Expands Workiva's Risk Management product with new capabilities for enterprise risk assessment, scenario analysis, and disclosure generation.",
        overview:
          "Expands Workiva's Risk Management product with enterprise-grade capabilities including enhanced risk methodology, intelligent risk insights, risk owner engagement, scenario analysis, and disclosure generation. RME MM GA launched 3/31/2026.",
        statusUpdate:
          'RME MM Customer Implementation (GA) went live on 3/31/2026. Upcoming Target Deliveries: RMS UM Need to Sell — October 1. RMS UM Need to Implement — Jan 4, 2027. RMS UM Need to Sell is currently yellow. The team has been focused on finalizing the feature list. Planning for 10/1 to be finalized after sizing occurs the week of April 27.',
        epics: [
          { name: 'Risk Management Production Readiness', status: 'Open' },
          { name: 'Enhanced Risk Response', status: 'Open' },
          { name: 'Interviews', status: 'Open' },
          { name: 'Emerging Risk', status: 'Open' },
          { name: 'Location-Aligned Risk Register', status: 'Open' },
          { name: 'Enhanced Risk Methodology', status: 'Open' },
          { name: 'Intelligent Risk Insights', status: 'Open' },
          { name: 'Risk Owner Engagement', status: 'Open' },
          { name: 'Integrated Reporting & Analysis', status: 'Open' },
          { name: 'Risk Scenario Analyzer', status: 'Open' },
          { name: 'Risk Disclosure Generator', status: 'Open' },
        ],
      },
      {
        key: 'TPMO-38',
        name: 'Audit Management',
        status: 'In Progress',
        owner: 'Rebecca Banach',
        tableSummary:
          'Delivers Audit Management up-market capabilities including audit reporting, planning, intelligent tooling, and production readiness. Target sales availability 8/1/26.',
        overview:
          'Delivers Audit Management up-market capabilities including audit reporting, audit planning & resource management, tailored projects, and intelligent planning. Currently at-risk stable due to Controls Management up-market priority shift.',
        statusUpdate:
          'At Risk - Stable: While current Audit Management is stable, the shift in priority and focus on driving Controls Management Up Market does pose a risk of Audit Management Up Market slipping. Path to Green: Working with Engineering on AM UM Need to Sell items to identify risks to delivery timeline. Target Timeline: AME UM and AMS UM Sales Availability 8/1/26.',
        epics: [
          { name: 'Audit Reporting', status: 'Open' },
          { name: 'Audit Planning & Resource Management', status: 'Open' },
          { name: 'Tailored Projects', status: 'Open' },
          { name: 'Intelligent Planning', status: 'Open' },
          { name: 'Audit production readiness', status: 'Open' },
        ],
      },
      {
        key: 'TPMO-37',
        name: 'Controls Management',
        status: 'In Progress',
        owner: 'Lilli Newman',
        tableSummary:
          'Delivers Controls Management Standard (CM UM) with control self-testing, business context, and production readiness. Target sales availability 6/1/26.',
        overview:
          'Delivers the Controls Management Standard, enabling organizations to define, manage, and test controls within Workiva GRC. Includes control self-testing, business context for assessments, and production readiness. Target: CMS Up Market sales availability 6/1/26.',
        statusUpdate:
          'At Risk - Stable: Confirmed teams are aware of all asks and every item is documented within Monday. There are 3 items outside our 6/1 delivery date to sales. However, they are all to be completed in June, and as such, the risk is accepted. Path to Green: Working with Engineering to identify any ways to mitigate delayed delivery timelines.',
        epics: [
          { name: 'Control Self Testing', status: 'Open' },
          { name: 'Business Context (Assessments) CM UM Sell', status: 'Open' },
          { name: 'Controls Management Production Readiness', status: 'Open' },
        ],
      },
      {
        key: 'TPMO-41',
        name: 'Authorization 2.0 GRC',
        status: 'In Progress',
        owner: 'Brock Bell',
        tableSummary:
          'Delivers custom roles, single role per user, and policy-based access control (PBAC) for enterprise GRC permissioning. Q2 MVP at risk.',
        overview:
          'Delivers custom roles, single role per user, and policy-based access control (PBAC) for enterprise GRC. Currently at risk for Q2 MVP deadline due to parental leave and competing priorities. PBAC discovery is underway.',
        statusUpdate:
          'Status updated to "At Risk" because Custom Roles is at risk of missing the Q2 MVP deadline due to two engineers on parental leave and competing priorities (customer ask + MCPs). Timeline, resourcing options, and workstream acceleration were discussed on May 6th. PBAC (Policy-Based Access Control) discovery is underway. Path to Green: Completion of Softbank short-term fix and a Staff-level engineer returning from parental leave this month will provide additional headcount to accelerate Custom Roles.',
        epics: [
          { name: 'SBG Short-term Effort', status: 'In Progress' },
          { name: 'MCP Agentic Framework', status: 'In Progress' },
          { name: 'Custom Roles (capability)', status: 'In Progress' },
          { name: 'Policy based access controls (PBAC) (capability)', status: 'Not Yet Started' },
          { name: '[placeholder] custom roles unblocked', status: 'In Progress' },
        ],
      },
    ],
  },
  {
    name: 'Sustainability',
    subtitle: 'Sustainability & Regulatory Reporting',
    accentColor: '66CC66',
    initiatives: [
      {
        key: 'TPMO-80',
        name: 'Regulatory Compliance',
        status: 'In Progress',
        owner: 'Chad Conte',
        tableSummary:
          'Delivers 2026 regulatory content updates and new filing capabilities including Japan XBRL, Finland 2026, and auto-schedule of investments.',
        overview:
          'Delivers 2026 regulatory compliance capabilities including Japan XBRL (EDINET), Finland 2026 filing support, automated schedule of investments, and annual regulatory content updates to keep the platform current with global requirements.',
        statusUpdate: null,
        epics: [
          { name: 'Finland 2026', status: 'In Progress' },
          { name: 'Auto Schedule of Investments (Capability)', status: 'In Progress' },
          { name: '2026 Annual Regulatory Content Updates', status: 'In Progress' },
          { name: 'Japan XBRL (EDINET Annual & Semi-Annual Reporting)', status: 'In Progress' },
          { name: 'Netherlands iXBRL 2025', status: 'Done' },
        ],
      },
      {
        key: 'TPMO-36',
        name: 'Sustainability AI Report Generator',
        status: 'In Progress',
        owner: 'Jessie Knowles',
        tableSummary:
          'AI-powered sustainability report drafting for ESRS users, with Phase 1 EAP targeting November 2026 and a demo subset ready for Amplify.',
        overview:
          'Builds an AI-powered sustainability report generator supporting ESRS and future global frameworks. Phase 1 EAP (November 2026) covers document-first drafting, AI-accelerated onboarding, narrative authoring, and data integration for Simplified ESRS users.',
        statusUpdate:
          'Engineering kickoff is complete, and collaboration with Data Management and Docs has been initiated to identify cross-team requirements. The team aligned on a Phase 1 EAP scope that is more targeted than the original Feature Brief. The delivery target for the EAP is November, with a subset of functionality demonstrable by Amplify. Path to green: Cross-team collaboration is committed/planned, and Phase 1 EAP scope has been t-shirt sized and aligned to desired timelines.',
        epics: [
          { name: 'Sustainability Benchmarking', status: 'Not Yet Started' },
          { name: 'ASRS Intelligence', status: 'Not Yet Started' },
          { name: 'AI Accelerated Onboarding', status: 'In Progress' },
          {
            name: 'Intelligent Sustainability: AI Accelerated Narrative Authoring & Editing',
            status: 'In Progress',
          },
          { name: 'Data Integration, Report Setup & Configuration', status: 'In Progress' },
          { name: 'Disclosure Management', status: 'In Progress' },
          { name: 'Qualitative Data Management', status: 'In Progress' },
        ],
      },
      {
        key: 'TPMO-28',
        name: 'Multi-Entity Reporting',
        status: 'In Progress',
        owner: 'Ashley Guttormson',
        tableSummary:
          'Enables reporting across multiple legal entities with Entity 360, MEMO, FSA, and integrated workflow management. MEMO EAP targeting July 2026.',
        overview:
          'Enables multi-entity reporting with Entity 360 (in EAP), MEMO (EAP July), FSA (EAP Q4), and integrated workflow management. Architecture decision finalized; UX directional vision nearing completion before technical planning continues.',
        statusUpdate:
          'Initiative Update: A decision has been reached around the project architecture wherein one project equals a rollup of scoped entity reports. In addition, user experience leadership is nearing completion on the end-to-end directional vision for Multi-Entity Reporting. Path to Green: Once the directional vision has been solidified, technical planning will continue. Delivery Targets: E360 — In EAP; FSA — EAP Q4, GA TBD; MEMO — EAP July, GA TBD.',
        epics: [
          {
            name: 'Financial Statement Automation (fka Structured Data Hub)',
            status: 'In Progress',
          },
          { name: 'Projects Oversight', status: 'In Progress' },
          { name: 'Entity 360', status: 'In Progress' },
          { name: 'Integrated Workflow Management (Scale for MER)', status: 'In Progress' },
        ],
      },
    ],
  },
  {
    name: 'Platform & Infrastructure',
    subtitle: 'Reliability, Security & Scale',
    accentColor: 'FBAD17',
    initiatives: [
      {
        key: 'TPMO-44',
        name: 'Reliable and Seamless Experiences',
        status: 'In Progress',
        owner: 'Kevin Martinez',
        tableSummary:
          'TypeScript rewrite targeting <2s load times for Landing & Files and <6s for R&P, backed by SLO-based production readiness monitoring.',
        overview:
          "TypeScript rewrite targeting <2s load times for Landing & Files (60% improvement) and <6s for R&P (40% improvement). Drives adoption of Workiva's production readiness framework with SLO-based on-call alerting. Engineering is well-staffed.",
        statusUpdate:
          'Scope focused on TypeScript rewrite to hit <2s load times. Engineering is well-staffed.',
        epics: [
          { name: 'Reliable & Seamless Experiences (capability)', status: 'Not Yet Started' },
        ],
      },
      {
        key: 'TPMO-50',
        name: 'New Data Centers — Canada',
        status: 'In Progress',
        owner: 'Rick Maples',
        tableSummary:
          'Stands up Canadian data center infrastructure for data residency compliance, targeting July 1, 2026 go-live with deployment story completing early June.',
        overview:
          'Stands up new Workiva data center infrastructure in Canada to support data residency requirements. Deployment story forecasted to complete early June, providing buffer ahead of the July 1 go-live. Risk of missing date has been greatly reduced with CSRE resourcing added.',
        statusUpdate:
          'Addition of CSRE resourcing has greatly reduced any risk of missing the 7/1 go live date. We are currently forecasting the conclusion of the deployment story for early June, providing a substantial buffer for customer readiness testing ahead of the July 1 launch.',
        epics: [
          { name: 'Canada Rollout', status: 'Open' },
          { name: 'New Data Centers - Canada [Capability]', status: 'New' },
        ],
      },
      {
        key: 'TPMO-49',
        name: 'Observability Consolidation & Enhancement',
        status: 'In Progress',
        owner: 'Zach Cullen',
        tableSummary:
          'Datadog migration now 75% complete. SLO migration done, New Relic AWS/K8s integration turning off 5/15 to reduce ingest by 50%.',
        overview:
          'Consolidates observability tooling via Datadog migration (75% complete as of 5/8). SLO migration is 100% complete. Turning off AWS and Kubernetes data in New Relic on 5/15 to reduce monthly ingest by 50%. RUM instrumentation in progress for enhanced frontend observability.',
        statusUpdate:
          'Migration Portfolio Progress: 75% Complete (as of 5/8), 20% In Progress, 5% Still Needs Review. Recent Wins: The SLO migration is 100% complete, clearing Grafana and Mimir for teardown. The Datadog API Token Manager for service users is complete, securing existing credentials. Next: We will turn off AWS and Kubernetes integration data in New Relic on May 15, reducing monthly ingest by 50%. The Observability team is instrumenting RUM (Real User Monitoring) in the frontend. Risks: Actively working to de-risk loss of signal when turning off K8s and AWS integration data on 5/15/26.',
        epics: [
          {
            name: 'Datadog Transition - Observability Consolidation & Enhancement [Capability]',
            status: 'In Progress',
          },
        ],
      },
      {
        key: 'TPMO-51',
        name: 'Least Privilege for Infrastructure',
        status: 'In Progress',
        owner: 'Zach Cullen',
        tableSummary:
          'Implements least-privilege access across Workiva infrastructure. SRE InfEng role deployed; Super Admin AWS access moving behind break-glass on 5/13.',
        overview:
          "Implements least-privilege access controls across Workiva's infrastructure. SRE InfEng role deployed and in soft-rollout. First draft of Least Privilege Framework for Cloud Entitlements published. Super Admin AWS Production access moving to break-glass on 5/13, addressing the CapitalOne requirement.",
        statusUpdate:
          "Wins: The new SRE InfEng role is deployed and in use. We are in a soft-rollout period and refining the role. First draft of Least Privilege Framework for Cloud Entitlements published and in review. What's Next: Super Admin access in AWS will be removed from Production on 5/13 and placed behind break-glass procedures, addressing the CapitalOne requirement and our largest single source of access-based risk to the platform.",
        epics: [{ name: 'Least Privilege for Infrastructure [Capability]', status: 'In Progress' }],
      },
      {
        key: 'TPMO-48',
        name: 'Security Product Initiative',
        status: 'In Progress',
        owner: 'Jacob Moss',
        tableSummary:
          'IronCore BYOK migration underway (EOH1 2026 deadline); H2 plans incomplete. Includes HYOK, enhanced audit logs, and multi-IDP support.',
        overview:
          'Delivers BYOK enhancements via IronCore migration (EOH1 2026 deadline), enhanced audit logs, multi-IDP support, and HYOK capability. Several integrator teams are tracking behind H1 2026 but ahead of Baffle contract expiry. H2 plans still being finalized.',
        statusUpdate:
          'IronCore migration underway for all current Baffle integrators (Deadline: EOH1 2026) — several teams are tracking behind H1 2026, but still ahead of our Baffle contract expiry. H2 2026 plans are still incomplete. Path to Green: Achieving alignment with Admin Pillar on scope and resourcing of Audit Log improvements, securing roadmap support for all integrating teams for additional BYOK key lifecycle events, solidifying HYOK implementation plan.',
        epics: [
          { name: 'Core BYOK Enhancements (capability)', status: 'In Progress' },
          { name: 'Enhanced Audit Logs (capability)', status: 'In Progress' },
          { name: 'Multiple IDP support (capability)', status: 'Not Yet Started' },
          { name: 'HYOK (capability)', status: 'Not Yet Started' },
        ],
      },
    ],
  },
  {
    name: 'Product Experience',
    subtitle: 'Platform UX & Core Product',
    accentColor: '8C4CBD',
    initiatives: [
      {
        key: 'TPMO-43',
        name: 'Panels and Toolbars',
        status: 'In Progress',
        owner: 'Jenna Smith',
        tableSummary:
          'Modernizes platform toolbar into a Menu Bar and Quick Action Bar; transitions Dart to TypeScript/Unify; adds AI Command Palette. Executive alignment secured.',
        overview:
          'Modernizes the platform toolbar from a legacy ribbon into a Menu Bar and Quick Action Bar. Transitions WebSkin Dart to TypeScript/Unify, addressing ~34% of platform accessibility issues. Adds an AI-driven Command Palette. Executive alignment secured after live demo.',
        statusUpdate:
          'April 21, 2026: Recently secured executive alignment following a successful live demo of the new functional Menu Bar and responsive UI components. Engineering and UX are iterating on features such as the HTML5 color picker, active-state split buttons, and branch document experiences — all behind feature flags. A targeted user testing strategy is being prepared to validate the new interface.',
        epics: [{ name: 'Panels and Toolbars (Capability)', status: 'In Progress' }],
      },
      {
        key: 'PRG-165 / TPMO-47',
        name: 'Bring Your Own Font (BYOF)',
        status: 'In Progress',
        owner: 'Michael Liss',
        tableSummary:
          'Enables customers to upload licensed font files to Workiva, reducing $2.8M in projected 2026 font costs and eliminating InfoSec and Legal compliance gaps.',
        overview:
          'Enables customers to upload their own licensed font files to Workiva, eliminating ~$2.8M in projected 2026 font costs and addressing InfoSec/Legal compliance requirements. Three phases: (1) build end-to-end BYOF capability, (2) stop expense growth for new fonts, (3) migrate existing customers to reduce Monotype spend.',
        statusUpdate:
          'May 6, 2026: Recent wins include continued hardening of the Font Management System proxy across internal environments and outlining a migration plan with its associated legal, financial, and customer success risks. The Translations team is continuing its work to stand up the backend code for the UX implementation and deploy to Production environments behind a feature flag. Ops group is working to finalize the proposed migration plan with a timeline for optimized cost savings. SteerCo meeting will be held on 5/12, and the target date for an E2E test blitz with internal stakeholders is 6/5.',
        epics: [
          { name: 'BYOF (Capability)', status: 'In Progress' },
          { name: 'FMS Admin UX (Frontend Admin CRUD Operations)', status: 'In Progress' },
          { name: 'FMS (Phase 1.2.4) Replication (mgmnt of font logic)', status: 'Open' },
          { name: 'FMS (Phase 1.2.3) Font Component (X API)', status: 'In Progress' },
          { name: 'FMS (Phase 1.2.2) Storage Component', status: 'In Progress' },
          {
            name: 'Font 3.0 - M1: OTF->TTF conversion in font-management-system',
            status: 'Closed',
          },
          { name: 'FMS (Phase 1.1.2) Internal FMS Proxy to wFont', status: 'Closed' },
          { name: 'FMS (Phase 1.1.3) External FMS Proxy to wFont', status: 'Closed' },
          { name: 'FMS (Phase 1.1.4) All teams using Font Management Service', status: 'Closed' },
          { name: 'FMS (Phase 1.2.1) Preparation', status: 'Closed' },
          { name: 'Font Management Service 1.0', status: 'Closed' },
          { name: 'FMS (Milestone 1.1.1) Repo + AWS Resource Creation', status: 'Closed' },
        ],
      },
      {
        key: 'TPMO-35',
        name: 'Project Meridian',
        status: 'In Progress',
        owner: 'Oren Gaville',
        tableSummary:
          "Governs Workiva's shift to unified application data architecture using the GRC-built Evergreen service, supporting FSA and Unified Sustainability launches.",
        overview:
          "Internal cross-team program governing Workiva's shift from decentralized to unified application data architecture using the GRC-built Evergreen service. Post re-kickoff, currently defining cross-solution working standards and foundational architecture components to support Financial Statement Automation and Unified Sustainability.",
        statusUpdate:
          "After a successful re-kickoff, we're continuing to define our cross-solution working standards, which is critical to success. Current goals are finalizing some foundational components of the shared architecture to support Financial Statement Automation and Unified Sustainability launches.",
        epics: [
          {
            name: 'Financial statement automation: BE - Phase 2 - COA Extensibility + Versions',
            status: 'Open',
          },
          {
            name: 'Financial statement automation: BE - Phase 1 - COA Management',
            status: 'In Progress',
          },
          { name: 'SDH PoC Spike', status: 'New' },
          { name: 'Factrepo Sustainability PoC', status: 'New' },
          { name: 'Emission Factor Ingestion and Governance', status: 'In Progress' },
        ],
      },
    ],
  },
  {
    name: 'AI & Intelligence',
    subtitle: 'AI Platform & Intelligent Products',
    accentColor: '0074E8',
    initiatives: [
      {
        key: 'TPMO-30',
        name: 'AI Platform',
        status: 'In Progress',
        owner: 'Preston Scott-Hall',
        tableSummary:
          "Builds Workiva's AI platform foundation (Intelligent Orchestration), including Agentic Chat GA on May 1 and the agent factory for team deployments.",
        overview:
          "Builds Workiva's AI platform foundation via Intelligent Orchestration. Two parallel efforts: (1) migrating Workiva AI chat to the agent-service (Agentic Chat / Intelligent Companion 1.0 GA set for May 1) and (2) hardening the agent factory and enabling teams to deploy to higher environments.",
        statusUpdate:
          'The team is focused on two parallel efforts: migrating Workiva AI chat from the ml-llm-service to the agent-service on May 1, and hardening the agent factory and enabling teams to deploy to higher environments. Timeline Shift: Agentic Chat (Intelligent Companion 1.0) GA is now set for May 1 to align with Workiva AI terms updates. EAP remains an option prior to the GA date.',
        epics: [
          { name: 'No Token Limits', status: 'Not Yet Started' },
          { name: 'File Reference Model Parity', status: 'Not Yet Started' },
          { name: 'Frontier Models', status: 'Not Yet Started' },
          { name: 'Claude Agent SDK', status: 'Not Yet Started' },
          { name: 'Agent Platform', status: 'Not Yet Started' },
        ],
      },
      {
        key: 'TPMO-32',
        name: 'Intelligent Finance',
        status: 'In Progress',
        owner: 'Ashley Guttormson',
        tableSummary:
          'AI-powered finance capabilities including benchmarking insights, tie-out, and rollforward — all targeting July 2 EAP. XBRL Agents in PS evaluation.',
        overview:
          'Delivers AI-powered finance capabilities: Benchmarking Insights, Internal Tie-Out, and Rollforward — all targeting July 2 EAP. XBRL Agents are in PS evaluation. A UX vision for AI on the Workiva platform has been established and the Intelligence Pillar is delivering against it.',
        statusUpdate:
          'A UX vision for AI on the Workiva platform has been established and the Intelligence Pillar is working to deliver those platform capabilities. Benchmarking — Alignment reached between AMS and Search for data pipeline work; on track for July 2 deadline. Tie-Out — Completed UX Review with DocPlat; meeting next week to finalize July 2 EAP scope. Rollforward — Scope for July 2 EAP decided; Engineering engaged and creating markdown of rollforward process. Delivery Targets: Benchmarking EAP July 2. Internal Tie-Out EAP July 2. Rollforward EAP July 2. XBRL Agents — In PS evaluation, EAP TBD.',
        epics: [
          { name: 'Regulatory Analyzer (FASB)', status: 'Not Yet Started' },
          { name: 'Use AI to help expedite the Tie-Out Process', status: 'In Progress' },
          { name: '[Intelligent Finance][L3] Agentic Benchmarking', status: 'In Progress' },
          { name: 'Intelligent Finance - Rollforward', status: 'In Progress' },
          {
            name: 'XBRL Agents (Data Quality, Validation Analysis, & Automated Tagging)',
            status: 'In Progress',
          },
        ],
      },
    ],
  },
];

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

if (require.main === module) {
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
    .catch((err) => console.error(err));
}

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
};
