import { KT_PLACEHOLDERS, TEMPLATE_PAGES } from './deck_constants.ts';
import {
  agendaRequests,
  agendaRows,
  askPlan,
  type Batch,
  capabilityLists,
  conciseRequests,
  groupPlan,
  invalid,
  keyTopicPlan,
  l1Ids,
  type NewDeck,
  preReadPlan,
  tableRequests,
  tableRows,
  tokenValues,
} from './deck_plans.ts';
import { replace, writeRuns } from './request_utils.ts';
import {
  AGENDA_TEMPLATE_ROWS,
  ASK_COLUMN_WIDTHS,
  ASK_HEADER,
  ASKS_IDS,
  ASKS_PAGE,
  BOARD_IDS,
  BOARD_PAGE,
  DECK_TOKENS,
  type DeckRequest,
  type DeckToken,
  FIXED_SLIDES,
  FOOTNOTES,
  KT_COUNT,
  KT_FIELDS,
  KT_TOKENS,
  type KtToken,
  L1_PAGE,
  L1_TOKENS,
  type L1Token,
  LIMITS,
  type Review,
  SOLUTION_HEADER,
  SOLUTION_IDS,
  SOLUTION_PAGE,
  TABLE_KEYS,
  TABLES,
  COPY_COLUMN_WIDTHS,
} from './review_schema.ts';
import {
  askRows,
  boardRequests,
  copiedTableRequests,
  groupBorderRequests,
  milestoneRequests,
  orderAsks,
  orderEfforts,
  orderMilestones,
  solutionRows,
} from './table_rows.ts';
import { formatDate, or, truncate } from './text_utils.ts';
import { validate } from './validate.ts';

const SOLUTION_COLUMN_WIDTHS = COPY_COLUMN_WIDTHS;

const FIRST_COPY_POSITION = 3;

export function assertReview(input: unknown): asserts input is Review {
  const errors = validate(input);
  if (errors.length) throw invalid(errors);
}

