import type { DeckContext } from './deck_context.ts';
import {
  ACCENTS,
  C,
  type Capability,
  capabilityName,
  fmtCo,
  fmtDate,
  fmtMonthDay,
  FONT,
  isText,
  MX,
  NAME_MAX,
  refLines,
} from './review_model.ts';
import { must, risksById, type Run } from './slide_adapter.ts';

export function attentionSlides(ctx: DeckContext): void {
  const {
    data,
    tc,
    zebra,
    addSlide,
    kicker,
    card,
    note,
    preReadTag,
    headsUp,
    headsUpRuns,
    HEAD,
    TBL,
    who,
    healthCell,
    attentionPages,
    totalPages,
    attnTitle,
    whyCell,
  } = ctx;
  attentionPages.forEach((page, p) => {
    const s = addSlide({
      kicker: kicker(`CAPABILITY HEALTH · ${p + 1} OF ${totalPages} · PRE-READ`),
      title: attnTitle,
      pill: null,
    });
    preReadTag(s);
    if (!page.length) {
      card({ s, x: MX, y: 1.3, w: 12.13, h: 1.0, head: null });
      s.addText('No capability is Critical or At Risk in Jira.', {
        x: 0.85,
        y: 1.3,
        w: 11.6,
        h: 1.0,
        fontFace: FONT,
        fontSize: 14,
        bold: true,
        color: C.steel,
        valign: 'middle',
        margin: 0,
      });
      return;
    }
    const rh = headsUp ? (page.length <= 3 ? 1.1 : 0.92) : page.length <= 3 ? 1.0 : 0.8;
    const body = page.map((c) => {
      const w = data.why[c.key];
      const hu = headsUpRuns(c);
      return [
        tc([
          { text: c.key, options: { fontSize: 9, bold: true, color: C.blue, breakLine: true } },
          {
            text: capabilityName(c, data.short_names),
            options: { fontSize: 10.5, breakLine: hu.length > 0 },
          },
          ...hu,
        ]),
        healthCell(c),
        whyCell(c, must(w, `why for ${c.key}`)),
        who(c),
        tc(fmtCo(c.co)),
        tc(fmtDate(c.eap)),
        tc(fmtDate(c.ga)),
        tc(c.update ? fmtMonthDay(c.update) : '–'),
      ];
    });
    s.addTable([HEAD].concat(zebra(body)), {
      ...TBL,
      rowH: [0.34].concat(page.map(() => rh)),
      h: 0.34 + page.length * rh,
    });
    note({
      s,
      text: `Reason tags: CAPACITY (engineering availability), DATE SLIP (committed date moved), DEPENDENCY (waiting on other work), DECISION (decision or owner not in place), EXTERNAL (customer or partner), SCOPE (requirements open). Why text is drawn from the Jira status update and blockers; the leads can edit. CO is the Customer Zero date.`,
      y: 6.55,
    });
  });
}

export function restSlides(ctx: DeckContext): void {
  const {
    data,
    tc,
    zebra,
    addSlide,
    kicker,
    note,
    preReadTag,
    headsUpRuns,
    GRID,
    HEAD,
    TBL,
    who,
    healthCell,
    attentionPages,
    restPages,
    totalPages,
  } = ctx;
  restPages.forEach((restPage, p) => {
    const s = addSlide({
      kicker: kicker(
        `CAPABILITY HEALTH · ${attentionPages.length + p + 1} OF ${totalPages} · PRE-READ`
      ),
      title: restPage.title,
      pill: null,
    });
    preReadTag(s);
    const page = restPage.rows;
    const tableY = restPage.description ? 1.6 : TBL.y;
    if (restPage.description)
      s.addText(restPage.description, {
        x: MX,
        y: 1.2,
        w: 12.1,
        h: 0.3,
        fontFace: FONT,
        fontSize: 11,
        color: C.steel,
        valign: 'top',
        margin: 0,
      });
    const rh = Math.min(0.72, (5.0 - (tableY - TBL.y) - 0.34) / page.length);
    const statusCell = (c: Capability) => {
      const text = (data.status_notes || {})[c.key];
      if (!text) return tc(c.status, { fontSize: 10 });
      return tc([
        {
          text: c.status.toUpperCase(),
          options: { fontSize: 8.5, bold: true, color: C.purple, breakLine: true },
        },
        { text, options: { fontSize: 9, italic: true } },
      ]);
    };
    const labelRow = (label: string) => [
      tc(label, { fontSize: 9.5, bold: true, color: C.purple, fill: { color: C.background } }),
      ...GRID.slice(1).map(() => tc('', { fill: { color: C.background } })),
    ];
    const body = page.map((row) => (row.kind === 'label' ? labelRow(row.label) : capRow(row.cap)));
    function capRow(c: Capability) {
      const hu = headsUpRuns(c);
      return [
        tc([
          { text: `${c.key}  `, options: { fontSize: 9.5, bold: true, color: C.blue } },
          {
            text: capabilityName(c, data.short_names),
            options: { fontSize: 9.5, breakLine: hu.length > 0 },
          },
          ...hu,
        ]),
        healthCell(c),
        statusCell(c),
        who(c, 8),
        tc(fmtCo(c.co), { fontSize: 10 }),
        tc(fmtDate(c.eap), { fontSize: 10 }),
        tc(fmtDate(c.ga), { fontSize: 10 }),
        tc(c.update ? fmtMonthDay(c.update) : '–', { fontSize: 10 }),
      ];
    }
    s.addTable([HEAD].concat(zebra(body)), {
      ...TBL,
      y: tableY,
      rowH: [0.34].concat(page.map(() => rh)),
      h: 0.34 + page.length * rh,
    });
    note({
      s,
      text: 'CO is the Customer Zero date. Status notes are drawn from the latest Jira status update; the leads can edit.',
      y: 6.55,
    });
  });
}

