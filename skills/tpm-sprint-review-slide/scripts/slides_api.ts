// Layouts are authored on a 13.33 x 7.5 inch canvas. A Slides page created through Drive is
// 10 x 5.625 inches (16:9) and the API cannot resize it, so every position, size, and point
// value is scaled by the same factor (0.75). The picture is the same; point sizes are smaller.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const PAGE_W_EMU = 9144000;
export const PAGE_H_EMU = 5143500;
const EMU_PER_IN = 914400;
// Slides draws text inside a 0.1 in (sides) and 0.05 in (top, bottom) inset that the API cannot
// change, so each text box is grown by that inset to leave the authored text area unchanged.
export const INSET_X_EMU = 91440;
export const INSET_Y_EMU = 45720;
const OBJECT_ID = /^[a-zA-Z0-9_][a-zA-Z0-9_:-]{4,49}$/;
const EDGE_TOLERANCE_EMU = 25000;
const OVERLAP_TOLERANCE_EMU = 9000;

const ALIGN = { left: 'START', center: 'CENTER', right: 'END', justify: 'JUSTIFIED' } as const;
const VALIGN = { top: 'TOP', middle: 'MIDDLE', bottom: 'BOTTOM' } as const;
const FLAGS = ['bold', 'italic', 'underline'] as const;

export type Align = keyof typeof ALIGN;
export type Valign = keyof typeof VALIGN;

export interface RgbColor {
  red?: number;
  green?: number;
  blue?: number;
}
export interface Dimension {
  magnitude: number;
  unit: 'EMU' | 'PT';
}
interface SolidFill {
  solidFill: { color: { rgbColor: RgbColor } };
}
interface NotRendered {
  propertyState: 'NOT_RENDERED';
}
interface OpaqueColor {
  opaqueColor: { rgbColor: RgbColor };
}
export interface ElementProperties {
  pageObjectId: string;
  size: { width: Dimension; height: Dimension };
  transform: {
    scaleX: number;
    scaleY: number;
    translateX: number;
    translateY: number;
    unit: 'EMU';
  };
}
export interface TextRange {
  type: 'ALL' | 'FIXED_RANGE';
  startIndex?: number;
  endIndex?: number;
}
export interface CellLocation {
  rowIndex: number;
  columnIndex: number;
}
export interface TextStyle {
  fontFamily?: string;
  fontSize?: Dimension;
  foregroundColor?: OpaqueColor;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  link?: { url: string };
}
export interface ParagraphStyle {
  alignment?: (typeof ALIGN)[Align];
  lineSpacing?: number;
  spaceAbove?: Dimension;
  spaceBelow?: Dimension;
}
export interface ShapeProperties {
  shapeBackgroundFill?: SolidFill | NotRendered;
  outline?: NotRendered | { outlineFill: SolidFill; weight: Dimension };
  contentAlignment?: (typeof VALIGN)[Valign];
}

/** One Google Slides `batchUpdate` request: exactly one of these keys is set. */
export interface SlidesRequest {
  createSlide?: { objectId: string; slideLayoutReference: { predefinedLayout: string } };
  updatePageProperties?: {
    objectId: string;
    pageProperties: { pageBackgroundFill: SolidFill };
    fields: string;
  };
  createShape?: { objectId: string; shapeType: string; elementProperties?: ElementProperties };
  updateShapeProperties?: { objectId: string; shapeProperties: ShapeProperties; fields: string };
  createImage?: { objectId: string; url: string; elementProperties: ElementProperties };
  updatePageElementAltText?: { objectId: string; description: string };
  insertText?: { objectId: string; text: string; cellLocation?: CellLocation };
  updateTextStyle?: {
    objectId: string;
    textRange?: TextRange;
    cellLocation?: CellLocation;
    style: TextStyle;
    fields: string;
  };
  updateParagraphStyle?: {
    objectId: string;
    textRange?: TextRange;
    cellLocation?: CellLocation;
    style: ParagraphStyle;
    fields: string;
  };
  createTable?: {
    objectId: string;
    rows: number;
    columns: number;
    elementProperties: ElementProperties;
  };
  updateTableColumnProperties?: {
    objectId: string;
    columnIndices: number[];
    tableColumnProperties: { columnWidth: Dimension };
    fields: string;
  };
  updateTableRowProperties?: {
    objectId: string;
    rowIndices: number[];
    tableRowProperties: { minRowHeight: Dimension };
    fields: string;
  };
  updateTableBorderProperties?: {
    objectId: string;
    borderPosition: 'ALL';
    tableBorderProperties: { tableBorderFill: SolidFill; weight: Dimension; dashStyle: 'SOLID' };
    fields: string;
  };
  updateTableCellProperties?: {
    objectId: string;
    tableRange?: { location: CellLocation; rowSpan: number; columnSpan: number };
    tableCellProperties: {
      tableCellBackgroundFill: SolidFill;
      contentAlignment?: (typeof VALIGN)[Valign];
    };
    fields: string;
  };
}

