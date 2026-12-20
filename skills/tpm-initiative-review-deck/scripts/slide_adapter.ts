import { C, FONT, type HeadsUp, KEY_LIST, LIST_NUMBER } from './review_model.ts';
import {
  type Align,
  type Deck,
  type Dimension,
  type ElementProperties,
  rgbColor,
  type RunOptions,
  type ShapeProperties,
  type Slide,
  type SlidesRequest,
  type TextOptions,
  type TextStyle,
  type Valign,
} from './slides_api.ts';

const PT_ROUNDING = 100;
const DEFAULT_TEXT_PT = 11;
const TODO_OUTLINE_PT = 1.25 * 0.75;
const WORDMARK_W = 1.6;
const WORDMARK_PT = 18;
const DEFAULT_TABLE_PT = 10.5;

/** Run options as the slide code writes them; the adapter maps them onto slides_api's. */
interface RunOpts extends RunOptions {
  bullet?: { indent: number };
  fontFace?: string;
}
export interface Run {
  text: string;
  options?: RunOpts;
}
interface SizedRun {
  text: string;
  options: RunOpts;
}
export type Content = string | Run[];
interface Fill {
  color: string;
}
export interface CellOpts extends RunOpts {
  fill?: Fill;
}
export interface Cell {
  text: Content;
  options?: CellOpts;
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface TextOpts extends Box {
  fontFace?: string;
  fontSize?: number;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  align?: Align;
  valign?: Valign;
  margin?: number;
  charSpacing?: number;
  shape?: 'roundRect';
  rectRadius?: number;
  fill?: Fill;
  todo?: { dash?: boolean };
}
interface ShapeOpts extends Box {
  rectRadius?: number;
  fill?: Fill;
  line?: { color: string; width?: number; dashType?: string };
}
interface ImageOpts extends Box {
  flag?: boolean;
}
interface TableOpts extends Box {
  colW: number[];
  rowH: number | number[];
  border: { type: string; pt: number; color: string };
  fill: Fill;
  valign?: string;
}
export interface SlideApi {
  addShape(type: 'rect' | 'roundRect', o: ShapeOpts): void;
  addText(content: Content, o0: TextOpts): void;
  addImage(o: ImageOpts): void;
  addTable(rows: Cell[][], o: TableOpts): void;
}

type SolidFill = NonNullable<
  NonNullable<
    SlidesRequest['updateTableCellProperties']
  >['tableCellProperties']['tableCellBackgroundFill']
>;
/** slides_api's shape properties plus the dashed outline this deck draws. */
type ReviewShapeProperties = Omit<ShapeProperties, 'outline'> & {
  outline?:
    | ShapeProperties['outline']
    | { dashStyle: 'DASH' }
    | { outlineFill: SolidFill; weight: Dimension; dashStyle: 'DASH' };
};
type ReviewRequest = Omit<SlidesRequest, 'updateShapeProperties'> & {
  updateShapeProperties?: {
    objectId: string;
    shapeProperties: ReviewShapeProperties;
    fields: string;
  };
};
/** Open Heads Up risks by id, to link the ids a theme or reason names. */
export function risksById(headsUp: HeadsUp | null): Record<string, { link?: string }> {
  return Object.fromEntries((headsUp?.open_risks || []).map((r) => [String(r.id), r]));
}

const requestsOf = (slide: Slide): ReviewRequest[] => slide.requests as ReviewRequest[];

/** A value `validate` has already guaranteed; throws, naming it, if that ever stops holding. */
export function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`${what} is missing`);
  return value;
}

/** The createShape request slides_api wrote for `objectId`, to change in place. */
function createdShape(slide: Slide, objectId: string) {
  const create = slide.requests.find(
    (r) => r.createShape && r.createShape.objectId === objectId
  )?.createShape;
  if (!create?.elementProperties) throw new Error(`no shape ${objectId} on ${slide.id}`);
  return create as typeof create & { elementProperties: ElementProperties };
}

const fillOf = (hex: string): SolidFill => ({ solidFill: { color: { rgbColor: rgbColor(hex) } } });
const ptOf = (magnitude: number): Dimension => ({
  magnitude: Math.round(magnitude * PT_ROUNDING) / PT_ROUNDING,
  unit: 'PT',
});

