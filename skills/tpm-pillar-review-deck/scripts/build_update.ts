import { assertReview } from './build_new.ts';
import { KT_PLACEHOLDERS } from './deck_constants.ts';
import {
  agendaCells,
  agendaRows,
  allocationRuns,
  askPlan,
  type AskPlan,
  type Batch,
  capabilityLists,
  fillTokens,
  groupPlan,
  type GroupPlan,
  invalid,
  keyTopicPlan,
  type KeyTopicPlan,
  l1Ids,
  notesBlocks,
  notesStart,
  ownedText,
  pageOf,
  type SlideEntry,
  swapReq,
  tableRows,
  tokenValues,
  typedAllocations,
} from './deck_plans.ts';
import { relinkRequests, writeRuns } from './request_utils.ts';
import {
  ASK_COLUMN_WIDTHS,
  ASK_HEADER,
  ASKS_IDS,
  ASKS_PAGE,
  BOARD_COLUMN_NAMES,
  BOARD_HEADER,
  BOARD_HEADER_MERGE,
  BOARD_IDS,
  BOARD_PAGE,
  type Cell,
  COPY_COLUMN_WIDTHS,
  type DeckRequest,
  FOOTNOTES,
  KT_COUNT,
  KT_FIELDS,
  KT_SWAPS,
  type KtKey,
  type Merge,
  MILESTONE_COLUMN_WIDTHS,
  MILESTONE_HEADER,
  type ReplaceAllText,
  type Row,
  type Run,
  SOLUTION_HEADER,
  SOLUTION_IDS,
  SOLUTION_PAGE,
  TABLE_KEYS,
  type TableKey,
  TABLES,
} from './review_schema.ts';
import {
  applySwap,
  cellText,
  copyPage,
  count,
  moveSlide,
  pageStrings,
  readSnapshot,
  type Section,
  SHAPE_NAMES,
  SLIDE_LABELS,
  UPDATE_PAGES,
  UPDATE_SECTIONS,
  WIDTH_TOLERANCE,
} from './snapshot.ts';
import {
  askRows,
  boardRows,
  groupBorderRequests,
  type Grouped,
  headerRuns,
  mergeHeaderRequest,
  orderAsks,
  orderEfforts,
  orderMilestones,
  solutionRows,
} from './table_rows.ts';
import { formatDate, isText } from './text_utils.ts';

const BOARD_COLUMN_WIDTHS = COPY_COLUMN_WIDTHS;

export interface UpdateOptions {
  keep?: readonly string[];
  only?: readonly string[] | null;
}
export interface Change {
  ref: string;
  slide?: number;
  where: string;
  before?: string;
  after: string;
}
export interface Kept {
  ref: string;
  slide?: number;
  where: string;
  deck?: string;
  review?: string;
}
export interface Skipped {
  ref: string;
  slide?: number;
  where: string;
  reason: string;
}

/** What `buildUpdate` returns: the batches that bring a built deck in line with review.json. */
export interface UpdateDeck {
  mode: 'update';
  title: string;
  presentationId: string | null;
  requiredRevisionId: string;
  slides: SlideEntry[];
  keyTopics: KeyTopicPlan[];
  groups: GroupPlan[];
  asks: AskPlan | null;
  changes: Change[];
  kept: Kept[];
  skipped: Skipped[];
  unusedKeep: string[];
  batches: Batch[];
}

interface TableOptions {
  header?: Cell[];
  widths?: readonly number[];
  merge?: Merge | null;
  names?: readonly string[] | null;
}

