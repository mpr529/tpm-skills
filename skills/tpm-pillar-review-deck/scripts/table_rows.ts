import { run, writeRuns } from './request_utils.ts';
import {
  ACTION_STATUS,
  type Ask,
  ASK_RANK,
  ASK_STATUS,
  BOARD_CALLS,
  BOARD_HEADER,
  BOARD_HEADER_MERGE,
  BOARD_STATUS,
  type BoardItem,
  type Cell,
  type DeckRequest,
  type DemoCandidate,
  type Effort,
  type Forecast,
  type Group,
  GROUP_GAP,
  HEALTH,
  HEALTH_LABELS,
  HEALTH_ORDER,
  type Merge,
  type Milestone,
  MILESTONE_COLUMN_WIDTHS,
  MILESTONE_HEADER,
  type PreviousAction,
  type ProductReview,
  type Review,
  type Row,
  ROW_GAP,
  type TextTarget,
  BODY_PT,
  SMALL_PT,
  COPY_COLUMN_WIDTHS,
} from './review_schema.ts';
import { formatDate, gateStyle, isText, parseDate } from './text_utils.ts';

const BOARD_COLUMN_WIDTHS = COPY_COLUMN_WIDTHS;

const BOARD_COLUMNS = 5;

/** A table row that names its use case or asking pillar in the first column. */
export interface Grouped {
  solution: string;
}
export type MilestoneRow = Milestone & { solution: string; at: number };
export type AskRow = Ask & { solution: string; at: number };

export function milestoneRow(m: MilestoneRow, i: number, items: readonly MilestoneRow[]): Row {
  const gate = gateStyle(m.gate);
  const body: Cell = [];
  if (isText(m.remarks))
    body.push(run({ text: m.remarks.trim(), colorName: 'DARK2', bold: false, size: SMALL_PT }));
  const sep = body.length ? '\n' : '';
  if (isText(m.evidence))
    body.push(
      run({ text: sep + m.evidence.trim(), colorName: 'DARK2', bold: false, size: SMALL_PT })
    );
  return [
    solutionCell({ items, i, size: SMALL_PT }),
    [run({ text: m.l2.trim(), colorName: 'DARK2', bold: true, size: SMALL_PT })],
    [run({ text: m.gate.trim(), colorName: gate.color, bold: gate.bold, size: SMALL_PT })],
    [run({ text: formatDate(m.date, 'day'), colorName: 'DARK2', bold: true, size: SMALL_PT })],
    body,
  ];
}

export function actionRow(a: PreviousAction): Row {
  return [
    [run({ text: a.action.trim(), colorName: 'DARK2', bold: false, size: SMALL_PT })],
    [run({ text: a.owner.trim(), colorName: 'DARK2', bold: false, size: SMALL_PT })],
    [run({ text: a.due.trim(), colorName: 'DARK2', bold: false, size: SMALL_PT })],
    [run({ text: a.status, colorName: ACTION_STATUS[a.status], bold: true, size: SMALL_PT })],
  ];
}

export function reviewRow(r: ProductReview): Row {
  return [
    [run({ text: r.l2.trim(), colorName: 'DARK2', bold: true, size: BODY_PT })],
    [run({ text: r.gate.trim(), colorName: 'DARK2', bold: false, size: BODY_PT })],
    [run({ text: r.presenter.trim(), colorName: 'DARK2', bold: false, size: BODY_PT })],
    [run({ text: r.outcome.trim(), colorName: 'DARK2', bold: false, size: BODY_PT })],
    [run({ text: formatDate(r.date, 'day'), colorName: 'DARK2', bold: false, size: BODY_PT })],
  ];
}

export function demoRow(c: DemoCandidate): Row {
  const gate = gateStyle(c.milestone);
  return [
    [run({ text: c.l2.trim(), colorName: 'DARK2', bold: true, size: BODY_PT })],
    [run({ text: c.milestone.trim(), colorName: gate.color, bold: gate.bold, size: BODY_PT })],
    [run({ text: c.presenter.trim(), colorName: 'DARK2', bold: false, size: BODY_PT })],
    [run({ text: c.why.trim(), colorName: 'DARK2', bold: false, size: BODY_PT })],
    [run({ text: c.ready.trim(), colorName: 'DARK2', bold: false, size: BODY_PT })],
  ];
}

