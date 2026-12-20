import type { DeckContext } from './deck_context.ts';
import { C, carriedSuffix, fmtMonthDay, FONT, LEAD_ROWS, MX, TODO_TAG } from './review_model.ts';
import { must, type Run } from './slide_adapter.ts';

export function leadsWordsSlide(ctx: DeckContext): void {
  const { data, addSlide, kicker, placeholder } = ctx;

  {
    const s = addSlide({
      kicker: kicker("IN THE LEADS' WORDS"),
      title: 'Concerns, asks and FYIs',
      pill: null,
    });
    s.addText('Your answer', {
      x: 3.2,
      y: 1.3,
      w: 4.6,
      h: 0.3,
      fontFace: FONT,
      fontSize: 11,
      bold: true,
      color: C.blue,
      margin: 0,
    });
    s.addText('Draft from Jira · confirm or delete', {
      x: 7.7,
      y: 1.3,
      w: 4.4,
      h: 0.3,
      fontFace: FONT,
      fontSize: 11,
      bold: true,
      color: C.steel,
      margin: 0,
    });
    LEAD_ROWS.forEach((r, i) => {
      const y = 1.65 + i * 1.28;
      const drafts = (data.lead_drafts || {})[r.key] || [];
      s.addShape('roundRect', {
        x: MX,
        y,
        w: 12.13,
        h: 1.2,
        rectRadius: 0.06,
        fill: { color: C.paper },
        line: { color: C.background, width: 1 },
      });
      s.addText(r.label, {
        x: 0.8,
        y,
        w: 2.3,
        h: 1.2,
        fontFace: FONT,
        fontSize: 12.5,
        bold: true,
        color: C.steel,
        valign: 'middle',
        margin: 0,
      });
      placeholder({ s, x: 3.2, y: y + 0.1, w: 4.3, h: 1.0, text: r.placeholder, size: 10 });
      if (drafts.length) {
        s.addText(
          [
            {
              text: `${TODO_TAG}  confirm or delete`,
              options: {
                fontSize: 8.5,
                bold: true,
                italic: false,
                color: C.purple,
                breakLine: true,
              },
            },
            ...drafts.map((t, j) => ({
              text: t,
              options: {
                bullet: { indent: 12 },
                breakLine: j < drafts.length - 1,
                paraSpaceAfter: 2,
              },
            })),
          ],
          {
            x: 7.65,
            y: y + 0.05,
            w: 4.95,
            h: 1.1,
            todo: {},
            fontFace: FONT,
            fontSize: 10,
            italic: true,
            color: C.steel,
            valign: 'middle',
            margin: 0,
          }
        );
      }
    });
    s.addText(
      'Initiative leads: a first draft of your answers before the review helps everyone arrive ready to talk.',
      {
        x: MX,
        y: 6.74,
        w: 11.2,
        h: 0.28,
        fontFace: FONT,
        fontSize: 9,
        italic: false,
        color: C.blue,
        bold: true,
        margin: 0,
      }
    );
  }
}

export function lastFocusSlide(ctx: DeckContext): void {
  const { prior, border, hc, tc, addSlide, kicker, note, typeChip } = ctx;

  if (prior) {
    const s = addSlide({
      kicker: kicker("LAST REVIEW'S FOCUS"),
      title: "Did last review's focus happen?",
      pill: null,
    });
    const outFill: Record<string, [string, string]> = {
      Done: [C.green, C.steel],
      Partial: [C.orange, C.steel],
      'Not done': [C.steel, C.paper],
      Dropped: [C.paper, C.steel],
      '[Confirm]': [C.todo, C.blue],
    };
    const rh = 0.72;
    const body = prior.rows.map((r) => {
      const outColors = must(outFill[r.outcome], `outcome colors for ${r.outcome}`);
      return [
        typeChip(r.type),
        tc(r.focus, { fontSize: 11.5 }),
        tc(r.outcome, {
          bold: true,
          align: 'center',
          fontSize: 11.5,
          fill: { color: outColors[0] },
          color: outColors[1],
        }),
        tc(r.happened, { fontSize: 11, italic: true }),
      ];
    });
    s.addTable(
      [
        [
          hc('Type'),
          hc(`Focus from the ${fmtMonthDay(prior.date)} review`),
          hc('Outcome'),
          hc('What happened'),
        ],
      ].concat(body),
      {
        x: MX,
        y: 1.4,
        w: 12.13,
        colW: [1.3, 4.6, 1.5, 4.73],
        rowH: [0.34].concat(body.map(() => rh)),
        h: 0.34 + body.length * rh,
        border,
        fill: { color: C.paper },
        valign: 'middle',
      }
    );
    note({
      s,
      text: 'Outcomes are pre-filled from Jira where it shows evidence. Leads confirm or change them before the meeting. Not done rows carry into the next slide marked [Carried over].',
      y: 6.3,
    });
  }
}

