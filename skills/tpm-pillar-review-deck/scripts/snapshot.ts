import { invalid } from './deck_plans.ts';
import { ASKS_PAGE, BOARD_PAGE, type Run, SOLUTION_PAGE } from './review_schema.ts';
import { isList, isText } from './text_utils.ts';
import { field } from './validate.ts';

export type Section =
  | 'text'
  | 'agenda'
  | 'milestones'
  | 'board'
  | 'solutions'
  | 'asks'
  | 'previous_actions'
  | 'key_topics'
  | 'product_reviews'
  | 'demo_candidates'
  | 'appendix'
  | 'notes';
export const UPDATE_SECTIONS: readonly Section[] = [
  'text',
  'agenda',
  'milestones',
  'board',
  'solutions',
  'asks',
  'previous_actions',
  'key_topics',
  'product_reviews',
  'demo_candidates',
  'appendix',
  'notes',
];
export const UPDATE_PAGES = ['s02_pg', 's03_pg', 's04_pg', 's10_pg', 'dm_pg', 's11_pg', 's12_pg'];
export const SLIDE_LABELS: Record<string, string> = {
  s01_pg: 'Title',
  s02_pg: 'Agenda',
  s03_pg: 'Shipped since last review',
  [BOARD_PAGE]: 'Board roadmap check',
  [SOLUTION_PAGE]: 'Key efforts by solution',
  [ASKS_PAGE]: 'Asks of the pillar',
  s04_pg: "Last review's actions",
  s10_pg: 'Product reviews',
  dm_pg: 'Demo candidates',
  s11_pg: "Today's actions",
  s12_pg: 'Appendix divider',
};
export const SHAPE_NAMES: Record<string, string> = {
  eb: 'eyebrow',
  ti: 'title',
  su: 'subtitle',
  nt: 'note',
  src: 'source line',
  fc: 'L2 list',
  sc: 'status list',
};
// Column widths come back from the API rounded, so a few EMU either way is a match.
export const WIDTH_TOLERANCE = 1000;

// ── The read_presentation result the agent saves as the deck snapshot (references/slides_flow.md) ──

export interface SnapshotText {
  textElements?: { textRun?: { content?: string }; autoText?: { content?: string } }[];
}
export interface SnapshotCell {
  location?: { rowIndex?: number; columnIndex?: number };
  columnSpan?: number;
  text?: SnapshotText;
}
export interface SnapshotElement {
  objectId: string;
  shape?: { text?: SnapshotText };
  table?: {
    rows?: number;
    columns?: number;
    tableRows?: { tableCells?: SnapshotCell[] }[];
    tableColumns?: { columnWidth?: { magnitude?: number; unit?: string } }[];
  };
}
export interface SnapshotSlide {
  objectId: string;
  pageElements?: SnapshotElement[];
  slideProperties?: {
    notesPage?: {
      notesProperties?: { speakerNotesObjectId?: string };
      pageElements?: SnapshotElement[];
    };
  };
}
export interface Snapshot {
  presentationId?: string;
  revisionId?: string;
  title?: string;
  slides: SnapshotSlide[];
}

/** The deck as the update compares it: each page's shape text and table cells. */
interface TableModel {
  rows: string[][];
  covered?: Set<string>;
  widths: number[];
}
interface PageModel {
  id: string;
  shapes: Map<string, string>;
  tables: Map<string, TableModel>;
  notes: { id: string; text: string | null } | null;
}
interface DeckModel {
  title: string | null;
  presentationId: string | null;
  revisionId: string;
  pages: PageModel[];
}

function textOf(text: SnapshotText | undefined): string {
  const els = (text && text.textElements) || [];
  const all = els
    .map((e) => (e.textRun ? e.textRun.content : e.autoText ? e.autoText.content : ''))
    .join('');
  return all.endsWith('\n') ? all.slice(0, -1) : all;
}

export function cellText(runs: readonly Run[]): string {
  return runs.map((r) => r.text).join('');
}

function isSnapshot(input: unknown): input is Snapshot {
  return !!input && typeof input === 'object' && isList(field(input, 'slides'));
}

export function readSnapshot(input: unknown): DeckModel {
  if (!isSnapshot(input)) {
    throw invalid(['deck: expected the read_presentation result, with slides']);
  }
  const snapshot = input;
  if (!isText(snapshot.revisionId)) {
    throw invalid(['deck: revisionId is missing; read the deck with the fields in slides_flow.md']);
  }
  const pages = snapshot.slides.map((slide) => {
    const shapes = new Map<string, string>();
    const tables = new Map<string, TableModel>();
    for (const el of slide.pageElements || []) {
      const table = el.table;
      if (table) {
        // A merged cell hides the cells it covers: the API leaves them out of the row, so each
        // cell goes to its own column and the covered ones are recorded, empty.
        const covered = new Set<string>();
        const rows = (table.tableRows || []).map((row, r) => {
          const cells = row.tableCells || [];
          if (!cells.every((cell) => cell.location)) return cells.map((cell) => textOf(cell.text));
          const out = Array.from({ length: table.columns || cells.length }, () => '');
          for (const cell of cells) {
            const c = cell.location?.columnIndex || 0;
            out[c] = textOf(cell.text);
            for (let k = 1; k < (cell.columnSpan || 1); k++) covered.add(`${r}:${c + k}`);
          }
          return out;
        });
        tables.set(el.objectId, {
          rows,
          covered,
          widths: (table.tableColumns || []).map((c) => c.columnWidth?.magnitude || 0),
        });
      } else if (el.shape) {
        shapes.set(el.objectId, textOf(el.shape.text));
      }
    }
    // Speaker notes: null text means the read left them out, so they are not written.
    const np = slide.slideProperties?.notesPage;
    const notesId = np?.notesProperties?.speakerNotesObjectId;
    let notes: PageModel['notes'] = null;
    if (notesId) {
      const el = Array.isArray(np?.pageElements)
        ? np.pageElements.find((e) => e.objectId === notesId)
        : null;
      notes = { id: notesId, text: el ? textOf(el.shape?.text) : null };
    }
    return { id: slide.objectId, shapes, tables, notes };
  });
  return {
    title: isText(snapshot.title) ? snapshot.title : null,
    presentationId: isText(snapshot.presentationId) ? snapshot.presentationId : null,
    revisionId: snapshot.revisionId,
    pages,
  };
}

export function pageStrings(page: PageModel): string[] {
  return [...page.shapes.values(), ...[...page.tables.values()].flatMap((t) => t.rows.flat())];
}

export function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

export function applySwap({ page, from, to }: { page: PageModel; from: string; to: string }): void {
  for (const [id, text] of page.shapes) page.shapes.set(id, text.split(from).join(to));
  for (const table of page.tables.values()) {
    table.rows = table.rows.map((row) => row.map((text) => text.split(from).join(to)));
  }
}

export function moveSlide({
  pages,
  slide,
  insertionIndex,
}: {
  pages: PageModel[];
  slide: PageModel;
  insertionIndex: number;
}): void {
  const from = pages.indexOf(slide);
  pages.splice(from, 1);
  pages.splice(from < insertionIndex ? insertionIndex - 1 : insertionIndex, 0, slide);
}

export function copyPage(page: PageModel, ids: Readonly<Record<string, string>>): PageModel {
  const id = (old: string) => ids[old] || old;
  return {
    id: id(page.id),
    notes: null,
    shapes: new Map([...page.shapes].map(([k, v]) => [id(k), v])),
    tables: new Map(
      [...page.tables].map(([k, t]) => [
        id(k),
        { rows: t.rows.map((r) => [...r]), widths: [...t.widths] },
      ])
    ),
  };
}
