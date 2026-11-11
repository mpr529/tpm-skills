// Turns a small drawing API into Google Slides batchUpdate requests, one batch file per slide.
// The agent sends each batch through the Google Slides MCP `update_presentation` tool unchanged.
// Every skill that builds a deck ships its own copy of this file; keep the copies identical.
//
// Layouts are authored on a 13.33 x 7.5 inch canvas. A Slides page created through Drive is
// 10 x 5.625 inches (16:9) and the API cannot resize it, so every position, size, and point
// value is scaled by the same factor (0.75). The picture is the same; point sizes are smaller.
'use strict';

const fs = require('fs');
const path = require('path');

const PAGE_W_EMU = 9144000;
const PAGE_H_EMU = 5143500;
const EMU_PER_IN = 914400;
// Slides draws text inside a 0.1 in (sides) and 0.05 in (top, bottom) inset that the API cannot
// change, so each text box is grown by that inset to leave the authored text area unchanged.
const INSET_X_EMU = 91440;
const INSET_Y_EMU = 45720;
const OBJECT_ID = /^[a-zA-Z0-9_][a-zA-Z0-9_:-]{4,49}$/;
const EDGE_TOLERANCE_EMU = 25000;
const OVERLAP_TOLERANCE_EMU = 9000;

const ALIGN = { left: 'START', center: 'CENTER', right: 'END', justify: 'JUSTIFIED' };
const VALIGN = { top: 'TOP', middle: 'MIDDLE', bottom: 'BOTTOM' };

function rgbColor(hex) {
  const h = String(hex).replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`not a 6-digit hex color: ${hex}`);
  const out = {};
  [
    ['red', 0],
    ['green', 2],
    ['blue', 4],
  ].forEach(([name, at]) => {
    const byte = parseInt(h.slice(at, at + 2), 16);
    if (byte) out[name] = Number((byte / 255).toPrecision(9));
  });
  return out;
}

const solidFill = (hex) => ({ solidFill: { color: { rgbColor: rgbColor(hex) } } });
const textColor = (hex) => ({ opaqueColor: { rgbColor: rgbColor(hex) } });
const pt = (magnitude) => ({ magnitude: Math.round(magnitude * 100) / 100, unit: 'PT' });
const emuSize = (w, h) => ({
  width: { magnitude: w, unit: 'EMU' },
  height: { magnitude: h, unit: 'EMU' },
});
const emuTransform = (x, y) => ({
  scaleX: 1,
  scaleY: 1,
  translateX: x,
  translateY: y,
  unit: 'EMU',
});

// Slides cannot set a corner radius; it offers one 16.7% rounded rectangle. Pills use it too:
// the Google Slides MCP rejects FLOWCHART_TERMINATOR (the full capsule) as an invalid argument.
function shapeTypeFor(type, w, h, radius) {
  if (type === 'triangle') return 'TRIANGLE';
  if (type === 'pill') return 'ROUND_RECTANGLE';
  if (type === 'round') return radius / Math.min(w, h) < 0.06 ? 'RECTANGLE' : 'ROUND_RECTANGLE';
  return 'RECTANGLE';
}

function marginsOf(margin) {
  if (Array.isArray(margin)) {
    const [l = 0, r = 0, b = 0, t = 0] = margin;
    return { l, r, b, t };
  }
  const m = margin || 0;
  return { l: m, r: m, b: m, t: m };
}

// Runs are { text, options }. A run with options.breakLine ends its paragraph.
function flattenRuns(content) {
  const runs =
    typeof content === 'string'
      ? [{ text: content, options: {} }]
      : content.map((r) => ({ text: r.text, options: r.options || {} }));
  let text = '';
  const spans = [];
  runs.forEach((run, i) => {
    const start = text.length;
    text += run.text;
    spans.push({ start, end: text.length, options: run.options });
    if (run.options.breakLine && i < runs.length - 1) text += '\n';
  });
  return { text, spans };
}

function paragraphRanges(text) {
  const out = [];
  let start = 0;
  text.split('\n').forEach((line) => {
    out.push({ start, end: start + line.length });
    start += line.length + 1;
  });
  return out;
}