export function buildUpdate({
  input,
  snapshot,
  options = {},
}: {
  input: unknown;
  snapshot: unknown;
  options?: UpdateOptions;
}): UpdateDeck {
  assertReview(input);
  const data = input;
  const only: readonly string[] = options.only || UPDATE_SECTIONS;
  const unknown = only.filter((s) => !UPDATE_SECTIONS.some((section) => section === s));
  if (unknown.length) throw invalid([`only: unknown section ${unknown.join(', ')}`]);
  const want = (section: Section) => only.includes(section);
  const keep = new Set(options.keep || []);
  const used = new Set<string>();
  const deck = readSnapshot(snapshot);
  const page = (id: string) => deck.pages.find((p) => p.id === id);

  const problems: string[] = [];
  for (const id of UPDATE_PAGES) {
    if (!page(id)) problems.push(`deck: slide ${id} is missing; update a deck this skill built`);
  }
  const l1Pages = deck.pages.filter((p) => /^l1_\d{2}_pg$/.test(p.id));
  if (l1Pages.length !== data.initiatives.length) {
    problems.push(
      `deck: the appendix has ${l1Pages.length} L1 slides and review.json has ${data.initiatives.length}; build a new deck to change the L1 list`
    );
  } else {
    data.initiatives.forEach((l1, i) => {
      const p = l1Pages[i];
      if (!p) return;
      const eyebrow = p.shapes.get(p.id.replace(/_pg$/, '_eb')) || '';
      const title = p.shapes.get(p.id.replace(/_pg$/, '_ti')) || '';
      if (p.id !== l1Ids(i).page || !(eyebrow.includes(l1.key) || title === l1.name.trim())) {
        problems.push(`deck: appendix slide ${i + 1} is not ${l1.key}; keep the deck's L1 order`);
      }
    });
  }
  if (problems.length) throw invalid(problems);

  const changes: Change[] = [];
  const kept: Kept[] = [];
  const skipped: Skipped[] = [];
  const structure: DeckRequest[] = [];
  const out: Record<Section, DeckRequest[]> = {
    text: [],
    agenda: [],
    milestones: [],
    board: [],
    solutions: [],
    asks: [],
    previous_actions: [],
    key_topics: [],
    product_reviews: [],
    demo_candidates: [],
    appendix: [],
    notes: [],
  };
  const topics = data.key_topics || [];
  const board = data.board && want('board') ? data.board.items : null;
  const solutions =
    data.solutions && want('solutions') ? orderEfforts(data.solutions, data.groups) : null;
  const asks = data.asks && want('asks') ? orderAsks(data.asks.items) : null;

  const ensureCopy = ({
    rows,
    pageId,
    copyOf,
    name,
    after,
    section,
  }: {
    rows: readonly unknown[] | null;
    pageId: string;
    copyOf: Readonly<Record<string, string>>;
    name: string;
    after: readonly string[];
    section: Section;
  }) => {
    const source = page('s10_pg');
    const anchor = after.map((id) => page(id)).find((p) => p !== undefined);
    if (rows && source && anchor && !page(pageId)) {
      const objectIds = Object.fromEntries(
        Object.entries(copyOf).filter(
          ([old]) => old === 's10_pg' || source.shapes.has(old) || source.tables.has(old)
        )
      );
      const copy = copyPage(source, objectIds);
      deck.pages.splice(deck.pages.indexOf(source) + 1, 0, copy);
      const at = deck.pages.indexOf(anchor) + 1;
      structure.push({ duplicateObject: { objectId: 's10_pg', objectIds } });
      structure.push({ updateSlidesPosition: { slideObjectIds: [pageId], insertionIndex: at } });
      moveSlide({ pages: deck.pages, slide: copy, insertionIndex: at });
      changes.push({
        ref: pageId,
        slide: deck.pages.indexOf(copy) + 1,
        where: name,
        before: '',
        after: `New slide after ${SLIDE_LABELS[anchor.id]}`,
      });
    } else if (!rows && page(pageId) && want(section)) {
      skipped.push({
        ref: pageId,
        where: name,
        reason: 'review.json has nothing for this slide; it is left as it is',
      });
    }
  };
  ensureCopy({
    rows: board,
    pageId: BOARD_PAGE,
    copyOf: { ...BOARD_IDS },
    name: 'Board roadmap check',
    after: ['s03_pg'],
    section: 'board',
  });
  ensureCopy({
    rows: solutions,
    pageId: SOLUTION_PAGE,
    copyOf: { ...SOLUTION_IDS },
    name: 'Key efforts by solution',
    after: [BOARD_PAGE, 's03_pg'],
    section: 'solutions',
  });
  ensureCopy({
    rows: asks,
    pageId: ASKS_PAGE,
    copyOf: { ...ASKS_IDS },
    name: `Asks of ${data.pillar.trim()}`,
    after: [SOLUTION_PAGE, BOARD_PAGE, 's03_pg'],
    section: 'asks',
  });

  const number = (id: string) => deck.pages.findIndex((p) => p.id === id) + 1;
  const label = (id: string) => {
    const known = SLIDE_LABELS[id];
    if (known) return known;
    const kt = id.match(/^kt(\d)_pg$/);
    if (kt) return `Key topic ${kt[1]}`;
    const l1 = id.match(/^l1_(\d{2})_pg$/);
    if (l1) return `Appendix: ${data.initiatives[Number(l1[1]) - 1]?.key}`;
    return `Slide added in the deck (${id})`;
  };
  const shapeWhere = (pageId: string, id: string) => {
    const suffix = id.slice(id.lastIndexOf('_') + 1);
    return `${label(pageId)}, ${SHAPE_NAMES[suffix] || id}`;
  };
  const isKept = (ref: string, entry: Omit<Kept, 'ref'>) => {
    if (!keep.has(ref)) return false;
    used.add(ref);
    kept.push({ ref, ...entry });
    return true;
  };

  const syncText = ({
    section,
    pageId,
    id,
    expected,
  }: {
    section: Section;
    pageId: string;
    id: string;
    expected: string;
  }) => {
    const p = page(pageId);
    if (!p) return;
    const where = shapeWhere(pageId, id);
    const before = p.shapes.get(id);
    if (before === undefined) {
      skipped.push({ ref: id, slide: number(pageId), where, reason: 'not on the slide' });
      return;
    }
    const current = before;
    const reqs: { replaceAllText: ReplaceAllText }[] = [];
    if (current !== expected) {
      if (current === '' || current.includes('\n')) {
        skipped.push({
          ref: id,
          slide: number(pageId),
          where,
          reason: 'the deck text is empty or has several paragraphs; edit it in the deck',
        });
        return;
      }
      if (count(pageStrings(p).join('\u0000'), current) > 1) {
        skipped.push({
          ref: id,
          slide: number(pageId),
          where,
          reason: 'the same text appears elsewhere on the slide; edit it in the deck',
        });
        return;
      }
      reqs.push(swapReq({ page: pageId, from: current, to: expected }));
    }
    if (!reqs.length) return;
    if (isKept(id, { slide: number(pageId), where, deck: before, review: expected })) return;
    changes.push({ ref: id, slide: number(pageId), where, before, after: expected });
    for (const r of reqs) {
      out[section].push(r);
      applySwap({
        page: p,
        from: r.replaceAllText.containsText.text,
        to: r.replaceAllText.replaceText,
      });
    }
  };

  const syncRuns = ({
    section,
    pageId,
    id,
    runs,
  }: {
    section: Section;
    pageId: string;
    id: string;
    runs: readonly Run[];
  }) => {
    const p = page(pageId);
    const current = p?.shapes.get(id);
    const next = cellText(runs);
    const where = shapeWhere(pageId, id);
    if (!p || current === undefined) {
      skipped.push({ ref: id, slide: number(pageId), where, reason: 'not on the slide' });
      return;
    }
    if (current === next) return;
    if (isKept(id, { slide: number(pageId), where, deck: current, review: next })) return;
    changes.push({ ref: id, slide: number(pageId), where, before: current, after: next });
    out[section].push(...writeRuns({ target: { objectId: id }, runs, clear: current !== '' }));
    p.shapes.set(id, next);
  };

  const syncTable = ({
    section,
    pageId,
    tableId,
    body,
    opts = {},
  }: {
    section: Section;
    pageId: string;
    tableId: string;
    body: readonly Row[];
    opts?: TableOptions;
  }) => {
    const p = page(pageId);
    const table = p && p.tables.get(tableId);
    if (!table) {
      problems.push(`deck: table ${tableId} is missing from ${pageId}`);
      return;
    }
    const cols = (body[0] ?? []).length;
    const headerRow = table.rows[0] ?? [];
    if (headerRow.length !== cols) {
      problems.push(`deck: ${tableId} has ${headerRow.length} columns; expected ${cols}`);
      return;
    }
    const slide = number(pageId);
    const names = opts.names || (opts.header ? opts.header.map(cellText) : headerRow);
    const have = table.rows.length - 1;
    if (body.length > have) {
      structure.push({
        insertTableRows: {
          tableObjectId: tableId,
          cellLocation: { rowIndex: have, columnIndex: 0 },
          insertBelow: true,
          number: body.length - have,
        },
      });
      for (let r = have; r < body.length; r++) {
        table.rows.push(Array.from({ length: cols }, () => ''));
      }
    }
    for (let r = have; r > body.length; r--) {
      const ref = `${tableId}:${r}`;
      const where = `${label(pageId)}, row ${r} removed`;
      const before = (table.rows[r] ?? []).filter(Boolean).join(' | ');
      if (isKept(ref, { slide, where, deck: before, review: '' })) continue;
      structure.push({
        deleteTableRow: { tableObjectId: tableId, cellLocation: { rowIndex: r, columnIndex: 0 } },
      });
      changes.push({ ref, slide, where, before, after: '' });
      table.rows.splice(r, 1);
    }
    const widths = opts.widths;
    if (widths) {
      const off = widths.some((w, c) => Math.abs((table.widths[c] || 0) - w) > WIDTH_TOLERANCE);
      const ref = `${tableId}:widths`;
      const entry = { slide, where: `${label(pageId)}, column widths` };
      if (off && !isKept(ref, { ...entry, deck: table.widths.join(', ') })) {
        changes.push({
          ref,
          ...entry,
          before: table.widths.join(', '),
          after: widths.join(', '),
        });
        widths.forEach((magnitude, c) => {
          out[section].push({
            updateTableColumnProperties: {
              objectId: tableId,
              columnIndices: [c],
              tableColumnProperties: { columnWidth: { magnitude, unit: 'EMU' } },
              fields: 'columnWidth',
            },
          });
        });
        table.widths = [...widths];
      }
    }
    const write = ({ r, c, runs }: { r: number; c: number; runs: readonly Run[] }) => {
      if (table.covered && table.covered.has(`${r}:${c}`)) return;
      const row = table.rows[r];
      const current = row?.[c];
      const next = cellText(runs);
      if (current === next) {
        out[section].push(
          ...relinkRequests(
            { objectId: tableId, cellLocation: { rowIndex: r, columnIndex: c } },
            runs
          )
        );
        return;
      }
      const ref = `${tableId}:${r}:${c}`;
      const where = `${label(pageId)}, ${r ? `row ${r}` : 'header'}, ${names[c]}`;
      if (isKept(ref, { slide, where, deck: current, review: next })) return;
      changes.push({ ref, slide, where, before: current, after: next });
      const target = { objectId: tableId, cellLocation: { rowIndex: r, columnIndex: c } };
      out[section].push(...writeRuns({ target, runs, clear: current !== '' }));
      if (row) row[c] = next;
    };
    if (opts.header) opts.header.forEach((runs, c) => write({ r: 0, c, runs }));
    const m = opts.merge;
    if (m && !(table.covered && table.covered.has(`0:${m.column + 1}`))) {
      const ref = `${tableId}:merge`;
      const entry = {
        slide,
        where: `${label(pageId)}, header, ${names[m.column]} spans ${m.span}`,
      };
      if (!isKept(ref, { ...entry, deck: 'separate cells' })) {
        changes.push({ ref, ...entry, before: 'separate cells', after: 'one merged cell' });
        out[section].push(mergeHeaderRequest(tableId, m));
        table.covered = table.covered || new Set();
        for (let k = 1; k < m.span; k++) table.covered.add(`0:${m.column + k}`);
      }
    }
    body.forEach((cells, i) => cells.forEach((runs, c) => write({ r: i + 1, c, runs })));
  };

  const values = tokenValues(data);
  const hasBoard = Boolean(data.board && page(BOARD_PAGE));
  const hasSolutions = Boolean(data.solutions && page(SOLUTION_PAGE));
  const hasAsks = Boolean(data.asks && page(ASKS_PAGE));
  const footnotes = [
    ...FOOTNOTES,
    BOARD_IDS.s10_nt,
    SOLUTION_IDS.s10_nt,
    ASKS_IDS.s10_nt,
    ...l1Pages.map((p) => p.id.replace(/_pg$/, '_src')),
  ];
  for (const id of footnotes) {
    const section = id.startsWith('l1_') ? 'appendix' : 'text';
    const p = page(pageOf(id));
    const before = p?.shapes.get(id);
    if (!want(section) || !p || before === undefined) continue;
    const slide = number(p.id);
    const where = shapeWhere(p.id, id);
    if (isKept(id, { slide, where, deck: before, review: '' })) continue;
    changes.push({ ref: id, slide, where, before, after: '' });
    out[section].push({ deleteObject: { objectId: id } });
    p.shapes.delete(id);
  }
  for (const t of ownedText({
    data,
    hasBoard,
    hasSolutions,
    hasAsks,
    l1Pages: l1Pages.map((p) => p.id),
  })) {
    const section = t.id === 's12_su' || t.id.startsWith('l1_') ? 'appendix' : 'text';
    if (!want(section)) continue;
    syncText({ section, pageId: t.page, id: t.id, expected: fillTokens(t.short, values) });
  }

  for (let n = 1; n <= KT_COUNT; n++) {
    const pageId = `kt${n}_pg`;
    const p = page(pageId);
    const topic = topics[n - 1];
    if (p && want('text')) {
      for (const [from, to] of KT_SWAPS) {
        if (!pageStrings(p).some((t) => t.includes(from))) continue;
        out.text.push(swapReq({ page: pageId, from, to }));
        applySwap({ page: p, from, to });
        changes.push({
          ref: pageId,
          slide: number(pageId),
          where: `Key topic ${n}, label`,
          before: from,
          after: to,
        });
      }
    }
    if (!topic || !want('key_topics')) continue;
    if (!p) {
      skipped.push({ ref: pageId, where: `Key topic ${n}`, reason: 'the slide was deleted' });
      continue;
    }
    const slide = number(pageId);
    const lines: Partial<Record<'title' | KtKey, () => string | undefined>> = {
      title: () => p.shapes.get(`kt${n}_ti`),
      horizon: () => (p.shapes.get(`kt${n}_su`) || '').match(/^(?:When|Time Horizon): (.*)$/)?.[1],
      owner: () =>
        (p.shapes.get(`kt${n}_own`) || '').match(
          /^Owner: (.*?) {2,}(?:Related L2|Supports): /
        )?.[1],
      related: () =>
        (p.shapes.get(`kt${n}_own`) || '').match(/ {2,}(?:Related L2|Supports): (.*)$/)?.[1],
    };
    const fields: [key: 'title' | KtKey, prompt: string, value: string | null | undefined][] = [
      ['title', `[Key topic ${n}]`, topic.title],
      ...KT_FIELDS.map(([token, f]): [KtKey, string, string | null | undefined] => [
        f.key,
        KT_PLACEHOLDERS[token],
        topic[f.key],
      ]),
    ];
    for (const [key, prompt, value] of fields) {
      if (!isText(value)) continue;
      const ref = `${pageId}:${key}`;
      const where = `Key topic ${n}, ${key}`;
      const text = value.trim();
      const strings = pageStrings(p);
      const read = lines[key];
      const current = read ? read() : null;
      let from: string | null = null;
      if (strings.some((t) => t.includes(prompt))) from = prompt;
      else if (read && isText(current) && current !== text) {
        if (current.includes('\n') || count(strings.join('\u0000'), current) > 1) {
          skipped.push({
            ref,
            slide,
            where,
            reason: 'the deck text has several paragraphs or appears twice; edit it in the deck',
          });
          continue;
        }
        from = current;
      } else if (!read && !strings.some((t) => t.includes(text))) {
        skipped.push({
          ref,
          slide,
          where,
          reason: 'the card already has other text; edit it in the deck',
        });
      }
      if (!from) continue;
      if (isKept(ref, { slide, where, deck: from, review: text })) continue;
      changes.push({ ref, slide, where, before: from, after: text });
      out.key_topics.push(swapReq({ page: pageId, from, to: text }));
      applySwap({ page: p, from, to: text });
    }
  }

  const slides = deck.pages.map((p, i) => ({ number: i + 1, objectId: p.id, label: label(p.id) }));
  if (want('agenda')) {
    const kts = slides.filter((sl) => /^kt\d_pg$/.test(sl.objectId));
    const firstKt = kts[0];
    const lastKt = kts.at(-1);
    const span = firstKt && lastKt ? slides.slice(firstKt.number - 1, lastKt.number) : [];
    const filled = span.filter((sl) => {
      const kt = sl.objectId.match(/^kt(\d)_pg$/);
      if (!kt) return true;
      const title = page(sl.objectId)?.shapes.get(`kt${kt[1]}_ti`);
      return isText(title) && !title.startsWith('[Key topic');
    }).length;
    syncTable({
      section: 'agenda',
      pageId: 's02_pg',
      tableId: 's02_tb',
      body: agendaCells(agendaRows({ slides, keyTopicCount: filled, pillar: data.pillar.trim() })),
    });
  }
  const reviewTable = (key: Exclude<TableKey, 'milestones'>): Row[] => {
    if (key === 'previous_actions') return tableRows(key, data.previous_actions);
    if (key === 'product_reviews') return tableRows(key, data.product_reviews);
    return tableRows(key, data.demo_candidates);
  };
  for (const key of TABLE_KEYS) {
    const pageId = pageOf(TABLES[key]);
    if (key !== 'milestones' && want(key)) {
      syncTable({ section: key, pageId, tableId: TABLES[key], body: reviewTable(key) });
    }
  }
  const groups: DeckRequest[] = [];
  const syncGrouped = ({
    section,
    pageId,
    tableId,
    rows,
    items,
    header,
    widths = COPY_COLUMN_WIDTHS,
    merge = null,
    names = null,
  }: {
    section: Section;
    pageId: string;
    tableId: string;
    rows: readonly Row[];
    items: readonly Grouped[];
    header: readonly string[];
    widths?: readonly number[];
    merge?: Merge | null;
    names?: readonly string[] | null;
  }) => {
    const before = changes.length;
    syncTable({
      section,
      pageId,
      tableId,
      body: rows,
      opts: { header: headerRuns(header), widths, merge, names },
    });
    const touched = changes
      .slice(before)
      .some((c) => c.ref.startsWith(`${tableId}:`) && !c.ref.endsWith(':widths'));
    if (touched) groups.push(...groupBorderRequests(tableId, items));
  };
  if (want('milestones')) {
    const table = page('s03_pg')?.tables.get('s03_tb');
    if (table && table.rows[0]?.length === MILESTONE_HEADER.length - 1) {
      structure.push({
        insertTableColumns: {
          tableObjectId: 's03_tb',
          cellLocation: { rowIndex: 0, columnIndex: 0 },
          insertRight: false,
          number: 1,
        },
      });
      for (const row of table.rows) row.unshift('');
      table.widths.unshift(0);
      changes.push({
        ref: 's03_tb:column',
        slide: number('s03_pg'),
        where: `${label('s03_pg')}, new first column`,
        before: '',
        after: MILESTONE_HEADER[0],
      });
    }
    const milestones = orderMilestones(data);
    syncGrouped({
      section: 'milestones',
      pageId: 's03_pg',
      tableId: 's03_tb',
      rows: tableRows('milestones', milestones),
      items: milestones,
      header: MILESTONE_HEADER,
      widths: MILESTONE_COLUMN_WIDTHS,
    });
  }
  if (board) {
    syncGrouped({
      section: 'board',
      pageId: BOARD_PAGE,
      tableId: 'bd_tb',
      rows: boardRows(board),
      items: board,
      header: BOARD_HEADER,
      widths: BOARD_COLUMN_WIDTHS,
      merge: BOARD_HEADER_MERGE,
      names: BOARD_COLUMN_NAMES,
    });
  }
  if (solutions) {
    syncGrouped({
      section: 'solutions',
      pageId: SOLUTION_PAGE,
      tableId: 'sl_tb',
      rows: solutionRows(solutions),
      items: solutions,
      header: SOLUTION_HEADER,
    });
  }
  if (asks) {
    syncGrouped({
      section: 'asks',
      pageId: ASKS_PAGE,
      tableId: 'ak_tb',
      rows: askRows(asks),
      items: asks,
      header: ASK_HEADER,
      widths: ASK_COLUMN_WIDTHS,
    });
  }
  if (want('appendix')) {
    data.initiatives.forEach((l1, i) => {
      const { prefix, page: pageId } = l1Ids(i);
      const lists = capabilityLists(l1.capabilities);
      const p = page(pageId);
      if (!p) return;
      const shapes = p.shapes;
      const namesBefore = shapes.get(`${prefix}_fc`);
      syncRuns({ section: 'appendix', pageId, id: `${prefix}_fc`, runs: lists.fc });
      syncRuns({ section: 'appendix', pageId, id: `${prefix}_sc`, runs: lists.sc });
      const alloc = shapes.get(`${prefix}_ac`);
      if (alloc !== undefined && namesBefore !== undefined) {
        const typed = typedAllocations(namesBefore, alloc);
        const namesNow = (shapes.get(`${prefix}_fc`) ?? '').split('\n');
        syncRuns({
          section: 'appendix',
          pageId,
          id: `${prefix}_ac`,
          runs: allocationRuns({
            names: namesNow,
            typed,
            builtNames: cellText(lists.fc).split('\n'),
            builtRuns: lists.ac,
          }),
        });
      }
    });
  }
  if (want('notes')) {
    for (const [pageId, block] of notesBlocks(
      data,
      deck.pages.map((p) => p.id)
    )) {
      const p = page(pageId);
      if (!p) continue;
      const ref = `${pageId}:notes`;
      const slide = number(pageId);
      const where = `${label(pageId)}, speaker notes`;
      if (!p.notes || p.notes.text === null) {
        const reason = p.notes
          ? 'the read left out the speaker notes; read the deck with the fields in slides_flow.md'
          : 'the slide is new; run the update again after this one to fill its notes';
        skipped.push({ ref, slide, where, reason });
        continue;
      }
      const text = p.notes.text;
      const start = notesStart(text);
      const before = start < 0 ? '' : text.slice(start);
      if (before === block) continue;
      if (isKept(ref, { slide, where, deck: before, review: block })) continue;
      changes.push({ ref, slide, where, before, after: block });
      const objectId = p.notes.id;
      if (start >= 0) {
        out.notes.push({
          deleteText: {
            objectId,
            textRange: { type: 'FIXED_RANGE', startIndex: start, endIndex: text.length },
          },
        });
        out.notes.push({ insertText: { objectId, insertionIndex: start, text: block } });
        p.notes.text = text.slice(0, start) + block;
      } else {
        const add = text ? `\n${block}` : block;
        out.notes.push({ insertText: { objectId, insertionIndex: text.length, text: add } });
        p.notes.text = text + add;
      }
    }
  }
  if (problems.length) throw invalid(problems);

  const batches = [
    { label: 'structure: board and key effort slides, table rows', pages: [], requests: structure },
    { label: 'shorter slide text', pages: [], requests: out.text },
    { label: 'agenda', pages: ['s02_pg'], requests: out.agenda },
    { label: 'milestones table', pages: ['s03_pg'], requests: out.milestones },
    { label: 'board roadmap table', pages: [BOARD_PAGE], requests: out.board },
    { label: 'key efforts table', pages: [SOLUTION_PAGE], requests: out.solutions },
    { label: 'asks table', pages: [ASKS_PAGE], requests: out.asks },
    { label: 'previous actions table', pages: ['s04_pg'], requests: out.previous_actions },
    { label: 'key topic prompts', pages: [], requests: out.key_topics },
    { label: 'product review table', pages: ['s10_pg'], requests: out.product_reviews },
    { label: 'demo candidates table', pages: ['dm_pg'], requests: out.demo_candidates },
    { label: 'appendix', pages: l1Pages.map((p) => p.id), requests: out.appendix },
    { label: 'speaker notes', pages: [], requests: out.notes },
    {
      label: 'row groups',
      pages: ['s03_pg', BOARD_PAGE, SOLUTION_PAGE, ASKS_PAGE],
      requests: groups,
    },
  ].filter((b) => b.requests.length);

  return {
    mode: 'update',
    title:
      deck.title || `${data.pillar.trim()} Pillar Review ${formatDate(data.review_date, 'title')}`,
    presentationId: deck.presentationId,
    requiredRevisionId: deck.revisionId,
    slides,
    keyTopics: keyTopicPlan(topics),
    groups: groupPlan(data),
    asks: asks ? askPlan(asks, data.asks?.not_committed || []) : null,
    changes,
    kept,
    skipped,
    unusedKeep: [...keep].filter((ref) => !used.has(ref)),
    batches,
  };
}
