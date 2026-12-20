import { run, writeRuns } from './request_utils.ts';
import {
  APPENDIX_NOTE,
  type Ask,
  ASKS_PAGE,
  type AskVerdict,
  BOARD_PAGE,
  type Capability,
  COPIED_PAGES,
  type DeckRequest,
  type DemoCandidate,
  EMPTY_ROW,
  HEALTH,
  type KeyTopic,
  KT_COUNT,
  KT_FIELDS,
  KT_SWAPS,
  type KtKey,
  L1_ELEMENTS,
  L1_EYEBROW,
  L1_EYEBROW_KEY,
  L1_PAGE,
  LIMITS,
  MAX_CAPS,
  type NotCommitted,
  NOTES_HEADING,
  type PreviousAction,
  type ProductReview,
  type ReplaceAllText,
  type Review,
  type Row,
  type Run,
  SHORT_TEXT,
  SOLUTION_PAGE,
  type TableKey,
  TABLES,
  type TokenValues,
  BODY_PT,
  SMALL_PT,
} from './review_schema.ts';
import {
  actionRow,
  askOverdue,
  type AskRow,
  askStatus,
  demoRow,
  milestoneRow,
  type MilestoneRow,
  orderAsks,
  orderEfforts,
  orderMilestones,
  reviewRow,
} from './table_rows.ts';
import {
  errorMessage,
  formatDate,
  isList,
  isText,
  normalizeInlineText,
  parseDate,
  truncate,
} from './text_utils.ts';
import { boardKeys } from './validate.ts';

const AGENDA_PT = 11;
const SUNDAY = 0;
const SATURDAY = 6;
const ISO_DATE_LENGTH = 10;

/** One agenda line: what is discussed, how long, and on which slides. */
type AgendaRow = [label: string, time: string, slides: string];
export interface SlideEntry {
  number: number;
  objectId: string;
  label: string;
}

export function agendaCells(rows: readonly AgendaRow[]): Row[] {
  return rows.map(([label, time, slides], r) => [
    [run({ text: String(r + 1), colorName: 'ACCENT1', bold: true, size: AGENDA_PT })],
    [run({ text: label, colorName: 'DARK2', bold: true, size: AGENDA_PT })],
    [run({ text: time, colorName: 'DARK2', bold: false, size: AGENDA_PT })],
    [run({ text: slides, colorName: 'DARK2', bold: false, size: AGENDA_PT })],
  ]);
}

export function agendaRequests(rows: readonly AgendaRow[], templateRows: number): DeckRequest[] {
  const reqs: DeckRequest[] = [];
  agendaCells(rows).forEach((cells, r) => {
    cells.forEach((runs, c) => {
      const target = { objectId: 's02_tb', cellLocation: { rowIndex: r + 1, columnIndex: c } };
      reqs.push(...writeRuns({ target, runs, clear: r < templateRows }));
    });
  });
  return reqs;
}

