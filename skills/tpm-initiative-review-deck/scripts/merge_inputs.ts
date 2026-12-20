import {
  type Capability,
  type Dict,
  expandKeys,
  isDict,
  isDictList,
  keyNames,
} from './review_model.ts';

export function speakerNotes(key: string): string {
  return [
    'Clearing the template material before you send this deck',
    '',
    'Yellow means a lead still has to act. Bracketed boxes (TO DO) are for your own words. Yellow drafts and rows came from Jira: edit or delete the ones you do not want.',
    '',
    'When the content is ready, ask your AI agent to use the tpm-initiative-review-deck skill and say: "Finalize the ' +
      key +
      ' deck" with this deck\'s link. The skill clears the yellow and the TO DO tags everywhere, removes the note on this slide, and strips the footer and column wording that explains the drafts. It keeps all text, including any bracketed text you left. It tells you in chat what it cleared without a sign-off.',
    '',
    'Then delete these notes if you do not want them in the pre-read.',
  ].join('\n');
}

export function normalizeBase(url: unknown): string | null {
  const u = typeof url === 'string' ? url.trim().replace(/\/+$/, '') : '';
  return /^https?:\/\/[^\s/]+(\/[^\s]*)?$/.test(u) ? u : null;
}

export function httpsLink(url: unknown): string | null {
  const u = typeof url === 'string' ? url.trim() : '';
  if (!/^https:\/\/\S+$/.test(u) || /[.,)]$/.test(u)) return null;
  return u;
}

function mergeInitiative(fromJira: unknown, authored: unknown): Dict {
  const merged: Dict = {
    ...(isDict(fromJira) ? fromJira : {}),
    ...(isDict(authored) ? authored : {}),
  };
  if (isDict(fromJira)) {
    ['key', 'title', 'rag'].forEach((k) => {
      if (fromJira[k] !== undefined && fromJira[k] !== null) merged[k] = fromJira[k];
    });
  }
  return merged;
}

/**
 * Merge the extract, the authored file and the Heads Up selection into the data `validate` checks.
 * The inputs are unchecked JSON; anything `validate` would reject is passed through as it came, so
 * the result is not a `ReviewData` until `assertReviewData` says so.
 */
export function mergeInputs({
  extract,
  authored,
  headsUp,
}: {
  extract: unknown;
  authored: unknown;
  headsUp?: unknown;
}): Dict {
  const ex: Dict = isDict(extract) ? extract : {};
  const au: Dict = isDict(authored) ? authored : {};
  const keep = [
    'key',
    'name',
    'status',
    'rag',
    'em',
    'roles',
    'co',
    'eap',
    'ga',
    'update',
    'status_update',
  ];
  const rawCaps = ex['capabilities'];
  const capsOut = (isDictList(rawCaps) ? rawCaps : []).map(
    (c) =>
      Object.fromEntries(
        keep.map((k) => [k, c[k] === undefined ? null : c[k]])
      ) as unknown as Capability
  );
  const names = keyNames(capsOut, au['short_names']);
  const ex1 = (t: unknown) =>
    Array.isArray(t) ? t.map((x: unknown) => expandKeys(x, names)) : expandKeys(t, names);
  const leadDrafts = au['lead_drafts'];
  const drafts = isDict(leadDrafts) ? leadDrafts : null;
  const groupStatus = au['group_status'];
  const why = au['why'];
  const askPoints = au['ask_points'];
  const merged: Dict = {
    ...au,
    key_names: names,
    jira_base_url: normalizeBase(au['jira_base_url'] || ex['jira_base_url']),
    themes: isDictList(au['themes'])
      ? au['themes'].map((t) => ({
          ...t,
          title: ex1(t['title']),
          evidence: ex1(t['evidence']),
          question: ex1(t['question']),
          mitigation: ex1(t['mitigation']),
        }))
      : au['themes'],
    group_status:
      isDict(groupStatus) && !Array.isArray(groupStatus)
        ? Object.fromEntries(
            Object.entries(groupStatus).map(([l, v]) => [
              l,
              isDict(v) ? { ...v, landing: ex1(v['landing']), watch: ex1(v['watch']) } : v,
            ])
          )
        : groupStatus,
    status_bullets: isDictList(au['status_bullets'])
      ? au['status_bullets'].map((b) => ({ ...b, text: ex1(b['text']) }))
      : au['status_bullets'],
    lead_drafts: drafts
      ? Object.fromEntries(
          Object.entries(drafts).map(([k, v]) => [k, Array.isArray(v) ? v.map(ex1) : v])
        )
      : leadDrafts,
    why: isDict(why)
      ? Object.fromEntries(
          Object.entries(why).map(([k, w]) => [
            k,
            isDict(w) && w['text'] ? { ...w, text: ex1(w['text']) } : w,
          ])
        )
      : {},
    ask_points: isDict(askPoints)
      ? Object.fromEntries(Object.entries(askPoints).map(([k, v]) => [k, ex1(v)]))
      : askPoints,
    initiative: mergeInitiative(ex['initiative'], au['initiative']),
    generated: au['generated'] || ex['generated'],
    baseline_date: au['baseline_date'] || ex['baseline_date'],
    capabilities: capsOut,
    status_notes: au['status_notes'] || {},
    next: isDictList(au['next'])
      ? au['next'].map((r) => ({ ...r, text: ex1(r['text']) }))
      : au['next'],
    moves: au['moves'] || [],
    signals: ex['signals'] || null,
    review_groups: isDictList(ex['groups'])
      ? ex['groups'].map((g) => {
          const keys = g['keys'];
          return {
            label: g['label'],
            description: g['description'] || '',
            keys: Array.isArray(keys)
              ? keys.filter((k: unknown) => capsOut.some((c) => c.key === k))
              : [],
          };
        })
      : null,
    heads_up: isDict(headsUp) ? headsUp : null,
  };
  return merged;
}
