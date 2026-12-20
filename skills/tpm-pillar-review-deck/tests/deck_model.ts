import assert from 'node:assert/strict';

import { buildDeck } from '../scripts/build_new.ts';
import { buildUpdate, type UpdateDeck, type UpdateOptions } from '../scripts/build_update.ts';
import type { DeckRequest, Review, TextTarget } from '../scripts/review_schema.ts';
import type { Snapshot, SnapshotCell, SnapshotText } from '../scripts/snapshot.ts';
import { at, example, insertedText, must, requests, type WithAsks } from './build_fixtures.ts';

export function tokenRequests(data: Review) {
  return requests(buildDeck(data), 'tokens on every slide').map((r) =>
    must(r.replaceAllText, 'replaceAllText')
  );
}

export function tokenValues(data: Review) {
  const reqs = tokenRequests(data);
  return {
    on: (page: string, token: string) =>
      must(
        reqs.find((r) => r.pageObjectIds?.[0] === page && r.containsText.text === `{{${token}}}`),
        `${token} on ${page}`
      ).replaceText,
    list: must(reqs.find((r) => r.containsText.text === '{{KEY_TOPIC_LIST}}')).replaceText,
  };
}

export function borderWeights(reqs: readonly DeckRequest[], objectId: string): number[] {
  return reqs
    .map((r) => must(r.updateTableBorderProperties, 'updateTableBorderProperties'))
    .filter((r) => r.objectId === objectId)
    .map((r) => r.tableBorderProperties.weight.magnitude);
}

interface ModelShape {
  objectId: string;
  text: string;
}
interface ModelSpan {
  span?: number;
  covered?: boolean;
}
interface ModelTable {
  objectId: string;
  rows: string[][];
  widths: number[];
  spans?: Record<string, ModelSpan>;
  borders?: Record<number, number>;
}
type ModelElement = ModelShape | ModelTable;
export interface ModelPage {
  objectId: string;
  elements: ModelElement[];
  notes?: ModelShape;
}
type Model = ModelPage[];

export function shape(objectId: string, text: string): ModelShape {
  return { objectId, text };
}

function table({
  objectId,
  header,
  bodyRows,
}: {
  objectId: string;
  header: readonly string[];
  bodyRows: number;
}): ModelTable {
  const rows = [[...header], ...Array.from({ length: bodyRows }, () => header.map(() => '[Row]'))];
  return { objectId, rows, widths: header.map(() => 1000000) };
}

function tableSlide({
  prefix,
  title,
  subtitle,
  note,
  header,
  bodyRows = 1,
}: {
  prefix: string;
  title: string;
  subtitle: string;
  note: string;
  header: readonly string[];
  bodyRows?: number;
}): ModelPage {
  return {
    objectId: `${prefix}_pg`,
    elements: [
      shape(`${prefix}_eb`, '{{PILLAR_UPPER}} PILLAR REVIEW'),
      shape(`${prefix}_ti`, title),
      shape(`${prefix}_su`, subtitle),
      table({ objectId: `${prefix}_tb`, header, bodyRows }),
      shape(`${prefix}_nt`, note),
      shape(`${prefix}_ft`, '{{PILLAR}} Pillar Review  |  {{REVIEW_DATE_SHORT}}'),
    ],
  };
}

