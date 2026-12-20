import {
  type Ask,
  ASK_POINT_MAX,
  ASK_TEXT_MAX,
  attentionCapabilities,
  BARE_KEY,
  type Capability,
  COMING_TAGS,
  dictOf,
  DIRECTIONS,
  DRAFT_KEYS,
  DRAFT_LINE_MAX,
  FOCUS_TYPES,
  GROUP_DESCRIPTION_MAX,
  GROUP_LABEL_MAX,
  GROUP_LINE_MAX,
  groupMembers,
  isArr,
  isDict,
  isDone,
  isIso,
  isString,
  isText,
  JIRA_KEY,
  KEY_TOKEN,
  lengthOf,
  lengthOrUndefined,
  linesOf,
  listOf,
  MAX_COMING_ITEMS,
  MAX_GROUP_LINES,
  MAX_MOVES,
  MAX_NEXT,
  MAX_NOTE_CHARS,
  MAX_PRIOR,
  MAX_STATUS_ITEMS,
  MAX_THEMES,
  movesThatFit,
  NAME_MAX,
  oneOf,
  OTHER_GROUP,
  OUTCOMES,
  ragClass,
  restCapabilities,
  type ReviewData,
  shownAsks,
  SLIPPED_MAX,
  SUBTITLE_MAX,
  TAGS,
} from './review_model.ts';

const MAX_CAPABILITIES = 60;
const STATUS_BULLETS = 3;
const MAX_DRAFT_LINES = 4;
const MAX_COMING_COLUMNS = 3;

/** What is wrong with one capability, each as `field message`; `seen` collects the keys already used. */
function capabilityProblems(c: unknown, seen: Set<string>): string[] {
  const d = dictOf(c);
  const out: string[] = [];
  const key = d['key'];
  if (!isText(key)) out.push('key is required');
  else if (seen.has(key)) out.push(`key ${key} is duplicated`);
  else seen.add(key);
  if (!isText(d['name'])) out.push('name is required');
  if (!isText(d['status'])) out.push('status is required');
  for (const f of ['eap', 'ga', 'update']) {
    if (d[f] != null && !isIso(d[f])) out.push(`${f} must be YYYY-MM-DD or null`);
  }
  if (d['co'] != null && !isString(d['co'])) out.push('co must be text or null');
  return out;
}

/** A capability as far as `validate` checks one; the other fields are read through helpers that take any value. */
const isCapability = (c: unknown): c is Capability =>
  isDict(c) && capabilityProblems(c, new Set()).length === 0;

const isAsk = (x: unknown): x is Ask =>
  isDict(x) &&
  isText(x['id']) &&
  isText(x['need']) &&
  isArr(x['flags']) &&
  typeof x['needs_point'] === 'boolean';

/** Every problem `data` has as review data; empty when it is a `ReviewData`. */
function groupStatusLineProblems(where: string, value: unknown): string[] {
  const items = linesOf(value);
  if (!items.length || !items.every(isText))
    return [`${where} needs text (one line, or a list of lines; "–" for none)`];
  if (items.length > MAX_GROUP_LINES)
    return [`${where} has ${items.length} lines; the limit is ${MAX_GROUP_LINES}`];
  return items.flatMap((t, j) =>
    t.length > GROUP_LINE_MAX
      ? [`${where}[${j}] is ${t.length} characters; the limit is ${GROUP_LINE_MAX}`]
      : []
  );
}