interface ParagraphOptions {
  align?: Align;
  lineSpacingMultiple?: number;
  paraSpaceBefore?: number;
  paraSpaceAfter?: number;
}
export interface RunOptions extends ParagraphOptions {
  fontSize?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  breakLine?: boolean;
  hyperlink?: { url?: string };
}
export interface TextRun {
  text: string;
  options?: RunOptions;
}
export interface TextOptions extends ParagraphOptions {
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  valign?: Valign;
  /** Points: one number for every side, or `[left, right, bottom, top]`. */
  margin?: number | number[];
}
export interface ShapeOptions {
  type?: 'rect' | 'round' | 'pill' | 'triangle';
  x: number;
  y: number;
  w: number;
  h: number;
  fill?: string | null;
  line?: { type?: string; color?: string; width?: number } | null;
  radius?: number;
  bleed?: boolean;
}
export interface ImageOptions {
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
  alt?: string;
  bleed?: boolean;
}
export interface TableCell {
  text?: string;
  fill?: string;
  color?: string;
  bold?: boolean;
  fontSize?: number;
  align?: Align;
}
export interface TableOptions {
  x: number;
  y: number;
  colW: number[];
  rowH: number | number[];
  rows: TableCell[][];
  fontSize: number;
  color: string;
  fill: string;
  border: { color: string; pt: number };
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface SlideElement extends Box {
  id: string;
  kind: 'shape' | 'text' | 'image' | 'table';
  bleed?: boolean;
  /** For text, the grown box Slides draws; `x`/`y`/`w`/`h` are the authored text area. */
  box?: Box;
}

export interface Slide {
  id: string;
  label: string;
  requests: SlidesRequest[];
  elements: SlideElement[];
  notes: string | null;
  shape(options: ShapeOptions): string;
  text(content: string | TextRun[], options: TextOptions): string;
  image(options: ImageOptions): string;
  table(options: TableOptions): string;
  setNotes(text: string): void;
}

export interface PlanSlide {
  n: number;
  objectId: string;
  label: string;
  batch: string;
  requests: number;
  bytes: number;
  notes?: string;
}
export interface Plan {
  title: string | undefined;
  slideCount: number;
  pageEmu: { w: number; h: number };
  slides: PlanSlide[];
}

export interface DeckOptions {
  authorWidth: number;
  fontFamily: string;
  idPrefix?: string;
}
export interface Deck {
  slides: Slide[];
  addSlide(options?: { label?: string; background?: string }): Slide;
  emu(inches: number): number;
  ptScale: number;
  lint(): { errors: string[]; warnings: string[] };
  writeBatches<E extends object = Record<never, never>>(
    outDir: string,
    options?: { title?: string; extra?: E }
  ): Plan & E;
}

export function rgbColor(hex: string): RgbColor {
  const h = String(hex).replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`not a 6-digit hex color: ${hex}`);
  const out: RgbColor = {};
  (
    [
      ['red', 0],
      ['green', 2],
      ['blue', 4],
    ] as const
  ).forEach(([name, at]) => {
    const byte = parseInt(h.slice(at, at + 2), 16);
    if (byte) out[name] = Number((byte / 255).toPrecision(9));
  });
  return out;
}