export function orderEfforts(rows: readonly Effort[], groups: readonly Group[] | null | undefined) {
  const names = (groups || []).map((g) => g.name.trim());
  const blocks = new Map<string, Effort[]>();
  for (const r of rows) {
    const name = r.solution.trim();
    let block = blocks.get(name);
    if (!block) {
      block = [];
      blocks.set(name, block);
    }
    block.push(r);
  }
  const rank = (r: Effort) => HEALTH_ORDER[r.health];
  return [...blocks]
    .map(([name, list], i) => ({
      at: names.includes(name) ? names.indexOf(name) : names.length + i,
      top: Math.min(...list.map(rank)),
      rows: [...list].sort((a, b) => rank(a) - rank(b)),
    }))
    .sort((a, b) => a.top - b.top || a.at - b.at)
    .flatMap((b) => b.rows);
}

function startsGroup(items: readonly Grouped[], i: number): boolean {
  return i === 0 || items[i - 1]?.solution.trim() !== items[i]?.solution.trim();
}

function solutionCell({
  items,
  i,
  size = BODY_PT,
}: {
  items: readonly Grouped[];
  i: number;
  size?: number;
}): Cell {
  const name = items[i]?.solution.trim() ?? '';
  return startsGroup(items, i) && name
    ? [run({ text: name, colorName: 'DARK2', bold: true, size })]
    : [];
}

export function orderMilestones(data: Review): MilestoneRow[] {
  const home = new Map<string, string>();
  for (const l1 of data.initiatives) {
    for (const c of l1.capabilities) if (!home.has(c.key)) home.set(c.key, l1.name.trim());
  }
  for (const g of data.groups || []) for (const k of g.l2s) home.set(k, g.name.trim());
  const names = (data.groups || []).map((g) => g.name.trim());
  const rows = data.milestones.map((m, at) => ({
    ...m,
    solution: isText(m.solution) ? m.solution.trim() : home.get(m.key) || '',
    at,
  }));
  const first = new Map<string, number>();
  for (const r of rows) if (!first.has(r.solution)) first.set(r.solution, first.size);
  const rank = (name: string) =>
    names.includes(name) ? names.indexOf(name) : names.length + (first.get(name) ?? 0);
  return rows.sort(
    (a, b) => rank(a.solution) - rank(b.solution) || b.date.localeCompare(a.date) || a.at - b.at
  );
}

export function milestoneRequests(rows: readonly Row[]): DeckRequest[] {
  const target = (r: number, c: number): TextTarget => ({
    objectId: 's03_tb',
    cellLocation: { rowIndex: r, columnIndex: c },
  });
  const reqs = widthRequests('s03_tb', MILESTONE_COLUMN_WIDTHS);
  headerRuns(MILESTONE_HEADER).forEach((runs, c) =>
    reqs.push(...writeRuns({ target: target(0, c), runs, clear: c > 0 }))
  );
  rows.forEach((cells, r) => {
    cells.forEach((runs, c) =>
      reqs.push(...writeRuns({ target: target(r + 1, c), runs, clear: r === 0 && c > 0 }))
    );
  });
  return reqs;
}

export function boardRows(items: readonly BoardItem[]): Row[] {
  return items.map((it, i) => {
    const call = BOARD_CALLS[it.call];
    const said = isText(it.said)
      ? [run({ text: it.said.trim(), colorName: 'DARK2', bold: false, size: BODY_PT })]
      : [];
    if (it.status) {
      const nl = said.length ? '\n' : '';
      said.push(
        run({
          text: `${nl}${it.status}`,
          colorName: BOARD_STATUS[it.status],
          bold: true,
          size: BODY_PT,
        })
      );
    }
    return [
      solutionCell({ items, i }),
      [run({ text: it.item.trim(), colorName: 'DARK2', bold: false, size: BODY_PT })],
      said,
      [run({ text: it.now.trim(), colorName: 'DARK2', bold: false, size: BODY_PT })],
      [
        run({ text: it.call, colorName: call.color, bold: call.bold, size: BODY_PT }),
        run({ text: `\n${it.next.trim()}`, colorName: 'DARK2', bold: false, size: BODY_PT }),
      ],
    ];
  });
}

export function solutionRows(items: readonly Effort[]): Row[] {
  return items.map((it, i) => [
    solutionCell({ items, i }),
    [run({ text: it.effort.trim(), colorName: 'DARK2', bold: false, size: BODY_PT })],
    [
      run({
        text: HEALTH_LABELS[it.health],
        colorName: HEALTH[it.health],
        bold: true,
        size: BODY_PT,
      }),
    ],
    [run({ text: it.now.trim(), colorName: 'DARK2', bold: false, size: BODY_PT })],
    isText(it.next)
      ? [run({ text: it.next.trim(), colorName: 'DARK2', bold: false, size: BODY_PT })]
      : [],
  ]);
}