export function validate(data: unknown): string[] {
  if (!isDict(data)) return ['slides_requests: data file must hold a JSON object'];
  const errors: string[] = [];
  const err = (msg: string) => errors.push(`slides_requests: ${msg}`);
  const iniRaw = data['initiative'];
  const ini = dictOf(iniRaw);
  const hu = data['heads_up'];
  const huView = dictOf(hu);
  const matching = Boolean(hu && huView['enrolled']);
  if (hu) {
    const key = ini['key'];
    if (huView['l1_key'] !== key)
      err(`heads_up.l1_key ${huView['l1_key']} is not this initiative (${key})`);
    if (typeof huView['enrolled'] !== 'boolean') err('heads_up.enrolled must be true or false');
    else if (huView['enrolled']) {
      if (!isArr(huView['l1_view'])) err('heads_up.l1_view must be an array');
      const byL2 = huView['by_l2'];
      if (!byL2 || typeof byL2 !== 'object') err('heads_up.by_l2 must be an object');
      if (!/^https:\/\//.test(String(huView['l1_link'] || '')))
        err('heads_up.l1_link must be an https link');
    }
  }
  const openIds = new Set(matching ? listOf(huView['open_risks']).map((r) => dictOf(r)['id']) : []);
  const checkMatches = (label: string, value: unknown) => {
    if (matching) {
      if (!isArr(value))
        err(
          `${label}.heads_up is required with Heads Up data: list the ids of the open Heads Up risks it matches, or [] when none does`
        );
      else
        value.forEach((id) => {
          if (!openIds.has(id))
            err(
              `${label}.heads_up ${JSON.stringify(id)} is not an open Heads Up risk of this initiative`
            );
        });
    } else if (value !== undefined && !hu)
      err(`${label}.heads_up needs --heads-up data: pass the heads_up.json from heads_up.ts`);
  };
  // oxlint-disable-next-line eslint/max-params -- a type predicate narrows its first parameter, so it stays positional
  const list = (v: unknown, label: string, min: number, max: number): v is unknown[] => {
    if (!isArr(v)) {
      err(`${label} must be an array`);
      return false;
    }
    if (v.length < min || v.length > max) {
      err(`${label} needs ${min}–${max} entries, got ${v.length}`);
    }
    return true;
  };

  if (!iniRaw || typeof iniRaw !== 'object') err('initiative is required');
  else {
    if (!/^[A-Z][A-Z0-9]+-\d+$/.test(String(ini['key'] || '')))
      err(`initiative.key must be a Jira key, got ${JSON.stringify(ini['key'])}`);
    if (!isText(ini['title'])) err('initiative.title is required');
    const subtitle = ini['subtitle'];
    if (!isText(subtitle)) err('initiative.subtitle is required');
    else if (subtitle.length > SUBTITLE_MAX)
      err(
        `initiative.subtitle is ${subtitle.length} characters; the limit is ${SUBTITLE_MAX} so it fits on two lines`
      );
  }
  if (!isIso(data['generated'])) err('generated must be YYYY-MM-DD');
  if (!isIso(data['baseline_date'])) err('baseline_date must be YYYY-MM-DD');

  const caps = data['capabilities'];
  if (list(caps, 'capabilities', 1, MAX_CAPABILITIES)) {
    const seen = new Set<string>();
    const before = errors.length;
    caps.forEach((c, i) => {
      capabilityProblems(c, seen).forEach((problem) => err(`capabilities[${i}].${problem}`));
    });
    if (errors.length === before && caps.every(isCapability)) {
      const notes = dictOf(data['status_notes']);
      Object.entries(data['status_notes'] || {}).forEach(([k, v]) => {
        if (!seen.has(k)) err(`status_notes.${k} is not a capability in this review`);
        else if (!isText(v) || v.length > MAX_NOTE_CHARS)
          err(`status_notes.${k} must be text of at most ${MAX_NOTE_CHARS} characters`);
      });
      restCapabilities(caps).forEach((c) => {
        if (
          ragClass(c.rag) === 'green' &&
          !isDone(c) &&
          isText(c.status_update) &&
          !isText(notes[c.key])
        )
          err(`status_notes.${c.key} is required because ${c.key} is On Track`);
      });
      const whys = dictOf(data['why']);
      attentionCapabilities(caps).forEach((c) => {
        const w = whys[c.key];
        const view = dictOf(w);
        const tags = view['tags'];
        if (!w || !isArr(tags) || tags.length === 0 || !isText(view['text'])) {
          err(`why.${c.key} needs tags and text because ${c.key} is ${c.rag}`);
        } else if (tags.some((t) => !oneOf(TAGS, t))) {
          err(`why.${c.key}.tags must come from ${TAGS.join(', ')}`);
        }
        if (w) checkMatches(`why.${c.key}`, view['heads_up']);
      });
    }
  }
  const capDicts = isArr(caps) ? caps.filter(isDict) : [];

  const reviewGroups = data['review_groups'];
  const bullets = data['status_bullets'];
  if (isArr(reviewGroups)) {
    if (!isArr(bullets)) err('status_bullets is required');
    else {
      const b = bullets[0];
      const items = b ? linesOf(dictOf(b)['text']) : [];
      if (bullets.length !== 1 || dictOf(b)['label'] !== 'Slipped')
        err(
          'status_bullets needs exactly one Slipped entry when the L1 defines review groups; Landing and Watch go in group_status'
        );
      else if (items.length === 0 || !items.every(isText))
        err('status_bullets[0] needs text (one line, or a list of lines)');
      else if (items.length > MAX_STATUS_ITEMS)
        err(`status_bullets[0].text has ${items.length} lines; the limit is ${MAX_STATUS_ITEMS}`);
      else if (items.join('  ·  ').length > SLIPPED_MAX)
        err(
          `status_bullets[0].text is ${items.join('  ·  ').length} characters joined; the Slipped line holds ${SLIPPED_MAX}`
        );
    }
    reviewGroups.forEach((g, i) => {
      const view = dictOf(g);
      const label = view['label'];
      if (!isText(label) || label.length > GROUP_LABEL_MAX)
        err(
          `review group ${i + 1} heading must be 1 to ${GROUP_LABEL_MAX} characters; rerun extract_jira.ts, which shortens it`
        );
      if (lengthOf(view['description']) > GROUP_DESCRIPTION_MAX)
        err(
          `review group ${i + 1} description is over ${GROUP_DESCRIPTION_MAX} characters; rerun extract_jira.ts, which shortens it`
        );
      if (!isArr(view['keys']))
        err(`review group ${i + 1} keys must be a list of capability keys; rerun extract_jira.ts`);
    });
    const labels = new Set<unknown>(
      reviewGroups.map((g) => dictOf(g)['label']).concat(OTHER_GROUP)
    );
    const rowLabels = groupMembers(
      capDicts,
      reviewGroups.map((g) => {
        const view = dictOf(g);
        return { label: String(view['label']), keys: listOf(view['keys']) };
      })
    ).map((g) => g.label);
    const shown = rowLabels.filter((l) => l !== OTHER_GROUP);
    // The group table also has a row for Other when some capabilities are in no group.
    const roomFor = movesThatFit(rowLabels);
    const moves = data['moves'];
    const moveCount = isArr(moves) ? moves.length : 0;
    // The Moved table always draws at least one row ("Nothing moved in this window"), so no
    // room at all is an error even with no moves.
    if (roomFor === 0)
      err(
        `${rowLabels.length} group rows fill the status slide and leave no room for the Moved table; the L1 defines too many groups for one slide`
      );
    else if (moveCount > roomFor)
      err(
        `moves has ${moveCount} entries, but under ${rowLabels.length} group rows the status slide has room for ${roomFor}; keep the most important and put the rest in the Slipped line`
      );
    const gs = data['group_status'];
    if (!isDict(gs) || isArr(gs)) err('group_status is required when the L1 defines review groups');
    else {
      shown.forEach((l) => {
        if (!gs[l]) err(`group_status needs an entry for ${l}`);
      });
      Object.entries(gs).forEach(([l, v]) => {
        if (!labels.has(l)) err(`group_status has ${l}, which is not a review group`);
        else if (!isDict(v)) err(`group_status.${l} needs landing and watch`);
        else
          ['landing', 'watch'].forEach((f) => {
            groupStatusLineProblems(`group_status.${l}.${f}`, v[f]).forEach(err);
          });
      });
    }
  } else if (data['group_status'] != null) {
    err('group_status is only used when the L1 defines review groups');
  }
  if (!isArr(reviewGroups) && list(bullets, 'status_bullets', STATUS_BULLETS, STATUS_BULLETS)) {
    bullets.forEach((b, i) => {
      const view = dictOf(b);
      const items = linesOf(view['text']);
      if (!isText(view['label']) || items.length === 0 || !items.every(isText))
        err(`status_bullets[${i}] needs a label and text (one line, or a list of lines)`);
      else if (items.length > MAX_STATUS_ITEMS)
        err(
          `status_bullets[${i}].text has ${items.length} lines; the limit is ${MAX_STATUS_ITEMS}`
        );
    });
  }
  const groups = data['groups'];
  if (groups != null && isArr(reviewGroups)) {
    err(
      'groups come from the Review Deck Groups section on the L1 for this initiative; leave groups out of the authored file'
    );
  } else if (groups != null) {
    if (!isArr(groups)) err('groups must be an array');
    else {
      const capKeys = new Set(capDicts.map((c) => c['key']));
      const grouped = new Set<unknown>();
      groups.forEach((g, i) => {
        const view = dictOf(g);
        if (!isText(view['label'])) err(`groups[${i}].label is required`);
        const keys = view['keys'];
        if (!isArr(keys) || keys.length === 0)
          err(`groups[${i}].keys needs at least one capability key`);
        else
          keys.forEach((k) => {
            if (!capKeys.has(k))
              err(`groups[${i}].keys has ${k}, which is not a capability in this review`);
            else if (grouped.has(k))
              err(`groups[${i}].keys has ${k}, which is already in another group`);
            else grouped.add(k);
          });
      });
    }
  }
  const extracted = listOf(dictOf(data['signals'])['moves'])
    .map(dictOf)
    .filter(
      (m) =>
        m['field'] !== 'Status' &&
        (m['field'] !== 'RAG' || ['yellow', 'red'].includes(ragClass(m['to'])))
    );
  const moves = data['moves'];
  if (lengthOrUndefined(moves) === 0 && extracted.length > 0) {
    err(
      `moves is empty but the extract lists ${extracted.length} change(s) since the baseline (for example ${extracted[0]?.['key']} ${extracted[0]?.['field']}); add them to moves, or the slide will wrongly say nothing moved`
    );
  }
  if (list(moves, 'moves', 0, MAX_MOVES)) {
    moves.forEach((m, i) => {
      const view = dictOf(m);
      if (!isText(view['epic']) || !isText(view['change']) || !isText(view['when']))
        err(`moves[${i}] needs epic, change and when`);
      if (!oneOf(DIRECTIONS, view['direction']))
        err(`moves[${i}].direction must be one of ${DIRECTIONS.join(', ')}`);
    });
  }
  const themes = data['themes'];
  if (list(themes, 'themes', 1, MAX_THEMES)) {
    const names = dictOf(data['key_names']);
    themes.forEach((t, i) => {
      const view = dictOf(t);
      checkMatches(`themes[${i}]`, view['heads_up']);
      ['title', 'evidence'].forEach((f) => {
        if (!isText(view[f])) err(`themes[${i}].${f} is required`);
      });
      if (!isText(view['question']) && !isText(view['mitigation']))
        err(`themes[${i}] needs a mitigation, a question, or both`);
      const refs = view['refs'];
      if (isArr(refs)) {
        if (refs.length === 0) err(`themes[${i}].refs is required`);
        refs.forEach((k) => {
          if (!JIRA_KEY.test(String(k)))
            err(`themes[${i}].refs entry ${JSON.stringify(k)} is not a Jira key`);
          else if (!names[String(k)])
            err(`themes[${i}].refs has no name for ${k}; add short_names.${k}`);
        });
      } else if (!isText(refs)) err(`themes[${i}].refs is required`);
      ['evidence', 'question', 'mitigation'].forEach((f) => {
        const value = view[f];
        const m = isText(value) && value.match(BARE_KEY);
        if (m)
          err(
            `themes[${i}].${f} shows ${m[0]} without a name; write {${m[0]}} so it reads Name (${m[0]})`
          );
      });
    });
  }
  const tokenFields: [string, unknown][] = [
    ...listOf(themes).flatMap((t, i) =>
      ['title', 'evidence', 'question', 'mitigation'].map((f): [string, unknown] => [
        `themes[${i}].${f}`,
        dictOf(t)[f],
      ])
    ),
    ...listOf(bullets).flatMap((b, i) =>
      linesOf(dictOf(b)['text']).map((line, j): [string, unknown] => [
        `status_bullets[${i}].text[${j}]`,
        line,
      ])
    ),
    ...Object.entries(dictOf(data['group_status'])).flatMap(([l, v]) =>
      ['landing', 'watch'].flatMap((f) =>
        linesOf(dictOf(v)[f]).map((line, j): [string, unknown] => [
          `group_status.${l}.${f}[${j}]`,
          line,
        ])
      )
    ),
    ...Object.entries(dictOf(data['lead_drafts'])).flatMap(([k, v]) =>
      isArr(v) ? v.map((line, i): [string, unknown] => [`lead_drafts.${k}[${i}]`, line]) : []
    ),
    ...Object.entries(dictOf(data['why'])).map(([k, w]): [string, unknown] => [
      `why.${k}.text`,
      dictOf(w)['text'],
    ]),
  ];
  tokenFields.forEach(([where, text]) => {
    (isString(text) ? [...text.matchAll(KEY_TOKEN)] : []).forEach((m) =>
      err(
        `${where} has {${m[1]}} but no name for it; add short_names.${m[1]} (names over ${NAME_MAX} characters also need a short name)`
      )
    );
  });
  const drafts = dictOf(data['lead_drafts']);
  if (drafts['decisions'] != null)
    err('lead_drafts.decisions was removed; put those lines under lead_drafts.help');
  DRAFT_KEYS.forEach((k) => {
    const lines = drafts[k];
    if (
      lines != null &&
      (!isArr(lines) || lines.length > MAX_DRAFT_LINES || lines.some((d) => !isText(d)))
    ) {
      err(`lead_drafts.${k} must be up to ${MAX_DRAFT_LINES} text lines`);
    } else if (isArr(lines) && lines.some((d) => lengthOf(d) > DRAFT_LINE_MAX)) {
      err(
        `lead_drafts.${k} has a line over ${DRAFT_LINE_MAX} characters, which wraps past its row`
      );
    }
  });
  const next = data['next'];
  if (list(next, 'next', 1, MAX_NEXT)) {
    next.forEach((r, i) => {
      const view = dictOf(r);
      if (!oneOf(FOCUS_TYPES, view['type']))
        err(`next[${i}].type must be one of ${FOCUS_TYPES.join(', ')}`);
      ['when', 'text', 'who'].forEach((f) => {
        if (!isText(view[f])) err(`next[${i}].${f} is required (use "No date" or "–")`);
      });
      const carried = view['carried'];
      if (carried != null && !(Number.isInteger(carried) && Number(carried) >= 1))
        err(`next[${i}].carried must be an integer of 1 or more`);
    });
  }
  const coming = data['coming'];
  if (list(coming, 'coming', 1, MAX_COMING_COLUMNS)) {
    coming.forEach((col, i) => {
      const view = dictOf(col);
      if (!isText(view['month'])) err(`coming[${i}].month is required`);
      const items = view['items'];
      if (!isArr(items) || items.length < 1 || items.length > MAX_COMING_ITEMS) {
        err(`coming[${i}].items needs 1–${MAX_COMING_ITEMS} entries`);
      } else {
        items.forEach((it, j) => {
          const item = dictOf(it);
          if (!isText(item['when']) || !isText(item['text']) || !isText(item['key']))
            err(`coming[${i}].items[${j}] needs when, text and key`);
          if (listOf(item['tags']).some((t) => !oneOf(COMING_TAGS, t)))
            err(`coming[${i}].items[${j}].tags must come from ${COMING_TAGS.join(', ')}`);
        });
      }
    });
  }
  const prior = data['prior'];
  if (prior != null) {
    const view = dictOf(prior);
    if (!isIso(view['date'])) err('prior.date must be YYYY-MM-DD');
    const rows = view['rows'];
    if (list(rows, 'prior.rows', 1, MAX_PRIOR)) {
      rows.forEach((r, i) => {
        const row = dictOf(r);
        if (!oneOf(FOCUS_TYPES, row['type']))
          err(`prior.rows[${i}].type must be one of ${FOCUS_TYPES.join(', ')}`);
        if (!oneOf(OUTCOMES, row['outcome']))
          err(`prior.rows[${i}].outcome must be one of ${OUTCOMES.join(', ')}`);
        if (!isText(row['focus']) || !isText(row['happened']))
          err(`prior.rows[${i}] needs focus and happened`);
      });
    }
  }

  const asks = data['asks'];
  const askPoints = dictOf(data['ask_points']);
  if (asks != null) {
    const a = dictOf(asks);
    const outbound = a['outbound'];
    const inbound = a['inbound'];
    if (!asks || typeof asks !== 'object' || !isArr(outbound) || !isArr(inbound)) {
      err('asks must be the output of scripts/extract_asks.ts');
    } else {
      if (iniRaw && a['initiative_key'] !== ini['key'])
        err(
          `asks is for ${a['initiative_key']}, not ${ini['key']}; run extract_asks.ts for this key`
        );
      const all = [...outbound, ...inbound];
      all.forEach((x, i) => {
        if (!isAsk(x)) err(`asks entry ${i} needs id, need, flags and needs_point`);
      });
      const ids = new Set(all.map((x) => dictOf(x)['id']));
      Object.keys(askPoints).forEach((id) => {
        if (!ids.has(id)) err(`ask_points.${id} is not an ask in asks.json`);
      });
      Object.entries(dictOf(data['ask_short'])).forEach(([id, t]) => {
        if (!ids.has(id)) err(`ask_short.${id} is not an ask in asks.json`);
        else if (!isText(t) || t.length > ASK_TEXT_MAX)
          err(`ask_short.${id} must be 1–${ASK_TEXT_MAX} characters`);
      });
      shownAsks({ outbound: outbound.filter(isAsk), inbound: inbound.filter(isAsk) })
        .shown.filter((x) => x.needs_point)
        .forEach((x) => {
          const point = askPoints[x.id];
          if (!isText(point)) err(`ask_points.${x.id} is required (${x.flags.join(', ')})`);
          else if (point.length > ASK_POINT_MAX)
            err(`ask_points.${x.id} is ${point.length} characters; keep it to ${ASK_POINT_MAX}`);
        });
    }
  } else if (data['ask_points'] && Object.keys(data['ask_points']).length) {
    err('ask_points needs the asks file from extract_asks.ts (--asks)');
  }
  return errors;
}

/** Narrows `data` to `ReviewData` once `validate` finds nothing; `fail` gets the errors otherwise. */
export function assertReviewData(
  data: unknown,
  fail: (errors: string[]) => never
): asserts data is ReviewData {
  const errors = validate(data);
  if (errors.length) fail(errors);
}