export function nextTwoWeeksSlide(ctx: DeckContext): void {
  const { data, border, hc, tc, addSlide, kicker, placeholder, note, typeChip } = ctx;

  {
    const s = addSlide({
      kicker: kicker('NEXT 2 WEEKS'),
      title: 'Where will your focus be in the next 2 weeks?',
      pill: null,
    });
    placeholder({
      s,
      x: MX,
      y: 1.3,
      w: 12.13,
      h: 0.62,
      text: '[Leads: where will your focus be? Confirm or replace the draft rows below. A decision, check-in point, ticket, customer call or delivery all count.]',
      size: 12,
    });
    const rh = data.next.length <= 5 ? 0.7 : 0.58;
    const body = data.next.map((r) => [
      typeChip(r.type),
      tc(r.when, { fontSize: 11 }),
      tc(r.text + carriedSuffix(r.carried), {
        fontSize: 12,
        italic: true,
        fill: { color: C.todo },
      }),
      tc(r.who, { fontSize: 11 }),
    ]);
    s.addTable(
      [[hc('Type'), hc('When'), hc('Likely focus · draft from Jira'), hc('Who')]].concat(body),
      {
        x: MX,
        y: 2.15,
        w: 12.13,
        colW: [1.3, 1.5, 7.3, 2.03],
        rowH: [0.34].concat(body.map(() => rh)),
        h: 0.34 + body.length * rh,
        border,
        fill: { color: C.paper },
        valign: 'middle',
      }
    );
    note({
      s,
      text: (data.notes || {}).next || 'Rows are drafted from the latest Jira status updates.',
      y: 6.55,
    });
  }
}

export function comingUpSlide(ctx: DeckContext): void {
  const { data, addSlide, kicker, card, note } = ctx;

  {
    const s = addSlide({
      kicker: kicker('COMING UP'),
      title: data.coming_title || 'Milestones ahead',
      pill: null,
    });
    data.coming.forEach((col, i) => {
      const x = MX + i * 4.1;
      card({ s, x, y: 1.35, w: 3.93, h: 5.1, head: col.month });
      const runs: Run[] = [];
      col.items.forEach((it) => {
        const tags = it.tags || [];
        runs.push({
          text: it.when,
          options: { bold: true, color: C.blue, fontSize: 11, breakLine: true, paraSpaceBefore: 8 },
        });
        runs.push({
          text: it.text,
          options: { fontSize: 12, italic: true, color: C.steel, breakLine: tags.length === 0 },
        });
        tags.forEach((t, j) =>
          runs.push({
            text: t === 'DEMO' ? '  DEMO?' : '  AT RISK',
            options: {
              bold: true,
              fontSize: 10,
              color: t === 'DEMO' ? C.purple : C.steel,
              breakLine: j === tags.length - 1,
            },
          })
        );
        runs.push({ text: it.key, options: { fontSize: 9.5, color: C.steel, breakLine: true } });
      });
      s.addText(runs, {
        x: x + 0.2,
        y: 1.8,
        w: 3.55,
        h: 4.55,
        fontFace: FONT,
        valign: 'top',
        margin: 0,
      });
    });
    note({
      s,
      text:
        (data.notes || {}).coming ||
        'AT RISK marks capabilities that are At Risk in Jira. [Leads: flag demos and Product Review decisions]',
      y: 6.55,
    });
  }
}