export function agendaRows({
  slides,
  keyTopicCount,
  pillar = '',
}: {
  slides: readonly SlideEntry[];
  keyTopicCount: number;
  pillar?: string;
}): AgendaRow[] {
  const at = (page: string) => {
    const slide = slides.find((sl) => sl.objectId === page);
    return slide ? slide.number : null;
  };
  const span = (list: readonly SlideEntry[]) => {
    const a = list[0]?.number;
    const b = list.at(-1)?.number;
    return a === b ? String(a) : `${a}–${b}`;
  };
  const kts = slides.filter((sl) => /^kt\d_pg$/.test(sl.objectId));
  const appendix = slides.filter(
    (sl) => sl.objectId === 's12_pg' || /^l1_\d{2}_pg$/.test(sl.objectId)
  );
  const rows: AgendaRow[] = [['Shipped since last review', '~10 min', String(at('s03_pg'))]];
  const copies = slides.filter((sl) => [...COPIED_PAGES, ASKS_PAGE].includes(sl.objectId));
  const asksName = pillar ? `asks of ${pillar}` : 'asks';
  if (copies.length >= 2) {
    const has = (page: string) => copies.some((sl) => sl.objectId === page);
    const parts = [
      has(BOARD_PAGE) ? 'board roadmap' : '',
      has(SOLUTION_PAGE) ? 'key efforts' : '',
      has(ASKS_PAGE) ? asksName : '',
    ].filter(Boolean);
    const label = `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
    rows.push([label.charAt(0).toUpperCase() + label.slice(1), '~10 min', span(copies)]);
  } else if (at(BOARD_PAGE)) rows.push(['Board roadmap check', '~10 min', String(at(BOARD_PAGE))]);
  else if (at(SOLUTION_PAGE)) {
    rows.push(['Key efforts by solution', '~5 min', String(at(SOLUTION_PAGE))]);
  } else if (at(ASKS_PAGE)) {
    rows.push([pillar ? `Asks of ${pillar}` : 'Asks', '~5 min', String(at(ASKS_PAGE))]);
  }
  rows.push(["Last review's actions", '~5 min', String(at('s04_pg'))]);
  if (kts.length) {
    const label = keyTopicCount ? `Key topics (${keyTopicCount})` : 'Key topics';
    rows.push([label, '~30 min', span(kts)]);
  }
  rows.push(
    ['Product reviews', '~5 min', String(at('s10_pg'))],
    ['Demo candidates', '~5 min', String(at('dm_pg'))],
    ["Today's actions", '~5 min', String(at('s11_pg'))],
    ['Appendix: L1/L2 hierarchy', 'Reference', span(appendix)]
  );
  return rows;
}

export function pageOf(shapeId: string): string {
  return `${shapeId.slice(0, shapeId.lastIndexOf('_'))}_pg`;
}

function templateText(id: string): string {
  const row = SHORT_TEXT.find(([shapeId]) => shapeId === id);
  if (!row) throw new Error(`no template text for ${id}`);
  return row[1];
}

interface OwnedText {
  id: string;
  template: string;
  short: string;
  page: string;
}

export function ownedText({
  data,
  hasBoard,
  hasSolutions,
  hasAsks,
  l1Pages,
}: {
  data: Review;
  hasBoard: boolean;
  hasSolutions: boolean;
  hasAsks: boolean;
  l1Pages: readonly string[];
}): OwnedText[] {
  const list = SHORT_TEXT.map(([id, template, short]) => ({ id, template, short }));
  if (hasBoard && data.board) {
    list.push(
      { id: 'bd_ti', template: templateText('s10_ti'), short: 'Board Roadmap Check' },
      {
        id: 'bd_su',
        template: templateText('s10_su'),
        short: `Pillar work represented on the ${data.board.update.trim()}.`,
      }
    );
  }
  if (hasSolutions) {
    list.push(
      { id: 'sl_ti', template: templateText('s10_ti'), short: 'Key Efforts by Solution' },
      {
        id: 'sl_su',
        template: templateText('s10_su'),
        short: `Pillar work the ${data.board ? data.board.update.trim() : 'board deck'} doesn't show.`,
      }
    );
  }
  if (hasAsks && data.asks) {
    const more = (data.asks.not_committed || []).length;
    list.push(
      { id: 'ak_ti', template: templateText('s10_ti'), short: `Asks of ${data.pillar.trim()}` },
      {
        id: 'ak_su',
        template: templateText('s10_su'),
        short: `Committed asks from other pillars, against their need-by dates.${
          more ? ` ${more} more logged, not committed.` : ''
        }`,
      }
    );
  }
  list.push({ id: 's12_su', template: APPENDIX_NOTE, short: APPENDIX_NOTE });
  for (const page of l1Pages) {
    list.push({ id: page.replace(/_pg$/, '_eb'), template: L1_EYEBROW, short: L1_EYEBROW });
  }
  return list.map((t) => ({ ...t, page: pageOf(t.id) }));
}

export function swapReq({ page, from, to }: { page: string; from: string; to: string }): {
  replaceAllText: ReplaceAllText;
} {
  return {
    replaceAllText: {
      containsText: { text: from, matchCase: true },
      replaceText: to,
      pageObjectIds: [page],
    },
  };
}

