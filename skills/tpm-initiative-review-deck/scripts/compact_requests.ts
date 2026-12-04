// Makes each slide's Slides requests smaller without changing what Slides draws, so the batch
// files the agent sends are shorter. Two passes, both exact:
//
// 1. Colors are written with 3 decimals. Each channel is a byte over 255, so 3 decimals is off by
//    at most 0.13 of a byte and still reads back as the same hex color.
// 2. Table cell fills that set the same properties on neighbouring cells become one request over
//    the rectangle they cover (a row run first, then rows with the same column run). A request is
//    merged only into an earlier one with no cell-property request on an overlapping cell between
//    them, so every cell ends with the same properties as before.
//
// The deck builder in slides_api.ts is shared by four skills and must stay identical, so this
// pass runs in slides_requests.ts on the finished requests instead.
import type { SlidesRequest } from './slides_api.ts';

const COLOR_DECIMALS = 1000;

interface CellRange {
  row: number;
  col: number;
  rows: number;
  cols: number;
}

interface CellPropsBody {
  objectId: string;
  tableRange?: {
    location: { rowIndex: number; columnIndex: number };
    rowSpan: number;
    columnSpan: number;
  };
  tableCellProperties: unknown;
  fields: string;
}

// Requests that may sit between two merged cell fills of the same table: none of them moves a
// cell or changes a cell's properties.
const NEUTRAL = new Set([
  'insertText',
  'updateTextStyle',
  'updateParagraphStyle',
  'updateTableColumnProperties',
  'updateTableRowProperties',
  'updateTableBorderProperties',
  'createParagraphBullets',
]);

function roundColors(value: unknown, inColor = false): unknown {
  if (Array.isArray(value)) return value.map((v) => roundColors(v, inColor));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value))
      out[k] = roundColors(v, inColor || k === 'rgbColor');
    return out;
  }
  if (inColor && typeof value === 'number')
    return Math.round(value * COLOR_DECIMALS) / COLOR_DECIMALS;
  return value;
}

function rangeOf(body: CellPropsBody): CellRange | null {
  const r = body.tableRange;
  if (!r) return null;
  return {
    row: r.location.rowIndex,
    col: r.location.columnIndex,
    rows: r.rowSpan,
    cols: r.columnSpan,
  };
}

function overlaps(a: CellRange | null, b: CellRange | null): boolean {
  if (!a || !b) return true; // a request without a range covers the whole table
  return (
    a.row < b.row + b.rows &&
    b.row < a.row + a.rows &&
    a.col < b.col + b.cols &&
    b.col < a.col + a.cols
  );
}

// The rectangle covering a and b when together they are exactly a rectangle, else null.
function joined(a: CellRange, b: CellRange): CellRange | null {
  if (a.row === b.row && a.rows === b.rows) {
    if (a.col + a.cols === b.col) return { ...a, cols: a.cols + b.cols };
    if (b.col + b.cols === a.col) return { ...b, cols: a.cols + b.cols };
  }
  if (a.col === b.col && a.cols === b.cols) {
    if (a.row + a.rows === b.row) return { ...a, rows: a.rows + b.rows };
    if (b.row + b.rows === a.row) return { ...b, rows: a.rows + b.rows };
  }
  return null;
}

function setRange(body: CellPropsBody, r: CellRange): void {
  body.tableRange = {
    location: { rowIndex: r.row, columnIndex: r.col },
    rowSpan: r.rows,
    columnSpan: r.cols,
  };
}

export function compactRequests(requests: SlidesRequest[]): SlidesRequest[] {
  let current = roundColors(requests) as SlidesRequest[];
  for (;;) {
    const { out, merged } = mergePass(current);
    current = out;
    if (!merged) return current;
  }
}

// One left-to-right pass. Each cell fill either joins the nearest earlier fill it can join or is
// kept in place.
function mergePass(requests: SlidesRequest[]): { out: SlidesRequest[]; merged: number } {
  const out: SlidesRequest[] = [];
  let merged = 0;
  for (const request of requests) {
    const body = request.updateTableCellProperties as CellPropsBody | undefined;
    const range = body ? rangeOf(body) : null;
    if (body && range && foldInto(out, body, range)) {
      merged++;
      continue;
    }
    out.push(request);
  }
  return { out, merged };
}

function foldInto(out: SlidesRequest[], body: CellPropsBody, range: CellRange): boolean {
  const props = JSON.stringify(body.tableCellProperties);
  for (let i = out.length - 1; i >= 0; i--) {
    const [name, value] = Object.entries(out[i] ?? {})[0] ?? [];
    const prior = value as { objectId?: string } | undefined;
    if (prior?.objectId !== body.objectId) continue;
    if (name !== 'updateTableCellProperties') {
      if (NEUTRAL.has(String(name))) continue;
      return false;
    }
    const cand = prior as CellPropsBody;
    const candRange = rangeOf(cand);
    if (
      candRange &&
      cand.fields === body.fields &&
      JSON.stringify(cand.tableCellProperties) === props
    ) {
      const union = joined(candRange, range);
      if (union) {
        setRange(cand, union);
        return true;
      }
    }
    // A fill on an overlapping cell must stay after this one; joining past it would reorder them.
    if (overlaps(candRange, range)) return false;
  }
  return false;
}