// --out-dir is chosen by whoever runs the CLI (a work dir or $TPMO_OUTPUT_DIR), so it may live
// anywhere; what must not happen is a write outside it. Resolve it once, then write only files
// whose names the builder generates and whose resolved parent is exactly that directory.
function resolveOutDir(outDir) {
  if (typeof outDir !== 'string' || outDir.trim() === '' || outDir.indexOf('\0') !== -1) {
    throw new Error('--out-dir must be a non-empty directory path');
  }
  return path.resolve(outDir);
}

function writeOutputFile(root, name, body) {
  if (name.indexOf('/') !== -1 || name.indexOf('\\') !== -1 || name.indexOf('..') !== -1) {
    throw new Error(`refusing to write unexpected file name: ${name}`);
  }
  const target = path.resolve(root, name);
  if (path.dirname(target) !== root) {
    throw new Error(`refusing to write outside the output directory: ${name}`);
  }
  fs.writeFileSync(target, body);
}

function createDeck({ authorWidth, fontFamily, idPrefix = 'slide' }) {
  const k = PAGE_W_EMU / authorWidth;
  const ptK = k / EMU_PER_IN;
  const emu = (inches) => Math.round(inches * k);
  const slides = [];

  function addSlide({ label, background } = {}) {
    const id = `${idPrefix}${String(slides.length + 1).padStart(2, '0')}`;
    const requests = [
      { createSlide: { objectId: id, slideLayoutReference: { predefinedLayout: 'BLANK' } } },
    ];
    if (background) {
      requests.push({
        updatePageProperties: {
          objectId: id,
          pageProperties: { pageBackgroundFill: solidFill(background) },
          fields: 'pageBackgroundFill.solidFill.color',
        },
      });
    }
    const elements = [];
    let n = 0;
    const nextId = () => `${id}-${String(++n).padStart(2, '0')}`;
    const place = (x, y, w, h) => ({
      pageObjectId: id,
      size: emuSize(w, h),
      transform: emuTransform(x, y),
    });

    const slide = {
      id,
      label: label || id,
      requests,
      elements,
      notes: null,

      shape({ type = 'rect', x, y, w, h, fill, line, radius = 0, bleed = false }) {
        const oid = nextId();
        const box = { x: emu(x), y: emu(y), w: emu(w), h: emu(h) };
        requests.push({
          createShape: {
            objectId: oid,
            shapeType: shapeTypeFor(type, w, h, radius),
            elementProperties: place(box.x, box.y, box.w, box.h),
          },
        });
        const props = {};
        const fields = [];
        if (fill) {
          props.shapeBackgroundFill = solidFill(fill);
          fields.push('shapeBackgroundFill.solidFill.color');
        } else {
          props.shapeBackgroundFill = { propertyState: 'NOT_RENDERED' };
          fields.push('shapeBackgroundFill.propertyState');
        }
        if (!line || line.type === 'none' || line.color === fill) {
          props.outline = { propertyState: 'NOT_RENDERED' };
          fields.push('outline.propertyState');
        } else {
          props.outline = {
            outlineFill: solidFill(line.color),
            weight: pt((line.width || 1) * ptK),
          };
          fields.push('outline.outlineFill.solidFill.color', 'outline.weight');
        }
        requests.push({
          updateShapeProperties: {
            objectId: oid,
            shapeProperties: props,
            fields: fields.join(','),
          },
        });
        elements.push({ id: oid, kind: 'shape', ...box, bleed });
        return oid;
      },

      text(content, o) {
        const m = marginsOf(o.margin);
        const mIn = { l: m.l / 72, r: m.r / 72, b: m.b / 72, t: m.t / 72 };
        const area = {
          x: emu(o.x + mIn.l),
          y: emu(o.y + mIn.t),
          w: Math.max(1, emu(o.w - mIn.l - mIn.r)),
          h: Math.max(1, emu(o.h - mIn.t - mIn.b)),
        };
        const box = {
          x: area.x - INSET_X_EMU,
          y: area.y - INSET_Y_EMU,
          w: area.w + 2 * INSET_X_EMU,
          h: area.h + 2 * INSET_Y_EMU,
        };
        const oid = nextId();
        requests.push({
          createShape: {
            objectId: oid,
            shapeType: 'TEXT_BOX',
            elementProperties: place(box.x, box.y, box.w, box.h),
          },
        });
        const valign = VALIGN[o.valign || 'top'];
        if (valign !== 'TOP') {
          requests.push({
            updateShapeProperties: {
              objectId: oid,
              shapeProperties: { contentAlignment: valign },
              fields: 'contentAlignment',
            },
          });
        }
        const { text, spans } = flattenRuns(content);
        if (text) {
          requests.push({ insertText: { objectId: oid, text } });
          emitTextStyles(requests, oid, text, spans, o, ptK);
        }
        elements.push({ id: oid, kind: 'text', ...area, box });
        return oid;
      },

      image({ url, x, y, w, h, alt, bleed = false }) {
        const oid = nextId();
        const box = { x: emu(x), y: emu(y), w: emu(w), h: emu(h) };
        requests.push({
          createImage: { objectId: oid, url, elementProperties: place(box.x, box.y, box.w, box.h) },
        });
        if (alt) {
          requests.push({ updatePageElementAltText: { objectId: oid, description: alt } });
        }
        elements.push({ id: oid, kind: 'image', ...box, bleed });
        return oid;
      },

      table({ x, y, colW, rowH, rows, fontSize, color, fill, border }) {
        const oid = nextId();
        const heights = rows.map((_, i) => (Array.isArray(rowH) ? rowH[i] : rowH));
        const widthEmu = colW.map(emu);
        const heightEmu = heights.map(emu);
        const box = {
          x: emu(x),
          y: emu(y),
          w: widthEmu.reduce((a, b) => a + b, 0),
          h: heightEmu.reduce((a, b) => a + b, 0),
        };
        requests.push({
          createTable: {
            objectId: oid,
            rows: rows.length,
            columns: colW.length,
            elementProperties: place(box.x, box.y, box.w, box.h),
          },
        });
        widthEmu.forEach((w, c) => {
          requests.push({
            updateTableColumnProperties: {
              objectId: oid,
              columnIndices: [c],
              tableColumnProperties: { columnWidth: { magnitude: w, unit: 'EMU' } },
              fields: 'columnWidth',
            },
          });
        });
        const byHeight = new Map();
        heightEmu.forEach((h, r) => byHeight.set(h, [...(byHeight.get(h) || []), r]));
        byHeight.forEach((rowIndices, h) => {
          requests.push({
            updateTableRowProperties: {
              objectId: oid,
              rowIndices,
              tableRowProperties: { minRowHeight: { magnitude: h, unit: 'EMU' } },
              fields: 'minRowHeight',
            },
          });
        });
        requests.push({
          updateTableBorderProperties: {
            objectId: oid,
            borderPosition: 'ALL',
            tableBorderProperties: {
              tableBorderFill: solidFill(border.color),
              weight: pt(border.pt * ptK),
              dashStyle: 'SOLID',
            },
            fields: 'tableBorderFill.solidFill.color,weight,dashStyle',
          },
        });
        requests.push({
          updateTableCellProperties: {
            objectId: oid,
            tableCellProperties: {
              tableCellBackgroundFill: solidFill(fill),
              contentAlignment: 'MIDDLE',
            },
            fields: 'tableCellBackgroundFill.solidFill.color,contentAlignment',
          },
        });
        rows.forEach((row, r) =>
          row.forEach((cell, c) => {
            const cellLocation = { rowIndex: r, columnIndex: c };
            if (cell.fill && cell.fill !== fill) {
              requests.push({
                updateTableCellProperties: {
                  objectId: oid,
                  tableRange: { location: cellLocation, rowSpan: 1, columnSpan: 1 },
                  tableCellProperties: { tableCellBackgroundFill: solidFill(cell.fill) },
                  fields: 'tableCellBackgroundFill.solidFill.color',
                },
              });
            }
            if (!cell.text) return;
            requests.push({ insertText: { objectId: oid, cellLocation, text: cell.text } });
            const style = { fontFamily, fontSize: pt((cell.fontSize || fontSize) * ptK) };
            const fields = ['fontFamily', 'fontSize'];
            style.foregroundColor = textColor(cell.color || color);
            fields.push('foregroundColor');
            if (cell.bold) {
              style.bold = true;
              fields.push('bold');
            }
            requests.push({
              updateTextStyle: { objectId: oid, cellLocation, style, fields: fields.join(',') },
            });
            if (cell.align && cell.align !== 'left') {
              requests.push({
                updateParagraphStyle: {
                  objectId: oid,
                  cellLocation,
                  style: { alignment: ALIGN[cell.align] },
                  fields: 'alignment',
                },
              });
            }
          })
        );
        elements.push({ id: oid, kind: 'table', ...box });
        return oid;
      },

      setNotes(text) {
        slide.notes = text;
      },
    };
    slides.push(slide);
    return slide;
  }

  function emitTextStyles(requests, oid, text, spans, o, ptKey) {
    const base = {
      fontSize: o.fontSize,
      bold: Boolean(o.bold),
      italic: Boolean(o.italic),
      underline: Boolean(o.underline),
      color: o.color,
    };
    const style = { fontFamily, fontSize: pt(base.fontSize * ptKey) };
    const fields = ['fontFamily', 'fontSize'];
    if (base.color) {
      style.foregroundColor = textColor(base.color);
      fields.push('foregroundColor');
    }
    for (const flag of ['bold', 'italic', 'underline']) {
      if (base[flag]) {
        style[flag] = true;
        fields.push(flag);
      }
    }
    requests.push({
      updateTextStyle: {
        objectId: oid,
        textRange: { type: 'ALL' },
        style,
        fields: fields.join(','),
      },
    });

    spans.forEach(({ start, end, options }) => {
      if (end <= start) return;
      const over = {};
      const overFields = [];
      if (options.fontSize !== undefined && options.fontSize !== base.fontSize) {
        over.fontSize = pt(options.fontSize * ptKey);
        overFields.push('fontSize');
      }
      if (options.color !== undefined && options.color !== base.color) {
        over.foregroundColor = textColor(options.color);
        overFields.push('foregroundColor');
      }
      for (const flag of ['bold', 'italic', 'underline']) {
        if (options[flag] !== undefined && Boolean(options[flag]) !== base[flag]) {
          over[flag] = Boolean(options[flag]);
          overFields.push(flag);
        }
      }
      if (options.hyperlink && options.hyperlink.url) {
        over.link = { url: options.hyperlink.url };
        overFields.push('link');
      }
      if (!overFields.length) return;
      requests.push({
        updateTextStyle: {
          objectId: oid,
          textRange: { type: 'FIXED_RANGE', startIndex: start, endIndex: end },
          style: over,
          fields: overFields.join(','),
        },
      });
    });

    const para = (opts) => {
      const out = {};
      const f = [];
      if (opts.align && opts.align !== 'left') {
        out.alignment = ALIGN[opts.align];
        f.push('alignment');
      }
      if (opts.lineSpacingMultiple) {
        out.lineSpacing = Math.round(opts.lineSpacingMultiple * 100);
        f.push('lineSpacing');
      }
      if (opts.paraSpaceBefore) {
        out.spaceAbove = pt(opts.paraSpaceBefore * ptKey);
        f.push('spaceAbove');
      }
      if (opts.paraSpaceAfter) {
        out.spaceBelow = pt(opts.paraSpaceAfter * ptKey);
        f.push('spaceBelow');
      }
      return { style: out, fields: f };
    };
    const baseParagraph = para(o);
    if (baseParagraph.fields.length) {
      requests.push({
        updateParagraphStyle: {
          objectId: oid,
          textRange: { type: 'ALL' },
          style: baseParagraph.style,
          fields: baseParagraph.fields.join(','),
        },
      });
    }
    paragraphRanges(text).forEach((range) => {
      const first = spans.find((s) => s.start >= range.start && s.start <= range.end);
      if (!first) return;
      const own = para({ ...o, ...pickParagraphOptions(first.options) });
      const same = JSON.stringify(own) === JSON.stringify(baseParagraph);
      if (same) return;
      requests.push({
        updateParagraphStyle: {
          objectId: oid,
          textRange: {
            type: 'FIXED_RANGE',
            startIndex: range.start,
            endIndex: Math.max(range.end, range.start + 1),
          },
          style: own.style,
          fields: own.fields.join(','),
        },
      });
    });
  }

  function pickParagraphOptions(options) {
    const out = {};
    for (const key of ['align', 'lineSpacingMultiple', 'paraSpaceBefore', 'paraSpaceAfter']) {
      if (options[key] !== undefined) out[key] = options[key];
    }
    return out;
  }

  const rectsOverlap = (a, b) =>
    a.x < b.x + b.w - OVERLAP_TOLERANCE_EMU &&
    b.x < a.x + a.w - OVERLAP_TOLERANCE_EMU &&
    a.y < b.y + b.h - OVERLAP_TOLERANCE_EMU &&
    b.y < a.y + a.h - OVERLAP_TOLERANCE_EMU;

  // Problems a reviewer would otherwise find in thumbnails: bad ids, elements off the page, and
  // text areas that overlap. `errors` must be empty; `warnings` are for the delivery note.
  function lint() {
    const errors = [];
    const warnings = [];
    const seen = new Set();
    slides.forEach((slide) => {
      slide.requests.forEach((req) => {
        const [name] = Object.keys(req);
        if (Object.keys(req).length !== 1)
          errors.push(`${slide.id}: a request has more than one key`);
        const oid = req[name].objectId;
        if (name.startsWith('create')) {
          if (!OBJECT_ID.test(oid)) errors.push(`${slide.id}: invalid objectId ${oid}`);
          if (seen.has(oid)) errors.push(`${slide.id}: duplicate objectId ${oid}`);
          seen.add(oid);
        }
        if (
          /fields$/i.test(Object.keys(req[name]).join(',')) &&
          /[()]/.test(req[name].fields || '')
        ) {
          errors.push(`${slide.id}: fields must not contain parentheses (${req[name].fields})`);
        }
      });
      slide.elements.forEach((el) => {
        if (el.bleed) return;
        const probe = el.kind === 'text' ? el.box : el;
        const outside =
          probe.x < -EDGE_TOLERANCE_EMU ||
          probe.y < -EDGE_TOLERANCE_EMU ||
          probe.x + probe.w > PAGE_W_EMU + EDGE_TOLERANCE_EMU ||
          probe.y + probe.h > PAGE_H_EMU + EDGE_TOLERANCE_EMU;
        if (outside) errors.push(`${slide.id}: ${el.kind} ${el.id} runs off the page`);
      });
      const texts = slide.elements.filter((el) => el.kind === 'text' || el.kind === 'table');
      for (let i = 0; i < texts.length; i++) {
        for (let j = i + 1; j < texts.length; j++) {
          if (rectsOverlap(texts[i], texts[j])) {
            warnings.push(`${slide.id}: ${texts[i].id} overlaps ${texts[j].id}`);
          }
        }
      }
    });
    return { errors, warnings };
  }

  // Writes plan.json and one compact batch-NN.json (a bare requests array) per slide.
  function writeBatches(outDir, { title, extra = {} } = {}) {
    const root = resolveOutDir(outDir);
    fs.mkdirSync(root, { recursive: true });
    const plan = {
      title,
      slideCount: slides.length,
      pageEmu: { w: PAGE_W_EMU, h: PAGE_H_EMU },
      ...extra,
      slides: [],
    };
    slides.forEach((slide, i) => {
      const file = `batch-${String(i + 1).padStart(2, '0')}.json`;
      const body = JSON.stringify(slide.requests);
      writeOutputFile(root, file, body);
      plan.slides.push({
        n: i + 1,
        objectId: slide.id,
        label: slide.label,
        batch: file,
        requests: slide.requests.length,
        bytes: Buffer.byteLength(body),
        ...(slide.notes ? { notes: slide.notes } : {}),
      });
    });
    writeOutputFile(root, 'plan.json', `${JSON.stringify(plan, null, 2)}\n`);
    return plan;
  }

  return { slides, addSlide, emu, ptScale: ptK, lint, writeBatches };
}

module.exports = {
  PAGE_W_EMU,
  PAGE_H_EMU,
  INSET_X_EMU,
  INSET_Y_EMU,
  rgbColor,
  shapeTypeFor,
  createDeck,
  resolveOutDir,
  writeOutputFile,
};