export function conciseRequests({
  data,
  hasBoard,
  hasSolutions,
  hasAsks,
  l1Pages,
}: {
  data: Review;
  hasBoard: boolean;
  hasSolutions: boolean;
  hasAsks: boolean;
  l1Pages: readonly string[];
}): DeckRequest[] {
  const reqs: DeckRequest[] = [];
  for (const t of ownedText({ data, hasBoard, hasSolutions, hasAsks, l1Pages: [] })) {
    if (t.template !== t.short) reqs.push(swapReq({ page: t.page, from: t.template, to: t.short }));
  }
  for (const page of l1Pages) reqs.push(swapReq({ page, from: L1_EYEBROW_KEY, to: '' }));
  for (let n = 1; n <= KT_COUNT; n++) {
    for (const [from, to] of KT_SWAPS) reqs.push(swapReq({ page: `kt${n}_pg`, from, to }));
  }
  return reqs;
}

export function notesBlocks(data: Review, pageIds: readonly string[]): Map<string, string> {
  const values = tokenValues(data);
  const asOf = values.JIRA_AS_OF;
  const lines = (...rows: string[]) => [NOTES_HEADING, ...rows.filter(isText)].join('\n');
  const keyed = (name: string, keys: readonly string[]) => `${name.trim()}: ${keys.join(', ')}`;
  const shipped = orderMilestones(data);
  const owed = shipped.filter((m) => !isText(m.evidence)).map((m) => m.l2.trim());
  const blocks = new Map<string, string>();
  blocks.set(
    's03_pg',
    lines(
      `Dates from Jira, ${asOf}.`,
      owed.length ? `No data or customer feedback yet: ${owed.join(', ')}.` : '',
      ...shipped.map((m) => keyed(m.l2, [m.key]))
    )
  );
  const board = data.board;
  if (board) {
    blocks.set(
      BOARD_PAGE,
      lines(
        `Current representation from the ${board.update.trim()}; Status from Jira and the prep meetings; Action is the call and the line for the next board update.`,
        ...board.items.map((it) =>
          boardKeys(it).length
            ? keyed(it.item, boardKeys(it))
            : `${it.item.trim()}: another team's item, no pillar L2`
        )
      )
    );
  }
  if (data.solutions) {
    const shown = new Set([
      ...data.solutions.flatMap((r) => r.l2s),
      ...(board ? board.items.flatMap(boardKeys) : []),
    ]);
    const hidden = (data.groups || [])
      .map((g) => ({ name: g.name, keys: g.l2s.filter((k) => !shown.has(k)) }))
      .filter((g) => g.keys.length);
    blocks.set(
      SOLUTION_PAGE,
      lines(
        `Status from Jira, ${asOf}.`,
        ...orderEfforts(data.solutions, data.groups).map((r) => keyed(r.effort, r.l2s)),
        hidden.length ? 'Not on the board or key efforts slides:' : '',
        ...hidden.map((g) => keyed(g.name, g.keys))
      )
    );
  }
  if (data.asks) {
    const items = orderAsks(data.asks.items);
    const missing = items.filter((r) => r.state === 'no_ticket').map((r) => r.ask.trim());
    blocks.set(
      ASKS_PAGE,
      lines(
        `Asks from the P&T Pillar to Pillar Asks List; need-by days from that sheet, dates and status from Jira (${asOf}), forecast from the Cone of Probability. On track means the cone's average day is on or before the need-by day.`,
        ...items.map((r) =>
          keyed(`${r.ask} (${r.from.trim()})`, [r.l2, ...(r.ticket ? [r.ticket] : [])])
        ),
        missing.length ? `No dependency ticket yet: ${missing.join(', ')}.` : '',
        ...(data.asks.not_committed || []).map((n) =>
          [
            `Logged, not committed: ${n.ask.trim()} (${n.from.trim()}`,
            isText(n.quarter) ? `, ${n.quarter.trim()}` : '',
            isText(n.status) ? `, ${n.status.trim()}` : '',
            ')',
          ].join('')
        )
      )
    );
  }
  if (data.previous_actions.length) {
    blocks.set('s04_pg', lines(`From the ${values.PREV_REVIEW_DATE} review's actions slide.`));
  }
  blocks.set('s10_pg', lines('From the Product Review Sign-Up Sheet, all tabs.'));
  blocks.set('dm_pg', lines('Leads confirm each candidate and presenter.'));
  blocks.set(
    's11_pg',
    lines(
      `The next review starts from this list. Session ID: ${values.PILLAR} ${values.SESSION_DATE}.`
    )
  );
  data.initiatives.forEach((l1, i) => {
    blocks.set(
      l1Ids(i).page,
      lines(
        `Health and C0/EAP/GA dates from Jira (${asOf}). C0 = Customer Zero, EAP = early access, GA = general availability.`,
        keyed(l1.name, [l1.key]),
        ...l1.capabilities.map((c) => keyed(c.name, [c.key])),
        (l1.excluded || []).length ? 'Linked to this L1 in Jira but owned by another pillar:' : '',
        ...(l1.excluded || []).map((x) => `${keyed(x.name, [x.key])} (${x.owner.trim()})`)
      )
    );
  });
  return new Map([...blocks].filter(([id]) => pageIds.includes(id)));
}