export function linkRuns({
  runs,
  jiraBase,
  known = new Set(),
}: {
  runs: Run[];
  jiraBase: string | null | undefined;
  known?: Set<string>;
}): Run[] {
  if (!jiraBase) return runs;
  const out: Run[] = [];
  runs.forEach((run) => {
    const text = run.text || '';
    const pieces: { text: string; url?: string }[] = [];
    let last = 0;
    for (const m of text.matchAll(KEY_LIST)) {
      if (m.index > last) pieces.push({ text: text.slice(last, m.index) });
      let pos = 0;
      let first: string | null = null;
      for (const n of m[0].matchAll(LIST_NUMBER)) {
        if (first === null) first = n[2] ?? '';
        else if (!known.has(`TPMO-${n[2]}`)) break;
        if (n.index > pos) pieces.push({ text: m[0].slice(pos, n.index) });
        pieces.push({ text: n[0], url: `${jiraBase}/browse/TPMO-${n[2]}` });
        pos = n.index + n[0].length;
      }
      if (pos < m[0].length) pieces.push({ text: m[0].slice(pos) });
      last = m.index + m[0].length;
    }
    if (!pieces.length) {
      out.push(run);
      return;
    }
    if (last < text.length) pieces.push({ text: text.slice(last) });
    const { breakLine, ...rest } = run.options || {};
    pieces.forEach((piece, i) => {
      const options: RunOpts = { ...rest };
      if (piece.url) options.hyperlink = { url: piece.url };
      if (breakLine && i === pieces.length - 1) options.breakLine = breakLine;
      out.push({ text: piece.text, options });
    });
  });
  return out;
}

