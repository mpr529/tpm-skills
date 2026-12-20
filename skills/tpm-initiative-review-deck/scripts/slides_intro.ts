import type { DeckContext } from './deck_context.ts';
import {
  C,
  fmtMonthDay,
  FONT,
  GROUP_HEAD_H,
  GROUP_LABEL_LINE,
  GROUP_ROW_H,
  GROUP_ROW_LONG_H,
  groupHealth,
  healthCounts,
  type HealthCounts,
  INTRO_TODO,
  isText,
  MOVES_HEAD_H,
  MOVES_ROW_H,
  MX,
  pillFor,
  STATUS_TABLE_GAP,
  STATUS_TABLE_TOP,
} from './review_model.ts';
import { must, type Run } from './slide_adapter.ts';

export function howToUseSlide(ctx: DeckContext): void {
  const { data, hasPrior, addSlide, kicker, card, placeholder } = ctx;

  {
    const s = addSlide({
      kicker: kicker('HOW TO USE THIS DECK'),
      title: 'How to use this deck',
      pill: null,
    });
    s.addText(
      'The review is a conversation. The deck exists so everyone arrives with the same picture of the initiative, and the time goes to decisions and questions instead of catching up.',
      { x: MX, y: 1.22, w: 12.13, h: 0.5, fontFace: FONT, fontSize: 12, color: C.steel, margin: 0 }
    );
    const entry = ({ name, text, last }: { name: string; text: string; last: boolean }): Run[] => [
      { text: name, options: { bold: true, color: C.steel, fontSize: 11, paraSpaceAfter: 5 } },
      {
        text: ` · ${text}`,
        options: { color: C.steel, fontSize: 11, breakLine: !last, paraSpaceAfter: 5 },
      },
    ];
    const column = ({
      x,
      head,
      entries,
      foot,
    }: {
      x: number;
      head: string;
      entries: [string, string][];
      foot: string;
    }) => {
      card({ s, x, y: 1.85, w: 5.95, h: 3.1, head });
      const runs = entries.flatMap(([name, text], i) =>
        entry({ name, text, last: i === entries.length - 1 })
      );
      s.addText(runs, {
        x: x + 0.2,
        y: 2.3,
        w: 5.55,
        h: 1.6,
        fontFace: FONT,
        valign: 'top',
        margin: 0,
      });
      s.addText(foot, {
        x: x + 0.2,
        y: 3.95,
        w: 5.55,
        h: 0.9,
        fontFace: FONT,
        fontSize: 10.5,
        bold: true,
        color: C.blue,
        valign: 'top',
        margin: 0,
      });
    };
    column({
      x: MX,
      head: 'Read before the review · pre-read, about 5 min',
      entries: [
        [
          'Status in 60 seconds',
          'health, what slipped, what is landing, what to watch, what moved since last review',
        ],
        [
          'Capability health',
          'every capability, who is on it, and what needs attention (can run several slides)',
        ],
        ['Risks that span capabilities', 'what only shows up across the epics'],
        ...(data.asks
          ? ([['Cross-team asks', 'what other pillars owe us, and what we owe them']] satisfies [
              string,
              string,
            ][])
          : []),
      ],
      foot: 'Everyone reads these ahead, so we do not present them slide by slide. Questions, updates and new action items on any of them are welcome and get discussed in the meeting.',
    });
    column({
      x: 6.78,
      head: 'Discuss in the review · about 30 min',
      entries: [
        [
          "In the leads' words",
          'biggest concerns, questions we cannot answer yet, what we need from pillar leads',
        ],
        ...(hasPrior
          ? ([["Last review's focus", 'what we said we would do, and what happened']] satisfies [
              string,
              string,
            ][])
          : []),
        ['Next 2 weeks', 'where the leads will focus'],
        ['Coming up', 'milestones, demos and product decisions'],
      ],
      foot: 'This is the point of the meeting. Expect to spend most of the time here.',
    });
    const block = ({ x, head, text }: { x: number; head: string; text: string }) => {
      card({ s, x, y: 5.1, w: 5.95, h: 1.35, head });
      s.addText(text, {
        x: x + 0.2,
        y: 5.5,
        w: 5.55,
        h: 0.9,
        fontFace: FONT,
        fontSize: 10.5,
        color: C.steel,
        valign: 'top',
        margin: 0,
      });
    };
    block({
      x: MX,
      head: 'Initiative leads, before the review',
      text: data.asks
        ? 'Fill every bracketed box. Review each draft on the "Cross-team asks", "In the leads\' words" and "Next 2 weeks" slides, and edit or delete what you do not want. The drafts come from Jira and the asks list; they are a starting point, not a finding.'
        : 'Fill every bracketed box. Review each draft on the "In the leads\' words" and "Next 2 weeks" slides, and edit or delete what you do not want. The drafts come from Jira; they are a starting point, not a finding.',
    });
    block({
      x: 6.78,
      head: 'Pillar leads, before the review',
      text: data.asks
        ? 'Read the four pre-read sections: Status in 60 seconds, Capability health, Risks that span capabilities, and Cross-team asks. Capability health can run several slides on a large initiative. Come with questions or decisions, not a request for a walkthrough.'
        : 'Read the three pre-read sections: Status in 60 seconds, Capability health, and Risks that span capabilities. Capability health can run several slides on a large initiative. Come with questions or decisions, not a request for a walkthrough.',
    });
    s.addText(
      'If a pre-read section cannot be understood without a walkthrough, fix the slide or the Jira data.',
      { x: MX, y: 6.62, w: 6.2, h: 0.4, fontFace: FONT, fontSize: 9, color: C.steel, margin: 0 }
    );
    placeholder({ s, x: 6.9, y: 6.5, w: 3.3, h: 0.52, text: `${INTRO_TODO}`, size: 8 });
  }
}

