import {
  ACTION_STATUS,
  type Ask,
  ASK_HTTPS,
  ASK_MAX_ROWS,
  ASK_STATES,
  ASK_VERDICTS,
  type Asks,
  type Board,
  BOARD_CALLS,
  BOARD_MAX_ROWS,
  BOARD_STATUS,
  type BoardItem,
  type Capability,
  CARD_LINE_CHARS,
  CARD_MAX_LINES,
  CARD_POINT_LINES,
  type Effort,
  type Excluded,
  type Group,
  HEALTH,
  type Initiative,
  JIRA_KEY_IN_TEXT,
  KEY_RE,
  type KeyTopic,
  KT_COUNT,
  KT_FIELDS,
  LIMITS,
  MAX_ROWS,
  type Milestone,
  type PreviousAction,
  type Review,
  SOLUTION_MAX_ROWS,
  TABLE_MAX_ROWS,
  type TableKey,
} from './review_schema.ts';
import { cardLines, isList, isText, normalizeInlineText, parseDate } from './text_utils.ts';

/** What `validate` reads before it knows the shape: every field may be anything. */
type Unchecked<T> = { readonly [K in keyof T]?: unknown };
type Fields = { readonly [key: string]: unknown };
type Need = (cond: unknown, where: string, msg: string) => void;
// oxlint-disable-next-line eslint/max-params -- validator callback shape, called once per field in tight loops
type Check = (obj: unknown, key: string, where: string, max?: number) => void;

/** A review.json value read as an object: a falsy value is null, any other non-object has no fields. */
function unchecked<T>(v: unknown): Unchecked<T> | null {
  if (typeof v === 'object' && v !== null) return v;
  return v ? {} : null;
}

export function field(v: unknown, key: string): unknown {
  return unchecked<Fields>(v)?.[key];
}

function isKeyOf<T extends object>(obj: T, v: unknown): v is keyof T {
  return typeof v === 'string' && Object.hasOwn(obj, v);
}

function oneOf<T>(list: readonly T[], v: unknown): v is T {
  return list.some((item) => item === v);
}

// A review.json value read as a Jira key, the way RegExp#test reads any value: as its string.
function matchesKey(v: unknown): boolean {
  return KEY_RE.test(String(v));
}

function checkGrouped({
  rows,
  where,
  need,
}: {
  rows: readonly unknown[];
  where: string;
  need: Need;
}): void {
  const seen = new Set<string>();
  let previous: string | null = null;
  rows.forEach((r, i) => {
    const solution = field(r, 'solution');
    if (!isText(solution)) return;
    const name = solution.trim();
    need(
      name === previous || !seen.has(name),
      `${where}[${i}].solution`,
      "keep a solution's rows together"
    );
    seen.add(name);
    previous = name;
  });
}

export function boardKeys(it: BoardItem): string[] {
  return [...(isText(it.key) ? [it.key] : []), ...(Array.isArray(it.l2s) ? it.l2s : [])];
}

// The same, read from a row `validate` has not checked yet.
function uncheckedBoardKeys(v: unknown): unknown[] {
  const it = unchecked<BoardItem>(v);
  return [...(it && isText(it.key) ? [it.key] : []), ...(it && isList(it.l2s) ? it.l2s : [])];
}

function checkNoKeys({
  obj,
  keys,
  where,
  need,
}: {
  obj: unknown;
  keys: readonly string[];
  where: string;
  need: Need;
}): void {
  for (const key of keys) {
    const value = field(obj, key);
    if (isText(value)) {
      need(!JIRA_KEY_IN_TEXT.test(value), `${where}.${key}`, 'no Jira keys on the slide');
    }
  }
}