function templateModel(): Model {
  const tmpl = (id: string) =>
    must(
      SHORT.find(([shapeId]) => shapeId === id),
      id
    )[1];
  const note = (page: keyof typeof PREFIXES, id: string) => `${PREFIXES[page]}${tmpl(id)}`;
  const kt = (n: number): ModelPage => ({
    objectId: `kt${n}_pg`,
    elements: [
      shape(`kt${n}_ti`, '{{KT_TITLE}}  Pillar key topic'),
      shape(`kt${n}_su`, 'Time Horizon: {{KT_HORIZON}}'),
      shape(`kt${n}_c0`, 'WHERE WE ARE\n\n{{KT_CONTEXT}}'),
      shape(`kt${n}_c1`, 'OPTIONS\n\n{{KT_OPTIONS}}'),
      shape(`kt${n}_c2`, 'ASK OF LEADERSHIP\n\n{{KT_ASK}}'),
      shape(`kt${n}_own`, 'Owner: {{KT_OWNER}}    Related L2: {{KT_RELATED}}'),
    ],
  });
  const l1Shapes: [suffix: string, text: string][] = [
    ['eb', '{{PILLAR_UPPER}}  |  INITIATIVES  |  {{L1_KEY}}'],
    ['ti', '{{L1_NAME}}'],
    ['ld', '{{L1_TAGLINE}}'],
    ['ds', '{{L1_VISION}}'],
    ['pp', 'PM {{L1_PM}}   ENG {{L1_ENG}}\nUXD {{L1_UXD}}   TPM {{L1_TPM}}'],
    ['al', 'Allocation (30d) {{L1_ALLOC}}'],
    ['ns', 'NORTH STAR METRIC\n{{L1_NORTH_STAR}}'],
    ['th', ''],
    ['h1', 'Capability (L2)'],
    ['h2', '{{QUARTER}} status'],
    ['h3', 'Alloc'],
    ['bg', ''],
    ['fc', 'TPMO-000  [L2 capability name]'],
    ['ac', '—%'],
    ['sc', '● [Next milestone]'],
    ['lg', '● On track'],
    [
      'src',
      'Health and C0/EAP/GA dates from Jira ({{JIRA_AS_OF}}). C0 = Customer Zero, EAP = early access, GA = general availability.',
    ],
    ['ft', '{{PILLAR}} Pillar Review  |  {{REVIEW_DATE_SHORT}}'],
  ];
  return [
    { objectId: 's01_pg', elements: [shape('s01_ti', '{{PILLAR}} Pillar Review')] },
    {
      objectId: 's02_pg',
      elements: [
        shape('s02_ti', 'Agenda'),
        table({ objectId: 's02_tb', header: ['#', 'Agenda item', 'Time', 'Slides'], bodyRows: 7 }),
      ],
    },
    tableSlide({
      prefix: 's03',
      title: tmpl('s03_ti'),
      subtitle: tmpl('s03_su'),
      note: note('s03_pg', 's03_nt'),
      header: ['L2', 'Gate', 'Date', 'Remarks'],
    }),
    tableSlide({
      prefix: 's04',
      title: tmpl('s04_ti'),
      subtitle: tmpl('s04_su'),
      note: `${PREFIXES.s04_pg}From the Actions slide of the {{PREV_REVIEW_DATE}} review. Each item is Done, In progress, Blocked, or Dropped. Discussion notes: [AI drafts after the meeting, only for topics discussed]`,
      header: ['Action', 'Owner', 'Due', 'Status'],
    }),
    kt(1),
    kt(2),
    kt(3),
    tableSlide({
      prefix: 's10',
      title: tmpl('s10_ti'),
      subtitle: tmpl('s10_su'),
      note: note('s10_pg', 's10_nt'),
      header: ['L2', 'Gate', 'Presenter', 'Outcome', 'Date'],
    }),
    tableSlide({
      prefix: 'dm',
      title: tmpl('dm_ti'),
      subtitle: tmpl('dm_su'),
      note: note('dm_pg', 'dm_nt'),
      header: ['L2', 'Milestone', 'Presenter', 'Why', 'Ready'],
    }),
    tableSlide({
      prefix: 's11',
      title: tmpl('s11_ti'),
      subtitle: tmpl('s11_su'),
      note: note('s11_pg', 's11_nt'),
      header: ['Action', 'Owner', 'Due', 'Status'],
      bodyRows: 5,
    }),
    {
      objectId: 's12_pg',
      elements: [
        shape('s12_ti', 'Appendix: L1/L2 Hierarchy'),
        shape(
          's12_su',
          'One slide per L1 initiative with its L2 capabilities, from Jira as of {{JIRA_AS_OF}}.'
        ),
      ],
    },
    {
      objectId: 's13_pg',
      elements: l1Shapes.map(([suffix, text]) => shape(`s13_${suffix}`, text)),
    },
  ];
}