const solidFill = (hex: string): SolidFill => ({
  solidFill: { color: { rgbColor: rgbColor(hex) } },
});
const textColor = (hex: string): OpaqueColor => ({ opaqueColor: { rgbColor: rgbColor(hex) } });
const pt = (magnitude: number): Dimension => ({
  magnitude: Math.round(magnitude * 100) / 100,
  unit: 'PT',
});
const emuSize = (w: number, h: number): ElementProperties['size'] => ({
  width: { magnitude: w, unit: 'EMU' },
  height: { magnitude: h, unit: 'EMU' },
});
const emuTransform = (x: number, y: number): ElementProperties['transform'] => ({
  scaleX: 1,
  scaleY: 1,
  translateX: x,
  translateY: y,
  unit: 'EMU',
});

// Slides cannot set a corner radius; it offers one 16.7% rounded rectangle. Pills use it too:
// the Google Slides MCP rejects FLOWCHART_TERMINATOR (the full capsule) as an invalid argument.
export function shapeTypeFor({
  type,
  w,
  h,
  radius,
}: {
  type: string;
  w: number;
  h: number;
  radius: number;
}): string {
  if (type === 'triangle') return 'TRIANGLE';
  if (type === 'pill') return 'ROUND_RECTANGLE';
  if (type === 'round') return radius / Math.min(w, h) < 0.06 ? 'RECTANGLE' : 'ROUND_RECTANGLE';
  return 'RECTANGLE';
}

function marginsOf(margin: number | number[] | undefined) {
  if (Array.isArray(margin)) {
    const [l = 0, r = 0, b = 0, t = 0] = margin;
    return { l, r, b, t };
  }
  const m = margin || 0;
  return { l: m, r: m, b: m, t: m };
}

interface Span {
  start: number;
  end: number;
  options: RunOptions;
}

function flattenRuns(content: string | TextRun[]): { text: string; spans: Span[] } {
  const runs =
    typeof content === 'string'
      ? [{ text: content, options: {} }]
      : content.map((r) => ({ text: r.text, options: r.options || {} }));
  let text = '';
  const spans: Span[] = [];
  runs.forEach((run, i) => {
    const start = text.length;
    text += run.text;
    spans.push({ start, end: text.length, options: run.options });
    if (run.options.breakLine && i < runs.length - 1) text += '\n';
  });
  return { text, spans };
}

function paragraphRanges(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let start = 0;
  text.split('\n').forEach((line) => {
    out.push({ start, end: start + line.length });
    start += line.length + 1;
  });
  return out;
}

export function resolveOutDir(outDir: unknown): string {
  if (typeof outDir !== 'string' || outDir.trim() === '' || outDir.indexOf('\0') !== -1) {
    throw new Error('--out-dir must be a non-empty directory path');
  }
  return resolve(outDir);
}

export function writeOutputFile({
  root,
  name,
  body,
}: {
  root: string;
  name: string;
  body: string;
}): void {
  if (name.indexOf('/') !== -1 || name.indexOf('\\') !== -1 || name.indexOf('..') !== -1) {
    throw new Error(`refusing to write unexpected file name: ${name}`);
  }
  const target = resolve(root, name);
  if (dirname(target) !== root) {
    throw new Error(`refusing to write outside the output directory: ${name}`);
  }
  writeFileSync(target, body);
}

function pickParagraphOptions(options: RunOptions): ParagraphOptions {
  const out: ParagraphOptions = {};
  if (options.align !== undefined) out.align = options.align;
  if (options.lineSpacingMultiple !== undefined) {
    out.lineSpacingMultiple = options.lineSpacingMultiple;
  }
  if (options.paraSpaceBefore !== undefined) out.paraSpaceBefore = options.paraSpaceBefore;
  if (options.paraSpaceAfter !== undefined) out.paraSpaceAfter = options.paraSpaceAfter;
  return out;
}