function askDelivered(it: Ask): boolean {
  return it.verdict === 'delivered' || it.verdict === 'delivered_late' || it.state === 'delivered';
}

export function askOverdue(it: Ask): boolean {
  return (
    it.overdue === true &&
    it.state !== 'no_ticket' &&
    it.state !== 'not_found' &&
    it.state !== 'cancelled' &&
    !askDelivered(it) &&
    Boolean(parseDate(it.need_by))
  );
}

export function askStatus(it: Ask): [string, string] {
  const verdict = it.verdict || '';
  if (it.state === 'no_ticket') return [ASK_STATUS.ticketMissing, 'ACCENT5'];
  if (it.state === 'not_found') return [ASK_STATUS.ticketNotFound, 'ACCENT5'];
  if (it.state === 'cancelled') return [ASK_STATUS.cancelled, 'ACCENT5'];
  if (verdict === 'delivered_late') return [ASK_STATUS.deliveredLate, 'ACCENT5'];
  if (askDelivered(it)) return [ASK_STATUS.delivered, 'ACCENT3'];
  if (askOverdue(it)) return [ASK_STATUS.overdue, 'ACCENT5'];
  if (verdict === 'on_track') return [ASK_STATUS.onTrack, 'ACCENT1'];
  if (verdict === 'at_risk') {
    if (it.beyond_cone) return [ASK_STATUS.atRiskBeyondCone, 'ACCENT5'];
    if (it.needs_optimistic) return [ASK_STATUS.atRiskNeedsOptimistic, 'ACCENT2'];
    return [ASK_STATUS.atRisk, 'ACCENT2'];
  }
  if (it.state === 'no_children') return [ASK_STATUS.noChildren, 'ACCENT6'];
  if (it.state === 'no_history') return [ASK_STATUS.noVelocity, 'ACCENT6'];
  return [parseDate(it.need_by) ? ASK_STATUS.unknown : ASK_STATUS.noNeedBy, 'ACCENT6'];
}

function askForecast(it: Ask): string {
  if (isText(it.note)) return it.note.trim();
  const f: Forecast = it.forecast || {};
  if (askDelivered(it)) {
    return isText(it.delivered_on) && parseDate(it.delivered_on)
      ? `Done ${formatDate(it.delivered_on, 'day')}`
      : 'Done';
  }
  if (it.state === 'forecast' && isText(f.average) && parseDate(f.average)) {
    const opt =
      isText(f.earliest) && parseDate(f.earliest) ? ` · Opt ${formatDate(f.earliest, 'day')}` : '';
    return `Avg ${formatDate(f.average, 'day')}${opt}`;
  }
  if (it.state === 'not_epic') {
    return isText(it.due) && parseDate(it.due) ? `Due ${formatDate(it.due, 'day')}` : 'No due date';
  }
  if (it.state === 'no_children') return 'No child tickets yet';
  if (it.state === 'no_history') return 'No done tickets yet';
  if (it.state === 'no_ticket') return 'No ticket yet';
  if (it.state === 'not_found') return 'Jira did not return it';
  if (it.state === 'cancelled') return 'Closed, not delivered';
  return '—';
}

function askRank(it: Ask): number {
  if (it.state === 'no_ticket' || it.state === 'not_found' || it.state === 'cancelled') {
    return ASK_RANK.missing;
  }
  if (askOverdue(it)) return ASK_RANK.beyond_cone;
  if (it.verdict === 'at_risk') return it.beyond_cone ? ASK_RANK.beyond_cone : ASK_RANK.at_risk;
  if (it.verdict === 'delivered_late') return ASK_RANK.delivered_late;
  if (askDelivered(it)) return ASK_RANK.delivered;
  if (it.verdict === 'on_track') return ASK_RANK.on_track;
  return ASK_RANK.unknown;
}

export function orderAsks(items: readonly Ask[]): AskRow[] {
  const blocks = new Map<string, AskRow[]>();
  items.forEach((it, at) => {
    const name = it.from.trim();
    let block = blocks.get(name);
    if (!block) {
      block = [];
      blocks.set(name, block);
    }
    block.push({ ...it, solution: name, at });
  });
  const byDay = (a: Ask, b: Ask) => (a.need_by || '9999').localeCompare(b.need_by || '9999');
  return [...blocks.values()]
    .map((rows, i) => {
      const sorted = [...rows].sort(
        (a, b) => askRank(a) - askRank(b) || byDay(a, b) || a.at - b.at
      );
      return { i, top: Math.min(...sorted.map(askRank)), rows: sorted };
    })
    .sort((a, b) => a.top - b.top || a.i - b.i)
    .flatMap((b) => b.rows);
}