export function acrossSlide(ctx: DeckContext): void {
  const {
    data,
    addSlide,
    kicker,
    placeholder,
    note,
    preReadTag,
    headsUp,
    safeUrl,
    gapNote,
    riskToolNote,
  } = ctx;
  {
    const s = addSlide({
      kicker: kicker('ACROSS THE CAPABILITIES · PRE-READ'),
      title: 'Risks that span capabilities',
      pill: null,
    });
    preReadTag(s);
    s.addText('Theme', {
      x: 0.85,
      y: 1.28,
      w: 2.5,
      h: 0.28,
      fontFace: FONT,
      fontSize: 11,
      bold: true,
      color: C.blue,
      margin: 0,
    });
    s.addText('What Jira shows', {
      x: 3.4,
      y: 1.28,
      w: 5.6,
      h: 0.28,
      fontFace: FONT,
      fontSize: 11,
      bold: true,
      color: C.blue,
      margin: 0,
    });
    s.addText('Mitigation / question to raise · draft', {
      x: 9.2,
      y: 1.28,
      w: 3.4,
      h: 0.28,
      fontFace: FONT,
      fontSize: 11,
      bold: true,
      color: C.steel,
      margin: 0,
    });
    data.themes.forEach((t, i) => {
      const y = 1.62 + i * 1.04;
      const accent = ACCENTS[i % ACCENTS.length] ?? C.blue;
      s.addShape('roundRect', {
        x: MX,
        y,
        w: 12.13,
        h: 0.96,
        rectRadius: 0.06,
        fill: { color: C.paper },
        line: { color: C.background, width: 1 },
      });
      s.addShape('rect', {
        x: MX,
        y: y + 0.08,
        w: 0.08,
        h: 0.8,
        fill: { color: accent },
        line: { color: accent },
      });
      const refKeys = Array.isArray(t.refs) ? t.refs : [];
      const refRuns = refLines(t.refs, data.key_names || {}).map((line, n): Run => {
        const k = refKeys.length <= 3 || n < 2 ? refKeys[n] : null;
        const link =
          k && data.jira_base_url
            ? { hyperlink: { url: `${data.jira_base_url}/browse/${k}` } }
            : {};
        return {
          text: line,
          options: { fontSize: 8.5, color: C.blue, bold: true, breakLine: true, ...link },
        };
      });
      s.addText(
        [...refRuns, { text: t.title, options: { fontSize: 12.5, bold: true, color: C.steel } }],
        { x: 0.85, y, w: 2.5, h: 0.96, fontFace: FONT, valign: 'middle', margin: 0 }
      );
      const headsUpIds = headsUp && Array.isArray(t.heads_up) ? t.heads_up : null;
      const marked = headsUpIds !== null;
      s.addText(t.evidence, {
        x: 3.4,
        y,
        w: 5.65,
        h: marked ? 0.64 : 0.96,
        fontFace: FONT,
        fontSize: 10,
        italic: true,
        color: C.steel,
        valign: 'middle',
        margin: 0,
      });
      const answer = [];
      if (isText(t.mitigation)) {
        answer.push({ text: 'Mitigation: ', options: { bold: true, italic: false } });
        answer.push({ text: t.mitigation, options: { breakLine: isText(t.question) } });
      }
      if (isText(t.question)) {
        answer.push({ text: 'Q: ', options: { bold: true, italic: false } });
        answer.push({ text: t.question, options: {} });
      }
      if (headsUpIds && headsUpIds.length === 0) {
        placeholder({
          s,
          x: 3.3,
          y: y + 0.66,
          w: 5.7,
          h: 0.26,
          text: '[Not in Heads Up yet: log it there, or delete this theme]',
          size: 9,
        });
      } else if (headsUpIds) {
        const byId = risksById(headsUp);
        const runs: Run[] = [
          { text: 'In Heads Up: ', options: { fontSize: 9, bold: true, color: C.steel } },
        ];
        headsUpIds.forEach((id, n) => {
          if (n) runs.push({ text: '  ·  ', options: { fontSize: 9, color: C.steel } });
          runs.push({
            text: String(id),
            options: {
              fontSize: 9,
              bold: true,
              color: C.blue,
              ...safeUrl((byId[String(id)] || {}).link),
            },
          });
        });
        s.addText(runs, {
          x: 3.4,
          y: y + 0.66,
          w: 5.65,
          h: 0.26,
          fontFace: FONT,
          valign: 'middle',
          margin: 0,
        });
      }
      s.addText(answer, {
        x: 9.2,
        y,
        w: 3.4,
        h: 0.96,
        fontFace: FONT,
        fontSize: 10,
        italic: true,
        color: C.steel,
        valign: 'middle',
        margin: 0,
      });
    });
    note({
      s,
      text: `Themes are read across epics and the L1 description, not from any single Jira field. ${riskToolNote}${gapNote}`,
      y: 6.82,
    });
  }
}

export function shortNameWarnings(ctx: DeckContext): void {
  const { data, warnings, caps } = ctx;

  caps.forEach((c) => {
    const name = (data.short_names && data.short_names[c.key]) || c.name;
    if (name.length > NAME_MAX)
      warnings.push(
        `slides_requests: warning: ${c.key} name is longer than ${NAME_MAX} characters and was shortened; add short_names.${c.key}`
      );
  });
}