export function notesStart(text: string): number {
  let at = 0;
  for (const line of text.split('\n')) {
    if (line === NOTES_HEADING) return at;
    at += line.length + 1;
  }
  return -1;
}

interface TableRowTypes {
  milestones: MilestoneRow;
  previous_actions: PreviousAction;
  product_reviews: ProductReview;
  demo_candidates: DemoCandidate;
}
interface RowBuilder<T> {
  build: (row: T, i: number, items: readonly T[]) => Row;
  cols: number;
  size: number;
  emptyCol?: number;
}
const ROW_BUILDERS: { [K in TableKey]: RowBuilder<TableRowTypes[K]> } = {
  milestones: { build: milestoneRow, cols: 5, size: SMALL_PT, emptyCol: 1 },
  previous_actions: { build: actionRow, cols: 4, size: SMALL_PT },
  product_reviews: { build: reviewRow, cols: 5, size: BODY_PT },
  demo_candidates: { build: demoRow, cols: 5, size: BODY_PT },
};

export function tableRows<K extends TableKey>(key: K, items: readonly TableRowTypes[K][]): Row[] {
  const { build, cols, size, emptyCol = 0 }: RowBuilder<TableRowTypes[K]> = ROW_BUILDERS[key];
  if (items.length === 0) {
    const row: Row = [];
    for (let c = 0; c < cols; c++) {
      if (c < emptyCol) row.push([]);
      else
        row.push([
          run({
            text: c === emptyCol ? EMPTY_ROW[key] : '—',
            colorName: 'LIGHT2',
            bold: false,
            size,
          }),
        ]);
    }
    return [row];
  }
  return items.map((it, i) => build(it, i, items));
}

export function tableRequests<K extends TableKey>(
  key: K,
  items: readonly TableRowTypes[K][]
): DeckRequest[] {
  const tableObjectId = TABLES[key];
  const reqs: DeckRequest[] = [];
  tableRows(key, items).forEach((cells, r) => {
    cells.forEach((runs, c) => {
      const target = { objectId: tableObjectId, cellLocation: { rowIndex: r + 1, columnIndex: c } };
      reqs.push(...writeRuns({ target, runs, clear: r === 0 }));
    });
  });
  return reqs;
}

export function l1Ids(index: number): {
  prefix: string;
  page: string;
  ids: Record<string, string>;
} {
  const prefix = `l1_${String(index + 1).padStart(2, '0')}`;
  const ids: Record<string, string> = { [L1_PAGE]: `${prefix}_pg` };
  for (const el of L1_ELEMENTS) ids[`s13_${el}`] = `${prefix}_${el}`;
  return { prefix, page: `${prefix}_pg`, ids };
}