export function slideAdapter({
  deck,
  jiraBase,
  known = new Set(),
}: {
  deck: Deck;
  jiraBase: string | null;
  known?: Set<string>;
}) {
  const asRuns = (content: Content): SizedRun[] =>
    typeof content === 'string'
      ? [{ text: content, options: {} }]
      : content.map((r) => ({ text: r.text, options: { ...(r.options || {}) } }));
  // Slides has no list bullets through this API: a bulleted run starts with a bullet mark.
  const withBullets = (content: Content): SizedRun[] =>
    asRuns(content).map((r) => {
      const { bullet, fontFace, ...options } = r.options;
      void fontFace;
      return { text: bullet ? `• ${r.text}` : r.text, options };
    });
  const dashed = (slide: Slide, oid: string) =>
    requestsOf(slide).push({
      updateShapeProperties: {
        objectId: oid,
        shapeProperties: { outline: { dashStyle: 'DASH' } },
        fields: 'outline.dashStyle',
      },
    });

  return {
    addSlide(label: string): SlideApi {
      const slide = deck.addSlide({ label, background: C.background });
      let tableCount = 0;
      const api: SlideApi = {
        addShape(type, o) {
          const oid = slide.shape({
            type: type === 'roundRect' ? 'round' : 'rect',
            x: o.x,
            y: o.y,
            w: o.w,
            h: o.h,
            radius: o.rectRadius || 0,
            fill: o.fill && o.fill.color,
            line: o.line && { color: o.line.color, width: o.line.width },
          });
          if (o.line && o.line.dashType === 'dash') dashed(slide, oid);
        },
        addText(content, o0) {
          const { todo, ...o } = o0;
          if (!todo && (o.fill || o.shape)) {
            const oid = slide.shape({
              type: o.shape === 'roundRect' ? 'pill' : 'rect',
              x: o.x,
              y: o.y,
              w: o.w,
              h: o.h,
              fill: o.fill && o.fill.color,
            });
            void oid;
          }
          const { fontFace, charSpacing, shape, fill, rectRadius, ...rest } = o;
          void [fontFace, charSpacing, shape, fill, rectRadius];
          const runs = linkRuns({ runs: withBullets(content), jiraBase, known }) as SizedRun[];
          if (rest.fontSize === undefined) {
            const sized = runs.find((r) => r.options.fontSize !== undefined);
            rest.fontSize = sized ? sized.options.fontSize : DEFAULT_TEXT_PT;
          }
          const textId = slide.text(runs, rest as TextOptions);
          if (todo) {
            createdShape(slide, textId).shapeType = 'ROUND_RECTANGLE';
            const props: ReviewShapeProperties = { shapeBackgroundFill: fillOf(C.todo) };
            const fields = ['shapeBackgroundFill.solidFill.color'];
            if (todo.dash) {
              props.outline = {
                outlineFill: fillOf(C.blue),
                weight: ptOf(TODO_OUTLINE_PT),
                dashStyle: 'DASH',
              };
              fields.push(
                'outline.outlineFill.solidFill.color',
                'outline.weight',
                'outline.dashStyle'
              );
            }
            if (!todo.dash) {
              props.outline = { propertyState: 'NOT_RENDERED' };
              fields.push('outline.propertyState');
            }
            requestsOf(slide).push(
              {
                updateShapeProperties: {
                  objectId: textId,
                  shapeProperties: props,
                  fields: fields.join(','),
                },
              },
              {
                updateParagraphStyle: {
                  objectId: textId,
                  textRange: { type: 'ALL' },
                  style: { alignment: 'START' },
                  fields: 'alignment',
                },
              }
            );
          }
        },
        addImage(o) {
          if (o.flag) {
            const oid = slide.shape({
              type: 'rect',
              x: o.x,
              y: o.y,
              w: o.w,
              h: o.h,
              fill: C.steel,
            });
            const create = createdShape(slide, oid);
            create.shapeType = 'RIGHT_TRIANGLE';
            const t = create.elementProperties.transform;
            t.scaleY = -t.scaleY;
            t.translateY += create.elementProperties.size.height.magnitude;
          } else {
            slide.text('workiva', {
              x: o.x + o.w - WORDMARK_W,
              y: o.y,
              w: WORDMARK_W,
              h: o.h,
              fontSize: WORDMARK_PT,
              bold: true,
              color: C.steel,
              align: 'right',
              valign: 'middle',
              margin: 0,
            });
          }
        },
        addTable(rows, o) {
          // A real Slides table keeps the request count low. Cell text may mix bold, italic and
          // colored runs. Slides pads every cell by 0.1 in at the sides and 0.05 in above and
          // below and the API cannot change that, so a row is never shorter than its text plus it.
          const emu = deck.emu;
          const heights = rows.map((_, i) =>
            Array.isArray(o.rowH) ? (o.rowH[i] ?? Number.NaN) : o.rowH
          );
          const widthEmu = o.colW.map(emu);
          const heightEmu = heights.map(emu);
          const box = {
            x: emu(o.x),
            y: emu(o.y),
            w: widthEmu.reduce((a, b) => a + b, 0),
            h: heightEmu.reduce((a, b) => a + b, 0),
          };
          tableCount += 1;
          const oid = `${slide.id}-tbl${tableCount}`;
          const out = slide.requests;
          out.push({
            createTable: {
              objectId: oid,
              rows: rows.length,
              columns: o.colW.length,
              elementProperties: {
                pageObjectId: slide.id,
                size: {
                  width: { magnitude: box.w, unit: 'EMU' },
                  height: { magnitude: box.h, unit: 'EMU' },
                },
                transform: {
                  scaleX: 1,
                  scaleY: 1,
                  translateX: box.x,
                  translateY: box.y,
                  unit: 'EMU',
                },
              },
            },
          });
          widthEmu.forEach((w, c) =>
            out.push({
              updateTableColumnProperties: {
                objectId: oid,
                columnIndices: [c],
                tableColumnProperties: { columnWidth: { magnitude: w, unit: 'EMU' } },
                fields: 'columnWidth',
              },
            })
          );
          const byHeight = new Map<number, number[]>();
          heightEmu.forEach((h, r) => byHeight.set(h, [...(byHeight.get(h) || []), r]));
          byHeight.forEach((rowIndices, h) =>
            out.push({
              updateTableRowProperties: {
                objectId: oid,
                rowIndices,
                tableRowProperties: { minRowHeight: { magnitude: h, unit: 'EMU' } },
                fields: 'minRowHeight',
              },
            })
          );
          out.push({
            updateTableBorderProperties: {
              objectId: oid,
              borderPosition: 'ALL',
              tableBorderProperties: {
                tableBorderFill: fillOf(o.border.color),
                weight: ptOf(o.border.pt * deck.ptScale),
                dashStyle: 'SOLID',
              },
              fields: 'tableBorderFill.solidFill.color,weight,dashStyle',
            },
          });
          const tableFill = o.fill && o.fill.color;
          out.push({
            updateTableCellProperties: {
              objectId: oid,
              tableCellProperties: {
                tableCellBackgroundFill: fillOf(tableFill),
                contentAlignment: 'MIDDLE',
              },
              fields: 'tableCellBackgroundFill.solidFill.color,contentAlignment',
            },
          });
          rows.forEach((row, r) =>
            row.forEach((cell, c) => {
              const opt = cell.options || {};
              const cellLocation = { rowIndex: r, columnIndex: c };
              const fill = opt.fill && opt.fill.color;
              if (fill && fill !== tableFill) {
                out.push({
                  updateTableCellProperties: {
                    objectId: oid,
                    tableRange: { location: cellLocation, rowSpan: 1, columnSpan: 1 },
                    tableCellProperties: { tableCellBackgroundFill: fillOf(fill) },
                    fields: 'tableCellBackgroundFill.solidFill.color',
                  },
                });
              }
              const base = {
                fontSize: opt.fontSize || DEFAULT_TABLE_PT,
                color: opt.color || C.steel,
                bold: Boolean(opt.bold),
                italic: Boolean(opt.italic),
              };
              const runs = linkRuns({ runs: asRuns(cell.text), jiraBase, known }) as SizedRun[];
              let text = '';
              const spans: { start: number; end: number; o: RunOpts }[] = [];
              runs.forEach((run, i) => {
                spans.push({
                  start: text.length,
                  end: text.length + run.text.length,
                  o: run.options,
                });
                text += run.text;
                if (run.options.breakLine && i < runs.length - 1) text += '\n';
              });
              if (!text) return;
              out.push({ insertText: { objectId: oid, cellLocation, text } });
              const style: TextStyle = {
                fontFamily: FONT,
                fontSize: ptOf(base.fontSize * deck.ptScale),
                foregroundColor: { opaqueColor: { rgbColor: rgbColor(base.color) } },
              };
              const fields = ['fontFamily', 'fontSize', 'foregroundColor'];
              (['bold', 'italic'] as const).forEach((flag) => {
                if (base[flag]) {
                  style[flag] = true;
                  fields.push(flag);
                }
              });
              out.push({
                updateTextStyle: {
                  objectId: oid,
                  cellLocation,
                  textRange: { type: 'ALL' },
                  style,
                  fields: fields.join(','),
                },
              });
              spans.forEach(({ start, end, o: ro }) => {
                const over: TextStyle = {};
                const f: string[] = [];
                if (ro.fontSize !== undefined && ro.fontSize !== base.fontSize) {
                  over.fontSize = ptOf(ro.fontSize * deck.ptScale);
                  f.push('fontSize');
                }
                if (ro.color !== undefined && ro.color !== base.color) {
                  over.foregroundColor = { opaqueColor: { rgbColor: rgbColor(ro.color) } };
                  f.push('foregroundColor');
                }
                (['bold', 'italic'] as const).forEach((flag) => {
                  if (ro[flag] !== undefined && Boolean(ro[flag]) !== base[flag]) {
                    over[flag] = Boolean(ro[flag]);
                    f.push(flag);
                  }
                });
                if (ro.hyperlink && ro.hyperlink.url) {
                  over.link = { url: ro.hyperlink.url };
                  f.push('link');
                }
                if (!f.length || end <= start) return;
                out.push({
                  updateTextStyle: {
                    objectId: oid,
                    cellLocation,
                    textRange: { type: 'FIXED_RANGE', startIndex: start, endIndex: end },
                    style: over,
                    fields: f.join(','),
                  },
                });
              });
              const align =
                opt.align === 'center' ? 'CENTER' : opt.align === 'right' ? 'END' : null;
              if (align) {
                out.push({
                  updateParagraphStyle: {
                    objectId: oid,
                    cellLocation,
                    textRange: { type: 'ALL' },
                    style: { alignment: align },
                    fields: 'alignment',
                  },
                });
              }
            })
          );
          slide.elements.push({ id: oid, kind: 'table', ...box });
        },
      };
      return api;
    },
  };
}