const SHORT: readonly (readonly [string, string])[] = [
  ['s03_ti', 'Milestones Achieved since Previous Review'],
  ['s03_su', 'Stage gates and releases reached since {{PREV_REVIEW_DATE}}'],
  [
    's03_nt',
    'Filled from Jira (C0, EAP, and GA dates and status updates as of {{JIRA_AS_OF}}). Every launch row carries data or customer feedback, or says it is pending. Discussion notes: [AI drafts after the meeting, only for topics discussed]',
  ],
  ['s04_ti', 'Action Items from Previous Review'],
  ['s04_su', 'Closing the loop on commitments from the last review.'],
  ['s10_ti', 'Product Review Rollup'],
  [
    's10_su',
    'Product reviews since the previous review: stage gate, decision sought, and outcome.',
  ],
  [
    's10_nt',
    'From the Product Review Sign-Up Sheet ({{PILLAR}} tab), reviews from {{PREV_REVIEW_DATE}} to {{REVIEW_DATE_SHORT}}. Conditions and follow-ups carry into the Actions slide. Discussion notes: [AI drafts after the meeting]',
  ],
  ['dm_ti', 'Demo Candidates for All P&T Product Reveals'],
  [
    'dm_su',
    'Recent launches and reviewed work worth showing all of P&T, with a presenter and a ready date.',
  ],
  [
    'dm_nt',
    'Proposed from milestones achieved and product reviews; pillar leads confirm each candidate and presenter. Discussion notes: [AI drafts after the meeting]',
  ],
  ['s11_ti', 'Actions & Next Steps from Current Review'],
  [
    's11_su',
    'Actions and decisions from today’s discussion, with an owner and a due date for each.',
  ],
  [
    's11_nt',
    "Give each action an owner and a due date. The next review's action item check reads this slide. Session ID: {{PILLAR}} {{SESSION_DATE}}. Discussion notes: [AI drafts after the meeting]",
  ],
];
const PREFIXES = {
  s03_pg: 'Section 1 · ~10 min. ',
  s04_pg: 'Section 2 · ~5 min. ',
  s10_pg: 'Section 4 · ~5 min. ',
  dm_pg: 'Section 5 · ~5 min. ',
  s11_pg: 'Section 6 · ~5 min. ',
};

function isTable(el: ModelElement): el is ModelTable {
  return 'rows' in el;
}

export function findElement(model: Model, objectId: string): ModelElement {
  for (const page of model) {
    const el = page.elements.find((e) => e.objectId === objectId);
    if (el) return el;
    if (page.notes && page.notes.objectId === objectId) return page.notes;
  }
  throw new Error(`no element ${objectId}`);
}

export function findShape(model: Model, objectId: string): ModelShape {
  const el = findElement(model, objectId);
  assert.ok(!isTable(el), `${objectId} is a table`);
  return el;
}

export function findTable(model: Model, objectId: string): ModelTable {
  const el = findElement(model, objectId);
  assert.ok(isTable(el), `${objectId} is not a table`);
  return el;
}

// Every slide has a speaker notes shape, with an id the API picks.
function withNotes(model: Model): Model {
  for (const page of model)
    page.notes = page.notes || { objectId: `${page.objectId}_sn`, text: '' };
  return model;
}

interface TextSlot {
  get(): string;
  set(text: string): void;
}

function textTarget(model: Model, req: TextTarget): TextSlot {
  const el = findElement(model, req.objectId);
  if (!req.cellLocation) {
    assert.ok(!isTable(el), `${req.objectId} is a table`);
    return {
      get: () => el.text,
      set: (t) => {
        el.text = t;
      },
    };
  }
  assert.ok(isTable(el), `${req.objectId} is not a table`);
  const { rowIndex, columnIndex } = req.cellLocation;
  const row = el.rows[rowIndex];
  assert.ok(row && columnIndex < row.length, `no cell ${rowIndex},${columnIndex}`);
  assert.ok(
    !el.spans?.[`${rowIndex}:${columnIndex}`]?.covered,
    `cell ${rowIndex},${columnIndex} of ${req.objectId} is inside a merged cell`
  );
  return {
    get: () => at(row, columnIndex),
    set: (t) => {
      row[columnIndex] = t;
    },
  };
}