function paragraphStyle(opts: ParagraphOptions, ptKey: number) {
  const style: ParagraphStyle = {};
  const fields: string[] = [];
  if (opts.align && opts.align !== 'left') {
    style.alignment = ALIGN[opts.align];
    fields.push('alignment');
  }
  if (opts.lineSpacingMultiple) {
    style.lineSpacing = Math.round(opts.lineSpacingMultiple * 100);
    fields.push('lineSpacing');
  }
  if (opts.paraSpaceBefore) {
    style.spaceAbove = pt(opts.paraSpaceBefore * ptKey);
    fields.push('spaceAbove');
  }
  if (opts.paraSpaceAfter) {
    style.spaceBelow = pt(opts.paraSpaceAfter * ptKey);
    fields.push('spaceBelow');
  }
  return { style, fields };
}

const rectsOverlap = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w - OVERLAP_TOLERANCE_EMU &&
  b.x < a.x + a.w - OVERLAP_TOLERANCE_EMU &&
  a.y < b.y + b.h - OVERLAP_TOLERANCE_EMU &&
  b.y < a.y + a.h - OVERLAP_TOLERANCE_EMU;

export function createDeck({ authorWidth, fontFamily, idPrefix = 'slide' }: DeckOptions): Deck {
  const k = PAGE_W_EMU / authorWidth;
  const ptK = k / EMU_PER_IN;
  const emu = (inches: number): number => Math.round(inches * k);
  const slides: Slide[] = [];

  function addSlide({ label, background }: { label?: string; background?: string } = {}): Slide {
    const id = `${idPrefix}${String(slides.length + 1).padStart(2, '0')}`;
    const requests: SlidesRequest[] = [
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
    const elements: SlideElement[] = [];
    let n = 0;
    const nextId = () => `${id}-${String(++n).padStart(2, '0')}`;
    const place = ({
      x,
      y,
      w,
      h,
    }: {
      x: number;
      y: number;
      w: number;
      h: number;
    }): ElementProperties => ({
      pageObjectId: id,
      size: emuSize(w, h),
      transform: emuTransform(x, y),
    });

    const slide: Slide = {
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
            shapeType: shapeTypeFor({ type, w, h, radius }),
            elementProperties: place({ x: box.x, y: box.y, w: box.w, h: box.h }),
          },
        });
        const props: ShapeProperties = {};
        const fields: string[] = [];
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
            outlineFill: solidFill(String(line.color)),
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
            elementProperties: place({ x: box.x, y: box.y, w: box.w, h: box.h }),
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
          emitTextStyles({ requests, oid, text, spans, o, ptKey: ptK });
        }
        elements.push({ id: oid, kind: 'text', ...area, box });
        return oid;
      },

      image({ url, x, y, w, h, alt, bleed = false }) {
        const oid = nextId();
        const box = { x: emu(x), y: emu(y), w: emu(w), h: emu(h) };
        requests.push({
          createImage: {
            objectId: oid,
            url,
            elementProperties: place({ x: box.x, y: box.y, w: box.w, h: box.h }),
          },
        });
        if (alt) {
          requests.push({ updatePageElementAltText: { objectId: oid, description: alt } });
        }
        elements.push({ id: oid, kind: 'image', ...box, bleed });
        return oid;
      },

      table({ x, y, colW, rowH, rows, fontSize, color, fill, border }) {
        const oid = nextId();
        const heights = rows.map((_, i) => (Array.isArray(rowH) ? (rowH[i] ?? Number.NaN) : rowH));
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
            elementProperties: place({ x: box.x, y: box.y, w: box.w, h: box.h }),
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
        const byHeight = new Map<number, number[]>();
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
            const style: TextStyle = {
              fontFamily,
              fontSize: pt((cell.fontSize || fontSize) * ptK),
            };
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

  function emitTextStyles({
    requests,
    oid,
    text,
    spans,
    o,
    ptKey,
  }: {
    requests: SlidesRequest[];
    oid: string;
    text: string;
    spans: Span[];
    o: TextOptions;
    ptKey: number;
  }): void {
    const base = {
      fontSize: o.fontSize,
      bold: Boolean(o.bold),
      italic: Boolean(o.italic),
      underline: Boolean(o.underline),
      color: o.color,
    };
    const style: TextStyle = { fontFamily, fontSize: pt(base.fontSize * ptKey) };
    const fields = ['fontFamily', 'fontSize'];
    if (base.color) {
      style.foregroundColor = textColor(base.color);
      fields.push('foregroundColor');
    }
    for (const flag of FLAGS) {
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
      const over: TextStyle = {};
      const overFields: string[] = [];
      if (options.fontSize !== undefined && options.fontSize !== base.fontSize) {
        over.fontSize = pt(options.fontSize * ptKey);
        overFields.push('fontSize');
      }
      if (options.color !== undefined && options.color !== base.color) {
        over.foregroundColor = textColor(options.color);
        overFields.push('foregroundColor');
      }
      for (const flag of FLAGS) {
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

    const baseParagraph = paragraphStyle(o, ptKey);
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
      const own = paragraphStyle({ ...o, ...pickParagraphOptions(first.options) }, ptKey);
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

  function lint(): { errors: string[]; warnings: string[] } {
    const errors: string[] = [];
    const warnings: string[] = [];
    const seen = new Set<unknown>();
    slides.forEach((slide) => {
      slide.requests.forEach((req) => {
        const entries: [string, unknown][] = Object.entries(req);
        if (entries.length !== 1) errors.push(`${slide.id}: a request has more than one key`);
        const [name = '', value] = entries[0] ?? [];
        const body: Record<string, unknown> =
          typeof value === 'object' && value !== null
            ? Object.fromEntries(Object.entries(value))
            : {};
        const oid = body['objectId'];
        if (name.startsWith('create')) {
          if (!OBJECT_ID.test(String(oid))) errors.push(`${slide.id}: invalid objectId ${oid}`);
          if (seen.has(oid)) errors.push(`${slide.id}: duplicate objectId ${oid}`);
          seen.add(oid);
        }
        const fields = body['fields'];
        if (/fields$/i.test(Object.keys(body).join(',')) && /[()]/.test(String(fields || ''))) {
          errors.push(`${slide.id}: fields must not contain parentheses (${String(fields)})`);
        }
      });
      slide.elements.forEach((el) => {
        if (el.bleed) return;
        const probe = el.kind === 'text' && el.box ? el.box : el;
        const outside =
          probe.x < -EDGE_TOLERANCE_EMU ||
          probe.y < -EDGE_TOLERANCE_EMU ||
          probe.x + probe.w > PAGE_W_EMU + EDGE_TOLERANCE_EMU ||
          probe.y + probe.h > PAGE_H_EMU + EDGE_TOLERANCE_EMU;
        if (outside) errors.push(`${slide.id}: ${el.kind} ${el.id} runs off the page`);
      });
      const texts = slide.elements.filter((el) => el.kind === 'text' || el.kind === 'table');
      texts.forEach((a, i) => {
        for (const b of texts.slice(i + 1)) {
          if (rectsOverlap(a, b)) warnings.push(`${slide.id}: ${a.id} overlaps ${b.id}`);
        }
      });
    });
    return { errors, warnings };
  }

  function writeBatches<E extends object = Record<never, never>>(
    outDir: string,
    { title, extra = {} as E }: { title?: string; extra?: E } = {}
  ): Plan & E {
    const root = resolveOutDir(outDir);
    mkdirSync(root, { recursive: true });
    const plan: Plan & E = {
      title,
      slideCount: slides.length,
      pageEmu: { w: PAGE_W_EMU, h: PAGE_H_EMU },
      ...extra,
      slides: [],
    };
    slides.forEach((slide, i) => {
      const file = `batch-${String(i + 1).padStart(2, '0')}.json`;
      const body = JSON.stringify(slide.requests);
      writeOutputFile({ root, name: file, body });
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
    writeOutputFile({ root, name: 'plan.json', body: `${JSON.stringify(plan, null, 2)}\n` });
    return plan;
  }

  return { slides, addSlide, emu, ptScale: ptK, lint, writeBatches };
}