export function buildDeck(input: unknown): NewDeck {
  assertReview(input);
  const data = input;

  const l1s = data.initiatives.map((l1, i) => ({ ...l1, ...l1Ids(i) }));
  const topics = data.key_topics || [];
  const board = data.board ? data.board.items : null;
  const solutions = data.solutions ? orderEfforts(data.solutions, data.groups) : null;
  const asks = data.asks ? orderAsks(data.asks.items) : null;
  const milestones = orderMilestones(data);
  const fixedSlides = FIXED_SLIDES + (board ? 1 : 0) + (solutions ? 1 : 0) + (asks ? 1 : 0);
  const lastSlide = fixedSlides + l1s.length;
  const structure: DeckRequest[] = [];
  const copies = [
    { rows: board, pageId: BOARD_PAGE, objectIds: BOARD_IDS, tableObjectId: 'bd_tb' },
    { rows: solutions, pageId: SOLUTION_PAGE, objectIds: SOLUTION_IDS, tableObjectId: 'sl_tb' },
    { rows: asks, pageId: ASKS_PAGE, objectIds: ASKS_IDS, tableObjectId: 'ak_tb' },
  ].flatMap(({ rows, ...copy }) => (rows ? [{ rows, ...copy }] : []));
  copies.forEach(({ rows, pageId, objectIds, tableObjectId }, i) => {
    structure.push({ duplicateObject: { objectId: 's10_pg', objectIds: { ...objectIds } } });
    structure.push({
      updateSlidesPosition: { slideObjectIds: [pageId], insertionIndex: FIRST_COPY_POSITION + i },
    });
    if (rows.length > 1) {
      structure.push({
        insertTableRows: {
          tableObjectId,
          cellLocation: { rowIndex: 1, columnIndex: 0 },
          insertBelow: true,
          number: rows.length - 1,
        },
      });
    }
  });
  const agendaExtra = board || solutions || asks ? 1 : 0;
  if (agendaExtra) {
    structure.push({
      insertTableRows: {
        tableObjectId: 's02_tb',
        cellLocation: { rowIndex: AGENDA_TEMPLATE_ROWS, columnIndex: 0 },
        insertBelow: true,
        number: agendaExtra,
      },
    });
  }
  structure.push({
    insertTableColumns: {
      tableObjectId: 's03_tb',
      cellLocation: { rowIndex: 0, columnIndex: 0 },
      insertRight: false,
      number: 1,
    },
  });
  for (const key of TABLE_KEYS) {
    const tableObjectId = TABLES[key];
    const n = Math.max(1, data[key].length);
    if (n > 1) {
      structure.push({
        insertTableRows: {
          tableObjectId,
          cellLocation: { rowIndex: 1, columnIndex: 0 },
          insertBelow: true,
          number: n - 1,
        },
      });
    }
  }
  for (const l1 of [...l1s].reverse()) {
    structure.push({ duplicateObject: { objectId: L1_PAGE, objectIds: l1.ids } });
  }
  structure.push({ deleteObject: { objectId: L1_PAGE } });
  const footnotes = [
    ...FOOTNOTES,
    ...copies.map(({ objectIds }) => objectIds.s10_nt),
    ...l1s.map((l1) => `${l1.prefix}_src`),
  ];
  for (const objectId of footnotes) structure.push({ deleteObject: { objectId } });

  const deck: Record<DeckToken, string> = {
    ...tokenValues(data),
    KEY_TOPIC_LIST: topics.length
      ? topics.map((t) => t.title.trim()).join('; ')
      : KT_PLACEHOLDERS.list,
    APPENDIX_SLIDES: `${fixedSlides}–${lastSlide}`,
  };
  const tokens = DECK_TOKENS.map((t) => replace({ token: t, value: deck[t] }));
  for (let n = 1; n <= KT_COUNT; n++) {
    const topic = topics[n - 1];
    const values: Record<KtToken, string> = { ...KT_PLACEHOLDERS, KT_TITLE: `[Key topic ${n}]` };
    if (topic) {
      values.KT_TITLE = topic.title.trim();
      for (const [token, f] of KT_FIELDS) {
        values[token] = or(topic[f.key], KT_PLACEHOLDERS[token]);
      }
    }
    for (const token of KT_TOKENS)
      tokens.push(replace({ token, value: values[token], pageObjectIds: [`kt${n}_pg`] }));
  }
  for (const l1 of l1s) {
    const values: Record<L1Token, string> = {
      L1_KEY: l1.key,
      L1_NAME: truncate(l1.name.trim(), LIMITS.l1Name),
      L1_TAGLINE: truncate(or(l1.tagline, ''), LIMITS.tagline),
      L1_VISION: truncate(or(l1.vision, 'Vision not documented in Jira.'), LIMITS.vision),
      L1_PM: or(l1.pm, '—'),
      L1_ENG: or(l1.eng, '—'),
      L1_UXD: or(l1.uxd, '—'),
      L1_TPM: or(l1.tpm, '—'),
      L1_NORTH_STAR: truncate(or(l1.north_star, 'Not documented in Jira.'), LIMITS.northStar),
      L1_ALLOC: '—%',
    };
    for (const token of L1_TOKENS)
      tokens.push(replace({ token, value: values[token], pageObjectIds: [l1.page] }));
  }

  const appendix: DeckRequest[] = [];
  for (const l1 of l1s) {
    const lists = capabilityLists(l1.capabilities);
    appendix.push(
      ...writeRuns({ target: { objectId: `${l1.prefix}_fc` }, runs: lists.fc, clear: true })
    );
    appendix.push(
      ...writeRuns({ target: { objectId: `${l1.prefix}_ac` }, runs: lists.ac, clear: true })
    );
    appendix.push(
      ...writeRuns({ target: { objectId: `${l1.prefix}_sc` }, runs: lists.sc, clear: true })
    );
  }

  const pages: (readonly [string, string])[] = [
    ['s01_pg', 'Title'],
    ['s02_pg', 'Agenda'],
    ['s03_pg', 'Shipped since last review'],
    ...(board ? [[BOARD_PAGE, 'Board roadmap check'] as const] : []),
    ...(solutions ? [[SOLUTION_PAGE, 'Key efforts by solution'] as const] : []),
    ...(asks ? [[ASKS_PAGE, `Asks of ${data.pillar.trim()}`] as const] : []),
    ['s04_pg', "Last review's actions"],
    ...Array.from({ length: KT_COUNT }, (_, i) => i + 1).map((n) => {
      const topic = topics[n - 1];
      return [
        `kt${n}_pg`,
        topic
          ? `Key topic ${n}: ${topic.title.trim()}`
          : `Key topic ${n} (placeholder for the TPM)`,
      ] as const;
    }),
    ['s10_pg', 'Product reviews'],
    ['dm_pg', 'Demo candidates'],
    ['s11_pg', "Today's actions"],
    ['s12_pg', 'Appendix divider'],
    ...l1s.map((l1) => [l1.page, `Appendix: ${l1.key} ${l1.name.trim()}`] as const),
  ];
  const slides = pages.map(([objectId, label], i) => ({ number: i + 1, objectId, label }));

  const agenda = agendaRows({ slides, keyTopicCount: topics.length, pillar: data.pillar.trim() });

  const batches: Batch[] = [
    { label: 'structure: table rows and appendix slides', pages: [], requests: structure },
    {
      label: 'shorter slide text',
      pages: [],
      requests: conciseRequests({
        data,
        hasBoard: Boolean(board),
        hasSolutions: Boolean(solutions),
        hasAsks: Boolean(asks),
        l1Pages: l1s.map((l1) => l1.page),
      }),
    },
    { label: 'tokens on every slide', pages: [], requests: tokens },
    {
      label: 'agenda',
      pages: ['s02_pg'],
      requests: agendaRequests(agenda, AGENDA_TEMPLATE_ROWS),
    },
    {
      label: 'milestones table',
      pages: ['s03_pg'],
      requests: milestoneRequests(tableRows('milestones', milestones)),
    },
    ...(board
      ? [{ label: 'board roadmap table', pages: [BOARD_PAGE], requests: boardRequests(board) }]
      : []),
    ...(solutions
      ? [
          {
            label: 'key efforts table',
            pages: [SOLUTION_PAGE],
            requests: copiedTableRequests({
              tableId: 'sl_tb',
              header: SOLUTION_HEADER,
              widths: SOLUTION_COLUMN_WIDTHS,
              body: solutionRows(solutions),
            }),
          },
        ]
      : []),
    ...(asks
      ? [
          {
            label: 'asks table',
            pages: [ASKS_PAGE],
            requests: copiedTableRequests({
              tableId: 'ak_tb',
              header: ASK_HEADER,
              widths: ASK_COLUMN_WIDTHS,
              body: askRows(asks),
            }),
          },
        ]
      : []),
    {
      label: 'previous actions table',
      pages: ['s04_pg'],
      requests: tableRequests('previous_actions', data.previous_actions),
    },
    {
      label: 'product review table',
      pages: ['s10_pg'],
      requests: tableRequests('product_reviews', data.product_reviews),
    },
    {
      label: 'demo candidates table',
      pages: ['dm_pg'],
      requests: tableRequests('demo_candidates', data.demo_candidates),
    },
    { label: 'appendix L2 lists', pages: l1s.map((l1) => l1.page), requests: appendix },
  ];
  const groups = [
    ...groupBorderRequests('s03_tb', milestones),
    ...(board ? groupBorderRequests('bd_tb', board) : []),
    ...(solutions ? groupBorderRequests('sl_tb', solutions) : []),
    ...(asks ? groupBorderRequests('ak_tb', asks) : []),
  ];
  if (groups.length) {
    batches.push({
      label: 'row groups',
      pages: [
        's03_pg',
        ...(board ? [BOARD_PAGE] : []),
        ...(solutions ? [SOLUTION_PAGE] : []),
        ...(asks ? [ASKS_PAGE] : []),
      ],
      requests: groups,
    });
  }

  return {
    title: `${data.pillar.trim()} Pillar Review ${formatDate(data.review_date, 'title')}`,
    templatePages: TEMPLATE_PAGES,
    slides,
    keyTopics: keyTopicPlan(topics),
    groups: groupPlan(data),
    asks: asks ? askPlan(asks, data.asks?.not_committed || []) : null,
    preRead: preReadPlan(data.review_date),
    followUp:
      'Read the deck and run update mode with --only notes to fill the speaker notes: a new deck has no notes ids until it exists.',
    batches,
  };
}