export function apply(model: Model, reqs: readonly DeckRequest[]): Model {
  for (const req of reqs) {
    if (req.duplicateObject) {
      const r = req.duplicateObject;
      const i = model.findIndex((p) => p.objectId === r.objectId);
      const id = (old: string) => {
        const mapped = r.objectIds[old];
        assert.ok(mapped, `duplicate of ${r.objectId} leaves ${old} unmapped`);
        return mapped;
      };
      const copy = structuredClone(at(model, i));
      copy.objectId = id(copy.objectId);
      for (const el of copy.elements) el.objectId = id(el.objectId);
      if (copy.notes) copy.notes.objectId = `${copy.objectId}_sn`;
      model.splice(i + 1, 0, copy);
    } else if (req.updateSlidesPosition) {
      const r = req.updateSlidesPosition;
      const slide = must(
        model.find((p) => p.objectId === r.slideObjectIds[0]),
        'slide to move'
      );
      const from = model.indexOf(slide);
      model.splice(from, 1);
      model.splice(from < r.insertionIndex ? r.insertionIndex - 1 : r.insertionIndex, 0, slide);
    } else if (req.deleteObject) {
      const r = req.deleteObject;
      const i = model.findIndex((p) => p.objectId === r.objectId);
      if (i >= 0) model.splice(i, 1);
      else {
        const page = model.find((p) => p.elements.some((e) => e.objectId === r.objectId));
        assert.ok(page, `no object ${r.objectId} to delete`);
        page.elements = page.elements.filter((e) => e.objectId !== r.objectId);
      }
    } else if (req.insertTableRows) {
      const r = req.insertTableRows;
      const el = findTable(model, r.tableObjectId);
      const blank = () => at(el.rows, 0).map(() => '');
      el.rows.splice(r.cellLocation.rowIndex + 1, 0, ...Array.from({ length: r.number }, blank));
    } else if (req.insertTableColumns) {
      const r = req.insertTableColumns;
      const el = findTable(model, r.tableObjectId);
      const index = r.cellLocation.columnIndex + (r.insertRight ? 1 : 0);
      for (const row of el.rows) {
        row.splice(index, 0, ...Array.from({ length: r.number }, () => ''));
      }
      el.widths.splice(index, 0, ...Array.from({ length: r.number }, () => 0));
    } else if (req.deleteTableRow) {
      const r = req.deleteTableRow;
      findTable(model, r.tableObjectId).rows.splice(r.cellLocation.rowIndex, 1);
    } else if (req.updateTableColumnProperties) {
      const r = req.updateTableColumnProperties;
      findTable(model, r.objectId).widths[at(r.columnIndices, 0)] =
        r.tableColumnProperties.columnWidth.magnitude;
    } else if (req.replaceAllText) {
      const r = req.replaceAllText;
      const pages = model.filter((p) => !r.pageObjectIds || r.pageObjectIds.includes(p.objectId));
      const swap = (t: string) => t.split(r.containsText.text).join(r.replaceText);
      for (const p of pages) {
        for (const el of p.elements) {
          if (isTable(el)) el.rows = el.rows.map((row) => row.map(swap));
          else el.text = swap(el.text);
        }
      }
    } else if (req.deleteText) {
      const r = req.deleteText;
      const t = textTarget(model, r);
      assert.notEqual(t.get(), '', `deleteText on empty ${r.objectId}`);
      if (r.textRange.type === 'FIXED_RANGE') {
        const startIndex = must(r.textRange.startIndex, 'startIndex');
        const endIndex = must(r.textRange.endIndex, 'endIndex');
        assert.ok(endIndex <= t.get().length, `deleteText past the end of ${r.objectId}`);
        t.set(t.get().slice(0, startIndex) + t.get().slice(endIndex));
      } else t.set('');
    } else if (req.insertText) {
      const r = req.insertText;
      const t = textTarget(model, r);
      const index = r.insertionIndex || 0;
      assert.ok(index <= t.get().length, `insertText past the end of ${r.objectId}`);
      t.set(t.get().slice(0, index) + r.text + t.get().slice(index));
    } else if (req.mergeTableCells) {
      // Slides keeps every merged cell's text, so the builder empties the covered ones first.
      const r = req.mergeTableCells;
      const el = findTable(model, r.objectId);
      const { rowIndex, columnIndex } = r.tableRange.location;
      const spans = el.spans || {};
      el.spans = spans;
      spans[`${rowIndex}:${columnIndex}`] = { span: r.tableRange.columnSpan };
      for (let k = 1; k < r.tableRange.columnSpan; k++) {
        assert.equal(
          at(el.rows, rowIndex)[columnIndex + k],
          '',
          'merging a cell that still has text'
        );
        spans[`${rowIndex}:${columnIndex + k}`] = { covered: true };
      }
    } else if (req.updateTableBorderProperties) {
      const r = req.updateTableBorderProperties;
      const el = findTable(model, r.objectId);
      const borders = el.borders || {};
      el.borders = borders;
      borders[r.tableRange.location.rowIndex] = r.tableBorderProperties.weight.magnitude;
    } else if (req.updateTextStyle) {
      const r = req.updateTextStyle;
      const t = textTarget(model, r);
      const endIndex = must(r.textRange.endIndex, 'endIndex');
      assert.ok(endIndex <= t.get().length, `style past the end of ${r.objectId}`);
    } else {
      throw new Error(`the stand-in does not handle ${Object.keys(req).join(', ')}`);
    }
  }
  return model;
}

