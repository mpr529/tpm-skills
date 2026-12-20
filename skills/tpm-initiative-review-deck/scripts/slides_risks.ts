import type { DeckContext } from './deck_context.ts';
import { httpsLink } from './merge_inputs.ts';
import {
  ASK_ORANGE,
  ASK_RED,
  ASK_TEXT_MAX,
  C,
  capabilityName,
  fmtDate,
  fmtMonthDay,
  FONT,
  MX,
  shownAsks,
  trimText,
} from './review_model.ts';
import { must, type Run } from './slide_adapter.ts';

export function headsUpSlide(ctx: DeckContext): void {
  const {
    data,
    key,
    warnings,
    hc,
    tc,
    addSlide,
    kicker,
    card,
    note,
    preReadTag,
    headsUp,
    safeUrl,
    capByKey,
    TBL,
  } = ctx;

  if (headsUp) {
    const s = addSlide({
      kicker: kicker('RISKS IN HEADS UP · PRE-READ'),
      title: 'Risks in Heads Up',
      pill: null,
    });
    preReadTag(s);
    const c = headsUp.counts || {};
    const rows = headsUp.l1_view || [];
    const rh = rows.length ? Math.min(0.86, 4.4 / rows.length) : 0;
    const summary = `${c.open || 0} open · ${c.raised || 0} raised to L1 · ${c.materialized || 0} materialized · ${c.high || 0} High priority`;
    if (!rows.length) {
      card({ s, x: MX, y: 1.3, w: 12.13, h: 1.0, head: null });
      s.addText('No open risk is raised to L1 or logged on this initiative in Heads Up.', {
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
    } else {
      const priorityCell = (p: string) =>
        tc(p, {
          bold: true,
          align: 'center',
          fontSize: 10,
          fill: { color: p === 'High' ? C.red : p === 'Medium' ? C.orange : C.paper },
          color: p === 'High' ? C.paper : C.steel,
        });
      const body = rows.map((r) => {
        const flags = [
          r.materialized ? 'MATERIALIZED' : '',
          r.raised ? 'RAISED TO L1' : '',
          r.update_due ? 'UPDATE DUE' : '',
        ].filter(Boolean);
        const cap = r.key === data.initiative.key ? null : capByKey[r.key];
        const where = [
          {
            text: cap ? r.key : 'Initiative',
            options: { fontSize: 9, bold: true, color: C.blue, breakLine: Boolean(cap) },
          },
          ...(cap
            ? [{ text: capabilityName(cap, data.short_names), options: { fontSize: 9 } }]
            : []),
        ];
        return [
          tc([
            {
              text: r.id,
              options: { fontSize: 9.5, bold: true, color: C.blue, ...safeUrl(r.link) },
            },
          ]),
          tc([
            ...(flags.length
              ? [
                  {
                    text: flags.join(' · '),
                    options: { fontSize: 8, bold: true, color: C.purple, breakLine: true },
                  },
                ]
              : []),
            { text: r.title, options: { fontSize: 10, bold: true } },
          ]),
          tc(where),
          priorityCell(r.priority),
          tc(r.status, { fontSize: 10 }),
          tc(r.next_step || 'No next step set', { fontSize: 9, italic: !r.next_step }),
        ];
      });
      s.addTable(
        [
          [
            hc('Risk'),
            hc('What could happen'),
            hc('Where'),
            hc('Priority'),
            hc('Status'),
            hc('Next step'),
          ],
        ].concat(body),
        {
          ...TBL,
          y: 1.4,
          colW: [0.95, 3.6, 1.9, 0.95, 1.2, 3.53],
          rowH: [0.34].concat(rows.map(() => rh)),
          h: 0.34 + rows.length * rh,
        }
      );
    }
    const linkY = rows.length ? 1.4 + 0.34 + rows.length * rh + 0.12 : 2.5;
    s.addText(
      [
        {
          text: `${summary}. `,
          options: { fontSize: 11, bold: true, color: C.steel },
        },
        ...(headsUp.l1_more
          ? [
              {
                text: `${headsUp.l1_more} more on this view. `,
                options: { fontSize: 11, bold: true, color: C.steel },
              },
            ]
          : []),
        {
          text: 'Open in Heads Up',
          options: { fontSize: 11, bold: true, color: C.blue, ...safeUrl(headsUp.l1_link) },
        },
        { text: '  ·  Jira: ', options: { fontSize: 11, bold: true, color: C.steel } },
        { text: key, options: { fontSize: 11, bold: true, color: C.blue } },
      ],
      { x: MX, y: linkY, w: 12.13, h: 0.34, fontFace: FONT, valign: 'middle', margin: 0 }
    );
    note({
      s,
      text: `Source: Heads Up, read ${data.generated}. Shows the initiative's own risks and capability risks raised to L1, most urgent first. Other capability risks are counted under each capability on the health slides. Edit risks in Heads Up, not here.`,
      y: 6.55,
    });
  } else if (data.heads_up) {
    warnings.push(
      `${key} is not enrolled in Heads Up, so the deck has no risk slide; the cross-capability slide says so.`
    );
  }
}

export function asksSlide(ctx: DeckContext): void {
  const { data, key, border, hc, tc, addSlide, kicker, card, placeholder, note, preReadTag } = ctx;

  if (data.asks) {
    const a = data.asks;
    const { shown, hidden } = shownAsks(a);
    const s = addSlide({
      kicker: kicker('CROSS-TEAM ASKS · PRE-READ'),
      title: 'Cross-team asks',
      pill: null,
    });
    preReadTag(s);
    const base = data.jira_base_url;
    const short = data.ask_short || {};
    const points = data.ask_points || {};
    const names = data.key_names || {};
    const sheetUrl = httpsLink(a.sheet_url);
    if (shown.length) {
      const flagCell = (flags: string[]) => {
        const red = flags.some((f) => ASK_RED.includes(f));
        const orange = !red && flags.some((f) => ASK_ORANGE.includes(f));
        return tc(flags.length ? flags.join('\n') : '–', {
          fontSize: 8.5,
          bold: red || orange,
          color: red ? C.paper : C.steel,
          ...(red ? { fill: { color: C.red } } : orange ? { fill: { color: C.orange } } : {}),
          ...(flags.length ? {} : { align: 'center' }),
        });
      };
      const body = shown.map((x) => {
        const askRuns = [];
        const ticketRun = x.ticket
          ? {
              text: x.ticket,
              options: {
                bold: true,
                color: C.blue,
                ...(base ? { hyperlink: { url: `${base}/browse/${x.ticket}` } } : {}),
              },
            }
          : null;
        const label = short[x.id] || trimText(x.need, ASK_TEXT_MAX);
        const missing = !short[x.id] && x.need_missing === true;
        if (missing) {
          askRuns.push({
            text: x.ticket ? `${label}  ` : label,
            options: { breakLine: !x.ticket },
          });
          if (ticketRun)
            askRuns.push({ ...ticketRun, options: { ...ticketRun.options, breakLine: true } });
        } else {
          if (ticketRun) askRuns.push(ticketRun);
          askRuns.push({
            text: `${x.ticket ? '  ' : ''}${label}`,
            options: { breakLine: true },
          });
        }
        askRuns.push({ text: x.row ? `List row ${x.row}` : 'Jira only', options: { fontSize: 8 } });
        const capName = (x.direction === 'out' && names[String(x.l2)]) || x.l2_name;
        const statusRuns: Run[] = [
          { text: x.status || '–', options: { breakLine: Boolean(x.ticket_status) } },
        ];
        if (x.ticket_status) {
          statusRuns.push({ text: `Jira: ${x.ticket_status}`, options: { fontSize: 8 } });
        }
        return [
          tc(x.direction === 'out' ? 'We need' : 'Asked of us', {
            bold: true,
            color: C.paper,
            fill: { color: x.direction === 'out' ? C.purple : C.blue },
            align: 'center',
            fontSize: 9.5,
          }),
          {
            text: askRuns,
            options: {
              fontSize: 9.5,
              color: C.steel,
              ...(missing ? { fill: { color: C.todo } } : {}),
            },
          },
          {
            text: [
              { text: x.l2 || '–', options: { bold: true, breakLine: Boolean(capName) } },
              ...(capName ? [{ text: trimText(capName, 40), options: { fontSize: 8 } }] : []),
            ],
            options: { fontSize: 9.5, color: C.steel },
          },
          tc(`${x.asking_pillar || '–'} → ${x.team || x.dependent_pillar || '–'}`, {
            fontSize: 9,
          }),
          tc(x.need_by ? fmtDate(x.need_by) : x.need_by_text || '–', {
            fontSize: 9.5,
            align: 'center',
          }),
          { text: statusRuns, options: { fontSize: 9.5, color: C.steel } },
          flagCell(x.flags),
          x.needs_point
            ? tc(must(points[x.id], `ask_points for ${x.id}`), {
                fontSize: 9,
                italic: true,
                fill: { color: C.todo },
              })
            : tc('–', { fontSize: 9.5, align: 'center' }),
        ];
      });
      const rh = 0.62;
      s.addTable(
        [
          [
            hc('', { fontSize: 9.5 }),
            hc('Ask', { fontSize: 9.5 }),
            hc('For', { fontSize: 9.5 }),
            hc('From → to', { fontSize: 9.5 }),
            hc('Need by', { fontSize: 9.5 }),
            hc('List status', { fontSize: 9.5 }),
            hc('Flag', { fontSize: 9.5 }),
            hc('Talking point · draft', { fontSize: 9.5 }),
          ],
        ].concat(body),
        {
          x: MX,
          y: 1.3,
          w: 12.13,
          colW: [0.95, 2.9, 1.45, 1.75, 0.75, 1.15, 1.35, 1.83],
          rowH: [0.34].concat(body.map(() => rh)),
          h: 0.34 + body.length * rh,
          border,
          fill: { color: C.paper },
          valign: 'middle',
        }
      );
    } else {
      card({ s, x: MX, y: 1.3, w: 12.13, h: 1.0, head: null });
      const none = `No open asks on the ${a.source || 'asks list'} touch ${key} or its capabilities.`;
      s.addText(none, {
        x: MX + 0.3,
        y: 1.3,
        w: 11.5,
        h: 1.0,
        fontFace: FONT,
        fontSize: 14,
        color: C.steel,
        valign: 'middle',
        margin: 0,
      });
    }
    if (shown.some((x) => x.needs_point)) {
      placeholder({
        s,
        x: MX,
        y: 6.02,
        w: 12.13,
        h: 0.38,
        text: '[Leads: for each red or orange ask, bring what slips if it is not delivered and the decision you need from pillar leads]',
        size: 10.5,
      });
    }
    const more = [];
    const hiddenFlagged = hidden.filter((x) => x.needs_point).length;
    if (hidden.length)
      more.push(
        `+${hidden.length} more on the list${
          hiddenFlagged ? `, ${hiddenFlagged} of them flagged` : ''
        }.`
      );
    const c = a.counts || {};
    if (c.completed) more.push(`${c.completed} completed left out.`);
    if (c.other_inbound)
      more.push(
        `${c.other_inbound} other open asks of ${a.pillar} are not tied to this initiative.`
      );
    const labelOnly = a.label_not_on_list || [];
    if (a.label && labelOnly.length) {
      const keys = labelOnly.slice(0, 4).map((x) => x.key);
      more.push(
        `${a.label} in Jira but not on the list: ${keys.join(', ')}${
          labelOnly.length > 4 ? '\u2026' : ''
        }.`
      );
    }
    note({
      s,
      text: [
        { text: 'From the ', options: {} },
        {
          text: a.source || 'asks list',
          options: sheetUrl ? { hyperlink: { url: sheetUrl }, color: C.blue } : {},
        },
        {
          text: [
            ` (read ${fmtMonthDay(a.read_on)}) and each ticket's Jira status.`,
            'Red and orange flags need a talking point.',
            ...more,
          ].join(' '),
          options: {},
        },
      ],
      y: 6.62,
    });
  }
}