function askNeedBy(it: Ask): Cell {
  if (!isText(it.need_by) || !parseDate(it.need_by))
    return [run({ text: '—', colorName: 'LIGHT2', bold: false, size: BODY_PT })];
  const overdue = askOverdue(it);
  const late = overdue || it.verdict === 'at_risk' || it.verdict === 'delivered_late';
  const tone = it.beyond_cone || overdue || it.verdict === 'delivered_late' ? 'ACCENT5' : 'ACCENT2';
  return [
    run({
      text: formatDate(it.need_by, 'day'),
      colorName: late ? tone : 'DARK2',
      bold: late,
      size: BODY_PT,
    }),
  ];
}

export function askRows(items: readonly AskRow[]): Row[] {
  return items.map((it, i) => {
    const [label, tone] = askStatus(it);
    const link = isText(it.cone_url) ? it.cone_url.trim() : '';
    return [
      solutionCell({ items, i }),
      [run({ text: it.ask.trim(), colorName: 'DARK2', bold: false, size: BODY_PT })],
      askNeedBy(it),
      [run({ text: askForecast(it), colorName: 'DARK2', bold: false, size: BODY_PT })],
      [run({ text: label, colorName: tone, bold: true, size: BODY_PT, link })],
    ];
  });
}

export function groupBorderRequests(tableId: string, items: readonly Grouped[]): DeckRequest[] {
  return items.slice(1).map((_it, j) => ({
    updateTableBorderProperties: {
      objectId: tableId,
      tableRange: {
        location: { rowIndex: j + 2, columnIndex: 0 },
        rowSpan: 1,
        columnSpan: BOARD_COLUMNS,
      },
      borderPosition: 'TOP',
      tableBorderProperties: {
        weight: { magnitude: startsGroup(items, j + 1) ? GROUP_GAP : ROW_GAP, unit: 'EMU' },
      },
      fields: 'weight',
    },
  }));
}

function widthRequests(tableId: string, widths: readonly number[]): DeckRequest[] {
  return widths.map((magnitude, c) => ({
    updateTableColumnProperties: {
      objectId: tableId,
      columnIndices: [c],
      tableColumnProperties: { columnWidth: { magnitude, unit: 'EMU' } },
      fields: 'columnWidth',
    },
  }));
}

export function headerRuns(labels: readonly string[]): Cell[] {
  return labels.map((label) =>
    label ? [run({ text: label, colorName: 'DARK2', bold: true, size: BODY_PT })] : []
  );
}

export function mergeHeaderRequest(tableId: string, merge: Merge): DeckRequest {
  return {
    mergeTableCells: {
      objectId: tableId,
      tableRange: {
        location: { rowIndex: 0, columnIndex: merge.column },
        rowSpan: 1,
        columnSpan: merge.span,
      },
    },
  };
}

// A table on a copy of the product review slide: new widths, a new header, then the rows. A merged
// header cell's neighbours are emptied first, because merging keeps the text of every cell.
export function copiedTableRequests({
  tableId,
  header,
  widths,
  body,
  merge,
}: {
  tableId: string;
  header: readonly string[];
  widths: readonly number[];
  body: readonly Row[];
  merge?: Merge;
}): DeckRequest[] {
  const reqs = widthRequests(tableId, widths);
  headerRuns(header).forEach((runs, c) => {
    const target = { objectId: tableId, cellLocation: { rowIndex: 0, columnIndex: c } };
    reqs.push(...writeRuns({ target, runs, clear: true }));
  });
  if (merge) reqs.push(mergeHeaderRequest(tableId, merge));
  body.forEach((cells, r) => {
    cells.forEach((runs, c) => {
      const target = { objectId: tableId, cellLocation: { rowIndex: r + 1, columnIndex: c } };
      reqs.push(...writeRuns({ target, runs, clear: r === 0 }));
    });
  });
  return reqs;
}

export function boardRequests(items: readonly BoardItem[]): DeckRequest[] {
  return copiedTableRequests({
    tableId: 'bd_tb',
    header: BOARD_HEADER,
    widths: BOARD_COLUMN_WIDTHS,
    body: boardRows(items),
    merge: BOARD_HEADER_MERGE,
  });
}