export function capabilityLists(caps: readonly Capability[]): { fc: Run[]; sc: Run[]; ac: Run[] } {
  if (caps.length === 0) {
    return {
      fc: [
        run({
          text: 'No L2 capabilities linked in Jira',
          colorName: 'LIGHT2',
          bold: false,
          size: SMALL_PT,
        }),
      ],
      sc: [run({ text: '—', colorName: 'LIGHT2', bold: false, size: SMALL_PT })],
      ac: [run({ text: '—', colorName: 'LIGHT2', bold: false, size: SMALL_PT })],
    };
  }
  const shown = caps.length > MAX_CAPS ? caps.slice(0, MAX_CAPS - 1) : caps;
  const fc: Run[] = [];
  const sc: Run[] = [];
  const ac: Run[] = [];
  shown.forEach((c, i) => {
    const nl = i ? '\n' : '';
    fc.push(
      run({
        text: `${nl}${normalizeInlineText(c.name)}`,
        colorName: 'DARK2',
        bold: false,
        size: SMALL_PT,
      })
    );
    sc.push(run({ text: `${nl}● `, colorName: HEALTH[c.health], bold: false, size: SMALL_PT }));
    sc.push(
      run({
        text: truncate(c.status.trim(), LIMITS.capStatus),
        colorName: 'DARK2',
        bold: false,
        size: SMALL_PT,
      })
    );
    ac.push(run({ text: `${nl}—%`, colorName: 'DARK2', bold: false, size: SMALL_PT }));
  });
  if (caps.length > shown.length) {
    fc.push(
      run({
        text: `\n+${caps.length - shown.length} more L2s in Jira`,
        colorName: 'LIGHT2',
        bold: false,
        size: SMALL_PT,
      })
    );
    sc.push(run({ text: '\n ', colorName: 'LIGHT2', bold: false, size: SMALL_PT }));
    ac.push(run({ text: '\n ', colorName: 'LIGHT2', bold: false, size: SMALL_PT }));
  }
  return { fc, sc, ac };
}

export function typedAllocations(names: string, allocations: string): Map<string, string> {
  const nameLines = names.split('\n');
  const allocLines = allocations.split('\n');
  const typed = new Map<string, string>();
  if (nameLines.length !== allocLines.length) return typed;
  const repeated = new Set(nameLines.filter((n, i) => nameLines.indexOf(n) !== i));
  nameLines.forEach((n, i) => {
    const alloc = allocLines[i];
    if (!repeated.has(n) && alloc !== undefined) typed.set(n, alloc);
  });
  return typed;
}

export function allocationRuns({
  names,
  typed,
  builtNames,
  builtRuns,
}: {
  names: readonly string[];
  typed: ReadonlyMap<string, string>;
  builtNames: readonly string[];
  builtRuns: readonly Run[];
}): Run[] {
  const lines = runLines(builtRuns);
  return names.map((n, i) => {
    const built = lines[builtNames.indexOf(n)];
    const text = typed.get(n) ?? (built ? built.text : '—%');
    return run({
      text: `${i ? '\n' : ''}${text}`,
      colorName: built ? built.color : 'DARK2',
      bold: false,
      size: SMALL_PT,
    });
  });
}

function runLines(runs: readonly Run[]): Run[] {
  return runs.map((r) => ({ ...r, text: r.text.replace(/^\n/, '') }));
}

export interface GroupPlan {
  name: string;
  board: string[];
  keyEfforts: string[];
  notShown: string[];
}

export function groupPlan(data: Review): GroupPlan[] {
  return (data.groups || []).map((g) => {
    const name = g.name.trim();
    const board = data.board ? data.board.items.filter((it) => it.solution.trim() === name) : [];
    const efforts = (data.solutions || []).filter((r) => r.solution.trim() === name);
    const shown = new Set([...board.flatMap(boardKeys), ...efforts.flatMap((r) => r.l2s)]);
    return {
      name,
      board: board.map((it) => it.item.trim()),
      keyEfforts: efforts.map((r) => r.effort.trim()),
      notShown: g.l2s.filter((k) => !shown.has(k)),
    };
  });
}

export interface KeyTopicPlan {
  slide: string;
  title: string;
  source: string;
  prompts: KtKey[];
}

export function keyTopicPlan(topics: readonly KeyTopic[]): KeyTopicPlan[] {
  return topics.map((t, i) => ({
    slide: `kt${i + 1}_pg`,
    title: t.title.trim(),
    source: t.source.trim(),
    prompts: KT_FIELDS.filter(([, f]) => !isText(t[f.key])).map(([, f]) => f.key),
  }));
}