function snapshotText(t: string): SnapshotText | undefined {
  return t === '' ? undefined : { textElements: [{}, { textRun: { content: `${t}\n` } }] };
}

function tableCells({
  el,
  row,
  r,
}: {
  el: ModelTable;
  row: readonly string[];
  r: number;
}): SnapshotCell[] {
  // The API leaves the cells a merge covers out of the row.
  return row.flatMap((t, c) => {
    const span = el.spans?.[`${r}:${c}`];
    if (span && span.covered) return [];
    return [
      {
        location: { rowIndex: r, columnIndex: c },
        columnSpan: span ? span.span : 1,
        ...(t ? { text: snapshotText(t) } : {}),
      },
    ];
  });
}

export function snapshotOf(model: Model, revisionId = 'rev-1'): Snapshot {
  return {
    presentationId: 'deck-1',
    revisionId,
    slides: model.map((p) => ({
      objectId: p.objectId,
      ...(p.notes
        ? {
            slideProperties: {
              notesPage: {
                notesProperties: { speakerNotesObjectId: p.notes.objectId },
                pageElements: [
                  { objectId: `${p.objectId}_np`, shape: {} },
                  {
                    objectId: p.notes.objectId,
                    shape: p.notes.text ? { text: snapshotText(p.notes.text) } : {},
                  },
                ],
              },
            },
          }
        : {}),
      pageElements: p.elements.map((el) =>
        isTable(el)
          ? {
              objectId: el.objectId,
              table: {
                rows: el.rows.length,
                columns: at(el.rows, 0).length,
                tableColumns: el.widths.map((magnitude) => ({
                  columnWidth: { magnitude, unit: 'EMU' },
                })),
                tableRows: el.rows.map((row, r) => ({ tableCells: tableCells({ el, row, r }) })),
              },
            }
          : { objectId: el.objectId, shape: el.text ? { text: snapshotText(el.text) } : {} }
      ),
    })),
  };
}