function validateAsks(
  asks: unknown,
  { need, text, optional }: { need: Need; text: Check; optional: Check }
): void {
  need(
    asks && typeof asks === 'object' && !Array.isArray(asks),
    'asks',
    'expected an object with items (leave it out when there is nothing)'
  );
  const a = unchecked<Asks>(asks);
  const items = a && isList(a.items) ? a.items : [];
  need(
    items.length > 0,
    'asks.items',
    'expected at least one committed ask (with none, leave `asks` out; the logged, not committed asks go in a key topic or the speaker notes by hand)'
  );
  need(
    items.length <= ASK_MAX_ROWS,
    'asks.items',
    `at most ${ASK_MAX_ROWS} rows fit; merge the asks of one pillar into one row`
  );
  const day = (obj: unknown, key: string, where: string) => {
    const o = unchecked<Fields>(obj);
    const value = o?.[key];
    need(
      o && (value == null || value === '' || parseDate(value)),
      `${where}.${key}`,
      'expected a YYYY-MM-DD date, or ""'
    );
  };
  items.forEach((value, i) => {
    const it = unchecked<Ask>(value);
    const where = `asks.items[${i}]`;
    text(it, 'ask', where, LIMITS.ask);
    text(it, 'from', where, LIMITS.solution);
    optional(it, 'note', where, LIMITS.askNote);
    checkNoKeys({ obj: it, keys: ['ask', 'from', 'note'], where, need });
    need(it && matchesKey(it.l2 || ''), `${where}.l2`, 'expected the Jira key of the asking L2');
    need(
      it && (it.ticket == null || it.ticket === '' || matchesKey(it.ticket)),
      `${where}.ticket`,
      'expected the dependency ticket key, or "" when the ask has none yet'
    );
    need(it && oneOf(ASK_STATES, it.state), `${where}.state`, `one of ${ASK_STATES.join(', ')}`);
    need(
      it && oneOf(ASK_VERDICTS, it.verdict == null ? '' : it.verdict),
      `${where}.verdict`,
      `one of ${ASK_VERDICTS.filter(Boolean).join(', ')}, or "" with no need_by`
    );
    day(it, 'need_by', where);
    day(it, 'due', where);
    day(it, 'delivered_on', where);
    if (it && it.state === 'no_ticket') {
      need(!it.ticket, `${where}.ticket`, 'must be "" when state is no_ticket');
    }
    if (it && it.state !== 'no_ticket' && it.state !== 'not_found') {
      need(!!it.ticket, `${where}.ticket`, 'required unless state is no_ticket or not_found');
    }
    if (it && oneOf(ASK_VERDICTS, it.verdict == null ? '' : it.verdict)) {
      const verdict = it.verdict || '';
      need(
        !(parseDate(it.need_by) && verdict === '' && it.state !== 'cancelled'),
        `${where}.verdict`,
        'required when need_by is set: judge the ask against it (only a cancelled ask has none)'
      );
      need(
        !(!parseDate(it.need_by) && verdict !== ''),
        `${where}.verdict`,
        'must be "" when need_by is empty'
      );
    }
    if (it && it.forecast != null) {
      need(
        typeof it.forecast === 'object' && !Array.isArray(it.forecast),
        `${where}.forecast`,
        'expected earliest, average, and latest days'
      );
      for (const k of ['earliest', 'average', 'latest']) day(it.forecast, k, `${where}.forecast`);
    }
    if (it && (it.verdict === 'on_track' || it.verdict === 'at_risk') && it.state === 'forecast') {
      need(
        it.forecast && parseDate(field(it.forecast, 'average')),
        `${where}.forecast.average`,
        'required: the verdict compares it with need_by'
      );
    }
    for (const flag of ['needs_optimistic', 'beyond_cone', 'overdue'] as const) {
      need(
        it && (it[flag] == null || typeof it[flag] === 'boolean'),
        `${where}.${flag}`,
        'expected true or false'
      );
    }
    need(
      it && (it.cone_url == null || it.cone_url === '' || ASK_HTTPS.test(String(it.cone_url))),
      `${where}.cone_url`,
      'expected an https link to the cone, or ""'
    );
  });
  if (a && a.not_committed != null) {
    need(isList(a.not_committed), 'asks.not_committed', 'expected a list');
    (isList(a.not_committed) ? a.not_committed : []).forEach((n, i) => {
      const where = `asks.not_committed[${i}]`;
      text(n, 'ask', where, LIMITS.ask);
      text(n, 'from', where, LIMITS.solution);
      checkNoKeys({ obj: n, keys: ['ask', 'from'], where, need });
      optional(n, 'quarter', where, LIMITS.askQuarter);
      optional(n, 'status', where, LIMITS.askStatus);
    });
  }
}

