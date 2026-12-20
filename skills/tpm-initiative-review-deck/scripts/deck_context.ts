import {
  attentionCapabilities,
  C,
  type Capability,
  chunk,
  fileBaseName,
  FONT,
  groupPages,
  isDone,
  MAX_ATTENTION_PER_SLIDE,
  MAX_ATTENTION_WITH_HEADS_UP,
  MAX_REST_PER_SLIDE,
  MX,
  ragClass,
  restCapabilities,
  type RestRow,
  restRows,
  type ReviewData,
  SH,
  SW,
  TODO_TAG,
  type Tone,
  TYPE_CHIP_FILL,
  type Why,
} from './review_model.ts';
import {
  type Cell,
  type CellOpts,
  type Content,
  risksById,
  type Run,
  slideAdapter,
  type SlideApi,
} from './slide_adapter.ts';
import { createDeck } from './slides_api.ts';

export function deckContext(data: ReviewData) {
  const key = data.initiative.key;
  const deck = createDeck({ authorWidth: SW, fontFamily: FONT, idPrefix: 'review' });
  const slides = slideAdapter({
    deck,
    jiraBase: data.jira_base_url,
    known: new Set(Object.keys(data.key_names || {})),
  });
  const deckTitle = fileBaseName(data.initiative, data.generated);
  const slideTitles: string[] = [];
  const warnings: string[] = [];
  const caps = data.capabilities;
  const prior = data.prior ?? null;
  const hasPrior = prior !== null;

  const border = { type: 'solid', pt: 1, color: C.background };
  const hc = (t: Content, o: CellOpts = {}): Cell => ({
    text: t,
    options: {
      bold: true,
      fill: { color: C.steel },
      color: C.paper,
      fontFace: FONT,
      fontSize: 10.5,
      ...o,
    },
  });
  const tc = (t: Content, o: CellOpts = {}): Cell => ({
    text: t,
    options: { color: C.steel, fontFace: FONT, fontSize: 10.5, ...o },
  });
  const zebra = (body: Cell[][]): Cell[][] =>
    body.map((row, i) =>
      i % 2 === 1
        ? row.map((cell) =>
            cell.options && cell.options.fill
              ? cell
              : { ...cell, options: { ...(cell.options || {}), fill: { color: C.zebra } } }
          )
        : row
    );
  const toneFill: Record<Tone | 'done', [string, string]> = {
    green: [C.green, C.steel],
    yellow: [C.orange, C.steel],
    red: [C.red, C.paper],
    none: [C.paper, C.steel],
    done: [C.done, C.paper],
  };

  function addSlide({
    kicker,
    title,
    pill,
  }: {
    kicker: string;
    title: string;
    pill: { text: string; tone: Tone } | null;
  }): SlideApi {
    const s = slides.addSlide(title);
    slideTitles.push(title);
    s.addImage({ flag: true, x: MX, y: 0.22, w: 0.29, h: 0.24 });
    s.addText(kicker, {
      x: 1.02,
      y: 0.2,
      w: 9.3,
      h: 0.28,
      fontFace: FONT,
      fontSize: 11,
      bold: true,
      color: C.blue,
      valign: 'middle',
      margin: 0,
    });
    s.addText(title, {
      x: MX,
      y: 0.55,
      w: 9.9,
      h: 0.6,
      fontFace: FONT,
      fontSize: title.length > 46 ? 24 : 28,
      bold: true,
      color: C.steel,
      margin: 0,
    });
    if (pill) {
      const [fill, text] = toneFill[pill.tone];
      s.addText(pill.text, {
        x: 10.35,
        y: 0.45,
        w: 2.4,
        h: 0.42,
        shape: 'roundRect',
        rectRadius: 0.2,
        fill: { color: fill },
        color: text,
        fontFace: FONT,
        fontSize: 12,
        bold: true,
        align: 'center',
        valign: 'middle',
        margin: 0,
      });
    }
    s.addText(
      `${key} Initiative Review · Generated ${data.generated} · Yellow items are for the initiative leads to confirm · Italic text is drafted from Jira`,
      { x: MX, y: 7.08, w: 9.6, h: 0.25, fontFace: FONT, fontSize: 9, color: C.steel, margin: 0 }
    );
    const lh = 0.42;
    const lw = +(lh * (1697 / 743)).toFixed(3);
    s.addImage({
      x: SW - lw - 0.35,
      y: SH - 0.6,
      w: lw,
      h: lh,
    });
    return s;
  }

  const kicker = (label: string) => `L1 INITIATIVE · ${key} · ${label}`;
  const card = ({
    s,
    x,
    y,
    w,
    h,
    head,
  }: {
    s: SlideApi;
    x: number;
    y: number;
    w: number;
    h: number;
    head: string | null;
  }) => {
    s.addShape('roundRect', {
      x,
      y,
      w,
      h,
      rectRadius: 0.08,
      fill: { color: C.paper },
      line: { color: C.background, width: 1 },
    });
    if (head)
      s.addText(head, {
        x: x + 0.2,
        y: y + 0.12,
        w: w - 0.4,
        h: 0.3,
        fontFace: FONT,
        fontSize: 12,
        bold: true,
        color: C.blue,
        margin: 0,
      });
  };
  const placeholder = ({
    s,
    x,
    y,
    w,
    h,
    text,
    size = 11,
  }: {
    s: SlideApi;
    x: number;
    y: number;
    w: number;
    h: number;
    text: string;
    size?: number;
  }) => {
    s.addText(
      [
        {
          text: `${TODO_TAG}  `,
          options: { fontSize: Math.max(size - 1.5, 8), bold: true, color: C.purple },
        },
        { text, options: {} },
      ],
      {
        x: x + 0.1,
        y,
        w: w - 0.2,
        h,
        todo: { dash: true },
        fontFace: FONT,
        fontSize: size,
        bold: true,
        color: C.blue,
        valign: 'middle',
        margin: 0,
      }
    );
  };
  const note = ({ s, text, y }: { s: SlideApi; text: Content; y: number }) =>
    s.addText(text, {
      x: MX,
      y,
      w: 11.2,
      h: 0.4,
      fontFace: FONT,
      fontSize: 9,
      color: C.steel,
      margin: 0,
    });
  const typeChip = (type: string) =>
    tc(type, {
      bold: true,
      color: type === 'Customer' ? C.steel : C.paper,
      fill: {
        color: TYPE_CHIP_FILL[type] ?? C.steel,
      },
      align: 'center',
      fontSize: 11,
    });

  const preReadTag = (s: SlideApi) =>
    s.addText('PRE-READ - before the review', {
      x: 9.15,
      y: 0.1,
      w: 3.6,
      h: 0.28,
      shape: 'roundRect',
      rectRadius: 0.14,
      fill: { color: C.purple },
      color: C.paper,
      fontFace: FONT,
      fontSize: 10.5,
      bold: true,
      align: 'center',
      valign: 'middle',
      margin: 0,
    });

  const headsUp = data.heads_up && data.heads_up.enrolled ? data.heads_up : null;
  const safeUrl = (u: unknown): { hyperlink?: { url: string } } =>
    /^https:\/\/[^\s]+$/.test(String(u || '')) ? { hyperlink: { url: String(u) } } : {};
  const headsUpRuns = (c: Capability): Run[] => {
    const e = headsUp && (headsUp.by_l2 || {})[c.key];
    if (!e) return [];
    const parts = [`Heads Up: ${e.open} open`];
    if (e.high) parts.push(`${e.high} High`);
    if (e.raised) parts.push(`${e.raised} raised`);
    return [
      {
        text: parts.join(' · '),
        options: { fontSize: 7.5, bold: true, color: C.blue, ...safeUrl(e.link) },
      },
    ];
  };
  const capByKey = Object.fromEntries(caps.map((c) => [c.key, c]));

  const GRID = [2.0, 0.9, 2.93, 2.5, 0.95, 0.95, 0.95, 0.95];
  const HEAD = [
    hc('Capability'),
    hc('Health'),
    hc('Status and why'),
    hc('People'),
    hc('CO'),
    hc('EAP'),
    hc('GA'),
    hc('Updated'),
  ];
  const TBL = {
    x: MX,
    y: 1.3,
    w: 12.13,
    colW: GRID,
    border,
    fill: { color: C.paper },
    valign: 'middle',
  };
  const fullName = (n: string) =>
    String(n)
      .replace(/\s*\([^)]*\)/g, '')
      .trim();
  const who = (c: Capability, size = 8) => {
    const r: Record<string, string> = Object.fromEntries(
      (c.roles || []).map((x) => [x.role, x.name])
    );
    const item = (k: string) => {
      const name = r[k];
      return name ? [{ t: k, v: name.split(' / ').map(fullName).join(' / ') }] : [];
    };
    const lines = [
      [...item('PM'), ...item('EM')],
      [...item('Eng'), ...item('UX')],
      [...item('TPM')],
    ].filter((l) => l.length);
    if (!lines.length) return tc('–', { fontSize: size });
    const runs: Run[] = [];
    lines.forEach((l, i) => {
      l.forEach((x, j) => {
        runs.push({
          text: `${x.t}: `,
          options: { fontSize: size - 0.5, bold: true, color: C.blue },
        });
        runs.push({
          text: x.v + (j < l.length - 1 ? '   ' : ''),
          options: { fontSize: size, breakLine: j === l.length - 1 && i < lines.length - 1 },
        });
      });
    });
    return tc(runs);
  };
  const healthCell = (c: Capability) => {
    if (isDone(c))
      return tc('Done', {
        bold: true,
        align: 'center',
        fill: { color: toneFill.done[0] },
        color: toneFill.done[1],
      });
    const cls = ragClass(c.rag);
    if (cls === 'none') return tc('–', { bold: true, align: 'center' });
    const [fill, text] = toneFill[cls];
    return tc({ green: 'On Track', yellow: 'At Risk', red: 'Critical' }[cls], {
      bold: true,
      align: 'center',
      fill: { color: fill },
      color: text,
    });
  };
  const attention = attentionCapabilities(caps);
  const rest = restCapabilities(caps);
  const attentionPages = chunk(
    attention,
    headsUp ? MAX_ATTENTION_WITH_HEADS_UP : MAX_ATTENTION_PER_SLIDE
  );
  const restPages = !rest.length
    ? []
    : data.review_groups
      ? groupPages({ caps, reviewGroups: data.review_groups, size: MAX_REST_PER_SLIDE }).map(
          (g) => ({
            title: g.continued ? `${g.label} (continued)` : g.label,
            description: g.description,
            rows: g.rows.map((cap): RestRow => ({ kind: 'cap', cap })),
          })
        )
      : restRows({ caps, groups: data.groups, size: MAX_REST_PER_SLIDE }).map((rows) => ({
          title: 'On track, not started, on hold and done',
          description: '',
          rows,
        }));
  const totalPages = attentionPages.length + restPages.length;
  const crit = attention.filter((c) => ragClass(c.rag) === 'red').length;
  const risk = attention.length - crit;
  const attnTitle = attention.length
    ? `Needs attention: ${[crit && `${crit} critical`, risk && `${risk} at risk`].filter(Boolean).join(', ')}`
    : 'Needs attention: nothing critical or at risk';

  const whyCell = (c: Capability, w: Why) => {
    const runs: Run[] = [
      {
        text: `${c.status.toUpperCase()} · ${w.tags.join(' · ')}`,
        options: { fontSize: 9, bold: true, color: C.purple, breakLine: true },
      },
      {
        text: w.text,
        options: { fontSize: 10.5, italic: true, breakLine: Array.isArray(w.heads_up) },
      },
    ];
    if (!headsUp || !Array.isArray(w.heads_up)) return tc(runs);
    if (w.heads_up.length === 0) {
      runs.push(
        { text: `${TODO_TAG}  `, options: { fontSize: 7.5, bold: true, color: C.purple } },
        {
          text: '[Not in Heads Up yet: log it there, or delete this reason]',
          options: { fontSize: 8.5, bold: true, color: C.blue },
        }
      );
      return tc(runs, { fill: { color: C.todo } });
    }
    const byId = risksById(headsUp);
    runs.push({ text: 'In Heads Up: ', options: { fontSize: 8.5, bold: true, color: C.steel } });
    w.heads_up.forEach((id, n) => {
      if (n) runs.push({ text: '  ·  ', options: { fontSize: 8.5, color: C.steel } });
      runs.push({
        text: String(id),
        options: {
          fontSize: 8.5,
          bold: true,
          color: C.blue,
          ...safeUrl((byId[String(id)] || {}).link),
        },
      });
    });
    return tc(runs);
  };

  const gapNote =
    headsUp && data.themes.some((t) => Array.isArray(t.heads_up) && t.heads_up.length === 0)
      ? ' Yellow rows are not in Heads Up yet.'
      : '';
  const riskToolNote = headsUp
    ? 'Risks logged in Heads Up are on the next slide.'
    : data.heads_up
      ? 'Risk tool: this initiative is not enrolled in Heads Up.'
      : 'Risk tool: not connected.';
  return {
    data,
    key,
    deck,
    slides,
    deckTitle,
    slideTitles,
    warnings,
    caps,
    prior,
    hasPrior,
    border,
    hc,
    tc,
    zebra,
    toneFill,
    addSlide,
    kicker,
    card,
    placeholder,
    note,
    typeChip,
    preReadTag,
    headsUp,
    safeUrl,
    headsUpRuns,
    capByKey,
    GRID,
    HEAD,
    TBL,
    fullName,
    who,
    healthCell,
    attention,
    rest,
    attentionPages,
    restPages,
    totalPages,
    crit,
    risk,
    attnTitle,
    whyCell,
    gapNote,
    riskToolNote,
  };
}

export type DeckContext = ReturnType<typeof deckContext>;