export function built(data: Review, skip: readonly string[] = []): Model {
  const deck = buildDeck(data);
  const model = withNotes(templateModel());
  for (const b of deck.batches) if (!skip.includes(b.label)) apply(model, b.requests);
  if (!skip.includes('speaker notes')) {
    const notes = buildUpdate({
      input: data,
      snapshot: snapshotOf(model),
      options: { only: ['notes'] },
    });
    for (const b of notes.batches) apply(model, b.requests);
  }
  return model;
}

export function update({
  model,
  data,
  options,
}: {
  model: Model;
  data: Review;
  options?: UpdateOptions;
}): UpdateDeck {
  const plan = buildUpdate({ input: data, snapshot: snapshotOf(model), options });
  for (const b of plan.batches) apply(model, b.requests);
  return plan;
}

export function cell({
  model,
  tableId,
  row,
  col,
}: {
  model: Model;
  tableId: string;
  row: number;
  col: number;
}): string {
  return at(at(findTable(model, tableId).rows, row), col);
}

export function changeOf(plan: UpdateDeck, ref: string) {
  return must(
    plan.changes.find((c) => c.ref === ref),
    `change ${ref}`
  );
}

export function asksData(): WithAsks {
  const asks: WithAsks['asks'] = {
    items: [
      {
        ask: 'Solution creation for NextGen Carbon',
        from: 'Sustainability',
        l2: 'TPMO-1579',
        ticket: 'OMR-478',
        need_by: '2026-11-20',
        state: 'no_children',
        verdict: 'unknown',
        cone_url: 'https://cone.example.com/exec#forecast/OMR-478',
      },
      {
        ask: 'Script IAM scopes',
        from: 'AI & Automation',
        l2: 'TPMO-1239',
        ticket: 'WADMIN-27156',
        need_by: '2026-10-31',
        state: 'delivered',
        verdict: 'delivered',
        delivered_on: '2026-10-30',
      },
      {
        ask: 'Request access for supporting docs',
        from: 'AI & Automation',
        l2: 'TPMO-1400',
        ticket: 'AS-6421',
        need_by: '2026-11-01',
        state: 'forecast',
        verdict: 'at_risk',
        needs_optimistic: true,
        forecast: { earliest: '2026-10-28', average: '2026-11-10', latest: '2026-12-01' },
        cone_url: 'https://cone.example.com/exec#forecast/AS-6421',
      },
      {
        ask: 'Projects-aware DPE/APE',
        from: 'Financial Reporting',
        l2: 'TPMO-1503',
        ticket: '',
        need_by: '2026-12-31',
        state: 'no_ticket',
        verdict: 'unknown',
      },
      {
        ask: 'Enhanced MCP integration',
        from: 'Financial Reporting',
        l2: 'TPMO-1432',
        ticket: 'TPMO-1999',
        need_by: '2027-03-31',
        state: 'forecast',
        verdict: 'on_track',
        forecast: { earliest: '2027-01-15', average: '2027-02-01', latest: '2027-03-01' },
        cone_url: 'https://cone.example.com/exec#forecast/TPMO-1999',
      },
      {
        ask: 'Left-nav nesting for Carbon',
        from: 'Financial Reporting',
        l2: 'TPMO-1584',
        ticket: 'TPMO-1584',
        need_by: '2026-12-01',
        state: 'forecast',
        verdict: 'at_risk',
        beyond_cone: true,
        forecast: { earliest: '2027-01-10', average: '2027-02-15', latest: '2027-04-01' },
        cone_url: 'https://cone.example.com/exec#forecast/TPMO-1584',
      },
    ],
    not_committed: [
      {
        ask: 'Agent identities and IAM permissions',
        from: 'AI & Automation',
        quarter: 'Q1 2027',
        status: 'Needs Scoping',
      },
    ],
  };
  return { ...example(), asks };
}

export function askRows(reqs: readonly DeckRequest[]): string[][] {
  return [1, 2, 3, 4, 5, 6].map((n) => insertedText({ reqs, objectId: 'ak_tb', row: n }));
}