export function overviewSlide(ctx: DeckContext): void {
  const { data, caps, prior, border, hc, tc, zebra, addSlide, kicker, card, preReadTag } = ctx;

  {
    const pill = pillFor(data.initiative, caps);
    const s = addSlide({
      kicker: kicker('STATUS IN 60 SECONDS · PRE-READ'),
      title: data.initiative.title,
      pill,
    });
    preReadTag(s);
    s.addText(data.initiative.subtitle, {
      x: MX,
      y: 1.22,
      w: 12.1,
      h: 0.4,
      fontFace: FONT,
      fontSize: 11,
      color: C.steel,
      valign: 'top',
      margin: 0,
    });
    const n = healthCounts(caps);
    let movesShift = 0;
    if (data.review_groups) {
      const slipped = data.status_bullets.find((b) => b.label === 'Slipped') || { text: '–' };
      const slippedItems = Array.isArray(slipped.text) ? slipped.text : [slipped.text];
      s.addText(
        [
          { text: 'Slipped: ', options: { bold: true } },
          { text: slippedItems.join('  ·  '), options: { italic: true } },
        ],
        {
          x: MX,
          y: 1.62,
          w: 12.1,
          h: 0.32,
          fontFace: FONT,
          fontSize: 12,
          color: C.steel,
          valign: 'middle',
          margin: 0,
        }
      );
      const rowsG = groupHealth(caps, data.review_groups);
      const gs = data.group_status || {};
      const lines = (v: unknown): string[] => (Array.isArray(v) ? v : isText(v) ? [v] : ['–']);
      const textCell = (v: unknown) =>
        tc(
          lines(v).map((t, i, all) => ({
            text: t,
            options: { fontSize: 9, italic: true, breakLine: i < all.length - 1 },
          }))
        );
      const countCell = ({ count, fill, ink }: { count: number; fill: string; ink: string }) =>
        tc(String(count), {
          bold: true,
          align: 'center',
          fontSize: 11,
          fill: { color: count ? fill : C.paper },
          color: count ? ink : C.steel,
        });
      const noHealthCol = rowsG.some((g) => g.counts.noHealth > 0);
      type CountColumn = [string, (c: HealthCounts) => number, string, string];
      const noHealth: CountColumn[] = noHealthCol
        ? [['No health', (c) => c.noHealth, C.paper, C.steel]]
        : [];
      const counts: CountColumn[] = [
        ['On track', (c) => c.green, C.green, C.steel],
        ['At risk', (c) => c.yellow, C.orange, C.steel],
        ['Critical', (c) => c.red, C.red, C.paper],
        ...noHealth,
        ['Not started', (c) => c.notStarted, C.paper, C.steel],
        ['Done', (c) => c.done, C.done, C.paper],
      ];
      const head = [
        hc('Group', { fontSize: 9.5 }),
        ...counts.map(([h]) => hc(h, { fontSize: 8.5, align: 'center' })),
        hc('Landing', { fontSize: 9.5 }),
        hc('Watch', { fontSize: 9.5 }),
      ];
      const body = rowsG.map((g) => {
        const st = gs[g.label] || {};
        return [
          tc([
            { text: g.label, options: { fontSize: 9.5, bold: true, breakLine: true } },
            { text: `${g.total} L2${g.total === 1 ? '' : 's'}`, options: { fontSize: 8 } },
          ]),
          ...counts.map(([, pick, fill, ink]) => countCell({ count: pick(g.counts), fill, ink })),
          textCell(st.landing),
          textCell(st.watch),
        ];
      });
      const countW = counts.map(() => 0.78);
      const textW = (12.13 - 2.45 - countW.reduce((a, b) => a + b, 0)) / 2;
      // Validation keeps the moves to what fits (movesThatFit), so these rows are what Slides draws.
      const headH = GROUP_HEAD_H;
      const rowHs = rowsG.map((g) =>
        g.label.length > GROUP_LABEL_LINE ? GROUP_ROW_LONG_H : GROUP_ROW_H
      );
      s.addTable([head].concat(zebra(body)), {
        x: MX,
        y: STATUS_TABLE_TOP,
        w: 12.13,
        colW: [2.45, ...countW, textW, textW],
        rowH: [headH].concat(rowHs),
        h: headH + rowHs.reduce((a, b) => a + b, 0),
        border,
        fill: { color: C.paper },
        valign: 'middle',
      });
      movesShift = Math.max(
        0,
        STATUS_TABLE_TOP + headH + rowHs.reduce((a, b) => a + b, 0) + STATUS_TABLE_GAP - 4.55
      );
    } else {
      card({ s, x: MX, y: 1.65, w: 7.4, h: 2.75, head: 'In 60 seconds' });
      const runs: Run[] = [];
      data.status_bullets.forEach((b) => {
        const items = Array.isArray(b.text) ? b.text : [b.text];
        if (items.length === 1) {
          runs.push({
            text: `${b.label}: `,
            options: {
              bold: true,
              bullet: { indent: 14 },
              fontFace: FONT,
              fontSize: 12.5,
              color: C.steel,
            },
          });
          runs.push({
            text: items[0] ?? '',
            options: {
              breakLine: true,
              fontFace: FONT,
              fontSize: 12.5,
              italic: true,
              color: C.steel,
              paraSpaceAfter: 6,
            },
          });
          return;
        }
        runs.push({
          text: `${b.label}:`,
          options: {
            bold: true,
            bullet: { indent: 14 },
            breakLine: true,
            fontFace: FONT,
            fontSize: 12.5,
            color: C.steel,
          },
        });
        items.forEach((item, j) =>
          runs.push({
            text: `    – ${item}`,
            options: {
              breakLine: true,
              fontFace: FONT,
              fontSize: 11.5,
              italic: true,
              color: C.steel,
              paraSpaceAfter: j === items.length - 1 ? 6 : 0,
            },
          })
        );
      });
      s.addText(runs, { x: 0.8, y: 2.1, w: 7.0, h: 2.2, valign: 'top', margin: 0 });
      card({
        s,
        x: 8.2,
        y: 1.65,
        w: 4.53,
        h: 2.75,
        head: `L2 health · ${caps.length} capabilities`,
      });
      const countRows: [string, number, string][] = [
        [C.green, n.green, 'On Track (in progress)'],
        [C.orange, n.yellow, 'At Risk (in progress)'],
        [C.red, n.red, 'Critical'],
        [C.paper, n.notStarted, 'Not started or on hold'],
        [C.done, n.done, 'Done or closed'],
      ];
      if (n.noHealth > 0)
        countRows.splice(3, 0, [C.paper, n.noHealth, 'In progress, no health set']);
      const rowStep = countRows.length > 5 ? 0.38 : 0.46;
      const rowH = countRows.length > 5 ? 0.32 : 0.36;
      countRows.forEach(([fill, count, label], i) => {
        const y = 2.15 + i * rowStep;
        s.addShape('roundRect', {
          x: 8.4,
          y,
          w: 0.42,
          h: rowH,
          rectRadius: 0.06,
          fill: { color: fill },
          line: { color: fill === C.paper ? C.steel : fill, width: 1 },
        });
        s.addText(String(count), {
          x: 8.4,
          y,
          w: 0.42,
          h: rowH,
          fontFace: FONT,
          fontSize: 13,
          bold: true,
          color: fill === C.red || fill === C.done ? C.paper : C.steel,
          align: 'center',
          valign: 'middle',
          margin: 0,
        });
        s.addText(label, {
          x: 8.95,
          y,
          w: 3.6,
          h: rowH,
          fontFace: FONT,
          fontSize: 12,
          color: C.steel,
          valign: 'middle',
          margin: 0,
        });
      });
    }
    const since = prior
      ? `Moved since last review (${fmtMonthDay(prior.date)})`
      : `Moved in the last 14 days (since ${fmtMonthDay(data.baseline_date)})`;
    s.addText(`${since} · Jira changelog and status updates`, {
      x: MX,
      y: 4.55 + movesShift,
      w: 9,
      h: 0.28,
      fontFace: FONT,
      fontSize: 12,
      bold: true,
      color: C.blue,
      margin: 0,
    });
    const dirFill: Record<string, [string, string]> = {
      'Date Pushed Out': [C.orange, C.steel],
      'Date Pulled In': [C.green, C.steel],
      'Milestone Delivered': [C.green, C.steel],
      Watch: [C.blue, C.paper],
      'Scope Changed': [C.blue, C.paper],
    };
    const rows = data.moves.length
      ? data.moves.map((m) => {
          const dirColors = must(dirFill[m.direction], `direction colors for ${m.direction}`);
          return [
            tc(m.epic),
            tc(m.change, { italic: true }),
            tc(m.when),
            tc(m.direction, {
              bold: true,
              align: 'center',
              fill: { color: dirColors[0] },
              color: dirColors[1],
            }),
          ];
        })
      : [
          [
            tc('Nothing moved in this window'),
            tc('No date changes or moves into At Risk or Critical in the Jira changelog'),
            tc('–'),
            tc('–', { align: 'center' }),
          ],
        ];
    s.addTable([[hc('Epic'), hc('Change'), hc('When'), hc('Direction')]].concat(rows), {
      x: MX,
      y: 4.88 + movesShift,
      w: 12.13,
      colW: [2.9, 6.2, 0.9, 2.13],
      rowH: [MOVES_HEAD_H, ...rows.map(() => MOVES_ROW_H)],
      h: MOVES_HEAD_H + MOVES_ROW_H * rows.length,
      border,
      fill: { color: C.paper },
      valign: 'middle',
    });
  }
}