export function validate(input: unknown): string[] {
  const errors: string[] = [];
  const need: Need = (cond, where, msg) => {
    if (!cond) errors.push(`${where}: ${msg}`);
  };
  // oxlint-disable-next-line eslint/max-params -- implements the positional Check shape above
  const text: Check = (obj, key, where, max) => {
    const value = field(obj, key);
    need(isText(value), `${where}.${key}`, 'required');
    if (isText(value) && max) {
      need(value.trim().length <= max, `${where}.${key}`, `longer than ${max} characters`);
    }
  };
  // oxlint-disable-next-line eslint/max-params -- implements the positional Check shape above
  const optional: Check = (obj, key, where, max) => {
    const value = field(obj, key);
    if (value != null) {
      need(typeof value === 'string', `${where}.${key}`, 'must be a string');
      if (isText(value) && max) {
        need(value.trim().length <= max, `${where}.${key}`, `longer than ${max} characters`);
      }
    }
  };
  const date = (obj: unknown, key: string, where: string) => {
    need(parseDate(field(obj, key)), `${where}.${key}`, 'expected a YYYY-MM-DD date');
  };

  if (!input || typeof input !== 'object') return ['review.json: expected a JSON object'];
  const data: Unchecked<Review> = input;
  const list = (key: TableKey): unknown[] => {
    const value = data[key];
    need(isList(value), key, 'expected a list (use [] when there is nothing)');
    if (isList(value)) {
      const max = TABLE_MAX_ROWS[key] || MAX_ROWS;
      need(value.length <= max, key, `at most ${max} rows fit; merge or drop rows`);
    }
    return isList(value) ? value : [];
  };

  text(data, 'pillar', 'review');
  text(data, 'quarter', 'review');
  date(data, 'review_date', 'review');
  date(data, 'previous_review_date', 'review');
  date(data, 'jira_as_of', 'review');
  const review = parseDate(data.review_date);
  const previous = parseDate(data.previous_review_date);
  if (review && previous) {
    need(previous < review, 'review.previous_review_date', 'must be before review_date');
  }
  need(data.leads && typeof data.leads === 'object', 'review.leads', 'required');
  for (const role of ['pm', 'eng', 'ux', 'tpm']) {
    text(data.leads, role, 'review.leads', LIMITS.person);
  }
  text(data, 'leadership', 'review', LIMITS.leadership);
  const inWindow = (obj: unknown, where: string) => {
    date(obj, 'date', where);
    const d = parseDate(field(obj, 'date'));
    if (d && review && previous) {
      need(
        d >= previous && d <= review,
        `${where}.date`,
        'must fall on or after the previous review and on or before this one'
      );
    }
  };

  list('milestones').forEach((value, i) => {
    const m = unchecked<Milestone>(value);
    const where = `milestones[${i}]`;
    text(m, 'l2', where, LIMITS.l2);
    optional(m, 'solution', where, LIMITS.solution);
    checkNoKeys({ obj: m, keys: ['solution'], where, need });
    need(m && matchesKey(m.key || ''), `${where}.key`, 'expected a Jira key such as TPMO-123');
    text(m, 'gate', where, LIMITS.gate);
    inWindow(m, where);
    need(m && typeof m.remarks === 'string', `${where}.remarks`, 'required (may be "")');
    need(
      m && typeof m.evidence === 'string',
      `${where}.evidence`,
      'required (use "" when pending)'
    );
    if (m && typeof m.remarks === 'string' && typeof m.evidence === 'string') {
      need(isText(m.remarks) || isText(m.evidence), where, 'needs remarks or evidence');
      const len = m.remarks.trim().length + m.evidence.trim().length;
      need(
        len <= LIMITS.milestoneText,
        where,
        `remarks + evidence longer than ${LIMITS.milestoneText} characters`
      );
    }
  });

  list('previous_actions').forEach((value, i) => {
    const a = unchecked<PreviousAction>(value);
    const where = `previous_actions[${i}]`;
    text(a, 'action', where, LIMITS.action);
    text(a, 'owner', where, LIMITS.owner);
    text(a, 'due', where, LIMITS.due);
    need(
      a && isKeyOf(ACTION_STATUS, a.status),
      `${where}.status`,
      `one of ${Object.keys(ACTION_STATUS).join(', ')}`
    );
  });

  list('product_reviews').forEach((r, i) => {
    const where = `product_reviews[${i}]`;
    text(r, 'l2', where, LIMITS.l2);
    text(r, 'gate', where, LIMITS.gate);
    text(r, 'presenter', where, LIMITS.presenter);
    text(r, 'outcome', where, LIMITS.outcome);
    inWindow(r, where);
  });

  list('demo_candidates').forEach((c, i) => {
    const where = `demo_candidates[${i}]`;
    text(c, 'l2', where, LIMITS.l2);
    text(c, 'milestone', where, LIMITS.demoMilestone);
    text(c, 'presenter', where, LIMITS.presenter);
    text(c, 'why', where, LIMITS.why);
    text(c, 'ready', where, LIMITS.ready);
  });

  if (data.key_topics != null) {
    need(isList(data.key_topics), 'key_topics', 'expected a list (use [] when there is nothing)');
  }
  const topics = isList(data.key_topics) ? data.key_topics : [];
  need(topics.length <= KT_COUNT, 'key_topics', `at most ${KT_COUNT} key topic slides; drop one`);
  topics.forEach((value, i) => {
    const t = unchecked<KeyTopic>(value);
    const where = `key_topics[${i}]`;
    text(t, 'title', where, LIMITS.ktTitle);
    if (t && isText(t.related)) {
      need(
        !JIRA_KEY_IN_TEXT.test(t.related),
        `${where}.related`,
        'name the solution or launch it supports, without a Jira key'
      );
    }
    text(t, 'source', where, LIMITS.ktSource);
    for (const [, f] of KT_FIELDS) {
      const v = t?.[f.key];
      if (f.max) {
        optional(t, f.key, where, f.max);
      } else if (t && v != null) {
        need(typeof v === 'string', `${where}.${f.key}`, 'must be a string');
        if (isText(v)) {
          need(
            cardLines(v) <= CARD_MAX_LINES,
            `${where}.${f.key}`,
            `about ${CARD_MAX_LINES} lines of ${CARD_LINE_CHARS} characters fit; shorten it`
          );
          need(
            v.split('\n').every((line) => cardLines(line) <= CARD_POINT_LINES),
            `${where}.${f.key}`,
            `a point runs past ${CARD_POINT_LINES} lines; write a phrase, one point per line`
          );
        }
      }
    }
  });

  if (data.board != null) {
    const b = data.board;
    need(
      typeof b === 'object' && !Array.isArray(b),
      'board',
      'expected an object with update and items (leave it out when there is nothing)'
    );
    text(b, 'update', 'board', LIMITS.boardUpdate);
    const board = unchecked<Board>(b);
    const items = board && isList(board.items) ? board.items : [];
    need(
      board && isList(board.items) && items.length > 0,
      'board.items',
      'expected at least one item'
    );
    need(
      items.length <= BOARD_MAX_ROWS,
      'board.items',
      `at most ${BOARD_MAX_ROWS} rows fit; combine tiles of one L2 into one row`
    );
    items.forEach((value, i) => {
      const it = unchecked<BoardItem>(value);
      const where = `board.items[${i}]`;
      text(it, 'solution', where, LIMITS.solution);
      text(it, 'item', where, LIMITS.boardItem);
      checkNoKeys({ obj: it, keys: ['solution', 'item', 'now', 'next'], where, need });
      need(
        it && (it.key == null || it.key === '' || matchesKey(it.key)),
        `${where}.key`,
        'expected a Jira key such as TPMO-123, or ""'
      );
      need(
        it && (it.l2s == null || (isList(it.l2s) && it.l2s.every((k) => matchesKey(k)))),
        `${where}.l2s`,
        'expected the Jira keys of the other L2s in this row'
      );
      if (it && it.call === 'Add') optional(it, 'said', where, LIMITS.boardSaid);
      else text(it, 'said', where, LIMITS.boardSaid);
      need(
        it && (it.status == null || it.status === '' || isKeyOf(BOARD_STATUS, it.status)),
        `${where}.status`,
        `one of ${Object.keys(BOARD_STATUS).join(', ')}, or ""`
      );
      text(it, 'now', where, LIMITS.boardNow);
      text(it, 'next', where, LIMITS.boardNext);
      need(
        it && isKeyOf(BOARD_CALLS, it.call),
        `${where}.call`,
        `one of ${Object.keys(BOARD_CALLS).join(', ')}`
      );
    });
    checkGrouped({ rows: items, where: 'board.items', need });
  }

  if (data.solutions != null) {
    const rows = isList(data.solutions) ? data.solutions : [];
    need(
      rows.length > 0,
      'solutions',
      'expected a list of key efforts (leave it out when there is nothing)'
    );
    need(
      rows.length <= SOLUTION_MAX_ROWS,
      'solutions',
      `at most ${SOLUTION_MAX_ROWS} rows fit; group L2s into fewer efforts`
    );
    const boardItems = field(data.board, 'items');
    const onBoardSlide = new Set(
      (data.board && isList(boardItems) ? boardItems : []).flatMap(uncheckedBoardKeys)
    );
    rows.forEach((value, i) => {
      const r = unchecked<Effort>(value);
      const where = `solutions[${i}]`;
      text(r, 'solution', where, LIMITS.solution);
      text(r, 'effort', where, LIMITS.effort);
      text(r, 'now', where, LIMITS.effortNow);
      optional(r, 'next', where, LIMITS.effortNext);
      need(
        r && isList(r.l2s) && r.l2s.length > 0 && r.l2s.every((k) => matchesKey(k)),
        `${where}.l2s`,
        'expected the Jira keys of the L2s in this effort'
      );
      const onBoard = r && isList(r.l2s) ? r.l2s.filter((k) => onBoardSlide.has(k)) : [];
      need(
        onBoard.length === 0,
        `${where}.l2s`,
        `${onBoard.join(', ')} is on the board slide already; list only work the board deck does not show`
      );
      need(
        r && isKeyOf(HEALTH, r.health),
        `${where}.health`,
        `one of ${Object.keys(HEALTH).join(', ')}`
      );
      checkNoKeys({ obj: r, keys: ['solution', 'effort', 'now', 'next'], where, need });
    });
  }

  if (data.asks != null) validateAsks(data.asks, { need, text, optional });

  if (data.groups != null) {
    const groups = isList(data.groups) ? data.groups : [];
    need(groups.length > 0, 'groups', 'expected a list (leave it out when there is nothing)');
    const at = new Map<string, number>();
    const home = new Map<unknown, number>();
    groups.forEach((value, i) => {
      const g = unchecked<Group>(value);
      const where = `groups[${i}]`;
      text(g, 'name', where, LIMITS.solution);
      checkNoKeys({ obj: g, keys: ['name'], where, need });
      if (g && isText(g.name)) {
        need(!at.has(g.name.trim()), `${where}.name`, 'used by another group');
        at.set(g.name.trim(), i);
      }
      const keys = g && isList(g.l2s) ? g.l2s : [];
      need(
        keys.length > 0 && keys.every((k) => matchesKey(k)),
        `${where}.l2s`,
        'expected the Jira keys of the L2s and asks in this group'
      );
      for (const k of keys) {
        need(!home.has(k), `${where}.l2s`, `${k} is in another group too`);
        if (!home.has(k)) home.set(k, i);
      }
    });
    const follow = ({
      rows,
      where,
      keysOf,
      ordered,
    }: {
      rows: readonly unknown[];
      where: string;
      keysOf: (r: unknown) => unknown[];
      ordered: boolean;
    }) => {
      let last = -1;
      rows.forEach((r, i) => {
        const solution = field(r, 'solution');
        if (!isText(solution)) return;
        const g = at.get(solution.trim());
        need(g !== undefined, `${where}[${i}].solution`, 'expected the name of a group');
        if (g === undefined) return;
        if (ordered) need(g >= last, `${where}[${i}].solution`, 'list rows in the order of groups');
        last = Math.max(last, g);
        for (const k of keysOf(r)) {
          const h = home.get(k);
          need(
            h === g,
            `${where}[${i}]`,
            h !== undefined ? `${k} is in group ${field(groups[h], 'name')}` : `${k} is in no group`
          );
        }
      });
    };
    const boardItems = field(data.board, 'items');
    if (data.board && isList(boardItems)) {
      follow({ rows: boardItems, where: 'board.items', keysOf: uncheckedBoardKeys, ordered: true });
    }
    if (isList(data.solutions)) {
      follow({
        rows: data.solutions,
        where: 'solutions',
        keysOf: (r) => {
          const l2s = field(r, 'l2s');
          return isList(l2s) ? l2s : [];
        },
        ordered: false,
      });
    }
  }

  const initiatives = data.initiatives;
  need(isList(initiatives) && initiatives.length > 0, 'initiatives', 'expected at least one L1');
  (isList(initiatives) ? initiatives : []).forEach((value, i) => {
    const l1 = unchecked<Initiative>(value);
    const where = `initiatives[${i}]`;
    need(l1 && matchesKey(l1.key || ''), `${where}.key`, 'expected a Jira key such as TPMO-123');
    text(l1, 'name', where, LIMITS.l1Name);
    optional(l1, 'tagline', where, LIMITS.tagline);
    optional(l1, 'vision', where, LIMITS.vision);
    optional(l1, 'north_star', where, LIMITS.northStar);
    for (const role of ['pm', 'eng', 'uxd', 'tpm']) optional(l1, role, where, LIMITS.person);
    need(l1 && isList(l1.capabilities), `${where}.capabilities`, 'expected a list');
    if (l1 && l1.excluded != null) {
      need(isList(l1.excluded), `${where}.excluded`, 'expected a list');
      (isList(l1.excluded) ? l1.excluded : []).forEach((xv, j) => {
        const x = unchecked<Excluded>(xv);
        const xw = `${where}.excluded[${j}]`;
        need(x && matchesKey(x.key || ''), `${xw}.key`, 'expected a Jira key such as TPMO-123');
        text(x, 'name', xw, LIMITS.capName);
        text(x, 'owner', xw, LIMITS.person);
      });
    }
    (l1 && isList(l1.capabilities) ? l1.capabilities : []).forEach((cv, j) => {
      const c = unchecked<Capability>(cv);
      const cw = `${where}.capabilities[${j}]`;
      need(c && matchesKey(c.key || ''), `${cw}.key`, 'expected a Jira key such as TPMO-123');
      text(c, 'name', cw);
      if (c && isText(c.name)) {
        need(
          normalizeInlineText(c.name).length <= LIMITS.capName,
          `${cw}.name`,
          `longer than ${LIMITS.capName} characters; use the short name the team uses`
        );
      }
      text(c, 'status', cw, LIMITS.capStatus);
      need(
        c && isKeyOf(HEALTH, c.health),
        `${cw}.health`,
        `one of ${Object.keys(HEALTH).join(', ')}`
      );
    });
  });

  return errors;
}