export function tokenValues(data: Review): TokenValues {
  return {
    PILLAR_UPPER: data.pillar.trim().toUpperCase(),
    PILLAR: data.pillar.trim(),
    REVIEW_DATE_LONG: formatDate(data.review_date, 'long'),
    REVIEW_DATE_SHORT: formatDate(data.review_date, 'short'),
    SESSION_DATE: data.review_date,
    PREV_REVIEW_DATE: formatDate(data.previous_review_date, 'short'),
    JIRA_AS_OF: formatDate(data.jira_as_of, 'short'),
    QUARTER: data.quarter.trim(),
    PM_LEAD: data.leads.pm.trim(),
    ENG_LEAD: data.leads.eng.trim(),
    UX_LEAD: data.leads.ux.trim(),
    TPM_LEAD: data.leads.tpm.trim(),
    LEADERSHIP: data.leadership.trim(),
  };
}

export function fillTokens(text: string, values: { readonly [token: string]: string }): string {
  return text.replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, name: string) => values[name] ?? m);
}

/** An error that carries every problem found, one line each. */
export type BuildError = Error & { errors: string[] };

export function invalid(errors: string[]): BuildError {
  return Object.assign(new Error(errors.join('\n')), { errors });
}

export function errorLines(err: unknown): string[] {
  if (err instanceof Error && 'errors' in err && isList(err.errors)) return err.errors.map(String);
  return [errorMessage(err)];
}

export interface AskPlan {
  committed: number;
  byStatus: Record<string, number>;
  needAttention: {
    ask: string;
    from: string;
    needBy: string;
    verdict: AskVerdict | null | undefined;
    needsOptimistic: boolean;
    beyondCone: boolean;
    overdue: boolean;
  }[];
  missingTickets: { ask: string; from: string; needBy: string }[];
  notCommitted: { ask: string; from: string; quarter: string; status: string }[];
}

export function askPlan(rows: readonly AskRow[], notCommitted: readonly NotCommitted[]): AskPlan {
  const byStatus: Record<string, number> = {};
  for (const r of rows) {
    const [label] = askStatus(r);
    byStatus[label] = (byStatus[label] || 0) + 1;
  }
  const brief = (r: Ask) => ({ ask: r.ask.trim(), from: r.from.trim(), needBy: r.need_by || '' });
  return {
    committed: rows.length,
    byStatus,
    needAttention: rows
      .filter((r) => askOverdue(r) || r.verdict === 'at_risk' || r.verdict === 'delivered_late')
      .map((r) => ({
        ...brief(r),
        verdict: r.verdict,
        needsOptimistic: Boolean(r.needs_optimistic),
        beyondCone: Boolean(r.beyond_cone),
        overdue: askOverdue(r),
      })),
    missingTickets: rows.filter((r) => r.state === 'no_ticket').map(brief),
    notCommitted: notCommitted.map((n) => ({
      ask: n.ask.trim(),
      from: n.from.trim(),
      quarter: isText(n.quarter) ? n.quarter.trim() : '',
      status: isText(n.status) ? n.status.trim() : '',
    })),
  };
}

export function preReadPlan(reviewDate: string): { sendBy: string; sendByLabel: string } {
  const day = parseDate(reviewDate);
  if (!day) throw new Error(`not a YYYY-MM-DD date: ${reviewDate}`);
  do {
    day.setUTCDate(day.getUTCDate() - 1);
  } while (day.getUTCDay() === SUNDAY || day.getUTCDay() === SATURDAY);
  const sendBy = day.toISOString().slice(0, ISO_DATE_LENGTH);
  return { sendBy, sendByLabel: formatDate(sendBy, 'long') };
}

export interface Batch {
  label: string;
  pages: string[];
  requests: DeckRequest[];
}

/** What `buildDeck` returns: the batches for a new deck and what plan.json says about them. */
export interface NewDeck {
  title: string;
  templatePages: string[];
  slides: SlideEntry[];
  keyTopics: KeyTopicPlan[];
  groups: GroupPlan[];
  asks: AskPlan | null;
  preRead: { sendBy: string; sendByLabel: string };
  followUp: string;
  batches: Batch[];
}
